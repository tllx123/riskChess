import { randomUUID } from 'node:crypto';
import {
  AI_PERSONALITY_META,
  DEFAULT_GAME_CONFIG,
  GAME_CONFIG_PRESETS,
  HAZARD_EVENT_MAP,
  MAX_PLAYERS_PER_ROOM,
  MIN_PLAYERS_TO_START,
  PLAYER_AVATARS,
  PLAYER_COLORS,
  TEAM_IDS,
  autoAssignBalancedTeams,
  getActiveTeamIds,
  sanitizeGameConfig,
  validateTeam2v2Roster,
  type AIPersonality,
  type GameActionPayload,
  type GameConfig,
  type GameState,
  type PublicRoomSummary,
  type RoomSlot,
  type RoomState,
  type TeamId,
} from '@risk-chess/shared';
import { GameEngine } from '../engine/GameEngine.js';
import { AIController } from '../engine/AIController.js';
import { sanitizeAvatarImage, type ProfileStore } from '../storage/ProfileStore.js';

interface InternalRoom extends RoomState {
  /** socketId -> slotId 映射 */
  socketToSlot: Map<string, string>;
  /** slotId -> 重连密钥 */
  slotTokens: Map<string, string>;
  /** 观战者 socketId 集合 */
  spectatorSockets: Set<string>;
  /** AI 自动调度定时器 */
  aiTimer: ReturnType<typeof setTimeout> | null;
  /** 真人超时检查定时器 */
  timeoutTimer: ReturnType<typeof setTimeout> | null;
  /** 已纳入前端演出耗时计算的最高事件 seq（防止 AI 连续行动时重复叠加旧动画耗时） */
  lastObservedEventSeq: number;
  /** 当前待播前端演出的预计结束时间戳 */
  animReadyAt: number;
}

const AI_NAMES = [
  '铁盾托比',
  '占星露娜',
  '狂飙杰克',
  '飞狐艾琳',
  '矮人波力',
  '冰风凯恩',
  '赤焰莉莉',
  '秘境老猫',
];

const AI_PERSONALITIES: AIPersonality[] = ['steady', 'gambler', 'trickster'];

/** 广播前按情报模式脱敏未揭晓的盲盒/半迷雾格子 */
export function sanitizeRoomForBroadcast(room: RoomState): RoomState {
  if (!room.game) return room;
  const vis = room.game.config.hazardVisibility;
  if (vis === 'open') return room;

  const clonedNodes = room.game.nodes.map((node) => {
    if (node.type !== 'hazard' || node.revealed) return node;
    if (vis === 'blind') {
      return {
        ...node,
        name: '未知神秘事件',
        hazardId: undefined,
      };
    }
    // semi_fog：保留 hazardId 以便前端取大类标签，但隐藏具体名称（前端按 semi_fog 渲染）
    return {
      ...node,
      name: '迷雾危险区域',
    };
  });

  return {
    ...room,
    game: {
      ...room.game,
      nodes: clonedNodes,
    },
  };
}

/** 生成 6 位易读大写房间号 */
function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export class RoomManager {
  private rooms = new Map<string, InternalRoom>();
  private onStateChange: (room: RoomState) => void;
  private profileStore?: ProfileStore;
  private onEmote?: (roomId: string, ev: { playerId: string; name: string; emoji: string }) => void;

  constructor(
    onStateChange: (room: RoomState) => void,
    profileStore?: ProfileStore,
    onEmote?: (roomId: string, ev: { playerId: string; name: string; emoji: string }) => void
  ) {
    this.onStateChange = onStateChange;
    this.profileStore = profileStore;
    this.onEmote = onEmote;
  }

  /** 对外公开的房间列表 */
  public listPublicRooms(): PublicRoomSummary[] {
    const list: PublicRoomSummary[] = [];
    for (const room of this.rooms.values()) {
      const host = room.slots.find((s) => s.isHost) ?? room.slots[0];
      list.push({
        roomId: room.roomId,
        hostName: host?.name ?? '未知探险家',
        playerCount: room.slots.length,
        spectatorCount: room.spectatorSockets.size,
        status: room.status,
        boardLength: room.config.boardLength,
        penaltyMode: room.config.penaltyMode,
        teamMode: room.config.teamMode,
      });
    }
    return list.sort((a, b) => a.roomId.localeCompare(b.roomId));
  }

  /** 创建新房间 */
  public createRoom(
    socketId: string,
    payload: { name: string; avatar?: string; avatarImage?: string | null }
  ): { ok: true; room: RoomState; slotId: string; token: string } | { ok: false; error: string } {
    this.leaveCurrentRoom(socketId);

    let roomId = generateRoomCode();
    while (this.rooms.has(roomId)) {
      roomId = generateRoomCode();
    }

    const slotId = randomUUID();
    const token = randomUUID();
    const cleanName = (payload.name || '').trim().slice(0, 16) || '探险家1号';
    const avatar = PLAYER_AVATARS.includes(payload.avatar ?? '')
      ? payload.avatar!
      : PLAYER_AVATARS[0];
    const cleanAvatarImage = sanitizeAvatarImage(payload.avatarImage) ?? null;

    const hostSlot: RoomSlot = {
      slotId,
      name: cleanName,
      avatar,
      avatarImage: cleanAvatarImage,
      color: PLAYER_COLORS[0],
      isAI: false,
      aiPersonality: 'steady',
      isHost: true,
      connected: true,
    };

    const room: InternalRoom = {
      roomId,
      status: 'lobby',
      config: { ...DEFAULT_GAME_CONFIG },
      slots: [hostSlot],
      spectatorCount: 0,
      game: null,
      createdAt: Date.now(),
      socketToSlot: new Map([[socketId, slotId]]),
      slotTokens: new Map([[slotId, token]]),
      spectatorSockets: new Set(),
      aiTimer: null,
      timeoutTimer: null,
      lastObservedEventSeq: 0,
      animReadyAt: 0,
    };

    this.rooms.set(roomId, room);
    this.broadcastRoom(room);
    return { ok: true, room: this.toPublicRoom(room), slotId, token };
  }

  /** 加入或重连房间 */
  public joinRoom(
    socketId: string,
    payload: {
      roomId: string;
      name: string;
      avatar?: string;
      avatarImage?: string | null;
      reconnectToken?: string;
    }
  ):
    | { ok: true; room: RoomState; slotId: string; token: string }
    | { ok: false; error: string } {
    const code = (payload.roomId || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: `未找到房间 ${code}` };

    // 尝试用 reconnectToken 恢复已有槽位
    if (payload.reconnectToken) {
      for (const [sid, tok] of room.slotTokens.entries()) {
        if (tok === payload.reconnectToken) {
          const slot = room.slots.find((s) => s.slotId === sid);
          if (slot) {
            this.leaveCurrentRoom(socketId);
            // 解绑旧 socket
            for (const [oldSock, mappedSid] of room.socketToSlot.entries()) {
              if (mappedSid === sid) room.socketToSlot.delete(oldSock);
            }
            room.socketToSlot.set(socketId, sid);
            slot.connected = true;
            if (room.game) {
              const p = room.game.players.find((pl) => pl.id === sid);
              if (p) p.connected = true;
            }
            this.broadcastRoom(room);
            return { ok: true, room: this.toPublicRoom(room), slotId: sid, token: tok };
          }
        }
      }
    }

    if (room.status !== 'lobby') {
      return { ok: false, error: '该房间已开始游戏，请使用观战模式或输入重连密钥' };
    }
    if (room.slots.length >= MAX_PLAYERS_PER_ROOM) {
      return { ok: false, error: `房间已满（最多 ${MAX_PLAYERS_PER_ROOM} 人）` };
    }

    this.leaveCurrentRoom(socketId);

    const slotId = randomUUID();
    const token = randomUUID();
    const cleanName = (payload.name || '').trim().slice(0, 16) || `探险家${room.slots.length + 1}`;
    const usedColors = new Set(room.slots.map((s) => s.color));
    const freeColor = PLAYER_COLORS.find((c) => !usedColors.has(c)) ?? PLAYER_COLORS[room.slots.length % PLAYER_COLORS.length];
    const avatar = PLAYER_AVATARS.includes(payload.avatar ?? '')
      ? payload.avatar!
      : PLAYER_AVATARS[room.slots.length % PLAYER_AVATARS.length];
    const cleanAvatarImage = sanitizeAvatarImage(payload.avatarImage) ?? null;

    room.slots.push({
      slotId,
      name: cleanName,
      avatar,
      avatarImage: cleanAvatarImage,
      color: freeColor,
      isAI: false,
      aiPersonality: 'steady',
      isHost: false,
      connected: true,
      teamId: this.assignNextTeamForNewSlot(room),
    });
    room.socketToSlot.set(socketId, slotId);
    room.slotTokens.set(slotId, token);

    this.broadcastRoom(room);
    return { ok: true, room: this.toPublicRoom(room), slotId, token };
  }

  /** 观战模式进入房间 */
  public spectateRoom(
    socketId: string,
    roomId: string
  ): { ok: true; room: RoomState } | { ok: false; error: string } {
    const code = (roomId || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: `未找到房间 ${code}` };

    this.leaveCurrentRoom(socketId);
    room.spectatorSockets.add(socketId);
    room.spectatorCount = room.spectatorSockets.size;
    this.broadcastRoom(room);
    return { ok: true, room: this.toPublicRoom(room) };
  }

  /** 主动退出房间或断开连接 */
  public handleDisconnect(socketId: string, isExplicitLeave: boolean): void {
    for (const [roomId, room] of this.rooms.entries()) {
      if (room.spectatorSockets.has(socketId)) {
        room.spectatorSockets.delete(socketId);
        room.spectatorCount = room.spectatorSockets.size;
        this.broadcastRoom(room);
        return;
      }

      const slotId = room.socketToSlot.get(socketId);
      if (!slotId) continue;

      room.socketToSlot.delete(socketId);
      const slot = room.slots.find((s) => s.slotId === slotId);
      if (!slot) continue;

      if (room.status === 'lobby' && isExplicitLeave) {
        room.slots = room.slots.filter((s) => s.slotId !== slotId);
        room.slotTokens.delete(slotId);
        this.ensureHostAndCleanup(room, roomId);
      } else {
        slot.connected = false;
        if (room.game) {
          const gp = room.game.players.find((p) => p.id === slotId);
          if (gp) gp.connected = false;
        }
        // 大厅内如果全员真人都掉线超过 1 分钟可清理，这里仅在主动离房且大厅没人时清理
        const anyHumanOnline = room.slots.some((s) => !s.isAI && s.connected);
        if (!anyHumanOnline && room.status === 'lobby' && isExplicitLeave) {
          this.destroyRoom(roomId);
          return;
        }
        // 如果房主断线在大厅且还有其他在线真人，顺位转移房主
        if (slot.isHost && room.status === 'lobby') {
          const nextHuman = room.slots.find((s) => !s.isAI && s.connected);
          if (nextHuman) {
            slot.isHost = false;
            nextHuman.isHost = true;
          }
        }
        this.broadcastRoom(room);
      }
      return;
    }
  }

  private leaveCurrentRoom(socketId: string): void {
    this.handleDisconnect(socketId, true);
  }

  private ensureHostAndCleanup(room: InternalRoom, roomId: string): void {
    const humans = room.slots.filter((s) => !s.isAI);
    if (humans.length === 0) {
      this.destroyRoom(roomId);
      return;
    }
    if (!room.slots.some((s) => s.isHost)) {
      humans[0].isHost = true;
    }
    this.broadcastRoom(room);
  }

  private destroyRoom(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    if (room.aiTimer) clearTimeout(room.aiTimer);
    if (room.timeoutTimer) clearTimeout(room.timeoutTimer);
    this.rooms.delete(roomId);
  }

  /** 查找 socket 所在的房间与 slotId */
  public getSocketContext(socketId: string): { room: InternalRoom; slotId: string } | null {
    for (const room of this.rooms.values()) {
      const slotId = room.socketToSlot.get(socketId);
      if (slotId) return { room, slotId };
    }
    return null;
  }

  /** 添加 AI 机器人 */
  public addAI(socketId: string): { ok: boolean; error?: string } {
    const ctx = this.getSocketContext(socketId);
    if (!ctx) return { ok: false, error: '未加入任何房间' };
    const { room, slotId } = ctx;
    if (room.status !== 'lobby') return { ok: false, error: '游戏已开始，无法添加 AI' };
    if (!room.slots.find((s) => s.slotId === slotId)?.isHost) {
      return { ok: false, error: '只有房主可以添加 AI' };
    }
    if (room.slots.length >= MAX_PLAYERS_PER_ROOM) {
      return { ok: false, error: `人数已达上限 ${MAX_PLAYERS_PER_ROOM}` };
    }

    const usedNames = new Set(room.slots.map((s) => s.name));
    const usedColors = new Set(room.slots.map((s) => s.color));
    const name = AI_NAMES.find((n) => !usedNames.has(n)) ?? `探险AI_${room.slots.length + 1}`;
    const color = PLAYER_COLORS.find((c) => !usedColors.has(c)) ?? PLAYER_COLORS[room.slots.length % PLAYER_COLORS.length];
    const avatar = PLAYER_AVATARS[(room.slots.length + 3) % PLAYER_AVATARS.length];
    const personality = AI_PERSONALITIES[room.slots.length % AI_PERSONALITIES.length];

    room.slots.push({
      slotId: randomUUID(),
      name,
      avatar,
      color,
      isAI: true,
      aiPersonality: personality,
      isHost: false,
      connected: true,
      teamId: this.assignNextTeamForNewSlot(room),
    });
    this.broadcastRoom(room);
    return { ok: true };
  }

  /** 房主移除槽位（可踢人或删 AI） */
  public removeSlot(socketId: string, targetSlotId: string): { ok: boolean; error?: string } {
    const ctx = this.getSocketContext(socketId);
    if (!ctx) return { ok: false, error: '未加入任何房间' };
    const { room, slotId } = ctx;
    if (room.status !== 'lobby') return { ok: false, error: '游戏进行中无法踢人' };
    if (!room.slots.find((s) => s.slotId === slotId)?.isHost) {
      return { ok: false, error: '只有房主可以移除玩家' };
    }
    if (targetSlotId === slotId) return { ok: false, error: '不能移除房主自己' };

    room.slots = room.slots.filter((s) => s.slotId !== targetSlotId);
    room.slotTokens.delete(targetSlotId);
    for (const [sock, sid] of room.socketToSlot.entries()) {
      if (sid === targetSlotId) room.socketToSlot.delete(sock);
    }
    this.broadcastRoom(room);
    return { ok: true };
  }

  /** 切换 AI 性格 */
  public cycleAIPersonality(socketId: string, targetSlotId: string): { ok: boolean; error?: string } {
    const ctx = this.getSocketContext(socketId);
    if (!ctx) return { ok: false, error: '未加入任何房间' };
    const { room, slotId } = ctx;
    if (room.status !== 'lobby') return { ok: false, error: '游戏已开始' };
    if (!room.slots.find((s) => s.slotId === slotId)?.isHost) {
      return { ok: false, error: '只有房主可以切换 AI 性格' };
    }
    const target = room.slots.find((s) => s.slotId === targetSlotId && s.isAI);
    if (!target) return { ok: false, error: '未找到该 AI 槽位' };

    const idx = AI_PERSONALITIES.indexOf(target.aiPersonality);
    target.aiPersonality = AI_PERSONALITIES[(idx + 1) % AI_PERSONALITIES.length];
    this.broadcastRoom(room);
    return { ok: true };
  }

  /** 玩家修改自己的颜色、头像或昵称（房主也可帮 AI 改色） */
  public updatePlayerAppearance(
    socketId: string,
    patch: {
      targetSlotId?: string;
      color?: string;
      avatar?: string;
      avatarImage?: string | null;
      name?: string;
    }
  ): { ok: boolean; error?: string } {
    const ctx = this.getSocketContext(socketId);
    if (!ctx) return { ok: false, error: '未加入房间' };
    const { room, slotId } = ctx;
    if (room.status !== 'lobby') return { ok: false, error: '对局开始后不可修改外观' };

    const actor = room.slots.find((s) => s.slotId === slotId);
    const targetId = patch.targetSlotId ?? slotId;
    if (targetId !== slotId && !actor?.isHost) {
      return { ok: false, error: '只有房主可以修改其他槽位外观' };
    }

    const target = room.slots.find((s) => s.slotId === targetId);
    if (!target) return { ok: false, error: '目标玩家不存在' };

    if (patch.color && PLAYER_COLORS.includes(patch.color)) {
      const conflict = room.slots.some((s) => s.slotId !== targetId && s.color === patch.color);
      if (conflict) return { ok: false, error: '该代表色已被其他探险家选中' };
      target.color = patch.color;
    }
    if (patch.avatar && PLAYER_AVATARS.includes(patch.avatar)) {
      target.avatar = patch.avatar;
    }
    if (patch.avatarImage === null) {
      target.avatarImage = null;
    } else if (patch.avatarImage !== undefined) {
      const cleanImg = sanitizeAvatarImage(patch.avatarImage);
      if (cleanImg) target.avatarImage = cleanImg;
    }
    if (typeof patch.name === 'string' && patch.name.trim()) {
      target.name = patch.name.trim().slice(0, 16);
    }

    this.broadcastRoom(room);
    return { ok: true };
  }

  /** 更新规则配置（大厅可调全量规则，对局中允许房主实时调节 AI 倍速） */
  public updateConfig(socketId: string, patch: Partial<GameConfig>): { ok: boolean; error?: string } {
    const ctx = this.getSocketContext(socketId);
    if (!ctx) return { ok: false, error: '未加入房间' };
    const { room, slotId } = ctx;
    if (!room.slots.find((s) => s.slotId === slotId)?.isHost) {
      return { ok: false, error: '只有房主可以修改规则设定' };
    }

    if (room.status !== 'lobby') {
      const keys = Object.keys(patch).filter(
        (k) => patch[k as keyof GameConfig] !== undefined
      );
      if (keys.length === 1 && keys[0] === 'aiSpeed' && room.status === 'playing' && room.game) {
        const now = Date.now();
        const prevSpeed = room.config.aiSpeed || 1;
        room.config = sanitizeGameConfig({ aiSpeed: patch.aiSpeed }, room.config);
        const nextSpeed = room.config.aiSpeed || 1;
        room.game.config = { ...room.game.config, aiSpeed: nextSpeed };
        if (room.animReadyAt > now) {
          room.animReadyAt = now + Math.round((room.animReadyAt - now) * (prevSpeed / nextSpeed));
        }
        this.broadcastRoom(room);
        this.scheduleTimers(room);
        return { ok: true };
      }
      return { ok: false, error: '对局中仅可调整 AI 倍速' };
    }

    const prevMode = room.config.teamMode;
    room.config = sanitizeGameConfig(patch, room.config);
    if (room.config.teamMode === 'team_2v2' && prevMode !== 'team_2v2') {
      const check = validateTeam2v2Roster(room.slots);
      if (!check.ok) {
        autoAssignBalancedTeams(room.slots, false);
      }
    }
    this.broadcastRoom(room);
    return { ok: true };
  }

  /** 为新加入的玩家或 AI 自动分配一个尚有空位的队伍 */
  private assignNextTeamForNewSlot(room: InternalRoom): TeamId | undefined {
    if (room.config.teamMode !== 'team_2v2') return undefined;
    const expectedTotal = Math.max(4, room.slots.length + 1);
    const activeTeams = getActiveTeamIds(Math.min(MAX_PLAYERS_PER_ROOM, expectedTotal));
    const counts = new Map<TeamId, number>();
    for (const s of room.slots) {
      if (s.teamId) counts.set(s.teamId, (counts.get(s.teamId) ?? 0) + 1);
    }
    const available = activeTeams.find((tid) => (counts.get(tid) ?? 0) < 2);
    return available ?? activeTeams[room.slots.length % activeTeams.length];
  }

  /** 修改玩家或 AI 所属队伍（房主可改任意人，玩家可改自己） */
  public setSlotTeam(
    socketId: string,
    payload: { targetSlotId?: string; teamId: TeamId }
  ): { ok: boolean; error?: string } {
    const ctx = this.getSocketContext(socketId);
    if (!ctx) return { ok: false, error: '未加入房间' };
    const { room, slotId } = ctx;
    if (room.status !== 'lobby') return { ok: false, error: '对局开始后不可变更队伍' };
    if (!TEAM_IDS.includes(payload.teamId)) {
      return { ok: false, error: '无效的队伍标识' };
    }

    const actor = room.slots.find((s) => s.slotId === slotId);
    const targetId = payload.targetSlotId ?? slotId;
    if (targetId !== slotId && !actor?.isHost) {
      return { ok: false, error: '只有房主可以调整其他玩家的队伍' };
    }
    const target = room.slots.find((s) => s.slotId === targetId);
    if (!target) return { ok: false, error: '目标玩家不存在' };

    target.teamId = payload.teamId;
    this.broadcastRoom(room);
    return { ok: true };
  }

  /** 房主一键随机均衡分队 */
  public randomizeTeams(socketId: string): { ok: boolean; error?: string } {
    const ctx = this.getSocketContext(socketId);
    if (!ctx) return { ok: false, error: '未加入房间' };
    const { room, slotId } = ctx;
    if (room.status !== 'lobby') return { ok: false, error: '对局开始后不可重新分队' };
    if (!room.slots.find((s) => s.slotId === slotId)?.isHost) {
      return { ok: false, error: '只有房主可以随机分队' };
    }
    autoAssignBalancedTeams(room.slots, true);
    this.broadcastRoom(room);
    return { ok: true };
  }

  /** 应用一键玩法预设 */
  public applyPreset(socketId: string, presetId: string): { ok: boolean; error?: string } {
    const preset = GAME_CONFIG_PRESETS.find((p) => p.id === presetId);
    if (!preset) return { ok: false, error: '预设方案不存在' };
    return this.updateConfig(socketId, preset.config);
  }

  /** 开始游戏 */
  public startGame(socketId: string): { ok: boolean; error?: string } {
    const ctx = this.getSocketContext(socketId);
    if (!ctx) return { ok: false, error: '未加入房间' };
    const { room, slotId } = ctx;
    if (room.status !== 'lobby') return { ok: false, error: '游戏已经开始了' };
    if (!room.slots.find((s) => s.slotId === slotId)?.isHost) {
      return { ok: false, error: '只有房主可以开始探险' };
    }
    if (room.slots.length < MIN_PLAYERS_TO_START) {
      return { ok: false, error: `至少需要 ${MIN_PLAYERS_TO_START} 名玩家（可点击「+ 添加 AI」）` };
    }
    if (room.config.teamMode === 'team_2v2') {
      const check = validateTeam2v2Roster(room.slots);
      if (!check.ok) {
        return { ok: false, error: check.reason };
      }
    }

    room.game = GameEngine.createInitialState(room.slots, room.config);
    room.status = 'playing';
    room.lastObservedEventSeq = 0;
    room.animReadyAt = 0;
    this.broadcastRoom(room);
    this.scheduleTimers(room);
    return { ok: true };
  }

  /** 返回大厅准备下一局 */
  public restartToLobby(socketId: string): { ok: boolean; error?: string } {
    const ctx = this.getSocketContext(socketId);
    if (!ctx) return { ok: false, error: '未加入房间' };
    const { room, slotId } = ctx;
    if (!room.slots.find((s) => s.slotId === slotId)?.isHost) {
      return { ok: false, error: '只有房主可以重开对局' };
    }

    if (room.aiTimer) clearTimeout(room.aiTimer);
    if (room.timeoutTimer) clearTimeout(room.timeoutTimer);
    room.aiTimer = null;
    room.timeoutTimer = null;
    room.lastObservedEventSeq = 0;
    room.animReadyAt = 0;
    room.game = null;
    room.status = 'lobby';
    this.broadcastRoom(room);
    return { ok: true };
  }

  /** 执行局内玩家动作 */
  public handleGameAction(
    socketId: string,
    action: GameActionPayload
  ): { ok: boolean; error?: string } {
    const ctx = this.getSocketContext(socketId);
    if (!ctx) return { ok: false, error: '未加入任何房间' };
    const { room, slotId } = ctx;
    if (!room.game || room.status !== 'playing') {
      return { ok: false, error: '对局尚未开始或已结束' };
    }

    const engine = new GameEngine(room.game);
    const res = engine.handleAction(slotId, action);
    if (!res.ok) return res;

    if (room.game.phase === 'GAME_OVER') {
      this.finalizeFinishedGame(room);
    }
    this.broadcastRoom(room);
    this.scheduleTimers(room);
    return { ok: true };
  }

  /** 终局统一落库积分（防重复结算） */
  private finalizeFinishedGame(room: InternalRoom): void {
    room.status = 'finished';
    if (!room.game || room.game.scoreRewards) return;
    if (this.profileStore) {
      room.game.scoreRewards = this.profileStore.recordMatchResult(room.roomId, room.game);
    }
  }

  /** 发送互动表情气泡 */
  public sendEmote(socketId: string, emoji: string): void {
    const ctx = this.getSocketContext(socketId);
    if (!ctx) return;
    const slot = ctx.room.slots.find((s) => s.slotId === ctx.slotId);
    if (!slot || !this.onEmote) return;
    this.onEmote(ctx.room.roomId, {
      playerId: slot.slotId,
      name: slot.name,
      emoji: emoji.slice(0, 8),
    });
  }

  /** 触发状态广播 */
  private broadcastRoom(room: InternalRoom): void {
    this.onStateChange(this.toPublicRoom(room));
  }

  private toPublicRoom(room: InternalRoom): RoomState {
    return {
      roomId: room.roomId,
      status: room.status,
      config: room.config,
      slots: room.slots,
      spectatorCount: room.spectatorSockets.size,
      game: room.game,
      createdAt: room.createdAt,
    };
  }

  /** 调度 AI 自动行动与真人超时自动托管 */
  private scheduleTimers(room: InternalRoom): void {
    if (room.aiTimer) {
      clearTimeout(room.aiTimer);
      room.aiTimer = null;
    }
    if (room.timeoutTimer) {
      clearTimeout(room.timeoutTimer);
      room.timeoutTimer = null;
    }

    const game = room.game;
    if (!game || game.phase === 'GAME_OVER') return;

    const now = Date.now();
    const speed = game.config.aiSpeed || 1;
    // 仅统计尚未计入过的新演出事件，避免 AI 连续购物/操作时重复累加旧骰子和走步耗时
    if (game.phase !== 'PREP_SHOP') {
      const stepMs = Math.max(210, Math.round(380 / speed));
      const normalDiceWaitMs = Math.max(560, Math.round(1080 / speed));
      const gambleSpeed = Math.min(2, Math.max(1, speed));
      const gambleDiceWaitMs =
        Math.max(420, Math.round(760 / gambleSpeed)) +
        Math.max(580, Math.round(920 / gambleSpeed)) +
        Math.max(760, Math.round(1150 / gambleSpeed));
      const cardWaitMs = Math.max(1500, Math.round(2500 / Math.min(2, Math.max(1, speed))));
      let newAnimMs = 0;
      let maxSeqSeen = room.lastObservedEventSeq;

      if (game.lastDice && game.lastDice.seq > room.lastObservedEventSeq) {
        newAnimMs += game.lastDice.gamble ? gambleDiceWaitMs : normalDiceWaitMs;
        maxSeqSeen = Math.max(maxSeqSeen, game.lastDice.seq);
      }
      if (game.lastWalk && game.lastWalk.seq > room.lastObservedEventSeq) {
        const steps = Math.max(0, game.lastWalk.path.length - 1);
        if (steps > 0) {
          newAnimMs += (steps - 1) * stepMs + Math.max(340, stepMs) + 220;
        }
        maxSeqSeen = Math.max(maxSeqSeen, game.lastWalk.seq);
      }
      if (game.lastFlightBatch && game.lastFlightBatch.length > 0) {
        for (const f of game.lastFlightBatch) {
          if (f.seq > room.lastObservedEventSeq) {
            newAnimMs += f.durationMs + 150;
            maxSeqSeen = Math.max(maxSeqSeen, f.seq);
          }
        }
      } else if (game.lastFlight && game.lastFlight.seq > room.lastObservedEventSeq) {
        newAnimMs += game.lastFlight.durationMs + 150;
        maxSeqSeen = Math.max(maxSeqSeen, game.lastFlight.seq);
      }
      if (game.lastEventCard && game.lastEventCard.seq > room.lastObservedEventSeq) {
        newAnimMs += cardWaitMs;
        maxSeqSeen = Math.max(maxSeqSeen, game.lastEventCard.seq);
      }
      if (game.lastFateSpin && game.lastFateSpin.seq > room.lastObservedEventSeq) {
        const effSpeed = Math.min(2, Math.max(1, speed));
        const fateWaitMs =
          Math.max(1250, Math.round(1950 / effSpeed)) +
          Math.max(420, Math.round(620 / effSpeed)) +
          Math.max(1650, Math.round(2550 / effSpeed)) +
          120;
        newAnimMs += fateWaitMs;
        maxSeqSeen = Math.max(maxSeqSeen, game.lastFateSpin.seq);
      }

      room.lastObservedEventSeq = maxSeqSeen;
      if (newAnimMs > 0) {
        room.animReadyAt = Math.max(room.animReadyAt, now + Math.min(9500, newAnimMs));
      }
    }

    const remainingAnimMs = Math.max(0, room.animReadyAt - now);

    // 判断当前是否轮到 AI 行动，并按阶段区分思考节奏（开局整备与商店内连续采购无需久等）
    const needsAI = this.findPendingAIAction(game);
    if (needsAI) {
      const isShopAction =
        needsAI.action.type === 'SHOP_BUY' ||
        needsAI.action.type === 'SHOP_SELL' ||
        needsAI.action.type === 'SHOP_REFRESH' ||
        needsAI.action.type === 'SHOP_DONE';
      const baseGapMs =
        game.phase === 'PREP_SHOP'
          ? Math.max(70, Math.round(110 / speed))
          : needsAI.action.type === 'SPIN_FATE'
          ? Math.max(420, Math.round(780 / speed))
          : isShopAction
          ? Math.max(120, Math.round(200 / speed))
          : Math.max(220, Math.round(450 / speed));
      const aiDelay = Math.max(baseGapMs, remainingAnimMs + Math.round(120 / speed));

      room.aiTimer = setTimeout(() => {
        const currentGame = room.game;
        if (!currentGame || currentGame.phase === 'GAME_OVER') return;
        const engine = new GameEngine(currentGame);
        const res = engine.handleAction(needsAI.playerId, needsAI.action);
        if (res.ok) {
          if (engine.state.phase === 'GAME_OVER') this.finalizeFinishedGame(room);
          this.broadcastRoom(room);
          this.scheduleTimers(room);
        }
      }, aiDelay);
    }

    // 真人操作超时保护（如果配置了 turnTimeoutSeconds > 0）
    if (game.turnDeadlineAt && game.config.turnTimeoutSeconds > 0) {
      const waitMs = Math.max(500, game.turnDeadlineAt - Date.now() + 200);
      room.timeoutTimer = setTimeout(() => {
        const currentGame = room.game;
        if (!currentGame || currentGame.phase === 'GAME_OVER') return;
        const autoDecision = this.findTimeoutAutoAction(currentGame);
        if (!autoDecision) return;
        const engine = new GameEngine(currentGame);
        const res = engine.handleAction(autoDecision.playerId, autoDecision.action);
        if (res.ok) {
          if (engine.state.phase === 'GAME_OVER') this.finalizeFinishedGame(room);
          this.broadcastRoom(room);
          this.scheduleTimers(room);
        }
      }, waitMs);
    }
  }

  private findPendingAIAction(game: GameState) {
    if (game.phase === 'PREP_SHOP') {
      const ai = game.players.find((p) => p.isAI && !p.prepReady);
      if (ai) return AIController.decideAction(game, ai.id);
      return null;
    }
    if (game.phase === 'TURN_ACTION') {
      const cur = game.players[game.currentPlayerIndex];
      if (cur?.isAI) return AIController.decideAction(game, cur.id);
      return null;
    }
    if (game.pendingAction && 'playerId' in game.pendingAction) {
      const actor = game.players.find((p) => p.id === (game.pendingAction as { playerId: string }).playerId);
      if (actor?.isAI) return AIController.decideAction(game, actor.id);
    }
    return null;
  }

  private findTimeoutAutoAction(game: GameState) {
    if (game.phase === 'PREP_SHOP') {
      const unready = game.players.find((p) => !p.prepReady);
      if (unready) return { playerId: unready.id, action: { type: 'SHOP_DONE' } as GameActionPayload };
      return null;
    }
    if (game.phase === 'TURN_ACTION') {
      const cur = game.players[game.currentPlayerIndex];
      if (cur) return AIController.decideAction(game, cur.id);
    }
    if (game.pendingAction && 'playerId' in game.pendingAction) {
      const pid = (game.pendingAction as { playerId: string }).playerId;
      return AIController.decideAction(game, pid);
    }
    return null;
  }
}

export { AI_PERSONALITY_META, HAZARD_EVENT_MAP };
