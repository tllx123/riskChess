import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_GAME_CONFIG, PLAYER_COLORS, type RoomSlot } from '@risk-chess/shared';
import { GameEngine } from '../../engine/GameEngine.js';
import { ProfileStore, sanitizeAvatarImage } from '../ProfileStore.js';

const tempFiles: string[] = [];

function createTempStore(): ProfileStore {
  const dbFile = path.join(
    os.tmpdir(),
    `risk-chess-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
  );
  tempFiles.push(dbFile);
  return new ProfileStore(dbFile);
}

afterEach(() => {
  for (const f of tempFiles.splice(0, tempFiles.length)) {
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(f + suffix)) fs.unlinkSync(f + suffix);
      } catch {
        // 忽略清理锁定
      }
    }
  }
});

describe('ProfileStore 玩家档案记住、自定义头像与积分排行榜', () => {
  it('按 IP 记住昵称、Emoji 与合法自定义静态头像，且过滤非法头像', () => {
    const store = createTempStore();
    const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    expect(sanitizeAvatarImage(validPng)).toBe(validPng);
    expect(sanitizeAvatarImage('data:image/gif;base64,R0lGODlh')).toBeUndefined();

    const saved = store.saveProfileByIp('::ffff:192.168.1.88', {
      nickname: '秘境船长',
      avatarEmoji: '🧭',
      avatarImage: validPng,
    });
    expect(saved.ip).toBe('192.168.1.88');
    expect(saved.nickname).toBe('秘境船长');
    expect(saved.avatarImage).toBe(validPng);

    const fetched = store.getProfileByIp('192.168.1.88');
    expect(fetched.nickname).toBe('秘境船长');
    expect(fetched.avatarEmoji).toBe('🧭');
    expect(fetched.avatarImage).toBe(validPng);

    // 支持清空图片回退 Emoji
    const cleared = store.saveProfileByIp('192.168.1.88', { avatarImage: null });
    expect(cleared.avatarImage).toBeNull();
    store.close();
  });

  it('终局按开局人数结算名次积分并正确聚合全服/今日排行榜', () => {
    const store = createTempStore();
    const slots: RoomSlot[] = [
      { slotId: 'p1', name: '冠军旅人', avatar: '🧭', color: PLAYER_COLORS[0], isAI: false, aiPersonality: 'steady', isHost: true, connected: true },
      { slotId: 'p2', name: '亚军游侠', avatar: '🧝', color: PLAYER_COLORS[1], isAI: false, aiPersonality: 'steady', isHost: false, connected: true },
      { slotId: 'p3', name: '季军机器', avatar: '🤖', color: PLAYER_COLORS[2], isAI: true, aiPersonality: 'gambler', isHost: false, connected: true },
      { slotId: 'p4', name: '殿军旅人', avatar: '🦊', color: PLAYER_COLORS[3], isAI: false, aiPersonality: 'trickster', isHost: false, connected: true },
    ];
    const state = GameEngine.createInitialState(slots, {
      ...DEFAULT_GAME_CONFIG,
      randomTurnOrder: false,
    });
    // 模拟终局排名：p1 冠军（59格），p2 亚军（42格），p3 季军（28格），p4 殿军（10格）
    state.players[0].position = state.nodes.length - 1;
    state.players[1].position = 42;
    state.players[2].position = 28;
    state.players[3].position = 10;
    state.winnerId = 'p1';
    state.phase = 'GAME_OVER';

    const rewards = store.recordMatchResult('TEST99', state);
    // 4 人局积分表：[5, 2, 1, 0]
    expect(rewards.p1).toEqual({ rank: 1, scoreEarned: 5 });
    expect(rewards.p2).toEqual({ rank: 2, scoreEarned: 2 });
    expect(rewards.p3).toEqual({ rank: 3, scoreEarned: 1 });
    expect(rewards.p4).toEqual({ rank: 4, scoreEarned: 0 });

    // 默认排行榜仅含真人玩家
    const humanBoard = store.getLeaderboard({ period: 'all', sortBy: 'score', includeAI: false });
    expect(humanBoard.map((r) => r.name)).toEqual(['冠军旅人', '亚军游侠', '殿军旅人']);
    expect(humanBoard[0].totalScore).toBe(5);
    expect(humanBoard[0].firstCount).toBe(1);

    // 勾选含 AI 与今日维度
    const todayWithAI = store.getLeaderboard({ period: 'today', sortBy: 'score', includeAI: true });
    expect(todayWithAI.length).toBe(4);
    expect(store.getRecentMatchesByName('冠军旅人', 5)[0].scoreEarned).toBe(5);
    store.close();
  });

  it('落库对局开始时间与时长，并支持 getMatchDetail 查询全员最终排名', () => {
    const store = createTempStore();
    const slots: RoomSlot[] = [
      { slotId: 'p1', name: '雪域探险家', avatar: '🧭', color: PLAYER_COLORS[0], isAI: false, aiPersonality: 'steady', isHost: true, connected: true },
      { slotId: 'p2', name: '铁盾托比', avatar: '🛡️', color: PLAYER_COLORS[1], isAI: true, aiPersonality: 'steady', isHost: false, connected: true },
      { slotId: 'p3', name: '狂飙杰克', avatar: '⚡', color: PLAYER_COLORS[2], isAI: true, aiPersonality: 'gambler', isHost: false, connected: true },
    ];
    const state = GameEngine.createInitialState(slots, {
      ...DEFAULT_GAME_CONFIG,
      boardLength: 60,
      randomTurnOrder: false,
    });

    // 模拟已开局 3 分 25 秒
    const fakeStart = Date.now() - 205_000;
    state.startedAt = fakeStart;
    state.round = 11;
    state.players[0].position = state.finishIndex;
    state.players[0].cash = 1240;
    state.players[0].stats.hazardsCountered = 4;
    state.players[0].stats.shortcutsTaken = 2;
    state.players[1].position = 36;
    state.players[1].cash = 600;
    state.players[1].stats.slidesTaken = 1;
    state.players[2].position = 18;
    state.players[2].stats.returnedToStartCount = 2;
    state.winnerId = 'p1';
    state.phase = 'GAME_OVER';

    store.recordMatchResult('ROOM88', state);

    const recent = store.getRecentMatchesByName('雪域探险家', 5);
    expect(recent).toHaveLength(1);
    expect(recent[0].startedAt).toBe(fakeStart);
    expect(recent[0].durationMs).toBeGreaterThanOrEqual(205_000);
    expect(recent[0].boardLength).toBe(60);

    const detail = store.getMatchDetail(recent[0].matchId);
    expect(detail).not.toBeNull();
    expect(detail?.roomId).toBe('ROOM88');
    expect(detail?.roundCount).toBe(11);
    expect(detail?.playerCount).toBe(3);
    expect(detail?.boardLength).toBe(60);
    expect(detail?.winnerName).toBe('雪域探险家');
    expect(detail?.startedAt).toBe(fakeStart);
    expect(detail?.durationMs).toBeGreaterThanOrEqual(205_000);

    expect(detail?.participants.map((p) => [p.rank, p.name, p.scoreEarned])).toEqual([
      [1, '雪域探险家', 4],
      [2, '铁盾托比', 1],
      [3, '狂飙杰克', 0],
    ]);
    expect(detail?.participants[0]).toMatchObject({
      isAI: false,
      cash: 1240,
      hazardsCountered: 4,
      shortcutsTaken: 2,
      avatarEmoji: '🧭',
      color: PLAYER_COLORS[0],
    });
    expect(detail?.participants[1]).toMatchObject({
      isAI: true,
      slidesTaken: 1,
      avatarEmoji: '🛡️',
    });
    expect(detail?.participants[2].returnedCount).toBe(2);

    expect(store.getMatchDetail(999999)).toBeNull();
    store.close();
  });

  it('兼容旧版缺少时间与拓展字段的 SQLite 数据库自动迁移升级', () => {
    const dbFile = path.join(
      os.tmpdir(),
      `risk-chess-legacy-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
    );
    tempFiles.push(dbFile);

    // 创建旧版表结构并插入一条无 started_at / duration_ms 的历史记录
    const legacyDb = new DatabaseSync(dbFile);
    legacyDb.exec(`
      CREATE TABLE match_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id TEXT NOT NULL,
        round_count INTEGER NOT NULL,
        player_count INTEGER NOT NULL,
        winner_name TEXT,
        finished_at INTEGER NOT NULL
      );
      CREATE TABLE match_participants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        is_ai INTEGER NOT NULL DEFAULT 0,
        rank INTEGER NOT NULL,
        score_earned INTEGER NOT NULL,
        position INTEGER NOT NULL,
        cash INTEGER NOT NULL,
        hazards_countered INTEGER NOT NULL DEFAULT 0,
        returned_count INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO match_records (id, room_id, round_count, player_count, winner_name, finished_at)
      VALUES (1, 'OLD001', 8, 2, '老玩家', 1700000000000);
      INSERT INTO match_participants (match_id, name, is_ai, rank, score_earned, position, cash, hazards_countered, returned_count)
      VALUES (1, '老玩家', 0, 1, 2, 59, 900, 3, 0),
             (1, '陪练AI', 1, 2, 0, 40, 500, 1, 1);
    `);
    legacyDb.close();

    const store = new ProfileStore(dbFile);
    const recent = store.getRecentMatchesByName('老玩家', 5);
    expect(recent).toHaveLength(1);
    expect(recent[0].startedAt).toBeNull();
    expect(recent[0].durationMs).toBeNull();

    const detail = store.getMatchDetail(1);
    expect(detail).not.toBeNull();
    expect(detail?.startedAt).toBeNull();
    expect(detail?.durationMs).toBeNull();
    expect(detail?.teamMode).toBe('ffa');
    expect(detail?.participants.map((p) => p.name)).toEqual(['老玩家', '陪练AI']);

    const ffaBoard = store.getLeaderboard({ teamMode: 'ffa', includeAI: true });
    expect(ffaBoard.some((r) => r.name === '老玩家')).toBe(true);
    store.close();
  });

  it('双人组队局同队共享名次与积分，并支持按 teamMode 过滤排行榜与对局详情', () => {
    const store = createTempStore();
    const slots: RoomSlot[] = [
      { slotId: 'p1', name: '红焰甲', avatar: '🔥', color: PLAYER_COLORS[0], isAI: false, aiPersonality: 'steady', isHost: true, connected: true, teamId: 'red' },
      { slotId: 'p2', name: '蓝星甲', avatar: '💠', color: PLAYER_COLORS[1], isAI: false, aiPersonality: 'steady', isHost: false, connected: true, teamId: 'blue' },
      { slotId: 'p3', name: '红焰乙', avatar: '🧙', color: PLAYER_COLORS[2], isAI: false, aiPersonality: 'steady', isHost: false, connected: true, teamId: 'red' },
      { slotId: 'p4', name: '蓝星乙', avatar: '🦊', color: PLAYER_COLORS[3], isAI: false, aiPersonality: 'gambler', isHost: false, connected: true, teamId: 'blue' },
    ];
    const teamState = GameEngine.createInitialState(slots, {
      ...DEFAULT_GAME_CONFIG,
      teamMode: 'team_2v2',
      randomTurnOrder: false,
    });
    teamState.players[0].finishedAtFinish = true;
    teamState.players[0].position = teamState.finishIndex;
    teamState.players[2].finishedAtFinish = true;
    teamState.players[2].position = teamState.finishIndex;
    teamState.players[1].position = 30;
    teamState.players[3].position = 18;
    teamState.winnerId = 'p3';
    teamState.winnerTeamId = 'red';
    teamState.phase = 'GAME_OVER';

    const teamRewards = store.recordMatchResult('TEAM01', teamState);
    // 2 支队伍：第 1 队每人共享 +4 分，第 2 队 0 分
    expect(teamRewards.p1).toEqual({ rank: 1, scoreEarned: 4 });
    expect(teamRewards.p3).toEqual({ rank: 1, scoreEarned: 4 });
    expect(teamRewards.p2).toEqual({ rank: 2, scoreEarned: 0 });
    expect(teamRewards.p4).toEqual({ rank: 2, scoreEarned: 0 });

    // 再记一局混战，测试筛选隔离
    const ffaSlots: RoomSlot[] = [
      { slotId: 'f1', name: '混战冠军', avatar: '🧭', color: PLAYER_COLORS[0], isAI: false, aiPersonality: 'steady', isHost: true, connected: true },
      { slotId: 'f2', name: '蓝星甲', avatar: '💠', color: PLAYER_COLORS[1], isAI: false, aiPersonality: 'steady', isHost: false, connected: true },
    ];
    const ffaState = GameEngine.createInitialState(ffaSlots, { ...DEFAULT_GAME_CONFIG, randomTurnOrder: false });
    ffaState.players[0].position = ffaState.finishIndex;
    ffaState.players[1].position = 20;
    ffaState.winnerId = 'f1';
    ffaState.phase = 'GAME_OVER';
    store.recordMatchResult('FFA01', ffaState);

    const teamBoard = store.getLeaderboard({ teamMode: 'team_2v2' });
    expect(teamBoard.map((r) => r.name)).toContain('红焰甲');
    expect(teamBoard.map((r) => r.name)).not.toContain('混战冠军');

    const ffaBoard = store.getLeaderboard({ teamMode: 'ffa' });
    expect(ffaBoard.map((r) => r.name)).toContain('混战冠军');
    expect(ffaBoard.map((r) => r.name)).not.toContain('红焰甲');

    const recent = store.getRecentMatchesByName('红焰甲', 5);
    expect(recent[0].teamMode).toBe('team_2v2');
    expect(recent[0].teamId).toBe('red');

    const detail = store.getMatchDetail(recent[0].matchId);
    expect(detail?.teamMode).toBe('team_2v2');
    expect(detail?.participants.map((p) => [p.teamId, p.rank, p.scoreEarned])).toEqual([
      ['red', 1, 4],
      ['red', 1, 4],
      ['blue', 2, 0],
      ['blue', 2, 0],
    ]);
    store.close();
  });
});
