import { useEffect } from 'react';
import { getSocket } from '@/lib/socket';
import api from '@/lib/api';
import { useStatsStore } from '@/store/useStatsStore';
import { useWorkerStore } from '@/store/useWorkerStore';
import { useActivityStore } from '@/store/useActivityStore';
import { useI18nStore } from '@/lib/i18n';
import {
  ActivityLog,
  DashboardStats,
  SOCKET_EVENTS,
  WorkerOperationalSettings,
  WorkerState,
} from '@pr-worker/shared';

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { setStats, setConnected, bumpOrderUpdate, bumpAccountUpdate } = useStatsStore();
  const { setWorkerStatus } = useWorkerStore();
  const { addLog } = useActivityStore();
  const { setLocale } = useI18nStore();

  useEffect(() => {
    const syncHttpState = async () => {
      try {
        const [stRes, wkRes] = await Promise.all([
          api.get('/stats'),
          api.get('/worker/status'),
        ]);
        if (stRes.data?.data) setStats(stRes.data.data);
        if (wkRes.data?.data) {
          const w = wkRes.data.data;
          setWorkerStatus(w.state, w.pendingCount ?? 0, w.processingCount ?? 0);
        }
      } catch {}
    };

    const socket = getSocket();
    if (socket.connected) {
      setConnected(true);
    }
    void syncHttpState();

    const pollTimer = setInterval(() => {
      void syncHttpState();
    }, 5000);

    const onConnect = () => {
      setConnected(true);
      void syncHttpState();
    };
    const onDisconnect = () => setConnected(false);
    const onStats = (stats: DashboardStats) => setStats(stats);
    const onWorker = ({
      state,
      tasksPending,
      tasksRunning,
    }: {
      state: WorkerState;
      tasksPending: number;
      tasksRunning: number;
    }) => {
      setWorkerStatus(state, tasksPending, tasksRunning);
    };
    const onActivity = (log: ActivityLog) => addLog(log);
    const onOrders = () => bumpOrderUpdate();
    const onAccounts = () => bumpAccountUpdate();
    const onSettings = (settings: WorkerOperationalSettings) => {
      if (settings?.locale) setLocale(settings.locale);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on(SOCKET_EVENTS.STATS_UPDATE, onStats);
    socket.on(SOCKET_EVENTS.WORKER_STATUS, onWorker);
    socket.on(SOCKET_EVENTS.ACTIVITY_NEW, onActivity);
    socket.on(SOCKET_EVENTS.ORDERS_UPDATE, onOrders);
    socket.on(SOCKET_EVENTS.ACCOUNTS_UPDATE, onAccounts);
    socket.on(SOCKET_EVENTS.SETTINGS_UPDATE, onSettings);

    return () => {
      clearInterval(pollTimer);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off(SOCKET_EVENTS.STATS_UPDATE, onStats);
      socket.off(SOCKET_EVENTS.WORKER_STATUS, onWorker);
      socket.off(SOCKET_EVENTS.ACTIVITY_NEW, onActivity);
      socket.off(SOCKET_EVENTS.ORDERS_UPDATE, onOrders);
      socket.off(SOCKET_EVENTS.ACCOUNTS_UPDATE, onAccounts);
      socket.off(SOCKET_EVENTS.SETTINGS_UPDATE, onSettings);
    };
  }, [setStats, setConnected, setWorkerStatus, addLog, bumpOrderUpdate, bumpAccountUpdate, setLocale]);

  return <>{children}</>;
}
