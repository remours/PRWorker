import fs from 'fs';
import path from 'path';
import http from 'http';
import net from 'net';
import { ChildProcess, spawn } from 'child_process';
import { chromium, Cookie, LaunchOptions } from 'playwright-core';
import prisma from '../db';
import { BrowserChannel, LogLevel, SOCKET_EVENTS } from '@pr-worker/shared';
import { emitSocketEvent, broadcastStats } from '../socket';
import { SettingsService } from './settingsService';

const SESSIONS_ROOT = path.resolve(__dirname, '../../../../data/ig-sessions');
const LOGIN_PROFILES_ROOT = path.resolve(__dirname, '../../../../data/ig-login-tmp');

export function normalizeIgUsername(raw: string): string {
  const trimmed = raw.trim();
  // Support @name or full instagram.com/name URL
  const urlMatch = trimmed.match(/instagram\.com\/([^/?#]+)/i);
  const candidate = urlMatch ? urlMatch[1] : trimmed;
  return candidate.replace(/^@+/, '').trim().toLowerCase();
}

export function shouldKeepChromeSandbox(): boolean {
  if (process.platform === 'win32' || process.platform === 'darwin') return true;
  return typeof process.getuid === 'function' ? process.getuid() !== 0 : false;
}

function getBrowserExecutableCandidates(channel: BrowserChannel): string[] {
  const localAppData = process.env.LOCALAPPDATA || '';
  const winChrome = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ...(localAppData ? [path.join(localAppData, 'Google\\Chrome\\Application\\chrome.exe')] : []),
  ];
  const winEdge = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ...(localAppData ? [path.join(localAppData, 'Microsoft\\Edge\\Application\\msedge.exe')] : []),
  ];
  const macChrome = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  const macEdge = ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  const linuxChrome = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  const linuxEdge = ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable'];

  const chromeList =
    process.platform === 'win32' ? winChrome : process.platform === 'darwin' ? macChrome : linuxChrome;
  const edgeList =
    process.platform === 'win32' ? winEdge : process.platform === 'darwin' ? macEdge : linuxEdge;

  return channel === 'msedge' ? [...edgeList, ...chromeList] : [...chromeList, ...edgeList];
}

export function resolveNativeBrowserExecutable(channel: BrowserChannel): string | null {
  for (const candidate of getBrowserExecutableCandidates(channel)) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function resolvePlaywrightLaunchOptions(
  channel: BrowserChannel,
  headless: boolean
): LaunchOptions {
  const baseArgs = [
    '--disable-blink-features=AutomationControlled',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,860',
  ];
  const ignoreDefaultArgs = [
    '--enable-automation',
    ...(shouldKeepChromeSandbox() ? ['--no-sandbox'] : []),
  ];

  const chromeWin = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const chromeWinX86 = 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe';
  const edgeWin = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const edgeWin64 = 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe';

  if (channel === 'chrome') {
    if (fs.existsSync(chromeWin) || fs.existsSync(chromeWinX86)) {
      return { channel: 'chrome', headless, args: baseArgs, ignoreDefaultArgs };
    }
    if (fs.existsSync(edgeWin) || fs.existsSync(edgeWin64)) {
      return { channel: 'msedge', headless, args: baseArgs, ignoreDefaultArgs };
    }
  } else if (channel === 'msedge') {
    if (fs.existsSync(edgeWin) || fs.existsSync(edgeWin64)) {
      return { channel: 'msedge', headless, args: baseArgs, ignoreDefaultArgs };
    }
    if (fs.existsSync(chromeWin) || fs.existsSync(chromeWinX86)) {
      return { channel: 'chrome', headless, args: baseArgs, ignoreDefaultArgs };
    }
  }

  return { headless, args: baseArgs, ignoreDefaultArgs };
}

export function isIntermediateAuthUrl(url: string): boolean {
  const lower = String(url || '').toLowerCase();
  const patterns = [
    '/accounts/login',
    '/auth_platform',
    '/challenge',
    '/checkpoint',
    '/two_factor',
    '/suspended',
    '/consent',
    '/accounts/emailsignup',
    '/accounts/password',
  ];
  return patterns.some((p) => lower.includes(p));
}

function getFreeLocalPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to allocate loopback port')));
        return;
      }
      const port = addr.port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function httpGetJson<T>(url: string, timeoutMs = 4000): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(body) as T);
        } catch (err) {
          reject(err);
        }
      });
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`HTTP timeout for ${url}`));
    });
    req.on('error', reject);
  });
}

interface MinimalWsClient {
  on(event: 'open', listener: () => void): void;
  on(event: 'message', listener: (data: Buffer | string) => void): void;
  on(event: 'error', listener: (err: Error) => void): void;
  send(data: string): void;
  close(): void;
  terminate(): void;
}
type MinimalWsCtor = new (url: string) => MinimalWsClient;

function cdpCall<T = Record<string, unknown>>(
  wsUrl: string,
  method: string,
  params: Record<string, unknown> = {}
): Promise<T> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const WsCtor = require('ws') as MinimalWsCtor;
  return new Promise((resolve, reject) => {
    const ws = new WsCtor(wsUrl);
    const reqId = 1;
    const timer = setTimeout(() => {
      try {
        ws.terminate();
      } catch {}
      reject(new Error(`CDP timeout: ${method}`));
    }, 6000);

    ws.on('open', () => {
      ws.send(JSON.stringify({ id: reqId, method, params }));
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          id?: number;
          result?: T;
          error?: { message?: string };
        };
        if (msg.id === reqId) {
          clearTimeout(timer);
          try {
            ws.close();
          } catch {}
          if (msg.error) {
            reject(new Error(msg.error.message || `CDP error: ${method}`));
          } else {
            resolve((msg.result || {}) as T);
          }
        }
      } catch (err) {
        clearTimeout(timer);
        reject(err);
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function cdpCookiesToPlaywright(rawCookies: Array<Record<string, unknown>>): Cookie[] {
  return rawCookies
    .filter((c) => {
      const domain = String(c.domain || '').toLowerCase();
      return Boolean(c.name) && domain.includes('instagram.com');
    })
    .map((c) => {
      const rawExp = typeof c.expires === 'number' ? c.expires : -1;
      const sameSite = normalizeSameSite(c.sameSite);
      return {
        name: String(c.name),
        value: String(c.value ?? ''),
        domain: String(c.domain || '.instagram.com'),
        path: String(c.path || '/'),
        expires: Number.isFinite(rawExp) && rawExp > 0 ? rawExp : -1,
        httpOnly: Boolean(c.httpOnly),
        secure: sameSite === 'None' ? true : Boolean(c.secure ?? true),
        sameSite,
      };
    });
}

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function normalizeSameSite(raw?: unknown): 'Strict' | 'Lax' | 'None' {
  const val = String(raw || '').toLowerCase();
  if (val === 'strict') return 'Strict';
  if (val === 'no_restriction' || val === 'none') return 'None';
  return 'Lax';
}

function parseCookiesInput(input: string | Array<Record<string, unknown>>): Cookie[] {
  let parsed: unknown = input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      parsed = JSON.parse(trimmed);
    } else {
      // Raw Cookie header string (`key1=val1; key2=val2`) or bare sessionid value from DevTools
      if (!trimmed.includes('=') && !/\s/.test(trimmed) && trimmed.length >= 15) {
        return [
          {
            name: 'sessionid',
            value: trimmed,
            domain: '.instagram.com',
            path: '/',
            expires: -1,
            httpOnly: true,
            secure: true,
            sameSite: 'None' as const,
          },
        ];
      }

      const pairs = trimmed
        .split(';')
        .map((p) => p.trim())
        .filter((p) => p.includes('='));
      return pairs.map((pair) => {
        const idx = pair.indexOf('=');
        const name = pair.slice(0, idx).trim();
        const value = pair.slice(idx + 1).trim();
        return {
          name,
          value,
          domain: '.instagram.com',
          path: '/',
          expires: -1,
          httpOnly: name === 'sessionid' || name === 'rur',
          secure: true,
          sameSite: 'None' as const,
        };
      });
    }
  }

  if (parsed && !Array.isArray(parsed) && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.cookies)) {
      parsed = obj.cookies;
    } else {
      return Object.entries(obj).map(([name, value]) => ({
        name,
        value: String(value ?? ''),
        domain: '.instagram.com',
        path: '/',
        expires: -1,
        httpOnly: name === 'sessionid',
        secure: true,
        sameSite: 'None' as const,
      }));
    }
  }

  if (!Array.isArray(parsed)) {
    throw new Error('Format cookies tidak valid. Gunakan JSON array, object, atau string Cookie.');
  }

  return parsed
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object' && c.name))
    .map((c) => {
      const exp =
        typeof c.expires === 'number'
          ? c.expires
          : typeof c.expirationDate === 'number'
          ? c.expirationDate
          : -1;
      const sameSite = normalizeSameSite(c.sameSite);
      return {
        name: String(c.name),
        value: String(c.value ?? ''),
        domain: String(c.domain || '.instagram.com'),
        path: String(c.path || '/'),
        expires: Number.isFinite(exp) ? exp : -1,
        httpOnly: Boolean(c.httpOnly),
        secure: sameSite === 'None' ? true : Boolean(c.secure ?? true),
        sameSite,
      };
    });
}

export class AccountSessionService {
  private static activeLogins = new Map<string, { startedAt: number; abort: () => void }>();

  public static async resetStaleInProgressLogins() {
    const staleAccounts = await prisma.account.findMany({
      where: { sessionStatus: 'login_in_progress' },
    });
    for (const acc of staleAccounts) {
      if (this.activeLogins.has(normalizeIgUsername(acc.username))) continue;
      const nextStatus = this.hasSessionFile(acc.username) ? 'logged_in' : 'not_logged_in';
      await prisma.account
        .update({
          where: { id: acc.id },
          data: { sessionStatus: nextStatus },
        })
        .catch(() => {});
    }
  }

  public static getSessionFilePath(username: string): string {
    ensureDir(SESSIONS_ROOT);
    const clean = normalizeIgUsername(username);
    return path.join(SESSIONS_ROOT, `${clean}.json`);
  }

  public static hasSessionFile(username: string): boolean {
    return fs.existsSync(this.getSessionFilePath(username));
  }

  public static getStorageState(username: string): { cookies: Cookie[]; origins: unknown[] } | null {
    const file = this.getSessionFilePath(username);
    if (!fs.existsSync(file)) return null;
    try {
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.cookies)) {
        return parsed;
      }
    } catch {}
    return null;
  }

  public static saveStorageState(username: string, state: { cookies: Cookie[]; origins?: unknown[] }) {
    const file = this.getSessionFilePath(username);
    ensureDir(SESSIONS_ROOT);
    fs.writeFileSync(
      file,
      JSON.stringify({ cookies: state.cookies || [], origins: state.origins || [] }, null, 2),
      'utf8'
    );
  }

  public static async importCookies(
    accountId: string,
    cookiesInput: string | Array<Record<string, unknown>>
  ) {
    const account = await prisma.account.findUnique({ where: { id: accountId } });
    if (!account) throw new Error('Account tidak ditemukan');

    const cookies = parseCookiesInput(cookiesInput);
    const hasSessionId = cookies.some((c) => c.name === 'sessionid' && Boolean(c.value));
    if (!hasSessionId) {
      throw new Error('Cookies harus menyertakan "sessionid" Instagram yang valid.');
    }

    this.saveStorageState(account.username, { cookies, origins: [] });

    const updated = await prisma.account.update({
      where: { id: account.id },
      data: { sessionStatus: 'logged_in' },
    });

    await prisma.activityLog.create({
      data: {
        level: LogLevel.INFO,
        source: 'browser',
        message: `Cookies sesi Instagram diimpor untuk @${account.username} (${cookies.length} cookie)`,
      },
    });

    emitSocketEvent(SOCKET_EVENTS.ACCOUNTS_UPDATE, { total: 1 });
    await broadcastStats();
    return updated;
  }

  public static isLoginInProgress(username: string): boolean {
    return this.activeLogins.has(normalizeIgUsername(username));
  }

  /**
   * Launch an interactive native browser window (or sandboxed Playwright fallback)
   * so the operator can log into Instagram cleanly (without --no-sandbox / automation flags
   * that cause Instagram reCAPTCHA / auth_platform rejections) and automatically persist cookies.
   */
  public static async launchInteractiveLogin(accountId: string) {
    const account = await prisma.account.findUnique({ where: { id: accountId } });
    if (!account) throw new Error('Account tidak ditemukan');

    const clean = normalizeIgUsername(account.username);
    const existing = this.activeLogins.get(clean);
    if (existing) {
      if (Date.now() - existing.startedAt < 3000) {
        throw new Error(`Jendela login untuk @${clean} sedang dibuka, tunggu sebentar.`);
      }
      existing.abort();
    }

    let aborted = false;
    let spawnedProc: ChildProcess | null = null;
    let pwContext: Awaited<ReturnType<typeof chromium.launchPersistentContext>> | null = null;
    let cdpWsUrl = '';

    const loginEntry = {
      startedAt: Date.now(),
      abort: () => {
        aborted = true;
        if (cdpWsUrl) {
          void cdpCall(cdpWsUrl, 'Browser.close').catch(() => {});
        }
        if (spawnedProc && !spawnedProc.killed) {
          try {
            spawnedProc.kill();
          } catch {}
        }
        if (pwContext) {
          void pwContext.close().catch(() => {});
        }
      },
    };

    this.activeLogins.set(clean, loginEntry);
    await prisma.account.update({
      where: { id: account.id },
      data: { sessionStatus: 'login_in_progress' },
    });
    emitSocketEvent(SOCKET_EVENTS.ACCOUNTS_UPDATE, { synced: false });

    const settings = await SettingsService.getSettings();
    const nativeExe = resolveNativeBrowserExecutable(settings.browserChannel);
    const tmpProfileDir = path.join(LOGIN_PROFILES_ROOT, `${clean}-${Date.now()}`);
    ensureDir(tmpProfileDir);

    // Run login session asynchronously so HTTP endpoint returns immediately while browser opens
    void (async () => {
      let loggedIn = false;

      try {
        await prisma.activityLog.create({
          data: {
            level: LogLevel.INFO,
            source: 'browser',
            message: `Membuka jendela browser login Instagram untuk @${clean}... Silakan login manual di Chrome/Edge.`,
          },
        });

        const deadline = Date.now() + 360_000;

        if (nativeExe) {
          const debugPort = await getFreeLocalPort();
          const args = [
            `--user-data-dir=${tmpProfileDir}`,
            `--remote-debugging-port=${debugPort}`,
            '--no-first-run',
            '--no-default-browser-check',
            '--window-size=1280,860',
            'https://www.instagram.com/accounts/login/',
          ];

          let procExited = false;
          spawnedProc = spawn(nativeExe, args, { stdio: 'ignore' });
          spawnedProc.once('exit', () => {
            procExited = true;
          });

          // Wait up to 15s for DevTools /json/version to come online
          const versionDeadline = Date.now() + 15_000;
          while (Date.now() < versionDeadline && !aborted && !procExited) {
            try {
              const ver = await httpGetJson<{ webSocketDebuggerUrl?: string }>(
                `http://127.0.0.1:${debugPort}/json/version`,
                1500
              );
              if (ver?.webSocketDebuggerUrl) {
                cdpWsUrl = ver.webSocketDebuggerUrl;
                break;
              }
            } catch {}
            await new Promise((r) => setTimeout(r, 350));
          }

          if (!cdpWsUrl && !aborted) {
            throw new Error('Browser Chrome/Edge gagal membuka port debugging lokal.');
          }

          let browserHadPages = false;
          while (Date.now() < deadline && !aborted && !procExited) {
            let pages: Array<{ type?: string; url?: string }> = [];
            try {
              const list = await httpGetJson<Array<{ type?: string; url?: string }>>(
                `http://127.0.0.1:${debugPort}/json/list`,
                2500
              );
              pages = Array.isArray(list) ? list.filter((t) => t.type === 'page') : [];
            } catch {
              if (procExited || aborted) break;
              await new Promise((r) => setTimeout(r, 1500));
              continue;
            }

            if (pages.length > 0) {
              browserHadPages = true;
            } else if (browserHadPages) {
              break;
            }

            const pageUrls = pages.map((p) => String(p.url || ''));
            const hasIgPage = pageUrls.some((u) => u.toLowerCase().includes('instagram.com'));
            const anyIntermediateAuth = pageUrls.some((u) => isIntermediateAuthUrl(u));

            if (hasIgPage && !anyIntermediateAuth) {
              const cookieRes = await cdpCall<{ cookies?: Array<Record<string, unknown>> }>(
                cdpWsUrl,
                'Storage.getCookies'
              ).catch(() => ({ cookies: [] }));
              const igCookies = cdpCookiesToPlaywright(cookieRes.cookies || []);
              const sessionCookie = igCookies.find((c) => c.name === 'sessionid' && Boolean(c.value));
              const dsUserCookie = igCookies.find((c) => c.name === 'ds_user_id' && Boolean(c.value));

              if (sessionCookie && dsUserCookie) {
                // Allow remaining IG cookies (rur/csrftoken/mid) to flush
                await new Promise((r) => setTimeout(r, 2000));
                if (aborted) break;
                const finalRes = await cdpCall<{ cookies?: Array<Record<string, unknown>> }>(
                  cdpWsUrl,
                  'Storage.getCookies'
                ).catch(() => cookieRes);
                const finalCookies = cdpCookiesToPlaywright(finalRes.cookies || []);
                this.saveStorageState(clean, { cookies: finalCookies, origins: [] });
                loggedIn = true;
                break;
              }
            }

            await new Promise((r) => setTimeout(r, 1500));
          }
        } else {
          // Fallback: Playwright persistent context with sandbox enabled
          const launchOpts = resolvePlaywrightLaunchOptions(settings.browserChannel, false);
          pwContext = await chromium.launchPersistentContext(tmpProfileDir, {
            ...launchOpts,
            viewport: null,
          });

          const existingState = this.getStorageState(clean);
          if (existingState?.cookies?.length) {
            await pwContext.addCookies(existingState.cookies).catch(() => {});
          }

          const page = pwContext.pages()[0] || (await pwContext.newPage());
          await page.goto('https://www.instagram.com/accounts/login/', {
            waitUntil: 'domcontentloaded',
            timeout: 30_000,
          });

          while (Date.now() < deadline && !aborted) {
            const pages = pwContext.pages();
            if (pages.length === 0) break;

            const pageUrls = pages.map((p) => p.url());
            const hasIgPage = pageUrls.some((u) => u.toLowerCase().includes('instagram.com'));
            const anyIntermediateAuth = pageUrls.some((u) => isIntermediateAuthUrl(u));

            if (hasIgPage && !anyIntermediateAuth) {
              const cookies = await pwContext.cookies('https://www.instagram.com');
              const sessionCookie = cookies.find((c) => c.name === 'sessionid' && Boolean(c.value));
              const dsUserCookie = cookies.find((c) => c.name === 'ds_user_id' && Boolean(c.value));

              if (sessionCookie && dsUserCookie) {
                await new Promise((r) => setTimeout(r, 2000));
                if (aborted) break;
                const state = await pwContext.storageState();
                this.saveStorageState(clean, state);
                loggedIn = true;
                break;
              }
            }

            await new Promise((r) => setTimeout(r, 1500));
          }
        }

        if (!aborted) {
          const nextStatus = loggedIn
            ? 'logged_in'
            : this.hasSessionFile(clean)
            ? 'logged_in'
            : 'not_logged_in';

          await prisma.account.update({
            where: { id: account.id },
            data: { sessionStatus: nextStatus },
          });

          await prisma.activityLog.create({
            data: {
              level: loggedIn ? LogLevel.INFO : LogLevel.WARN,
              source: 'browser',
              message: loggedIn
                ? `✓ Sesi login Instagram @${clean} berhasil disimpan!`
                : `Login Instagram @${clean} belum selesai / ditutup sebelum login.`,
            },
          });
        }
      } catch (err) {
        if (!aborted) {
          const msg = err instanceof Error ? err.message : 'Gagal meluncurkan browser login';
          const fallbackStatus = this.hasSessionFile(clean) ? 'logged_in' : 'not_logged_in';
          await prisma.account
            .update({
              where: { id: account.id },
              data: { sessionStatus: fallbackStatus },
            })
            .catch(() => {});

          await prisma.activityLog.create({
            data: {
              level: LogLevel.ERROR,
              source: 'browser',
              message: `Error login browser @${clean}: ${msg}`,
            },
          });
        }
      } finally {
        if (cdpWsUrl) {
          await cdpCall(cdpWsUrl, 'Browser.close').catch(() => {});
        }
        if (spawnedProc && !spawnedProc.killed) {
          await new Promise((r) => setTimeout(r, 800));
          if (!spawnedProc.killed) {
            try {
              spawnedProc.kill();
            } catch {}
          }
        }
        if (pwContext) {
          await pwContext.close().catch(() => {});
        }
        try {
          fs.rmSync(tmpProfileDir, { recursive: true, force: true });
        } catch {}

        if (this.activeLogins.get(clean) === loginEntry) {
          this.activeLogins.delete(clean);
          emitSocketEvent(SOCKET_EVENTS.ACCOUNTS_UPDATE, { synced: true });
          await broadcastStats();
        }
      }
    })();

    return { started: true, username: clean };
  }
}
