import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import http from 'http';
import express from 'express';
import prisma from '../src/db';
import browserRouter from '../src/routes/browser';
import { config } from '../src/config';
import { TaskStatus } from '@pr-worker/shared';

describe('Chrome Extension & Browser Session Endpoints', () => {
  let server: http.Server;
  let baseUrl: string;
  let testTaskId: string;
  const token = config.localAuthToken;

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/v1/browser', browserRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address() as any;
        baseUrl = `http://localhost:${addr.port}/api/v1/browser`;
        resolve();
      });
    });

    // Create a pending browser test task
    const task = await prisma.task.create({
      data: {
        priority: 50,
        payload: JSON.stringify({ targetUrl: 'https://example.com' }),
        status: TaskStatus.PENDING,
      },
    });
    testTaskId = task.id;
  });

  after(async () => {
    if (server) {
      await new Promise((res) => server.close(res));
    }
    // Clean up
    await prisma.taskExecution.deleteMany({ where: { taskId: testTaskId } });
    await prisma.task.deleteMany({ where: { id: testTaskId } });
    await prisma.browserSession.deleteMany({});
  });

  it('should reject requests without valid x-local-token', async () => {
    const res = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extensionId: 'test-ext' }),
    });
    assert.strictEqual(res.status, 401);
  });

  it('should register browser extension with valid local auth token', async () => {
    const res = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-local-token': token,
      },
      body: JSON.stringify({
        extensionId: 'test-ext-mv3',
        version: '1.0.0',
        userAgent: 'MockChrome/124.0',
      }),
    });

    assert.strictEqual(res.status, 200);
    const json = (await res.json()) as any;
    assert.strictEqual(json.success, true);
    assert.strictEqual(json.data.status, 'connected');

    // Verify session in DB
    const session = await prisma.browserSession.findFirst({
      where: { extensionId: 'test-ext-mv3' },
    });
    assert.ok(session);
    assert.strictEqual(session.status, 'connected');
  });

  it('should process heartbeat from extension', async () => {
    const res = await fetch(`${baseUrl}/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-local-token': token,
      },
      body: JSON.stringify({
        extensionId: 'test-ext-mv3',
        currentTabUrl: 'https://example.com',
        tabId: 101,
      }),
    });

    assert.strictEqual(res.status, 200);
    const json = (await res.json()) as any;
    assert.strictEqual(json.status, 'connected');
  });

  it('should lease browser task', async () => {
    const res = await fetch(`${baseUrl}/task`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'x-local-token': token,
      },
    });

    assert.strictEqual(res.status, 200);
    const json = (await res.json()) as any;
    assert.strictEqual(json.success, true);
    assert.ok(json.data);
    assert.strictEqual(json.data.id, testTaskId);
    assert.strictEqual(json.data.status, TaskStatus.PROCESSING);
  });

  it('should receive verified report and complete task', async () => {
    const res = await fetch(`${baseUrl}/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-local-token': token,
      },
      body: JSON.stringify({
        taskId: testTaskId,
        result: {
          verified: true,
          action: 'browser-navigation-inspection',
          targetUrl: 'https://example.com',
          httpStatus: 200,
          pageTitle: 'Example Domain',
          loadDurationMs: 420,
          domElementsCount: 15,
          sslValid: true,
        },
        executionLog: 'Content script verified DOM elements and SSL validity.',
      }),
    });

    assert.strictEqual(res.status, 200);
    const json = (await res.json()) as any;
    assert.strictEqual(json.success, true);

    const completed = await prisma.task.findUnique({ where: { id: testTaskId } });
    assert.strictEqual(completed?.status, TaskStatus.COMPLETED);
    assert.ok(completed?.result);
    assert.ok(completed.result.includes('Example Domain'));
  });

  it('should handle extension disconnection cleanly', async () => {
    const res = await fetch(`${baseUrl}/disconnect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-local-token': token,
      },
    });

    assert.strictEqual(res.status, 200);
    const session = await prisma.browserSession.findFirst();
    assert.strictEqual(session?.status, 'disconnected');
  });
});
