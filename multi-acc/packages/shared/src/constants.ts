export const APP_NAME = 'Auto Task Multi-Acc';
export const APP_VERSION = '2.0.0';

export const DEFAULT_BACKEND_PORT = 3000;
export const DEFAULT_FRONTEND_PORT = 5173;

export const PR_SOCIAL_API_BASE_URL = 'https://api.pr.social/api/v1';
export const PR_SOCIAL_MAX_INSTAGRAM_ACCOUNTS = 500;
export const PR_SOCIAL_MAX_ADD_ACCOUNTS_BATCH = 1000;
export const PR_SOCIAL_BATCH_GET_ORDERS_MAX = 200;
export const PR_SOCIAL_BATCH_REPORT_MAX = 500;
export const PR_SOCIAL_ORDER_TTL_SEC = 600;
export const PR_SOCIAL_EMPTY_WAIT_SEC = 60;

export const SAFETY_DEFAULTS = {
  FOLLOW_MAX_PER_HOUR: 12,
  FOLLOW_ABS_MAX_PER_HOUR: 100,
  FOLLOW_MAX_PER_DAY: 100,
  FOLLOW_ABS_MAX_PER_DAY: 1000,
  LIKE_MAX_PER_HOUR: 15,
  LIKE_ABS_MAX_PER_HOUR: 150,
  LIKE_MAX_PER_DAY: 120,
  LIKE_ABS_MAX_PER_DAY: 1000,
  IG_COOLDOWN_MINUTES: 65,
  FOLLOW_DELAY_MIN_SEC: 10,
  FOLLOW_DELAY_MAX_SEC: 18,
  LIKE_DELAY_MIN_SEC: 2,
  LIKE_DELAY_MAX_SEC: 5,
  BATCH_PULL_COUNT: 50,
  TTL_SAFETY_MARGIN_SEC: 90,
} as const;

export const SOCKET_EVENTS = {
  WORKER_STATUS: 'worker:status',
  ACTIVITY_NEW: 'activity:new',
  STATS_UPDATE: 'stats:update',
  BROWSER_STATUS: 'browser:status',
  ORDERS_UPDATE: 'orders:update',
  ACCOUNTS_UPDATE: 'accounts:update',
  SETTINGS_UPDATE: 'settings:update',
  WORKER_START: 'worker:start',
  WORKER_STOP: 'worker:stop',
  WORKER_PAUSE: 'worker:pause',
  WORKER_RESUME: 'worker:resume',
} as const;

export const TASK_DEFAULTS = {
  MAX_RETRIES: 2,
  TIMEOUT_MS: 60_000,
  RETRY_DELAY_MS: 5_000,
  PRIORITY: 10,
} as const;

export const LOG_SOURCES = {
  WORKER: 'worker',
  API: 'api',
  BROWSER: 'browser',
  EXTENSION: 'extension',
  SYSTEM: 'system',
  SCHEDULER: 'scheduler',
} as const;
