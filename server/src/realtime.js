import { Server } from 'socket.io';
import { verifyToken } from './auth.js';
import { subscribe } from './events.js';
import * as store from './store.js';

/** Browsers join a room per workflow and receive that workflow's run events as they happen. */
export function attachRealtime(httpServer) {
  const io = new Server(httpServer, { cors: { origin: true } });

  io.use((socket, next) => {
    try {
      socket.user = verifyToken(socket.handshake.auth?.token);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.on('subscribe', async ({ workflowId } = {}, ack) => {
      const workflow = await store.getWorkflowForUser(workflowId, socket.user.id).catch(() => null);
      if (!workflow) return ack?.({ ok: false });
      for (const room of socket.rooms) if (room.startsWith('workflow:')) socket.leave(room);
      socket.join(`workflow:${workflow.id}`);
      ack?.({ ok: true });
    });
  });

  const subscriber = subscribe((event) => io.to(`workflow:${event.workflowId}`).emit('run-event', event));

  return {
    io,
    close: async () => {
      io.close();
      await subscriber.quit();
    },
  };
}
