import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  getRankRewardScore,
  type GameState,
  type LeaderboardPeriod,
  type LeaderboardSortBy,
  type PlayerHistoryRecord,
  type PlayerProfileInfo,
  type RecentMatchItem,
} from '@risk-chess/shared';

const AVATAR_IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;
const MAX_AVATAR_IMAGE_CHARS = 65536;

export const DEFAULT_DB_PATH = path.resolve(process.cwd(), 'apps/server/data/risk-chess.db');

/** 校验并清洗自定义静态头像 DataURL；不合法或超限返回 undefined */
export function sanitizeAvatarImage(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_AVATAR_IMAGE_CHARS) return undefined;
  if (!AVATAR_IMAGE_DATA_URL_RE.test(trimmed)) return undefined;
  return trimmed;
}

/** 规范化客户端请求 IP（兼容 IPv6 映射地址与代理链） */
export function normalizeClientIp(raw?: string | string[] | null): string {
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (!first) return 'unknown';
  let ip = first.split(',')[0].trim();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (ip === '::1') ip = '127.0.0.1';
  return ip || 'unknown';
}

interface StoredIpRow {
  ip: string;
  nickname: string | null;
  avatar_emoji: string | null;
  avatar_image: string | null;
  updated_at: number;
}

interface PlayerStatRow {
  name: string;
  is_ai: number;
  total_score: number;
  games_played: number;
  first_count: number;
  second_count: number;
  third_count: number;
  last_score_gain: number;
  avatar_emoji: string | null;
  avatar_image: string | null;
  updated_at: number;
}

/**
 * 基于 SQLite 的玩家档案、头像持久化与终局积分排行榜存储。
 */
export class ProfileStore {
  private db: DatabaseSync;

  constructor(dbPath: string = DEFAULT_DB_PATH) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS ip_profiles (
        ip TEXT PRIMARY KEY,
        nickname TEXT,
        avatar_emoji TEXT,
        avatar_image TEXT,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS player_stats (
        name TEXT PRIMARY KEY,
        is_ai INTEGER NOT NULL DEFAULT 0,
        total_score INTEGER NOT NULL DEFAULT 0,
        games_played INTEGER NOT NULL DEFAULT 0,
        first_count INTEGER NOT NULL DEFAULT 0,
        second_count INTEGER NOT NULL DEFAULT 0,
        third_count INTEGER NOT NULL DEFAULT 0,
        last_score_gain INTEGER NOT NULL DEFAULT 0,
        avatar_emoji TEXT,
        avatar_image TEXT,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS match_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id TEXT NOT NULL,
        round_count INTEGER NOT NULL,
        player_count INTEGER NOT NULL,
        winner_name TEXT,
        finished_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS match_participants (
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

      CREATE INDEX IF NOT EXISTS idx_match_finished_at ON match_records(finished_at);
      CREATE INDEX IF NOT EXISTS idx_part_name ON match_participants(name);
      CREATE INDEX IF NOT EXISTS idx_part_match ON match_participants(match_id);
    `);
  }

  public close(): void {
    this.db.close();
  }

  /** 按客户端 IP 读取记住的用户名、头像与战绩 */
  public getProfileByIp(ip: string): PlayerProfileInfo {
    const cleanIp = normalizeClientIp(ip);
    const row = this.db
      .prepare('SELECT ip, nickname, avatar_emoji, avatar_image, updated_at FROM ip_profiles WHERE ip = ?')
      .get(cleanIp) as StoredIpRow | undefined;

    const nickname = row?.nickname ?? null;
    const history = nickname ? this.getPlayerStatsByName(nickname) : null;

    return {
      ip: cleanIp,
      nickname,
      avatarEmoji: row?.avatar_emoji ?? history?.avatarEmoji ?? null,
      avatarImage: row?.avatar_image ?? history?.avatarImage ?? null,
      history,
    };
  }

  /** 按客户端 IP 保存/更新昵称、Emoji 与自定义头像 */
  public saveProfileByIp(
    ip: string,
    payload: { nickname?: string | null; avatarEmoji?: string | null; avatarImage?: string | null }
  ): PlayerProfileInfo {
    const cleanIp = normalizeClientIp(ip);
    const existing = this.db
      .prepare('SELECT ip, nickname, avatar_emoji, avatar_image, updated_at FROM ip_profiles WHERE ip = ?')
      .get(cleanIp) as StoredIpRow | undefined;

    const nextName =
      payload.nickname !== undefined
        ? (payload.nickname ?? '').trim().slice(0, 16) || null
        : existing?.nickname ?? null;
    const nextEmoji =
      payload.avatarEmoji !== undefined
        ? payload.avatarEmoji || null
        : existing?.avatar_emoji ?? null;
    const nextImage =
      payload.avatarImage === null
        ? null
        : payload.avatarImage !== undefined
        ? sanitizeAvatarImage(payload.avatarImage) ?? existing?.avatar_image ?? null
        : existing?.avatar_image ?? null;

    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO ip_profiles (ip, nickname, avatar_emoji, avatar_image, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(ip) DO UPDATE SET
           nickname = excluded.nickname,
           avatar_emoji = excluded.avatar_emoji,
           avatar_image = excluded.avatar_image,
           updated_at = excluded.updated_at`
      )
      .run(cleanIp, nextName, nextEmoji, nextImage, now);

    // 若该玩家在积分表里已有记录，同步刷新其展示头像
    if (nextName) {
      this.db
        .prepare(
          `UPDATE player_stats
           SET avatar_emoji = COALESCE(?, avatar_emoji),
               avatar_image = ?,
               updated_at = ?
           WHERE name = ?`
        )
        .run(nextEmoji, nextImage, now, nextName);
    }

    return this.getProfileByIp(cleanIp);
  }

  public getPlayerStatsByName(name: string): PlayerHistoryRecord | null {
    const row = this.db
      .prepare('SELECT * FROM player_stats WHERE name = ?')
      .get(name) as PlayerStatRow | undefined;
    if (!row) return null;
    return this.mapStatRow(row);
  }

  /** 结算并落库一局已完成对局的积分与明细，返回每位玩家获得的积分映射 */
  public recordMatchResult(
    roomId: string,
    game: GameState
  ): Record<string, { rank: number; scoreEarned: number }> {
    const ranked = [...game.players].sort((a, b) => {
      if (a.id === game.winnerId) return -1;
      if (b.id === game.winnerId) return 1;
      const ra = game.nodes[a.position]?.progressRank ?? a.position;
      const rb = game.nodes[b.position]?.progressRank ?? b.position;
      if (rb !== ra) return rb - ra;
      return b.cash - a.cash;
    });

    const playerCount = game.players.length;
    const now = Date.now();
    const winnerName = ranked[0]?.name ?? null;
    const rewards: Record<string, { rank: number; scoreEarned: number }> = {};

    const insertMatch = this.db.prepare(
      'INSERT INTO match_records (room_id, round_count, player_count, winner_name, finished_at) VALUES (?, ?, ?, ?, ?)'
    );
    const matchInfo = insertMatch.run(roomId, game.round, playerCount, winnerName, now);
    const matchId = Number(matchInfo.lastInsertRowid);

    const insertPart = this.db.prepare(
      `INSERT INTO match_participants
       (match_id, name, is_ai, rank, score_earned, position, cash, hazards_countered, returned_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const upsertStat = this.db.prepare(
      `INSERT INTO player_stats
       (name, is_ai, total_score, games_played, first_count, second_count, third_count, last_score_gain, avatar_emoji, avatar_image, updated_at)
       VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET
         is_ai = excluded.is_ai,
         total_score = total_score + excluded.total_score,
         games_played = games_played + 1,
         first_count = first_count + excluded.first_count,
         second_count = second_count + excluded.second_count,
         third_count = third_count + excluded.third_count,
         last_score_gain = excluded.last_score_gain,
         avatar_emoji = COALESCE(excluded.avatar_emoji, avatar_emoji),
         avatar_image = COALESCE(excluded.avatar_image, avatar_image),
         updated_at = excluded.updated_at`
    );

    ranked.forEach((p, idx) => {
      const rank = idx + 1;
      const scoreEarned = getRankRewardScore(rank, playerCount);
      rewards[p.id] = { rank, scoreEarned };

      insertPart.run(
        matchId,
        p.name,
        p.isAI ? 1 : 0,
        rank,
        scoreEarned,
        Math.round(game.nodes[p.position]?.progressRank ?? p.position),
        p.cash,
        p.stats.hazardsCountered,
        p.stats.returnedToStartCount
      );

      upsertStat.run(
        p.name,
        p.isAI ? 1 : 0,
        scoreEarned,
        rank === 1 ? 1 : 0,
        rank === 2 ? 1 : 0,
        rank === 3 ? 1 : 0,
        scoreEarned,
        p.avatar,
        p.avatarImage ?? null,
        now
      );
    });

    return rewards;
  }

  /** 按时间范围与排序维度返回积分排行榜 */
  public getLeaderboard(options?: {
    period?: LeaderboardPeriod;
    sortBy?: LeaderboardSortBy;
    includeAI?: boolean;
    limit?: number;
  }): PlayerHistoryRecord[] {
    const period = options?.period ?? 'all';
    const sortBy = options?.sortBy ?? 'score';
    const includeAI = options?.includeAI ?? false;
    const limit = Math.max(1, Math.min(100, options?.limit ?? 50));

    let rows: PlayerHistoryRecord[];

    if (period === 'all') {
      const sql = includeAI
        ? 'SELECT * FROM player_stats'
        : 'SELECT * FROM player_stats WHERE is_ai = 0';
      const rawRows = this.db.prepare(sql).all() as unknown as PlayerStatRow[];
      rows = rawRows.map((r) => this.mapStatRow(r));
    } else {
      const minTime = this.getPeriodStartMs(period);
      const aiFilter = includeAI ? '' : 'AND mp.is_ai = 0';
      const aggRows = this.db
        .prepare(
          `SELECT
             mp.name AS name,
             MAX(mp.is_ai) AS is_ai,
             SUM(mp.score_earned) AS total_score,
             COUNT(*) AS games_played,
             SUM(CASE WHEN mp.rank = 1 THEN 1 ELSE 0 END) AS first_count,
             SUM(CASE WHEN mp.rank = 2 THEN 1 ELSE 0 END) AS second_count,
             SUM(CASE WHEN mp.rank = 3 THEN 1 ELSE 0 END) AS third_count,
             MAX(mr.finished_at) AS updated_at,
             ps.avatar_emoji AS avatar_emoji,
             ps.avatar_image AS avatar_image,
             COALESCE(ps.last_score_gain, 0) AS last_score_gain
           FROM match_participants mp
           JOIN match_records mr ON mp.match_id = mr.id
           LEFT JOIN player_stats ps ON ps.name = mp.name
           WHERE mr.finished_at >= ? ${aiFilter}
           GROUP BY mp.name`
        )
        .all(minTime) as unknown as PlayerStatRow[];
      rows = aggRows.map((r) => this.mapStatRow(r));
    }

    rows.sort((a, b) => {
      if (sortBy === 'wins') {
        if (b.firstCount !== a.firstCount) return b.firstCount - a.firstCount;
        return b.totalScore - a.totalScore;
      }
      if (sortBy === 'winRate') {
        const ra = a.gamesPlayed > 0 ? a.firstCount / a.gamesPlayed : 0;
        const rb = b.gamesPlayed > 0 ? b.firstCount / b.gamesPlayed : 0;
        if (rb !== ra) return rb - ra;
        return b.totalScore - a.totalScore;
      }
      if (sortBy === 'avgScore') {
        const aa = a.gamesPlayed > 0 ? a.totalScore / a.gamesPlayed : 0;
        const ab = b.gamesPlayed > 0 ? b.totalScore / b.gamesPlayed : 0;
        if (ab !== aa) return ab - aa;
        return b.totalScore - a.totalScore;
      }
      if (sortBy === 'games') {
        if (b.gamesPlayed !== a.gamesPlayed) return b.gamesPlayed - a.gamesPlayed;
        return b.totalScore - a.totalScore;
      }
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      if (b.firstCount !== a.firstCount) return b.firstCount - a.firstCount;
      return b.gamesPlayed - a.gamesPlayed;
    });

    return rows.slice(0, limit);
  }

  /** 查询某玩家近期对局明细 */
  public getRecentMatchesByName(name: string, limit = 10): RecentMatchItem[] {
    const cleanName = name.trim();
    if (!cleanName) return [];
    const rows = this.db
      .prepare(
        `SELECT
           mr.id AS matchId,
           mr.room_id AS roomId,
           mr.round_count AS roundCount,
           mr.player_count AS playerCount,
           mr.winner_name AS winnerName,
           mr.finished_at AS finishedAt,
           mp.rank AS rank,
           mp.score_earned AS scoreEarned,
           mp.position AS position,
           mp.cash AS cash,
           mp.hazards_countered AS hazardsCountered,
           mp.returned_count AS returnedCount
         FROM match_participants mp
         JOIN match_records mr ON mp.match_id = mr.id
         WHERE mp.name = ?
         ORDER BY mr.finished_at DESC
         LIMIT ?`
      )
      .all(cleanName, limit) as unknown as RecentMatchItem[];
    return rows;
  }

  private getPeriodStartMs(period: Exclude<LeaderboardPeriod, 'all'>): number {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (period === 'today') return startOfToday;
    if (period === 'last7d') return startOfToday - 6 * 86400 * 1000;
    return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  }

  private mapStatRow(row: PlayerStatRow): PlayerHistoryRecord {
    return {
      name: row.name,
      isAI: Boolean(row.is_ai),
      totalScore: Number(row.total_score ?? 0),
      gamesPlayed: Number(row.games_played ?? 0),
      firstCount: Number(row.first_count ?? 0),
      secondCount: Number(row.second_count ?? 0),
      thirdCount: Number(row.third_count ?? 0),
      lastScoreGain: Number(row.last_score_gain ?? 0),
      avatarEmoji: row.avatar_emoji,
      avatarImage: row.avatar_image,
      updatedAt: Number(row.updated_at ?? 0),
    };
  }
}
