import { Server as HttpServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import {
  ClientToServerEvents,
  SOCKET_EVENTS,
  ServerToClientEvents,
} from '@pr-worker/shared';
import { config } from './config';
import prisma from './db';
import { StatsService } from './services/statsService';

let io: SocketIOServer<ClientToServerEvents, ServerToClientEvents> | null = null;

export function initSocket(
  httpServer: HttpServer
): SocketIOServer<ClientToServerEvents, ServerToClientEvents> {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: config.cors.origin,
      methods: ['GET', 'POST'],
    },
    transports: ['websocket', 'polling'],
  });

  io.on('connection', (socket) => {
    console.log(`[socket] client connected: ${socket.id}`);
    void sendCurrentStats(socket.id);

    socket.on('disconnect', () => {
      console.log(`[socket] client disconnected: ${socket.id}`);
    });

    socket.on(SOCKET_EVENTS.WORKER_START, () => {
      console.log('[socket] worker:start received');
    });

    socket.on(SOCKET_EVENTS.WORKER_STOP, () => {
      console.log('[socket] worker:stop received');
    });
  });

  return io;
}

export function getIO(): SocketIOServer<ClientToServerEvents, ServerToClientEvents> {
  if (!io) throw new Error('Socket.IO not initialized');
  return io;
}

export function emitSocketEvent<K extends keyof ServerToClientEvents>(
  event: K,
  ...args: Parameters<ServerToClientEvents[K]>
) {
  if (!io) return;
  try {
    io.emit(event, ...args);
  } catch {}
}

async function sendCurrentStats(socketId: string) {
  if (!io) return;
  try {
    const [stats, processingCount] = await Promise.all([
      StatsService.getDashboardStats(),
      prisma.task.count({ where: { status: 'PROCESSING' } }),
    ]);

    io.to(socketId).emit(SOCKET_EVENTS.STATS_UPDATE, stats);
    io.to(socketId).emit(SOCKET_EVENTS.WORKER_STATUS, {
      state: stats.workerState,
      tasksPending: stats.pendingTasks,
      tasksRunning: processingCount,
    });
  } catch (err) {
    console.error('[socket] sendCurrentStats error', err);
  }
}

/** Broadcast stats to all connected clients */
export async function broadcastStats() {
  if (!io) return;
  try {
    const [stats, processingCount] = await Promise.all([
      StatsService.getDashboardStats(),
      prisma.task.count({ where: { status: 'PROCESSING' } }),
    ]);

    io.emit(SOCKET_EVENTS.STATS_UPDATE, stats);
    io.emit(SOCKET_EVENTS.WORKER_STATUS, {
      state: stats.workerState,
      tasksPending: stats.pendingTasks,
      tasksRunning: processingCount,
    });
  } catch (err) {
    console.error('[socket] broadcastStats error', err);
  }
}
