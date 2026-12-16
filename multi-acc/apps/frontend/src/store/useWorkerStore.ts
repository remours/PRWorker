import { create } from 'zustand';
import { WorkerState } from '@pr-worker/shared';

interface WorkerStore {
  state: WorkerState;
  tasksPending: number;
  tasksRunning: number;
  setWorkerStatus: (state: WorkerState, tasksPending: number, tasksRunning: number) => void;
}

export const useWorkerStore = create<WorkerStore>((set) => ({
  state: WorkerState.IDLE,
  tasksPending: 0,
  tasksRunning: 0,
  setWorkerStatus: (state, tasksPending, tasksRunning) =>
    set({ state, tasksPending, tasksRunning }),
}));
