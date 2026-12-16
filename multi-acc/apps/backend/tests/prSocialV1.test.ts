import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import http from 'http';
import { URL } from 'url';
import prisma from '../src/db';
import { PrSocialApiError, PrSocialClient } from '../src/services/prSocialClient';
import { ApiConfigService } from '../src/services/apiConfigService';
import { AnalyticsService } from '../src/services/analyticsService';
import { PrSocialOrchestrator } from '../src/services/prSocialOrchestrator';
import { TaskStatus } from '@pr-worker/shared';

describe('PR.Social Official Worker API v1 & Orchestration', () => {
  let server: http.Server;
  let baseUrl: string;
  let capturedQueryToken = '';
  let healthHadToken = false;
  let nextMode: 'ok' | 'empty_200' | 'flood_200' | 'account_not_confirmed' = 'ok';

  before(async () => {
    server = http.createServer((req, res) => {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      const tokenParam = urlObj.searchParams.get('api_token') || '';

      res.setHeader('Content-Type', 'application/json');

      if (urlObj.pathname === '/health') {
        healthHadToken = urlObj.searchParams.has('api_token');
        res.end(JSON.stringify({ ok: true, service: 'prsocial-test', version: 'v1', redis: 'ok' }));
        return;
      }

      capturedQueryToken = tokenParam;

      if (urlObj.pathname === '/services') {
        res.end(
          JSON.stringify({
            services: [
              {
                service_id: 201,
                name: 'IG Likes',
                platform: 'instagram',
                action: 'like',
                reward: 0.0005,
                available: 90,
                delay: 4,
              },
              {
                service_id: 202,
                name: 'IG Follows',
                platform: 'instagram',
                action: 'follow',
                reward: 0.0014,
                available: 40,
                delay: 12,
              },
            ],
          })
        );
        return;
      }

      if (urlObj.pathname === '/accounts/confirm') {
        res.end(JSON.stringify({ error: 'confirm_unavailable' }));
        return;
      }

      if (urlObj.pathname === '/getOrders') {
        if (nextMode === 'empty_200') {
          res.end(JSON.stringify({ error: 'empty', retry_after: 60 }));
          return;
        }
        if (nextMode === 'flood_200') {
          res.end(JSON.stringify({ error: 'flood', retry_after: 25 }));
          return;
        }
        if (nextMode === 'account_not_confirmed') {
          res.end(JSON.stringify({ error: 'account_not_confirmed', not_confirmed: ['test_ig_acc'] }));
          return;
        }
        res.end(
          JSON.stringify({
            ok: true,
            issued: 1,
            ttl: 600,
            service_id: 201,
            platform: 'instagram',
            action: 'like',
            orders: [
              {
                order_id: 777001,
                url: 'https://www.instagram.com/p/TestPost1/',
                account: 'test_ig_acc',
                reward: 0.0005,
              },
            ],
          })
        );
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'not_found' }));
    });

    await new Promise<void>((resolve) => {
      server.listen(0, () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await prisma.accountActionLog.deleteMany({ where: { username: 'test_ig_orchestrator' } });
    await prisma.taskExecution.deleteMany({});
    await prisma.task.deleteMany({ where: { assignedAccount: 'test_ig_orchestrator' } });
    await prisma.account.deleteMany({ where: { username: 'test_ig_orchestrator' } });
  });

  it('should send api_token in query for /services and NOT send it on /health', async () => {
    const client = new PrSocialClient({
      baseUrl,
      token: 'prsa_query_secret_123',
      mockMode: false,
    });

    const health = await client.health();
    assert.strictEqual(health.ok, true);
    assert.strictEqual(healthHadToken, false);

    const services = await client.getServices();
    assert.strictEqual(capturedQueryToken, 'prsa_query_secret_123');
    assert.strictEqual(services.length, 2);
    assert.strictEqual(services[0].service_id, 201);
  });

  it('should parse HTTP 200 { error } responses and apply service cooldown on empty/flood', async () => {
    const client = new PrSocialClient({
      baseUrl,
      token: 'prsa_query_secret_123',
      mockMode: false,
    });

    nextMode = 'empty_200';
    await assert.rejects(
      async () => client.getOrders(201, 10),
      (err: unknown) => {
        assert.ok(err instanceof PrSocialApiError);
        assert.strictEqual(err.code, 'empty');
        assert.strictEqual(err.retryAfterSec, 60);
        return true;
      }
    );

    // Local service cooldown should now prevent immediate re-poll
    const cd = client.getServiceCooldown(201);
    assert.ok(cd.remainingMs > 50_000);

    nextMode = 'flood_200';
    await assert.rejects(
      async () => client.getOrders(202, 10),
      (err: unknown) => {
        assert.ok(err instanceof PrSocialApiError);
        assert.strictEqual(err.code, 'flood');
        assert.strictEqual(err.retryAfterSec, 25);
        return true;
      }
    );
    assert.strictEqual(client.isCoolingDown(), true);
  });

  it('should redact prsa_ keys and api_token query params from logs', () => {
    const raw = 'GET https://api.pr.social/api/v1/services?api_token=prsa_live_abc123xyz failed';
    const sanitized = AnalyticsService.sanitizeString(raw);
    assert.ok(!sanitized.includes('prsa_live_abc123xyz'));
    assert.ok(sanitized.includes('[REDACTED]'));
  });

  it('should put IG account in cooldown when execution reports rate_limited without reporting completion', async () => {
    const acc = await prisma.account.upsert({
      where: { username: 'test_ig_orchestrator' },
      create: {
        username: 'test_ig_orchestrator',
        platform: 'instagram',
        status: 'ACTIVE',
        remoteStatus: 'active',
        sessionStatus: 'logged_in',
      },
      update: { cooldownUntil: null, cooldownReason: null },
    });

    const task = await prisma.task.create({
      data: {
        accountId: acc.id,
        assignedAccount: acc.username,
        platform: 'instagram',
        action: 'follow',
        targetUrl: 'https://www.instagram.com/some_target/',
        status: TaskStatus.PROCESSING,
        payload: JSON.stringify({ targetUrl: 'https://www.instagram.com/some_target/' }),
      },
    });

    const res = await PrSocialOrchestrator.handleTaskExecutionResult(
      task.id,
      {
        verified: false,
        action: 'follow',
        targetUrl: 'https://www.instagram.com/some_target/',
        timestamp: new Date().toISOString(),
        outcome: 'rate_limited',
        evidence: { dialog: 'Try Again Later' },
      },
      'IG rate limit dialog encountered'
    );

    assert.strictEqual(res.status, 'cooldown');
    assert.strictEqual(res.reportStatus, 'ignored');

    const refreshedAcc = await prisma.account.findUnique({ where: { id: acc.id } });
    assert.ok(refreshedAcc?.cooldownUntil && refreshedAcc.cooldownUntil.getTime() > Date.now() + 60_000);
  });

  it('should handle confirm_unavailable gracefully with 15m cooldown and no crash', async () => {
    const acc = await prisma.account.findUnique({ where: { username: 'test_ig_orchestrator' } });
    assert.ok(acc);

    const mockClient = new PrSocialClient({
      baseUrl,
      token: 'prsa_query_secret_123',
      mockMode: false,
    });
    const origGetClient = ApiConfigService.getClient;
    ApiConfigService.getClient = async () => mockClient;

    try {
      const first = await PrSocialOrchestrator.enqueueConfirmPostIfReady(acc.id, true, true);
      assert.strictEqual(first.queued, 0);
      assert.strictEqual(first.confirmUnavailable, true);
      assert.ok((first.cooldownRemainingSec ?? 0) >= 60);

      // Subsequent call while on cooldown returns immediately without hitting API
      const second = await PrSocialOrchestrator.enqueueConfirmPostIfReady(acc.id, true, false);
      assert.strictEqual(second.queued, 0);
      assert.strictEqual(second.confirmUnavailable, true);
    } finally {
      ApiConfigService.getClient = origGetClient;
    }
  });
});
