import { describe, it } from 'node:test';
import assert from 'node:assert';
import { AnalyticsService } from '../src/services/analyticsService';

describe('Analytics & Secret Redaction Engine', () => {
  it('should redact Bearer authorization tokens from log text', () => {
    const raw = 'Request sent with Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.xyz123';
    const sanitized = AnalyticsService.sanitizeString(raw);
    assert.strictEqual(sanitized, 'Request sent with Authorization: Bearer [REDACTED]');
  });

  it('should redact sk_ API keys from log text and parameters', () => {
    const raw = 'Configured API client with key sk_live_9876543210abcdef';
    const sanitized = AnalyticsService.sanitizeString(raw);
    assert.strictEqual(sanitized, 'Configured API client with key sk_[REDACTED]');
  });

  it('should sanitize sensitive object keys recursively', () => {
    const sensitiveObj = {
      user: 'operator_1',
      token: 'super_secret_token_123',
      credentials: {
        password: 'mypassword123',
        auth: 'basic_auth_val',
        publicNote: 'normal text',
      },
    };

    const sanitized = AnalyticsService.sanitizeObject(sensitiveObj);
    assert.strictEqual(sanitized.user, 'operator_1');
    assert.strictEqual(sanitized.token, '[REDACTED]');
    assert.strictEqual(sanitized.credentials.password, '[REDACTED]');
    assert.strictEqual(sanitized.credentials.auth, '[REDACTED]');
    assert.strictEqual(sanitized.credentials.publicNote, 'normal text');
  });

  it('should generate an analytics overview with 24 hourly time slots', async () => {
    const overview = await AnalyticsService.getOverview();
    assert.ok(typeof overview.successRate === 'number');
    assert.ok(overview.successRate >= 0 && overview.successRate <= 100);
    assert.ok(typeof overview.avgDurationMs === 'number');
    assert.ok(Array.isArray(overview.timeSeries));
    assert.strictEqual(overview.timeSeries.length, 24);
    assert.ok(overview.timeSeries[0].time);
  });

  it('should generate valid RFC-4180 CSV export', async () => {
    const csv = await AnalyticsService.generateLogsCsv({});
    assert.ok(typeof csv === 'string');
    assert.ok(csv.startsWith('"ID","Timestamp","Level","Source","Message","Metadata"'));
    assert.ok(!csv.includes('sk_live_'));
    assert.ok(!csv.includes('mypassword123'));
  });
});
