import { z } from 'zod';
import { AccountStatus, TaskStatus, WorkerState, LogLevel } from './types';

// ── Account ──────────────────────────────────
export const CreateAccountSchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(100),
  platform: z.string().trim().min(1, 'Platform is required').max(50).default('instagram'),
  country: z.string().trim().max(10).optional(),
  syncToPrSocial: z.boolean().default(true),
  metadata: z.record(z.unknown()).optional(),
});

export const BulkLinkAccountsSchema = z.object({
  platform: z.string().trim().min(1).max(50).default('instagram'),
  usernames: z
    .union([z.array(z.string().trim().min(1)), z.string().trim().min(1)])
    .transform((val) => {
      const list = Array.isArray(val) ? val : val.split(/[\r\n,;]+/);
      return Array.from(
        new Set(
          list
            .map((item) => item.trim())
            .filter(Boolean)
        )
      );
    })
    .refine((arr) => arr.length >= 1 && arr.length <= 1000, {
      message: 'Provide between 1 and 1000 usernames',
    }),
  syncToPrSocial: z.boolean().default(true),
  country: z
    .string()
    .trim()
    .max(2)
    .optional()
    .transform((v) => (v && v.length === 2 ? v.toUpperCase() : undefined)),
});

export const UnlinkAccountsSchema = z.object({
  platform: z.string().trim().min(1).max(50).default('instagram'),
  usernames: z.array(z.string().trim().min(1)).min(1).max(1000),
});

export const ImportAccountCookiesSchema = z.object({
  cookies: z.union([z.string().min(1), z.array(z.record(z.unknown())).min(1)]),
});

export const UpdateAccountSchema = z.object({
  username: z.string().trim().min(1).max(100).optional(),
  platform: z.string().trim().min(1).max(50).optional(),
  status: z.nativeEnum(AccountStatus).optional(),
  verified: z.boolean().optional(),
  cooldownUntil: z.string().datetime().nullable().optional(),
  cooldownReason: z.string().nullable().optional(),
  sessionStatus: z.string().optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const AccountQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
  search: z.string().trim().optional(),
  platform: z.string().trim().optional(),
  status: z.nativeEnum(AccountStatus).optional(),
});

// ── Task / Order ─────────────────────────────
export const CreateTaskSchema = z.object({
  serviceId: z.string().optional(),
  accountId: z.string().optional(),
  priority: z.number().int().min(0).max(100).default(0),
  payload: z.record(z.unknown()),
  maxRetries: z.number().int().min(0).max(10).default(2),
  scheduledAt: z.string().datetime().optional(),
});

export const PullOrdersSchema = z.object({
  serviceId: z.string().optional(),
  remoteServiceId: z.coerce.number().int().positive().optional(),
  count: z.coerce.number().int().min(1).max(200).default(50),
  mode: z.enum(['batch', 'single']).default('batch'),
  accountIdentity: z.string().trim().optional(),
});

export const ReportOrdersSchema = z.object({
  taskIds: z.array(z.string().min(1)).min(1).max(500).optional(),
});

export const TaskQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  status: z.nativeEnum(TaskStatus).optional(),
  action: z.string().trim().optional(),
  reportStatus: z.string().trim().optional(),
  serviceId: z.string().optional(),
  accountId: z.string().optional(),
  search: z.string().optional(),
});

// ── Pagination & Logs ────────────────────────
export const PaginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const LogQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  level: z.string().optional(),
  source: z.string().optional(),
  search: z.string().optional(),
});

// ── API Config ────────────────────────────────
export const SaveApiConfigSchema = z.object({
  name: z.string().min(1).max(100).default('default'),
  baseUrl: z.string().url('Must be a valid URL'),
  token: z.string().trim().optional(),
  enabled: z.boolean().default(true),
  mockMode: z.boolean().default(false),
});

export const TestApiConfigSchema = z.object({
  baseUrl: z.string().url('Must be a valid URL').optional(),
  token: z.string().trim().optional(),
  mockMode: z.boolean().optional(),
});

// ── Service ───────────────────────────────────
export const ToggleServiceSchema = z.object({
  enabled: z.boolean(),
});

// ── Worker & Safety Settings ──────────────────
export const WorkerConcurrencySchema = z.object({
  concurrency: z.number().int().min(1).max(20),
});

export const WorkerOperationalSettingsSchema = z.object({
  locale: z.enum(['id', 'en']).optional(),
  executionMode: z.enum(['hybrid', 'playwright', 'extension']).optional(),
  browserChannel: z.enum(['chrome', 'msedge', 'chromium']).optional(),
  headless: z.boolean().optional(),
  followEnabled: z.boolean().optional(),
  likeEnabled: z.boolean().optional(),
  followMaxPerHour: z.coerce.number().int().min(0).max(100).optional(),
  followMaxPerDay: z.coerce.number().int().min(0).max(1000).optional(),
  likeMaxPerHour: z.coerce.number().int().min(0).max(150).optional(),
  likeMaxPerDay: z.coerce.number().int().min(0).max(1000).optional(),
  igCooldownMinutes: z.coerce.number().int().min(1).max(360).optional(),
  followDelayMinSec: z.coerce.number().int().min(2).max(300).optional(),
  followDelayMaxSec: z.coerce.number().int().min(2).max(600).optional(),
  likeDelayMinSec: z.coerce.number().int().min(1).max(120).optional(),
  likeDelayMaxSec: z.coerce.number().int().min(1).max(300).optional(),
  batchPullCount: z.coerce.number().int().min(1).max(200).optional(),
  ttlSafetyMarginSec: z.coerce.number().int().min(15).max(300).optional(),
  useSingleModeFallback: z.boolean().optional(),
  extensionUsername: z.string().trim().optional(),
});

// ── Enums as Zod ─────────────────────────────
export const AccountStatusSchema = z.nativeEnum(AccountStatus);
export const TaskStatusSchema = z.nativeEnum(TaskStatus);
export const WorkerStateSchema = z.nativeEnum(WorkerState);
export const LogLevelSchema = z.nativeEnum(LogLevel);
