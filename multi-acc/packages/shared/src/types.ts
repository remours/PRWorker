// ─────────────────────────────────────────────
//  Domain enums
// ─────────────────────────────────────────────

export enum AccountStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  SUSPENDED = 'SUSPENDED',
  BANNED = 'BANNED',
}

export enum TaskStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
}

export enum WorkerState {
  IDLE = 'IDLE',
  RUNNING = 'RUNNING',
  PAUSED = 'PAUSED',
  STOPPING = 'STOPPING',
  STOPPED = 'STOPPED',
  ERROR = 'ERROR',
}

export enum LogLevel {
  DEBUG = 'DEBUG',
  INFO = 'INFO',
  WARN = 'WARN',
  ERROR = 'ERROR',
}

export type ExecutionMode = 'hybrid' | 'playwright' | 'extension';
export type BrowserChannel = 'chrome' | 'msedge' | 'chromium';
export type DashboardLocale = 'id' | 'en';
export type AccountSessionStatus =
  | 'not_logged_in'
  | 'logged_in'
  | 'checkpoint'
  | 'expired'
  | 'login_in_progress';

// ─────────────────────────────────────────────
//  Official PR.Social Worker Public API v1 Types
// ─────────────────────────────────────────────

export type PrSocialApiErrorCode =
  | 'empty'
  | 'flood'
  | 'account_not_confirmed'
  | 'account_limit'
  | 'account_paused'
  | 'account_check_pending'
  | 'account_check_failed'
  | 'account_not_linked'
  | 'account_identity_invalid'
  | 'order_not_taken'
  | 'completion_not_registered'
  | 'service_id_invalid'
  | 'service_not_for_software'
  | 'platform_not_allowed'
  | 'platform_invalid'
  | 'usernames_required'
  | 'reports_required'
  | 'too_many_accounts'
  | 'too_many_reports'
  | 'invalid_item'
  | 'api_token_invalid'
  | 'api_key_not_active'
  | 'api_key_blocked'
  | 'service_unavailable'
  | 'server_error'
  | 'busy'
  | 'bad_json'
  | 'not_found'
  | string;

export interface PrSocialHealthResponse {
  ok: boolean;
  service?: string;
  version?: string;
  redis?: string;
  status?: string;
}

export interface PrSocialServiceItem {
  service_id: number;
  name: string;
  platform: string;
  action: string;
  reward: number;
  available: number;
  delay: number;
}

export interface PrSocialAccountItem {
  id?: number;
  platform: string;
  username: string;
  status: 'active' | 'unlinked' | 'banned' | string;
  check_status: 'none' | 'pending' | 'passed' | 'failed' | 'skipped' | string;
  check_reason?: string | null;
  checked_at?: string | null;
  followers?: number | null;
  posts?: number | null;
  tasks_completed?: number;
  last_task_at?: string | null;
  linked_at?: string | null;
}

export interface PrSocialAccountsAddResponse {
  ok?: boolean;
  error?: PrSocialApiErrorCode;
  platform?: string;
  max_accounts?: number;
  check_mode?: string;
  check_queued?: number;
  added?: string[];
  reactivated?: string[];
  already_yours?: string[];
  added_count?: number;
  reactivated_count?: number;
  already_yours_count?: number;
  taken?: string[];
  invalid?: string[];
  limit_reached?: string[];
  total_active?: number;
  confirm?: boolean;
  on_site?: string;
}

export interface PrSocialAccountsListResponse {
  ok?: boolean;
  error?: PrSocialApiErrorCode;
  total?: number;
  page?: number;
  limit?: number;
  accounts?: PrSocialAccountItem[];
}

export interface PrSocialAccountsUnlinkResponse {
  ok?: boolean;
  error?: PrSocialApiErrorCode;
  platform?: string;
  unlinked?: string[];
  not_found?: string[];
  checking?: string[];
  return_needed?: boolean;
}

export interface PrSocialAccountConfirmItem {
  username: string;
  state: 'none' | 'waiting' | 'checking' | 'failed' | 'confirmed' | string;
  how?: 'like_task' | 'post' | string;
  retry_after?: number;
  post_url?: string;
  until?: string;
  confirmed_at?: string;
}

export interface PrSocialAccountConfirmResponse {
  required?: boolean;
  error?: PrSocialApiErrorCode;
  accounts?: PrSocialAccountConfirmItem[];
  not_linked?: string[];
}

export interface PrSocialLimitBucket {
  used: number;
  cap: number;
}

export interface PrSocialAccountLimitAction {
  hour: PrSocialLimitBucket;
  day: PrSocialLimitBucket;
  wait: number;
  limit?: string | null;
}

export interface PrSocialAccountLimitsItem {
  username: string;
  like: PrSocialAccountLimitAction;
  follow: PrSocialAccountLimitAction;
  warmup?: unknown;
  rest_until?: string | null;
}

export interface PrSocialAccountLimitsResponse {
  limited?: boolean;
  error?: PrSocialApiErrorCode;
  accounts?: PrSocialAccountLimitsItem[];
  not_linked?: string[];
}

export interface PrSocialOrderItem {
  order_id: number;
  url: string;
  account: string;
  reward: number;
}

export interface PrSocialSkippedAccountItem {
  account: string;
  error: PrSocialApiErrorCode;
  limit?: string;
  retry_after?: number;
}

export interface PrSocialGetOrdersResponse {
  ok?: boolean;
  error?: PrSocialApiErrorCode;
  retry_after?: number;
  issued?: number;
  ttl?: number;
  service_id?: number;
  platform?: string;
  action?: string;
  orders?: PrSocialOrderItem[];
  skipped?: PrSocialSkippedAccountItem[];
  confirm?: boolean;
  not_confirmed?: string[];
  checking?: string[];
  limit?: string;
}

export interface PrSocialReportItemInput {
  order_id: number;
  account: string;
}

export interface PrSocialReportResultItem {
  order_id: number;
  account: string;
  ok?: boolean;
  reward?: number;
  status?: 'on_check' | string;
  error?: PrSocialApiErrorCode;
}

export interface PrSocialReportResponse {
  ok?: boolean;
  error?: PrSocialApiErrorCode;
  settled?: number;
  results?: PrSocialReportResultItem[];
}

export interface PrSocialSingleOrderResponse {
  response?: {
    id: number;
    url: string;
    service_id: number;
    platform: string;
    action: string;
    reward: number;
    retry_after?: number;
  };
  error?: PrSocialApiErrorCode;
  retry_after?: number;
  limit?: string;
  how?: string;
  post_url?: string;
}

export interface PrSocialCheckResponse {
  ok?: boolean;
  reward?: number;
  status?: 'on_check' | string;
  error?: PrSocialApiErrorCode;
  retry_after?: number;
}

export interface PrSocialActionSimpleResponse {
  ok?: boolean;
  error?: PrSocialApiErrorCode;
}

// ─────────────────────────────────────────────
//  Domain interfaces (SQLite + Dashboard)
// ─────────────────────────────────────────────

export interface AccountLocalCounts {
  followHour: number;
  followDay: number;
  likeHour: number;
  likeDay: number;
}

export interface Account {
  id: string;
  username: string;
  platform: string;
  status: AccountStatus;
  verified: boolean;
  remoteId?: number | null;
  remoteStatus?: string;
  checkStatus?: string;
  checkReason?: string | null;
  confirmState?: string;
  confirmHow?: string | null;
  confirmPostUrl?: string | null;
  confirmUntil?: string | null;
  sessionStatus?: AccountSessionStatus | string;
  cooldownUntil?: string | null;
  cooldownReason?: string | null;
  followers?: number | null;
  posts?: number | null;
  tasksCompleted?: number;
  lastTaskAt?: string | null;
  localCounts?: AccountLocalCounts;
  serverLimits?: PrSocialAccountLimitsItem | null;
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceRequirements {
  accountRequired?: boolean;
  cooldownSeconds?: number;
  supportedPlatforms?: string[];
  restrictedActions?: string[];
}

export interface Service {
  id: string;
  remoteServiceId?: number | null;
  name: string;
  slug: string;
  platform?: string;
  action?: string;
  reward?: number;
  available?: number;
  delaySeconds?: number;
  description?: string;
  enabled: boolean;
  metadata?: Record<string, unknown>;
  requirements?: ServiceRequirements;
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: string;
  serviceId?: string | null;
  accountId?: string | null;
  externalOrderId?: number | null;
  platform?: string | null;
  action?: string | null;
  targetUrl?: string | null;
  assignedAccount?: string | null;
  reward?: number;
  expiresAt?: string | null;
  reportStatus?: string | null;
  sourceMode?: string | null;
  status: TaskStatus;
  priority: number;
  payload: Record<string, unknown>;
  result?: Record<string, unknown> | null;
  errorMsg?: string | null;
  retryCount: number;
  maxRetries: number;
  scheduledAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  account?: Account | null;
  service?: Service | null;
  executions?: TaskExecution[];
}

export interface TaskExecution {
  id: string;
  taskId: string;
  status: TaskStatus;
  startedAt: string;
  endedAt?: string;
  log?: string;
  createdAt: string;
}

export interface Worker {
  id: string;
  state: WorkerState;
  concurrency: number;
  startedAt?: string;
  stoppedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkerOperationalSettings {
  locale: DashboardLocale;
  executionMode: ExecutionMode;
  browserChannel: BrowserChannel;
  headless: boolean;
  followEnabled: boolean;
  likeEnabled: boolean;
  followMaxPerHour: number;
  followMaxPerDay: number;
  likeMaxPerHour: number;
  likeMaxPerDay: number;
  igCooldownMinutes: number;
  followDelayMinSec: number;
  followDelayMaxSec: number;
  likeDelayMinSec: number;
  likeDelayMaxSec: number;
  batchPullCount: number;
  ttlSafetyMarginSec: number;
  useSingleModeFallback: boolean;
  extensionUsername?: string;
}

export interface BrowserSession {
  id: string;
  extensionId?: string;
  status: string;
  connectedAt?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface ApiConfiguration {
  id: string;
  name: string;
  baseUrl: string;
  enabled: boolean;
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface ApiConfigResponse {
  id?: string;
  name: string;
  baseUrl: string;
  hasToken: boolean;
  maskedToken?: string;
  enabled: boolean;
  mockMode: boolean;
  updatedAt?: string;
}

export interface ApiTestResult {
  success: boolean;
  message: string;
  latencyMs?: number;
  status?: number;
  details?: Record<string, unknown>;
}

export interface PrSocialService {
  id: string;
  remoteServiceId?: number;
  name: string;
  slug: string;
  description?: string;
  platform: string;
  actionType: string;
  reward?: number;
  available?: number;
  delaySeconds?: number;
  requirements?: ServiceRequirements;
  enabled: boolean;
}

export interface ActivityLog {
  id: string;
  level: LogLevel;
  source: string;
  message: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface TimeSeriesPoint {
  time: string;
  completed: number;
  failed: number;
}

export interface AnalyticsOverview {
  totalExecutions: number;
  completedTasks: number;
  failedTasks: number;
  successRate: number;
  avgDurationMs: number;
  errorCount24h: number;
  errorsBySource: Record<string, number>;
  timeSeries: TimeSeriesPoint[];
}

// ─────────────────────────────────────────────
//  API response shapes
// ─────────────────────────────────────────────

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export interface PaginatedResponse<T> {
  success: boolean;
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DashboardStats {
  totalAccounts: number;
  availableServices: number;
  totalTasks: number;
  pendingTasks: number;
  completedTasks: number;
  failedTasks: number;
  workerState: WorkerState;
  browserConnected: boolean;
  uptime: number;
  apiConnected?: boolean;
  mockMode?: boolean;
  linkedAccounts?: number;
  confirmedAccounts?: number;
  loggedInAccounts?: number;
  cooldownAccountsCount?: number;
  onCheckOrders?: number;
  settledOrdersToday?: number;
  earnedToday?: number;
  earnedSession?: number;
  followThisHour?: number;
  likeThisHour?: number;
  executionMode?: ExecutionMode;
  serviceCooldowns?: Record<string, { until: string; reason: string }>;
}

// ─────────────────────────────────────────────
//  Socket.IO event map
// ─────────────────────────────────────────────

export interface ServerToClientEvents {
  'worker:status': (payload: { state: WorkerState; tasksPending: number; tasksRunning: number }) => void;
  'activity:new': (log: ActivityLog) => void;
  'stats:update': (stats: DashboardStats) => void;
  'browser:status': (payload: { connected: boolean; extensionId?: string }) => void;
  'api:status': (payload: { connected: boolean; message?: string }) => void;
  'orders:update': (payload: { pulled?: number; settled?: number; ignored?: number; cancelled?: number }) => void;
  'accounts:update': (payload: { synced?: boolean; total?: number }) => void;
  'settings:update': (payload: WorkerOperationalSettings) => void;
}

export interface ClientToServerEvents {
  'worker:start': () => void;
  'worker:stop': () => void;
  'worker:pause': () => void;
  'worker:resume': () => void;
}
