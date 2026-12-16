import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';
import {
  ApiTestResult,
  PR_SOCIAL_API_BASE_URL,
  PR_SOCIAL_BATCH_GET_ORDERS_MAX,
  PR_SOCIAL_BATCH_REPORT_MAX,
  PR_SOCIAL_EMPTY_WAIT_SEC,
  PR_SOCIAL_MAX_ADD_ACCOUNTS_BATCH,
  PrSocialAccountConfirmResponse,
  PrSocialAccountLimitsResponse,
  PrSocialAccountsAddResponse,
  PrSocialAccountsListResponse,
  PrSocialAccountsUnlinkResponse,
  PrSocialActionSimpleResponse,
  PrSocialApiErrorCode,
  PrSocialCheckResponse,
  PrSocialGetOrdersResponse,
  PrSocialHealthResponse,
  PrSocialReportItemInput,
  PrSocialReportResponse,
  PrSocialService,
  PrSocialServiceItem,
  PrSocialSingleOrderResponse,
} from '@pr-worker/shared';
import { MockPrSocialServer } from './mockPrSocial';

export class PrSocialApiError extends Error {
  public readonly code: PrSocialApiErrorCode;
  public readonly httpStatus: number;
  public readonly retryAfterSec?: number;
  public readonly raw: Record<string, unknown>;

  constructor(
    code: PrSocialApiErrorCode,
    message: string,
    httpStatus = 200,
    retryAfterSec?: number,
    raw: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'PrSocialApiError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.retryAfterSec = retryAfterSec;
    this.raw = raw;
  }
}

/** PR.Social returns some account fields as counts (number) and others as arrays: normalize safely. */
export function toNameList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((item) =>
      typeof item === 'string'
        ? item
        : item && typeof item === 'object' && 'username' in item
        ? String((item as { username: unknown }).username)
        : ''
    )
    .filter(Boolean);
}

export function toCount(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (Array.isArray(v)) return v.length;
  return 0;
}

export interface PrSocialClientConfig {
  baseUrl?: string;
  token?: string;
  mockMode?: boolean;
  timeoutMs?: number;
}

interface ServiceCooldownEntry {
  untilMs: number;
  reason: string;
}

export class PrSocialClient {
  private http: AxiosInstance;
  public baseUrl: string;
  private token?: string;
  public mockMode: boolean;

  private globalCooldownUntilMs = 0;
  private serviceCooldowns = new Map<number, ServiceCooldownEntry>();

  constructor(clientConfig: PrSocialClientConfig) {
    this.baseUrl = (clientConfig.baseUrl || PR_SOCIAL_API_BASE_URL).replace(/\/+$/, '');
    this.token = clientConfig.token?.trim() || undefined;
    this.mockMode = clientConfig.mockMode ?? false;

    this.http = axios.create({
      baseURL: this.baseUrl,
      timeout: clientConfig.timeoutMs ?? 20_000,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    });
  }

  public updateConfig(baseUrl: string, token?: string, mockMode?: boolean) {
    this.baseUrl = (baseUrl || PR_SOCIAL_API_BASE_URL).replace(/\/+$/, '');
    if (token !== undefined) {
      this.token = token.trim() || undefined;
    }
    if (mockMode !== undefined) {
      this.mockMode = mockMode;
    }
    this.http.defaults.baseURL = this.baseUrl;
  }

  public hasToken(): boolean {
    return Boolean(this.token);
  }

  public isCoolingDown(): boolean {
    return Date.now() < this.globalCooldownUntilMs;
  }

  public getCooldownRemainingMs(): number {
    return Math.max(0, this.globalCooldownUntilMs - Date.now());
  }

  public setCooldown(seconds: number) {
    const safeSec = Math.max(1, seconds);
    const next = Date.now() + safeSec * 1000;
    if (next > this.globalCooldownUntilMs) {
      this.globalCooldownUntilMs = next;
    }
  }

  public setServiceCooldown(serviceId: number, seconds: number, reason: string) {
    const safeSec = Math.max(1, seconds);
    const nextUntil = Date.now() + safeSec * 1000;
    const prev = this.serviceCooldowns.get(serviceId);
    if (!prev || nextUntil > prev.untilMs) {
      this.serviceCooldowns.set(serviceId, { untilMs: nextUntil, reason });
    }
  }

  public getServiceCooldown(serviceId: number): { remainingMs: number; reason?: string; until?: string } {
    const entry = this.serviceCooldowns.get(serviceId);
    if (!entry || Date.now() >= entry.untilMs) {
      if (entry) this.serviceCooldowns.delete(serviceId);
      return { remainingMs: 0 };
    }
    return {
      remainingMs: entry.untilMs - Date.now(),
      reason: entry.reason,
      until: new Date(entry.untilMs).toISOString(),
    };
  }

  public getAllServiceCooldowns(): Record<string, { until: string; reason: string }> {
    const now = Date.now();
    const out: Record<string, { until: string; reason: string }> = {};
    for (const [sid, entry] of this.serviceCooldowns.entries()) {
      if (entry.untilMs > now) {
        out[String(sid)] = {
          until: new Date(entry.untilMs).toISOString(),
          reason: entry.reason,
        };
      } else {
        this.serviceCooldowns.delete(sid);
      }
    }
    return out;
  }

  /**
   * Execute HTTP request according to PR.Social Official Worker Public API v1:
   * - `api_token` passed in URL query string on every authenticated call
   * - HTTP 200 `{ error: "..." }` parsed cleanly into PrSocialApiError
   * - HTTP 429 handles `Retry-After` header
   */
  private async request<T>(
    cfg: AxiosRequestConfig,
    options: { requireAuth?: boolean; retries?: number } = {}
  ): Promise<T> {
    const requireAuth = options.requireAuth !== false;
    const maxRetries = options.retries ?? 2;

    if (requireAuth && !this.token) {
      throw new PrSocialApiError('api_token_invalid', 'API Token (prsa_...) belum dikonfigurasi.', 401);
    }

    const params: Record<string, unknown> = { ...(cfg.params || {}) };
    if (requireAuth && this.token) {
      params.api_token = this.token;
    }

    let lastErr: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await this.http.request<T>({
          ...cfg,
          params,
          // Always resolve responses up to 599 so we can inspect PR.Social JSON errors explicitly
          validateStatus: () => true,
        });

        const payload = (res.data ?? {}) as Record<string, unknown>;

        if (res.status === 429) {
          const retryHeader = Number(res.headers['retry-after']);
          const retrySec = Number(payload.retry_after) || (Number.isFinite(retryHeader) ? retryHeader : 10);
          this.setCooldown(retrySec);
          throw new PrSocialApiError(
            'flood',
            `Rate limited (HTTP 429). Retry after ${retrySec}s.`,
            429,
            retrySec,
            payload
          );
        }

        if (res.status >= 500) {
          const code = (typeof payload.error === 'string' ? payload.error : 'server_error') as PrSocialApiErrorCode;
          throw new PrSocialApiError(code, `PR.Social server error (HTTP ${res.status}): ${code}`, res.status, 5, payload);
        }

        if (res.status >= 400) {
          const code = (typeof payload.error === 'string'
            ? payload.error
            : res.status === 404
            ? 'not_found'
            : 'bad_json') as PrSocialApiErrorCode;
          throw new PrSocialApiError(code, `PR.Social client error (HTTP ${res.status}): ${code}`, res.status, undefined, payload);
        }

        // PR.Social API returns business errors inside HTTP 200 JSON as { error: "..." }
        if (payload && typeof payload === 'object' && typeof payload.error === 'string' && payload.error.length > 0) {
          const retrySec =
            typeof payload.retry_after === 'number'
              ? payload.retry_after
              : payload.error === 'empty'
              ? PR_SOCIAL_EMPTY_WAIT_SEC
              : undefined;

          if (payload.error === 'flood' && retrySec) {
            this.setCooldown(retrySec);
          }

          throw new PrSocialApiError(
            payload.error,
            `PR.Social API returned error "${payload.error}"${retrySec ? ` (retry_after: ${retrySec}s)` : ''}`,
            res.status,
            retrySec,
            payload
          );
        }

        return res.data;
      } catch (err) {
        lastErr = err;
        if (err instanceof PrSocialApiError) {
          const transient = ['service_unavailable', 'server_error', 'busy'].includes(err.code);
          if (!transient || attempt >= maxRetries) {
            throw err;
          }
        } else if (attempt >= maxRetries) {
          const message = err instanceof Error ? err.message : 'Network failure';
          throw new PrSocialApiError('service_unavailable', `Network error contacting PR.Social: ${message}`, 503, 5);
        }

        const backoffMs = Math.min(8000, 1000 * Math.pow(2, attempt)) + Math.floor(Math.random() * 500);
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }

    throw lastErr;
  }

  // ─────────────────────────────────────────────
  //  Health & Connection Check
  // ─────────────────────────────────────────────

  public async health(): Promise<PrSocialHealthResponse> {
    if (this.mockMode) {
      return MockPrSocialServer.health();
    }
    return this.request<PrSocialHealthResponse>({ method: 'GET', url: '/health' }, { requireAuth: false });
  }

  public async testConnection(): Promise<ApiTestResult> {
    const start = Date.now();
    try {
      if (this.mockMode) {
        const ping = await MockPrSocialServer.ping();
        return {
          success: true,
          message: `Connected to PR.Social Mock Engine (${ping.version})`,
          latencyMs: Date.now() - start,
          status: 200,
          details: ping,
        };
      }

      const healthRes = await this.health();
      let servicesCount: number | undefined;
      if (this.token) {
        const services = await this.getServices();
        servicesCount = services.length;
      }

      return {
        success: Boolean(healthRes.ok),
        message: this.token
          ? `Connected to PR.Social API (${healthRes.version || 'v1'}) — ${servicesCount ?? 0} live services`
          : `Health OK (${healthRes.version || 'v1'}). Masukkan API Key prsa_ untuk otentikasi penuh.`,
        latencyMs: Date.now() - start,
        status: 200,
        details: { ...healthRes, authenticated: Boolean(this.token), servicesCount },
      };
    } catch (err) {
      const apiErr = err instanceof PrSocialApiError ? err : null;
      return {
        success: false,
        message: apiErr ? `[${apiErr.code}] ${apiErr.message}` : err instanceof Error ? err.message : 'Connection failed',
        latencyMs: Date.now() - start,
        status: apiErr?.httpStatus ?? 500,
        details: apiErr?.raw,
      };
    }
  }

  // ─────────────────────────────────────────────
  //  Services
  // ─────────────────────────────────────────────

  public async getServices(): Promise<PrSocialServiceItem[]> {
    if (this.mockMode) {
      const res = await MockPrSocialServer.getOfficialServices();
      return res.services;
    }

    const res = await this.request<{ services?: PrSocialServiceItem[] }>({
      method: 'GET',
      url: '/services',
    });
    return Array.isArray(res.services) ? res.services : [];
  }

  /**
   * Backwards-compatible wrapper returning normalized PrSocialService objects
   */
  public async fetchServices(): Promise<PrSocialService[]> {
    const items = await this.getServices();
    return items.map((item) => ({
      id: `prs_${item.service_id}`,
      remoteServiceId: item.service_id,
      name: item.name,
      slug: `${item.platform}-${item.action}-${item.service_id}`,
      platform: item.platform,
      actionType: item.action,
      reward: item.reward,
      available: item.available,
      delaySeconds: item.delay,
      description: `${item.platform.toUpperCase()} ${item.action} — $${item.reward} (${item.available} open)`,
      requirements: {
        accountRequired: true,
        cooldownSeconds: item.delay,
        supportedPlatforms: [item.platform],
      },
      enabled: item.platform === 'instagram' && ['like', 'follow'].includes(item.action),
    }));
  }

  // ─────────────────────────────────────────────
  //  Accounts Fleet (up to 500 Instagram accounts)
  // ─────────────────────────────────────────────

  public async addAccounts(
    platform: string,
    usernames: Array<string | { username: string; country?: string }>
  ): Promise<PrSocialAccountsAddResponse> {
    if (this.mockMode) {
      return MockPrSocialServer.addAccounts(platform, usernames);
    }

    const aggregated: PrSocialAccountsAddResponse = {
      ok: true,
      platform,
      added: [],
      reactivated: [],
      already_yours: [],
      taken: [],
      invalid: [],
      limit_reached: [],
      check_queued: 0,
    };

    for (let i = 0; i < usernames.length; i += PR_SOCIAL_MAX_ADD_ACCOUNTS_BATCH) {
      const chunk = usernames.slice(i, i + PR_SOCIAL_MAX_ADD_ACCOUNTS_BATCH);
      const res = await this.request<PrSocialAccountsAddResponse>({
        method: 'POST',
        url: '/accounts/add',
        data: { platform, usernames: chunk },
      });
      aggregated.max_accounts = res.max_accounts ?? aggregated.max_accounts;
      aggregated.check_mode = res.check_mode ?? aggregated.check_mode;
      aggregated.check_queued = (aggregated.check_queued ?? 0) + (res.check_queued ?? 0);
      aggregated.total_active = res.total_active ?? aggregated.total_active;
      aggregated.confirm = res.confirm ?? aggregated.confirm;
      aggregated.on_site = res.on_site ?? aggregated.on_site;
      if (res.added) aggregated.added!.push(...toNameList(res.added));
      if (res.reactivated) aggregated.reactivated!.push(...toNameList(res.reactivated));
      if (res.already_yours) aggregated.already_yours!.push(...toNameList(res.already_yours));
      if (res.taken) aggregated.taken!.push(...toNameList(res.taken));
      if (res.invalid) aggregated.invalid!.push(...toNameList(res.invalid));
      if (res.limit_reached) aggregated.limit_reached!.push(...toNameList(res.limit_reached));
      aggregated.added_count = (aggregated.added_count ?? 0) + toCount(res.added);
      aggregated.reactivated_count = (aggregated.reactivated_count ?? 0) + toCount(res.reactivated);
      aggregated.already_yours_count = (aggregated.already_yours_count ?? 0) + toCount(res.already_yours);
    }

    return aggregated;
  }

  public async listAccounts(params?: {
    platform?: string;
    status?: string;
    page?: number;
    limit?: number;
  }): Promise<PrSocialAccountsListResponse> {
    if (this.mockMode) {
      return MockPrSocialServer.listAccounts(params?.platform);
    }

    return this.request<PrSocialAccountsListResponse>({
      method: 'GET',
      url: '/accounts',
      params: {
        ...(params?.platform ? { platform: params.platform } : {}),
        ...(params?.status ? { status: params.status } : {}),
        ...(params?.page ? { page: params.page } : {}),
        limit: params?.limit ?? 500,
      },
    });
  }

  public async unlinkAccounts(platform: string, usernames: string[]): Promise<PrSocialAccountsUnlinkResponse> {
    if (this.mockMode) {
      return MockPrSocialServer.unlinkAccounts(platform, usernames);
    }

    const aggregated: PrSocialAccountsUnlinkResponse = {
      ok: true,
      platform,
      unlinked: [],
      not_found: [],
      checking: [],
    };

    for (let i = 0; i < usernames.length; i += PR_SOCIAL_MAX_ADD_ACCOUNTS_BATCH) {
      const chunk = usernames.slice(i, i + PR_SOCIAL_MAX_ADD_ACCOUNTS_BATCH);
      const res = await this.request<PrSocialAccountsUnlinkResponse>({
        method: 'POST',
        url: '/accounts/unlink',
        data: { platform, usernames: chunk },
      });
      if (res.unlinked) aggregated.unlinked!.push(...toNameList(res.unlinked));
      if (res.not_found) aggregated.not_found!.push(...toNameList(res.not_found));
      if (res.checking) aggregated.checking!.push(...toNameList(res.checking));
      if (res.return_needed) aggregated.return_needed = true;
    }

    return aggregated;
  }

  public async getAccountConfirm(params?: {
    usernames?: string[];
    post?: boolean;
    fresh?: boolean;
  }): Promise<PrSocialAccountConfirmResponse> {
    if (this.mockMode) {
      return MockPrSocialServer.getAccountConfirm(params?.usernames);
    }

    return this.request<PrSocialAccountConfirmResponse>({
      method: 'GET',
      url: '/accounts/confirm',
      params: {
        ...(params?.usernames && params.usernames.length > 0 ? { usernames: params.usernames.join(',') } : {}),
        ...(params?.post ? { post: 1 } : {}),
        ...(params?.fresh ? { fresh: 1 } : {}),
      },
    });
  }

  public async getAccountLimits(params?: {
    usernames?: string[];
    page?: number;
  }): Promise<PrSocialAccountLimitsResponse> {
    if (this.mockMode) {
      return MockPrSocialServer.getAccountLimits(params?.usernames);
    }

    return this.request<PrSocialAccountLimitsResponse>({
      method: 'GET',
      url: '/accounts/limits',
      params: {
        ...(params?.usernames && params.usernames.length > 0 ? { usernames: params.usernames.join(',') } : {}),
        ...(params?.page ? { page: params.page } : {}),
      },
    });
  }

  // ─────────────────────────────────────────────
  //  Orders: Batch & Single Modes
  // ─────────────────────────────────────────────

  public async getOrders(serviceId: number, count = 50): Promise<PrSocialGetOrdersResponse> {
    const cooldown = this.getServiceCooldown(serviceId);
    if (cooldown.remainingMs > 0) {
      const sec = Math.ceil(cooldown.remainingMs / 1000);
      throw new PrSocialApiError(
        'flood',
        `Service #${serviceId} sedang cooldown lokal (${sec}s tersisa: ${cooldown.reason}).`,
        200,
        sec
      );
    }

    const safeCount = Math.min(PR_SOCIAL_BATCH_GET_ORDERS_MAX, Math.max(1, Math.round(count)));

    if (this.mockMode) {
      return MockPrSocialServer.getOrders(serviceId, safeCount);
    }

    try {
      const res = await this.request<PrSocialGetOrdersResponse>({
        method: 'POST',
        url: '/getOrders',
        data: { service_id: serviceId, count: safeCount },
      });

      if (res.issued === 0 && (!res.orders || res.orders.length === 0)) {
        // Guard against tight polling when no free account matches open work
        this.setServiceCooldown(serviceId, 15, 'issued_0');
      }

      return res;
    } catch (err) {
      if (err instanceof PrSocialApiError) {
        if (err.code === 'empty') {
          this.setServiceCooldown(serviceId, Math.max(PR_SOCIAL_EMPTY_WAIT_SEC, err.retryAfterSec ?? 60), 'empty');
        } else if (err.code === 'flood') {
          this.setServiceCooldown(serviceId, err.retryAfterSec ?? 60, 'flood');
        }
      }
      throw err;
    }
  }

  public async reportOrders(reports: PrSocialReportItemInput[]): Promise<PrSocialReportResponse> {
    if (reports.length === 0) {
      return { ok: true, settled: 0, results: [] };
    }

    if (this.mockMode) {
      return MockPrSocialServer.reportOrders(reports);
    }

    const aggregated: PrSocialReportResponse = { ok: true, settled: 0, results: [] };
    for (let i = 0; i < reports.length; i += PR_SOCIAL_BATCH_REPORT_MAX) {
      const chunk = reports.slice(i, i + PR_SOCIAL_BATCH_REPORT_MAX);
      const res = await this.request<PrSocialReportResponse>({
        method: 'POST',
        url: '/report',
        data: { reports: chunk },
      });
      aggregated.settled = (aggregated.settled ?? 0) + (res.settled ?? 0);
      if (res.results) aggregated.results!.push(...res.results);
    }
    return aggregated;
  }

  public async getOrderSingle(serviceId: number, accountIdentity: string): Promise<PrSocialSingleOrderResponse> {
    if (this.mockMode) {
      return MockPrSocialServer.getOrderSingle(serviceId, accountIdentity);
    }
    return this.request<PrSocialSingleOrderResponse>({
      method: 'GET',
      url: '/getOrder',
      params: { service_id: serviceId, account_identity: accountIdentity },
    });
  }

  public async checkOrderSingle(orderId: number, accountIdentity: string): Promise<PrSocialCheckResponse> {
    if (this.mockMode) {
      return MockPrSocialServer.checkOrderSingle(orderId, accountIdentity);
    }
    return this.request<PrSocialCheckResponse>({
      method: 'GET',
      url: '/check',
      params: { order_id: orderId, account_identity: accountIdentity },
    });
  }

  public async ignoreOrder(orderId: number, accountIdentity: string): Promise<PrSocialActionSimpleResponse> {
    if (this.mockMode) {
      return MockPrSocialServer.ignoreOrder(orderId);
    }
    return this.request<PrSocialActionSimpleResponse>({
      method: 'GET',
      url: '/ignore',
      params: { order_id: orderId, account_identity: accountIdentity },
    });
  }

  public async cancelOrder(orderId: number, accountIdentity: string): Promise<PrSocialActionSimpleResponse> {
    if (this.mockMode) {
      return MockPrSocialServer.cancelOrder(orderId);
    }
    return this.request<PrSocialActionSimpleResponse>({
      method: 'GET',
      url: '/cancel',
      params: { order_id: orderId, account_identity: accountIdentity },
    });
  }
}
