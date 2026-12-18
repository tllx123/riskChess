import express from 'express';
import cors from 'cors';
import compression from 'compression';
import { createServer } from 'node:http';
import path from 'node:path';
import { Server } from 'socket.io';
import type {
  GameActionPayload,
  GameConfig,
  LeaderboardPeriod,
  LeaderboardSortBy,
  LeaderboardTeamModeFilter,
  TeamId,
} from '@risk-chess/shared';
import { RoomManager, sanitizeRoomForBroadcast } from './rooms/RoomManager.js';
import {
  DEFAULT_DB_PATH,
  ProfileStore,
  normalizeClientIp,
  sanitizeAvatarImage,
} from './storage/ProfileStore.js';

const PORT = Number(process.env.PORT ?? 3012);

const app = express();
app.set('trust proxy', true);
app.use(cors());
app.use(express.json({ limit: '200kb' }));
app.use(compression({ threshold: 1024 }));

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

const dbPath = process.env.RISK_DB_PATH
  ? path.resolve(process.env.RISK_DB_PATH)
  : DEFAULT_DB_PATH;
const profileStore = new ProfileStore(dbPath);

const roomManager = new RoomManager(
  (room) => {
    io.to(room.roomId).emit('room:state', sanitizeRoomForBroadcast(room));
  },
  profileStore,
  (roomId, ev) => {
    io.to(roomId).emit('room:emote', ev);
  }
);

function getReqIp(req: express.Request): string {
  const headerVal =
    req.headers['cf-connecting-ip'] ??
    req.headers['x-real-ip'] ??
    req.headers['x-forwarded-for'] ??
    req.ip ??
    req.socket.remoteAddress;
  return normalizeClientIp(headerVal);
}

function getSocketIp(socket: { handshake: { headers: Record<string, unknown>; address: string } }): string {
  const h = socket.handshake.headers;
  const raw =
    (h['cf-connecting-ip'] as string | undefined) ??
    (h['x-real-ip'] as string | undefined) ??
    (h['x-forwarded-for'] as string | undefined) ??
    socket.handshake.address;
  return normalizeClientIp(raw);
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'risk-chess-server',
    timestamp: Date.now(),
    rooms: roomManager.listPublicRooms().length,
  });
});

app.get('/api/rooms', (_req, res) => {
  res.json({ rooms: roomManager.listPublicRooms() });
});

/** 读取按 IP 记住的昵称、头像与战绩 */
app.get('/api/profile', (req, res) => {
  const ip = getReqIp(req);
  res.json(profileStore.getProfileByIp(ip));
});

/** 保存昵称、Emoji 与自定义静态头像 */
app.post('/api/profile', (req, res) => {
  const ip = getReqIp(req);
  const body = (req.body ?? {}) as {
    nickname?: string | null;
    avatarEmoji?: string | null;
    avatarImage?: string | null;
  };
  const info = profileStore.saveProfileByIp(ip, {
    nickname: body.nickname,
    avatarEmoji: body.avatarEmoji,
    avatarImage:
      body.avatarImage === null
        ? null
        : body.avatarImage !== undefined
        ? sanitizeAvatarImage(body.avatarImage)
        : undefined,
  });
  res.json(info);
});

/** 查询全服积分排行榜 */
app.get('/api/leaderboard', (req, res) => {
  const periodRaw = String(req.query.period ?? 'all') as LeaderboardPeriod;
  const sortRaw = String(req.query.sortBy ?? 'score') as LeaderboardSortBy;
  const teamModeRaw = String(req.query.teamMode ?? 'all') as LeaderboardTeamModeFilter;
  const includeAI = req.query.includeAI === 'true' || req.query.includeAI === '1';
  const validPeriods = new Set<LeaderboardPeriod>(['all', 'today', 'last7d', 'thisMonth']);
  const validSorts = new Set<LeaderboardSortBy>(['score', 'wins', 'winRate', 'avgScore', 'games']);
  const validTeamModes = new Set<LeaderboardTeamModeFilter>(['all', 'ffa', 'team_2v2']);

  const records = profileStore.getLeaderboard({
    period: validPeriods.has(periodRaw) ? periodRaw : 'all',
    sortBy: validSorts.has(sortRaw) ? sortRaw : 'score',
    teamMode: validTeamModes.has(teamModeRaw) ? teamModeRaw : 'all',
    includeAI,
    limit: 50,
  });
  res.json({ records });
});

/** 查询指定玩家近期对局历史 */
app.get('/api/profile/matches', (req, res) => {
  const name = String(req.query.name ?? '').trim();
  const matches = profileStore.getRecentMatchesByName(name, 10);
  res.json({ matches });
});

/** 查询单局完整详情（全员最终排名、起止时间与对局时长） */
app.get('/api/matches/:matchId', (req, res) => {
  const matchId = Number(req.params.matchId);
  if (!Number.isInteger(matchId) || matchId <= 0) {
    res.status(400).json({ error: '无效的对局 ID' });
    return;
  }
  const match = profileStore.getMatchDetail(matchId);
  if (!match) {
    res.status(404).json({ error: '未找到该局详细战报' });
    return;
  }
  res.json({ match });
});

io.on('connection', (socket) => {
  const clientIp = getSocketIp(socket);

  socket.on(
    'room:create',
    (
      payload: { name: string; avatar?: string; avatarImage?: string | null },
      cb?: (res: unknown) => void
    ) => {
      const res = roomManager.createRoom(socket.id, payload ?? { name: '探险家' });
      if (res.ok) {
        socket.join(res.room.roomId);
        profileStore.saveProfileByIp(clientIp, {
          nickname: payload?.name,
          avatarEmoji: payload?.avatar,
          avatarImage: payload?.avatarImage,
        });
      }
      cb?.(
        res.ok
          ? { ok: true, room: sanitizeRoomForBroadcast(res.room), slotId: res.slotId, token: res.token }
          : res
      );
    }
  );

  socket.on(
    'room:join',
    (
      payload: {
        roomId: string;
        name: string;
        avatar?: string;
        avatarImage?: string | null;
        reconnectToken?: string;
      },
      cb?: (res: unknown) => void
    ) => {
      const res = roomManager.joinRoom(socket.id, payload);
      if (res.ok) {
        socket.join(res.room.roomId);
        if (!payload.reconnectToken) {
          profileStore.saveProfileByIp(clientIp, {
            nickname: payload?.name,
            avatarEmoji: payload?.avatar,
            avatarImage: payload?.avatarImage,
          });
        }
      }
      cb?.(
        res.ok
          ? { ok: true, room: sanitizeRoomForBroadcast(res.room), slotId: res.slotId, token: res.token }
          : res
      );
    }
  );

  socket.on(
    'room:spectate',
    (payload: { roomId: string }, cb?: (res: unknown) => void) => {
      const res = roomManager.spectateRoom(socket.id, payload?.roomId);
      if (res.ok) {
        socket.join(res.room.roomId);
      }
      cb?.(res.ok ? { ok: true, room: sanitizeRoomForBroadcast(res.room) } : res);
    }
  );

  socket.on('room:leave', (cb?: (res: unknown) => void) => {
    roomManager.handleDisconnect(socket.id, true);
    cb?.({ ok: true });
  });

  socket.on('room:add_ai', (cb?: (res: unknown) => void) => {
    cb?.(roomManager.addAI(socket.id));
  });

  socket.on(
    'room:remove_slot',
    (payload: { slotId: string }, cb?: (res: unknown) => void) => {
      cb?.(roomManager.removeSlot(socket.id, payload?.slotId));
    }
  );

  socket.on(
    'room:cycle_ai',
    (payload: { slotId: string }, cb?: (res: unknown) => void) => {
      cb?.(roomManager.cycleAIPersonality(socket.id, payload?.slotId));
    }
  );

  socket.on(
    'room:update_player',
    (
      payload: {
        targetSlotId?: string;
        color?: string;
        avatar?: string;
        avatarImage?: string | null;
        name?: string;
      },
      cb?: (res: unknown) => void
    ) => {
      const res = roomManager.updatePlayerAppearance(socket.id, payload ?? {});
      if (res.ok && !payload?.targetSlotId) {
        profileStore.saveProfileByIp(clientIp, {
          nickname: payload?.name,
          avatarEmoji: payload?.avatar,
          avatarImage: payload?.avatarImage,
        });
      }
      cb?.(res);
    }
  );

  socket.on(
    'room:update_config',
    (payload: Partial<GameConfig>, cb?: (res: unknown) => void) => {
      cb?.(roomManager.updateConfig(socket.id, payload ?? {}));
    }
  );

  socket.on(
    'room:apply_preset',
    (payload: { presetId: string }, cb?: (res: unknown) => void) => {
      cb?.(roomManager.applyPreset(socket.id, payload?.presetId));
    }
  );

  socket.on(
    'room:set_team',
    (payload: { targetSlotId?: string; teamId: TeamId }, cb?: (res: unknown) => void) => {
      cb?.(roomManager.setSlotTeam(socket.id, payload));
    }
  );

  socket.on('room:randomize_teams', (cb?: (res: unknown) => void) => {
    cb?.(roomManager.randomizeTeams(socket.id));
  });

  socket.on('room:start', (cb?: (res: unknown) => void) => {
    cb?.(roomManager.startGame(socket.id));
  });

  socket.on('room:restart', (cb?: (res: unknown) => void) => {
    cb?.(roomManager.restartToLobby(socket.id));
  });

  socket.on(
    'game:action',
    (action: GameActionPayload, cb?: (res: unknown) => void) => {
      cb?.(roomManager.handleGameAction(socket.id, action));
    }
  );

  socket.on('room:emote', (payload: { emoji: string }) => {
    if (payload?.emoji) roomManager.sendEmote(socket.id, payload.emoji);
  });

  socket.on('disconnect', () => {
    roomManager.handleDisconnect(socket.id, false);
  });
});

httpServer.listen(PORT, () => {
  console.log(`[risk-chess-server] 秘境危途服务端已启动: http://localhost:${PORT}`);
});
