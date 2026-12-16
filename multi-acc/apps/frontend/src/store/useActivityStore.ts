import { create } from 'zustand';
import type { ActivityLog } from '@pr-worker/shared';

interface ActivityStore {
  logs: ActivityLog[];
  addLog: (log: ActivityLog) => void;
  setLogs: (logs: ActivityLog[]) => void;
}

export const useActivityStore = create<ActivityStore>((set) => ({
  logs: [],
  addLog: (log) =>
    set((s) => ({ logs: [log, ...s.logs].slice(0, 100) })),
  setLogs: (logs) => set({ logs }),
}));
