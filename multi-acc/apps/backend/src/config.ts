import dotenv from 'dotenv';
dotenv.config();

export const config = {
  port: parseInt(process.env.PORT ?? '3000', 10),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  databaseUrl: process.env.DATABASE_URL ?? 'file:./dev.db',
  localAuthToken: process.env.LOCAL_AUTH_TOKEN ?? 'change-me-before-first-run',
  mockMode: process.env.MOCK_MODE === 'true',
  cors: {
    origin: ['http://localhost:5173', 'http://127.0.0.1:5173'] as string[],
  },
  worker: {
    concurrency: parseInt(process.env.WORKER_CONCURRENCY ?? '2', 10),
    taskTimeoutMs: parseInt(process.env.WORKER_TASK_TIMEOUT_MS ?? '60000', 10),
    retryDelayMs: parseInt(process.env.WORKER_RETRY_DELAY_MS ?? '5000', 10),
  },
  prSocial: {
    baseUrl: process.env.PR_SOCIAL_API_URL ?? 'https://api.pr.social/api/v1',
    token: process.env.PR_SOCIAL_API_TOKEN,
  },
} as const;

export type Config = typeof config;
