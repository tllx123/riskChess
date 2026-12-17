import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
});
