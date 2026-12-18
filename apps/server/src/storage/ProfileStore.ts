import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  getRankRewardScore,
  getTeamRankRewardScore,
  type GameState,
  type LeaderboardPeriod,
  type LeaderboardSortBy,
  type LeaderboardTeamModeFilter,
  type MatchDetailRecord,
  type MatchParticipantDetail,
  type PlayerHistoryRecord,
  type PlayerProfileInfo,
  type PlayerState,
  type RecentMatchItem,
  type TeamId,
  type TeamMode,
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
        team_mode TEXT NOT NULL DEFAULT 'ffa',
        winner_name TEXT,
        started_at INTEGER,
        duration_ms INTEGER,
        board_length INTEGER,
        finished_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS match_participants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        is_ai INTEGER NOT NULL DEFAULT 0,
        team_id TEXT,
        rank INTEGER NOT NULL,
        score_earned INTEGER NOT NULL,
        position INTEGER NOT NULL,
        cash INTEGER NOT NULL,
        hazards_countered INTEGER NOT NULL DEFAULT 0,
        returned_count INTEGER NOT NULL DEFAULT 0,
        avatar_emoji TEXT,
        avatar_image TEXT,
        color TEXT,
        slides_taken INTEGER NOT NULL DEFAULT 0,
        shortcuts_taken INTEGER NOT NULL DEFAULT 0,
        items_bought INTEGER NOT NULL DEFAULT 0,
        sabotages_used INTEGER NOT NULL DEFAULT 0,
        total_steps_moved INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_match_finished_at ON match_records(finished_at);
      CREATE INDEX IF NOT EXISTS idx_part_name ON match_participants(name);
      CREATE INDEX IF NOT EXISTS idx_part_match ON match_participants(match_id);
    `);

    // 兼容旧版库自动补齐新增列
    this.ensureColumn('match_records', 'team_mode', "TEXT NOT NULL DEFAULT 'ffa'");
    this.ensureColumn('match_records', 'started_at', 'INTEGER');
    this.ensureColumn('match_records', 'duration_ms', 'INTEGER');
    this.ensureColumn('match_records', 'board_length', 'INTEGER');

    this.ensureColumn('match_participants', 'team_id', 'TEXT');
    this.ensureColumn('match_participants', 'avatar_emoji', 'TEXT');
    this.ensureColumn('match_participants', 'avatar_image', 'TEXT');
    this.ensureColumn('match_participants', 'color', 'TEXT');
    this.ensureColumn('match_participants', 'slides_taken', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('match_participants', 'shortcuts_taken', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('match_participants', 'items_bought', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('match_participants', 'sabotages_used', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('match_participants', 'total_steps_moved', 'INTEGER NOT NULL DEFAULT 0');
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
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
    const isTeamMode = game.config?.teamMode === 'team_2v2';
    const playerCount = game.players.length;
    const now = Date.now();
    const startedAt =
      typeof game.startedAt === 'number' && Number.isFinite(game.startedAt) && game.startedAt > 0
        ? game.startedAt
        : game.logs[0]?.timestamp && game.logs[0].timestamp > 0
          ? game.logs[0].timestamp
          : now;
    const durationMs = Math.max(0, now - startedAt);
    const boardLength = game.config?.boardLength ?? null;
    const teamMode: TeamMode = isTeamMode ? 'team_2v2' : 'ffa';

    const getProg = (p: PlayerState) => game.nodes[p.position]?.progressRank ?? p.position;

    let rankedEntries: Array<{ player: PlayerState; rank: number; scoreEarned: number }> = [];
    let winnerName: string | null = null;

    if (isTeamMode) {
      const teamMap = new Map<TeamId, PlayerState[]>();
      for (const p of game.players) {
        const tid = (p.teamId ?? 'red') as TeamId;
        const arr = teamMap.get(tid) ?? [];
        arr.push(p);
        teamMap.set(tid, arr);
      }

      const sortedTeams = [...teamMap.entries()]
        .map(([teamId, members]) => {
          const sortedMembers = [...members].sort((a, b) => {
            if (Boolean(a.finishedAtFinish) !== Boolean(b.finishedAtFinish)) {
              return a.finishedAtFinish ? -1 : 1;
            }
            const pb = getProg(b);
            const pa = getProg(a);
            if (pb !== pa) return pb - pa;
            return b.cash - a.cash;
          });
          const isWinTeam = game.winnerTeamId ? teamId === game.winnerTeamId : sortedMembers.some((m) => m.id === game.winnerId);
          const finishedCount = members.filter((m) => m.finishedAtFinish || m.position === game.finishIndex).length;
          const sumProgress = members.reduce((s, m) => s + getProg(m), 0);
          const maxProgress = Math.max(...members.map((m) => getProg(m)));
          const sumCash = members.reduce((s, m) => s + m.cash, 0);
          return { teamId, sortedMembers, isWinTeam, finishedCount, sumProgress, maxProgress, sumCash };
        })
        .sort(
          (a, b) =>
            (a.isWinTeam === b.isWinTeam ? 0 : a.isWinTeam ? -1 : 1) ||
            b.finishedCount - a.finishedCount ||
            b.sumProgress - a.sumProgress ||
            b.maxProgress - a.maxProgress ||
            b.sumCash - a.sumCash
        );

      const teamCount = sortedTeams.length;
      sortedTeams.forEach((team, tIdx) => {
        const teamRank = tIdx + 1;
        const sharedScore = getTeamRankRewardScore(teamRank, teamCount);
        for (const member of team.sortedMembers) {
          rankedEntries.push({ player: member, rank: teamRank, scoreEarned: sharedScore });
        }
      });
      winnerName = sortedTeams[0]?.sortedMembers.map((m) => m.name).join(' & ') ?? null;
    } else {
      const ranked = [...game.players].sort((a, b) => {
        if (a.id === game.winnerId) return -1;
        if (b.id === game.winnerId) return 1;
        const ra = getProg(a);
        const rb = getProg(b);
        if (rb !== ra) return rb - ra;
        return b.cash - a.cash;
      });
      rankedEntries = ranked.map((player, idx) => {
        const rank = idx + 1;
        return { player, rank, scoreEarned: getRankRewardScore(rank, playerCount) };
      });
      winnerName = ranked[0]?.name ?? null;
    }

    const rewards: Record<string, { rank: number; scoreEarned: number }> = {};

    const insertMatch = this.db.prepare(
      `INSERT INTO match_records
       (room_id, round_count, player_count, team_mode, winner_name, started_at, duration_ms, board_length, finished_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const matchInfo = insertMatch.run(
      roomId,
      game.round,
      playerCount,
      teamMode,
      winnerName,
      startedAt,
      durationMs,
      boardLength,
      now
    );
    const matchId = Number(matchInfo.lastInsertRowid);

    const insertPart = this.db.prepare(
      `INSERT INTO match_participants
       (match_id, name, is_ai, team_id, rank, score_earned, position, cash, hazards_countered, returned_count,
        avatar_emoji, avatar_image, color, slides_taken, shortcuts_taken, items_bought, sabotages_used, total_steps_moved)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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

    for (const { player: p, rank, scoreEarned } of rankedEntries) {
      rewards[p.id] = { rank, scoreEarned };

      insertPart.run(
        matchId,
        p.name,
        p.isAI ? 1 : 0,
        isTeamMode ? p.teamId ?? null : null,
        rank,
        scoreEarned,
        Math.round(getProg(p)),
        p.cash,
        p.stats.hazardsCountered,
        p.stats.returnedToStartCount,
        p.avatar ?? null,
        p.avatarImage ?? null,
        p.color ?? null,
        p.stats.slidesTaken ?? 0,
        p.stats.shortcutsTaken ?? 0,
        p.stats.itemsBought ?? 0,
        p.stats.sabotagesUsed ?? 0,
        p.stats.totalStepsMoved ?? 0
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
    }

    return rewards;
  }

  /** 按时间范围、玩法模式与排序维度返回积分排行榜 */
  public getLeaderboard(options?: {
    period?: LeaderboardPeriod;
    sortBy?: LeaderboardSortBy;
    teamMode?: LeaderboardTeamModeFilter;
    includeAI?: boolean;
    limit?: number;
  }): PlayerHistoryRecord[] {
    const period = options?.period ?? 'all';
    const sortBy = options?.sortBy ?? 'score';
    const teamMode = options?.teamMode ?? 'all';
    const includeAI = options?.includeAI ?? false;
    const limit = Math.max(1, Math.min(100, options?.limit ?? 50));

    let rows: PlayerHistoryRecord[];

    if (period === 'all' && teamMode === 'all') {
      const sql = includeAI
        ? 'SELECT * FROM player_stats'
        : 'SELECT * FROM player_stats WHERE is_ai = 0';
      const rawRows = this.db.prepare(sql).all() as unknown as PlayerStatRow[];
      rows = rawRows.map((r) => this.mapStatRow(r));
    } else {
      const minTime = period === 'all' ? 0 : this.getPeriodStartMs(period);
      const aiFilter = includeAI ? '' : 'AND mp.is_ai = 0';
      const modeFilter =
        teamMode === 'all' ? '' : `AND COALESCE(mr.team_mode, 'ffa') = ?`;
      const params: Array<number | string> = [minTime];
      if (teamMode !== 'all') params.push(teamMode);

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
           WHERE mr.finished_at >= ? ${aiFilter} ${modeFilter}
           GROUP BY mp.name`
        )
        .all(...params) as unknown as PlayerStatRow[];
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
           COALESCE(mr.team_mode, 'ffa') AS teamMode,
           mr.winner_name AS winnerName,
           mr.started_at AS startedAt,
           mr.duration_ms AS durationMs,
           mr.board_length AS boardLength,
           mr.finished_at AS finishedAt,
           mp.team_id AS teamId,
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

  /** 查询单局完整详情（含全员名次与结算快照） */
  public getMatchDetail(matchId: number): MatchDetailRecord | null {
    if (!Number.isInteger(matchId) || matchId <= 0) return null;
    const matchRow = this.db
      .prepare(
        `SELECT
           id,
           room_id,
           round_count,
           player_count,
           COALESCE(team_mode, 'ffa') AS team_mode,
           board_length,
           winner_name,
           started_at,
           duration_ms,
           finished_at
         FROM match_records
         WHERE id = ?`
      )
      .get(matchId) as
      | {
          id: number;
          room_id: string;
          round_count: number;
          player_count: number;
          team_mode: TeamMode;
          board_length: number | null;
          winner_name: string | null;
          started_at: number | null;
          duration_ms: number | null;
          finished_at: number;
        }
      | undefined;

    if (!matchRow) return null;

    const partRows = this.db
      .prepare(
        `SELECT
           mp.name AS name,
           mp.is_ai AS isAi,
           mp.team_id AS teamId,
           mp.rank AS rank,
           mp.score_earned AS scoreEarned,
           mp.position AS position,
           mp.cash AS cash,
           mp.hazards_countered AS hazardsCountered,
           mp.returned_count AS returnedCount,
           mp.slides_taken AS slidesTaken,
           mp.shortcuts_taken AS shortcutsTaken,
           mp.items_bought AS itemsBought,
           mp.sabotages_used AS sabotagesUsed,
           mp.total_steps_moved AS totalStepsMoved,
           COALESCE(mp.avatar_emoji, ps.avatar_emoji) AS avatarEmoji,
           COALESCE(mp.avatar_image, ps.avatar_image) AS avatarImage,
           mp.color AS color
         FROM match_participants mp
         LEFT JOIN player_stats ps ON ps.name = mp.name
         WHERE mp.match_id = ?
         ORDER BY mp.rank ASC, mp.id ASC`
      )
      .all(matchId) as Array<{
      name: string;
      isAi: number;
      teamId: TeamId | null;
      rank: number;
      scoreEarned: number;
      position: number;
      cash: number;
      hazardsCountered: number;
      returnedCount: number;
      slidesTaken: number;
      shortcutsTaken: number;
      itemsBought: number;
      sabotagesUsed: number;
      totalStepsMoved: number;
      avatarEmoji: string | null;
      avatarImage: string | null;
      color: string | null;
    }>;

    const participants: MatchParticipantDetail[] = partRows.map((p) => ({
      name: p.name,
      isAI: Boolean(p.isAi),
      teamId: p.teamId ?? null,
      rank: Number(p.rank),
      scoreEarned: Number(p.scoreEarned),
      position: Number(p.position),
      cash: Number(p.cash),
      hazardsCountered: Number(p.hazardsCountered ?? 0),
      returnedCount: Number(p.returnedCount ?? 0),
      slidesTaken: Number(p.slidesTaken ?? 0),
      shortcutsTaken: Number(p.shortcutsTaken ?? 0),
      itemsBought: Number(p.itemsBought ?? 0),
      sabotagesUsed: Number(p.sabotagesUsed ?? 0),
      totalStepsMoved: Number(p.totalStepsMoved ?? 0),
      avatarEmoji: p.avatarEmoji ?? null,
      avatarImage: p.avatarImage ?? null,
      color: p.color ?? null,
    }));

    return {
      matchId: Number(matchRow.id),
      roomId: matchRow.room_id,
      roundCount: Number(matchRow.round_count),
      playerCount: Number(matchRow.player_count),
      teamMode: matchRow.team_mode ?? 'ffa',
      boardLength: matchRow.board_length ?? null,
      winnerName: matchRow.winner_name ?? null,
      startedAt: matchRow.started_at ?? null,
      durationMs: matchRow.duration_ms ?? null,
      finishedAt: Number(matchRow.finished_at),
      participants,
    };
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
