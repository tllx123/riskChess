import { io, type Socket } from 'socket.io-client';

let socketInstance: Socket | null = null;

/** 获取全局唯一的 Socket.IO 客户端实例 */
export function getSocket(): Socket {
  if (!socketInstance) {
    socketInstance = io({
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
    });
  }
  return socketInstance;
}

export interface StoredRoomSession {
  roomId: string;
  slotId: string;
  token: string;
  name: string;
  avatar: string;
}

const SESSION_KEY = 'risk_chess_session_v1';

export function saveRoomSession(session: StoredRoomSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_KEY);
    } else {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // 忽略隐私模式存储限制
  }
}

export function loadRoomSession(): StoredRoomSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoredRoomSession;
  } catch {
    return null;
  }
}
