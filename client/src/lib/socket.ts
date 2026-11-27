import { io, type Socket } from 'socket.io-client';
import { API_URL, getAccessToken, refreshSession } from './api';

let socket: Socket | null = null;

export function getSocket() {
  if (socket) return socket;
  socket = io(API_URL || undefined, {
    // Re-read the token on every (re)connect so expired tokens get refreshed.
    auth: (cb) => cb({ token: getAccessToken() }),
    transports: ['websocket', 'polling'],
    reconnectionDelayMax: 5000,
  });
  socket.on('connect_error', async (err) => {
    if (err.message === 'unauthorized') {
      await refreshSession();
      setTimeout(() => socket?.connect(), 500);
    }
  });
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}
