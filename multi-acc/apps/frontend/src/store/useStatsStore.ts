import { create } from 'zustand';
import { DashboardStats, WorkerState } from '@pr-worker/shared';

interface StatsStore {
  stats: DashboardStats;
  connected: boolean;
  lastOrderUpdateAt: number;
  lastAccountUpdateAt: number;
  setStats: (stats: DashboardStats) => void;
  setConnected: (v: boolean) => void;
  bumpOrderUpdate: () => void;
  bumpAccountUpdate: () => void;
}

const defaultStats: DashboardStats = {
  totalAccounts: 0,
  linkedAccounts: 0,
  confirmedAccounts: 0,
  loggedInAccounts: 0,
  cooldownAccountsCount: 0,
  availableServices: 0,
  totalTasks: 0,
  pendingTasks: 0,
  completedTasks: 0,
  failedTasks: 0,
  onCheckOrders: 0,
  settledOrdersToday: 0,
  earnedToday: 0,
  earnedSession: 0,
  followThisHour: 0,
  likeThisHour: 0,
  workerState: WorkerState.IDLE,
  browserConnected: false,
  apiConnected: false,
  mockMode: false,
  executionMode: 'hybrid',
  uptime: 0,
};

export const useStatsStore = create<StatsStore>((set) => ({
  stats: defaultStats,
  connected: false,
  lastOrderUpdateAt: 0,
  lastAccountUpdateAt: 0,
  setStats: (stats) => set((prev) => ({ stats: { ...prev.stats, ...stats } })),
  setConnected: (connected) => set({ connected }),
  bumpOrderUpdate: () => set({ lastOrderUpdateAt: Date.now() }),
  bumpAccountUpdate: () => set({ lastAccountUpdateAt: Date.now() }),
}));
