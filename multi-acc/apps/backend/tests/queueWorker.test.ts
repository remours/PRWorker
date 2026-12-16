import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import prisma from '../src/db';
import { QueueService } from '../src/services/queueService';
import { TaskStatus } from '@pr-worker/shared';

describe('Persistent Queue & Worker Mechanics', () => {
  let taskId1: string;
  let taskId2: string;

  before(async () => {
    // Clean up test tasks
    await prisma.taskExecution.deleteMany({});
    await prisma.task.deleteMany({});
  });

  after(async () => {
    await prisma.taskExecution.deleteMany({});
    await prisma.task.deleteMany({});
  });

  it('should lease tasks ordered by priority descending', async () => {
    // Create low-priority task
    const low = await prisma.task.create({
      data: {
        priority: 10,
        payload: JSON.stringify({ targetUrl: 'https://example.com/low' }),
        status: TaskStatus.PENDING,
      },
    });
    taskId1 = low.id;

    // Create high-priority task
    const high = await prisma.task.create({
      data: {
        priority: 90,
        payload: JSON.stringify({ targetUrl: 'https://example.com/high' }),
        status: TaskStatus.PENDING,
      },
    });
    taskId2 = high.id;

    // Leased batch of 1 must be the high priority one
    const leased = await QueueService.leaseTasks(1);
    assert.strictEqual(leased.length, 1);
    assert.strictEqual(leased[0].id, high.id);
    assert.strictEqual(leased[0].status, TaskStatus.PROCESSING);
  });

  it('should prevent duplicate leasing of already processing tasks', async () => {
    // Next lease of 1 should pick the remaining low-priority task
    const leased = await QueueService.leaseTasks(1);
    assert.strictEqual(leased.length, 1);
    assert.strictEqual(leased[0].id, taskId1);

    // Queue now has 0 pending tasks
    const emptyLease = await QueueService.leaseTasks(1);
    assert.strictEqual(emptyLease.length, 0);
  });

  it('should complete task only when verified evidence is supplied', async () => {
    // Unverified completion must throw
    await assert.rejects(
      async () => {
        await QueueService.completeTask(taskId2, { verified: false } as any, 'Failed verification test');
      },
      /verified evidence is required/
    );

    // Verified completion succeeds
    const completed = await QueueService.completeTask(
      taskId2,
      {
        verified: true,
        action: 'website-availability-monitor',
        targetUrl: 'https://example.com/high',
        timestamp: new Date().toISOString(),
        evidence: { httpStatus: 200, sslValid: true },
      },
      'Test log: verified successfully'
    );

    assert.strictEqual(completed.status, TaskStatus.COMPLETED);

    // Verify TaskExecution log record was generated
    const execution = await prisma.taskExecution.findFirst({
      where: { taskId: taskId2 },
    });
    assert.ok(execution);
    assert.strictEqual(execution.status, TaskStatus.COMPLETED);
  });

  it('should apply exponential retry policy on transient failure', async () => {
    await QueueService.failTask(taskId1, 'Network timeout', true, 'Transient network error');

    const retriedTask = await prisma.task.findUnique({ where: { id: taskId1 } });
    assert.ok(retriedTask);
    assert.strictEqual(retriedTask.status, TaskStatus.PENDING);
    assert.strictEqual(retriedTask.retryCount, 1);
    assert.ok(retriedTask.scheduledAt !== null);
  });

  it('should recover interrupted tasks back to PENDING after a simulated crash', async () => {
    // Simulate an interrupted task stuck in PROCESSING
    const stuckTask = await prisma.task.create({
      data: {
        priority: 5,
        payload: JSON.stringify({ targetUrl: 'https://example.com/interrupted' }),
        status: TaskStatus.PROCESSING,
        startedAt: new Date(),
        retryCount: 0,
        maxRetries: 3,
      },
    });

    const recoveredCount = await QueueService.recoverInterruptedTasks();
    assert.ok(recoveredCount >= 1);

    const recovered = await prisma.task.findUnique({ where: { id: stuckTask.id } });
    assert.strictEqual(recovered?.status, TaskStatus.PENDING);
    assert.strictEqual(recovered?.retryCount, 1);
  });

  it('should support task cancellation', async () => {
    const cancelled = await QueueService.cancelTask(taskId1);
    assert.strictEqual(cancelled.status, TaskStatus.CANCELLED);
  });
});
