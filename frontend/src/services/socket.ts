import { io, Socket } from 'socket.io-client';
import { API_BASE, getStoredToken } from './api';

let socket: Socket | null = null;

export function getSocket(): Socket | null {
  const token = getStoredToken();
  if (!token) return null;

  if (socket && socket.connected) {
    return socket;
  }

  if (socket) {
    socket.disconnect();
  }

  socket = io(API_BASE || undefined, {
    auth: { token },
    transports: ['websocket', 'polling'],
  });

  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
