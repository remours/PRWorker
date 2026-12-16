import { describe, it } from 'node:test';
import assert from 'node:assert';
import { PrSocialClient } from '../src/services/prSocialClient';
import { MockPrSocialServer } from '../src/services/mockPrSocial';
import { SaveApiConfigSchema, CreateAccountSchema } from '@pr-worker/shared';

describe('PR.Social API Client & Mock Layer', () => {
  it('should successfully ping mock server and return valid structure', async () => {
    const ping = await MockPrSocialServer.ping();
    assert.strictEqual(ping.status, 'ok');
    assert.strictEqual(ping.authenticated, true);
    assert.ok(ping.user.id);
  });

  it('should return simulated official Instagram Likes & Follows services in mock mode', async () => {
    const client = new PrSocialClient({
      baseUrl: 'https://api.pr.social/api/v1',
      mockMode: true,
    });

    const services = await client.fetchServices();
    assert.ok(Array.isArray(services));
    assert.ok(services.length >= 2);
    assert.ok(services.some((s) => s.platform === 'instagram' && s.actionType === 'like'));
    assert.ok(services.some((s) => s.platform === 'instagram' && s.actionType === 'follow'));
  });

  it('should test connection successfully in mock mode with latency measurement', async () => {
    const client = new PrSocialClient({
      baseUrl: 'https://api.pr.social/api/v1',
      mockMode: true,
    });

    const result = await client.testConnection();
    assert.strictEqual(result.success, true);
    assert.ok(typeof result.latencyMs === 'number' && result.latencyMs >= 0);
    assert.ok(result.message.includes('Mock Engine'));
  });

  it('should enforce global & per-service cooldown when cooldown is set', () => {
    const client = new PrSocialClient({
      baseUrl: 'https://api.pr.social/api/v1',
      mockMode: false,
    });

    assert.strictEqual(client.isCoolingDown(), false);
    client.setCooldown(10);
    assert.strictEqual(client.isCoolingDown(), true);
    assert.ok(client.getCooldownRemainingMs() > 0);

    client.setServiceCooldown(101, 60, 'empty');
    const svcCd = client.getServiceCooldown(101);
    assert.ok(svcCd.remainingMs > 0);
    assert.strictEqual(svcCd.reason, 'empty');
  });

  it('should validate SaveApiConfigSchema correctly', () => {
    const valid = SaveApiConfigSchema.safeParse({
      baseUrl: 'https://api.pr.social/api/v1',
      token: 'prsa_test_1234567890abcdef',
      mockMode: false,
    });
    assert.strictEqual(valid.success, true);

    const invalid = SaveApiConfigSchema.safeParse({
      baseUrl: 'not-a-valid-url',
    });
    assert.strictEqual(invalid.success, false);
  });

  it('should validate CreateAccountSchema with default instagram platform and reject blank inputs', () => {
    const valid = CreateAccountSchema.safeParse({
      username: 'ig_worker_account',
      platform: 'instagram',
    });
    assert.strictEqual(valid.success, true);

    const empty = CreateAccountSchema.safeParse({
      username: '',
      platform: 'instagram',
    });
    assert.strictEqual(empty.success, false);
  });
});
