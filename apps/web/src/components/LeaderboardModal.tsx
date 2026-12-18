import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LEADERBOARD_PERIOD_OPTIONS,
  LEADERBOARD_SORT_OPTIONS,
  RANK_SCORE_BY_PLAYERS,
  TEAM_META,
  getRankRewardList,
  getTeamRankRewardList,
  type LeaderboardPeriod,
  type LeaderboardSortBy,
  type LeaderboardTeamModeFilter,
  type MatchDetailRecord,
  type MatchParticipantDetail,
  type PlayerHistoryRecord,
  type RecentMatchItem,
  type TeamId,
} from '@risk-chess/shared';
import {
  ArrowLeft,
  Award,
  Bot,
  CalendarClock,
  ChevronRight,
  Crown,
  Info,
  Medal,
  RefreshCw,
  Timer,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { PlayerAvatar } from './PlayerAvatar';
import { CustomSelect } from './CustomSelect';
import {
  formatMatchDateTime,
  formatMatchDuration,
  resolveMatchDurationMs,
} from '../utils/matchTime';

interface LeaderboardModalProps {
  myName?: string | null;
  onClose: () => void;
}

const RULE_PLAYER_COUNTS = [2, 3, 4, 6, 8] as const;

/** 计算胜率百分比（整数） */
function getWinRate(record: PlayerHistoryRecord): number {
  return record.gamesPlayed > 0 ? Math.round((record.firstCount / record.gamesPlayed) * 100) : 0;
}

/** 计算场均得分文案 */
function getAvgScoreText(record: PlayerHistoryRecord): string {
  return record.gamesPlayed > 0 ? (record.totalScore / record.gamesPlayed).toFixed(1) : '0.0';
}

/** 计算进入前三名总次数 */
function getTop3Count(record: PlayerHistoryRecord): number {
  return record.firstCount + record.secondCount + record.thirdCount;
}

/** 当排序维度不是“按积分”时，返回用于在右侧高亮展示的指标胶囊 */
function getSortMetricBadge(record: PlayerHistoryRecord, sortBy: LeaderboardSortBy): string | null {
  switch (sortBy) {
    case 'wins':
      return `${record.firstCount} 冠`;
    case 'winRate':
      return `胜率 ${getWinRate(record)}%`;
    case 'avgScore':
      return `场均 ${getAvgScoreText(record)}`;
    case 'games':
      return `${record.gamesPlayed} 场`;
    case 'score':
    default:
      return null;
  }
}

/** 格式化对局结束时间戳为紧凑本地时间 */
function formatMatchTime(ms: number): string {
  if (!ms || Number.isNaN(ms)) return '';
  const date = new Date(ms);
  const now = new Date();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');

  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return `今天 ${hh}:${mm}`;
  }

  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  if (date.getFullYear() === now.getFullYear()) {
    return `${month}-${day} ${hh}:${mm}`;
  }

  return `${date.getFullYear()}-${month}-${day}`;
}

/** 大厅全服积分排行榜 & 个人近期对局战绩弹窗 */
export function LeaderboardModal({ myName, onClose }: LeaderboardModalProps) {
  const trimmedMyName = myName?.trim() || '';

  const [period, setPeriod] = useState<LeaderboardPeriod>('all');
  const [sortBy, setSortBy] = useState<LeaderboardSortBy>('score');
  const [teamModeFilter, setTeamModeFilter] = useState<LeaderboardTeamModeFilter>('all');
  const [includeAI, setIncludeAI] = useState(false);
  const [records, setRecords] = useState<PlayerHistoryRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedName, setSelectedName] = useState<string | null>(trimmedMyName || null);
  const [recentMatches, setRecentMatches] = useState<RecentMatchItem[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [mobileTab, setMobileTab] = useState<'rank' | 'matches'>('rank');

  // 单局详情二级视图状态
  const [activeMatchId, setActiveMatchId] = useState<number | null>(null);
  const [matchDetail, setMatchDetail] = useState<MatchDetailRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailReqSeqRef = useRef(0);

  // 记录用户是否主动点选过某位玩家，避免无记录的默认昵称覆盖榜单首名
  const hasManualSelectRef = useRef(false);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        period,
        sortBy,
        teamMode: teamModeFilter,
        includeAI: includeAI ? '1' : '0',
      });
      const res = await fetch(`/api/leaderboard?${qs.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as { records?: PlayerHistoryRecord[] };
        const list = data.records ?? [];
        setRecords(list);

        // 若尚未手动选人且当前选中名字不在榜单中，自动对齐到当前玩家或榜首
        setSelectedName((prev) => {
          const prevInList = Boolean(prev && list.some((r) => r.name === prev));
          if (hasManualSelectRef.current) {
            return prev;
          }
          if (prevInList) {
            return prev;
          }
          if (trimmedMyName && list.some((r) => r.name === trimmedMyName)) {
            return trimmedMyName;
          }
          if (list.length > 0) {
            return list[0].name;
          }
          return trimmedMyName || null;
        });
      }
    } finally {
      setLoading(false);
    }
  }, [includeAI, period, sortBy, teamModeFilter, trimmedMyName]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  useEffect(() => {
    if (!selectedName) {
      setRecentMatches([]);
      setMatchesLoading(false);
      return;
    }
    let cancelled = false;
    setMatchesLoading(true);
    void (async () => {
      try {
        const res = await fetch(`/api/profile/matches?name=${encodeURIComponent(selectedName)}`);
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { matches?: RecentMatchItem[] };
          setRecentMatches(data.matches ?? []);
        }
      } catch {
        // 忽略网络异常，保留空列表兜底
      } finally {
        if (!cancelled) {
          setMatchesLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedName]);

  const periodLabel =
    LEADERBOARD_PERIOD_OPTIONS.find((p) => p.value === period)?.scoreLabel ?? '积分';

  const selectedIndex = useMemo(
    () => (selectedName ? records.findIndex((r) => r.name === selectedName) : -1),
    [records, selectedName]
  );
  const selectedRecord = selectedIndex >= 0 ? records[selectedIndex] : null;

  const myRankIndex = useMemo(
    () => (trimmedMyName ? records.findIndex((r) => r.name === trimmedMyName) : -1),
    [records, trimmedMyName]
  );
  const myRecord = myRankIndex >= 0 ? records[myRankIndex] : null;

  const handleSelectPlayer = (name: string, switchMobileTab = false) => {
    hasManualSelectRef.current = true;
    setSelectedName(name);
    if (switchMobileTab) {
      setMobileTab('matches');
    }
  };

  const closeMatchDetail = () => {
    detailReqSeqRef.current += 1;
    setActiveMatchId(null);
    setMatchDetail(null);
    setDetailLoading(false);
    setDetailError(null);
  };

  const openMatchDetail = (matchId: number) => {
    const seq = ++detailReqSeqRef.current;
    setActiveMatchId(matchId);
    setMatchDetail(null);
    setDetailError(null);
    setDetailLoading(true);

    void fetch(`/api/matches/${matchId}`)
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || '拉取对局详情失败');
        }
        return (await res.json()) as { match: MatchDetailRecord };
      })
      .then((data) => {
        if (seq !== detailReqSeqRef.current) return;
        setMatchDetail(data.match);
      })
      .catch((err) => {
        if (seq !== detailReqSeqRef.current) return;
        setDetailError(err instanceof Error ? err.message : '加载单局详情失败');
      })
      .finally(() => {
        if (seq !== detailReqSeqRef.current) return;
        setDetailLoading(false);
      });
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-0 backdrop-blur-xs sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[100dvh] w-full max-w-4xl flex-col overflow-hidden bg-[#FCF8EE] shadow-2xl sm:h-[min(86vh,740px)] sm:rounded-3xl sm:border sm:border-amber-800/25"
      >
        {/* 质感深琥珀金棕顶栏 */}
        <div className="relative shrink-0 overflow-hidden border-b border-amber-950/20 bg-gradient-to-r from-[#7C2D12] via-[#9A3412] to-[#B45309] px-4 py-3 text-white sm:px-5 sm:py-3.5">
          <div className="pointer-events-none absolute -top-10 -left-10 h-28 w-28 rounded-full bg-amber-300/15 blur-2xl" />
          <div className="pointer-events-none absolute -right-8 -bottom-10 h-32 w-32 rounded-full bg-orange-200/15 blur-2xl" />

          <div className="relative flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              {activeMatchId !== null ? (
                <button
                  type="button"
                  onClick={closeMatchDetail}
                  className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-white/25 bg-white/15 px-3 text-xs font-extrabold text-white backdrop-blur-xs transition hover:bg-white/25 active:scale-95"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>返回</span>
                </button>
              ) : (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-amber-200/30 bg-amber-400/20 shadow-inner">
                  <Trophy className="h-5 w-5 text-amber-200" />
                </div>
              )}

              <div className="min-w-0">
                <h3 className="truncate text-base font-black tracking-tight sm:text-lg">
                  {activeMatchId !== null
                    ? `对局详情 · 房 #${matchDetail?.roomId ?? activeMatchId}`
                    : '冒险公会积分榜'}
                </h3>
                <p className="truncate text-[11px] text-amber-100/90">
                  {activeMatchId !== null
                    ? '查看本局起止时间、时长与全员最终排名'
                    : records.length > 0
                    ? `共 ${records.length} 位探险家上榜 · 点击查看战绩`
                    : '2~8 人局按终局名次累积公会积分'}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {activeMatchId === null && (
                <button
                  type="button"
                  onClick={() => setShowRules((v) => !v)}
                  aria-expanded={showRules}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold backdrop-blur-xs transition ${
                    showRules
                      ? 'border-amber-200/60 bg-white/25 text-white'
                      : 'border-white/20 bg-white/10 text-amber-50 hover:bg-white/20'
                  }`}
                >
                  <Info className="h-3.5 w-3.5" />
                  <span>规则</span>
                </button>
              )}
              <button
                type="button"
                aria-label="关闭积分榜"
                onClick={onClose}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-white/10 text-white backdrop-blur-xs transition hover:bg-white/20 active:scale-95"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {activeMatchId !== null ? (
          /* 二级视图：单局完整战报详情 */
          <div className="min-h-0 flex-1 overflow-y-auto p-3.5 sm:p-5">
            {detailLoading ? (
              <div className="space-y-3">
                <div className="h-28 animate-pulse rounded-2xl border border-amber-900/10 bg-white/80" />
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-20 animate-pulse rounded-2xl border border-amber-900/10 bg-white/80"
                  />
                ))}
              </div>
            ) : detailError ? (
              <div className="flex min-h-[240px] flex-col items-center justify-center rounded-2xl border border-rose-200 bg-rose-50/70 p-6 text-center">
                <p className="text-sm font-extrabold text-rose-700">{detailError}</p>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openMatchDetail(activeMatchId)}
                    className="cursor-pointer rounded-xl bg-amber-700 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-amber-800"
                  >
                    重试
                  </button>
                  <button
                    type="button"
                    onClick={closeMatchDetail}
                    className="cursor-pointer rounded-xl border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-700 transition hover:bg-stone-50"
                  >
                    返回列表
                  </button>
                </div>
              </div>
            ) : matchDetail ? (
              (() => {
                const isTeamDetail = matchDetail.teamMode === 'team_2v2';
                const detailDurationText = formatMatchDuration(
                  resolveMatchDurationMs(
                    matchDetail.startedAt,
                    matchDetail.finishedAt,
                    matchDetail.durationMs
                  )
                );

                const teamGroups = isTeamDetail
                  ? (() => {
                      const map = new Map<TeamId, MatchParticipantDetail[]>();
                      for (const p of matchDetail.participants) {
                        const tid = (p.teamId ?? 'red') as TeamId;
                        const list = map.get(tid) ?? [];
                        list.push(p);
                        map.set(tid, list);
                      }
                      return [...map.entries()]
                        .map(([teamId, members]) => {
                          const teamRank = members[0]?.rank ?? 99;
                          const sharedScore = members[0]?.scoreEarned ?? 0;
                          const totalProg = members.reduce((s, m) => s + m.position, 0);
                          return { teamId, members, teamRank, sharedScore, totalProg };
                        })
                        .sort((a, b) => a.teamRank - b.teamRank || b.totalProg - a.totalProg);
                    })()
                  : [];

                const rewardList = isTeamDetail
                  ? getTeamRankRewardList(Math.max(2, teamGroups.length))
                  : getRankRewardList(matchDetail.playerCount);

                const renderParticipantCard = (p: MatchParticipantDetail, nested = false) => {
                  const isTarget = Boolean(selectedName && p.name === selectedName);
                  const isMe = Boolean(trimmedMyName && p.name === trimmedMyName);

                  const cardSurface = nested
                    ? 'border-stone-200/90 bg-white/95'
                    : p.rank === 1
                    ? 'border-amber-400/75 bg-gradient-to-r from-amber-50 via-[#FFFBF0] to-amber-100/70'
                    : p.rank === 2
                    ? 'border-slate-300/80 bg-gradient-to-r from-slate-50 to-stone-100/70'
                    : p.rank === 3
                    ? 'border-orange-300/75 bg-gradient-to-r from-orange-50/85 to-amber-50/55'
                    : 'border-amber-900/12 bg-white';

                  const rankBadge =
                    p.rank === 1
                      ? 'bg-gradient-to-br from-amber-400 to-amber-500 text-amber-950 shadow-xs'
                      : p.rank === 2
                      ? 'bg-gradient-to-br from-slate-300 to-slate-400 text-slate-900 shadow-xs'
                      : p.rank === 3
                      ? 'bg-gradient-to-br from-orange-300 to-amber-400 text-orange-950 shadow-xs'
                      : 'bg-stone-100 text-stone-600';

                  return (
                    <div
                      key={`${p.rank}_${p.name}`}
                      className={`rounded-2xl border ${nested ? 'p-3' : 'p-3.5'} transition ${cardSurface} ${
                        isTarget ? 'ring-2 ring-amber-500/70 shadow-sm' : 'shadow-2xs'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
                          {!nested && (
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-black tabular-nums ${rankBadge}`}
                            >
                              {p.rank === 1 ? (
                                <Crown className="h-4 w-4" />
                              ) : p.rank <= 3 ? (
                                <Medal className="h-4 w-4" />
                              ) : (
                                p.rank
                              )}
                            </span>
                          )}

                          <div
                            className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 bg-white ${
                              nested ? 'h-9 w-9' : 'h-10 w-10'
                            }`}
                            style={p.color ? { borderColor: p.color } : undefined}
                          >
                            <PlayerAvatar
                              avatarEmoji={p.avatarEmoji}
                              avatarImage={p.avatarImage}
                              alt={p.name}
                              className="h-full w-full"
                              emojiClassName="text-lg"
                            />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-black text-stone-900">
                                {p.name}
                              </span>
                              {p.rank === 1 && !nested && (
                                <span className="rounded-md bg-amber-400/90 px-1.5 py-0.5 text-[10px] font-black text-amber-950">
                                  👑 冠军
                                </span>
                              )}
                              {p.isAI && (
                                <span className="rounded-md bg-stone-200/90 px-1.5 py-0.5 text-[10px] font-bold text-stone-600">
                                  AI
                                </span>
                              )}
                              {isMe && (
                                <span className="rounded-md bg-amber-200/90 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-950">
                                  我
                                </span>
                              )}
                              {isTarget && (
                                <span className="rounded-md bg-amber-600 px-1.5 py-0.5 text-[10px] font-black text-white">
                                  当前查看
                                </span>
                              )}
                            </div>

                            <div className="mt-1.5 flex flex-wrap gap-1">
                              <span className="rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-stone-700 ring-1 ring-stone-200/80 tabular-nums">
                                进度 {p.position}格
                              </span>
                              <span className="rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-stone-200/80 tabular-nums">
                                余额 {p.cash}金
                              </span>
                              <span className="rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-stone-200/80 tabular-nums">
                                化解 {p.hazardsCountered}
                              </span>
                              <span className="rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-stone-200/80 tabular-nums">
                                回原点 {p.returnedCount}
                              </span>
                              {(p.shortcutsTaken ?? 0) > 0 && (
                                <span className="rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-stone-200/80 tabular-nums">
                                  捷径 {p.shortcutsTaken}
                                </span>
                              )}
                              {(p.slidesTaken ?? 0) > 0 && (
                                <span className="rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700 ring-1 ring-stone-200/80 tabular-nums">
                                  滑梯 {p.slidesTaken}
                                </span>
                              )}
                              {(p.itemsBought ?? 0) > 0 && (
                                <span className="rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600 ring-1 ring-stone-200/80 tabular-nums">
                                  购装 {p.itemsBought}
                                </span>
                              )}
                              {(p.totalStepsMoved ?? 0) > 0 && (
                                <span className="rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-stone-500 ring-1 ring-stone-200/80 tabular-nums">
                                  总步数 {p.totalStepsMoved}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {!nested && (
                          <div className="shrink-0 text-right">
                            <div className="text-xs font-extrabold text-stone-500">
                              第 {p.rank} 名
                            </div>
                            <span
                              className={`mt-1 inline-block rounded-lg px-2.5 py-1 text-xs font-black tabular-nums ${
                                p.scoreEarned > 0
                                  ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-white shadow-2xs'
                                  : 'bg-stone-200/80 text-stone-500'
                              }`}
                            >
                              +{p.scoreEarned} 积分
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                };

                return (
                  <div className="space-y-4">
                    {/* 本局概览卡片：冠军、人数轮数、起止时间、时长、积分规则 */}
                    <div className="space-y-2.5 rounded-2xl border border-amber-900/15 bg-white p-3.5 text-xs shadow-xs sm:p-4">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 font-bold text-stone-700">
                        {isTeamDetail && (
                          <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-black text-indigo-800">
                            🤝 2v2 双人组队
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-amber-800">
                          <Crown className="h-4 w-4 text-amber-500" />
                          {isTeamDetail ? '冠军队伍成员' : '本局冠军'}：{matchDetail.winnerName ?? '-'}
                        </span>
                        <span className="inline-flex items-center gap-1 text-stone-600">
                          <Users className="h-3.5 w-3.5 text-stone-400" />
                          {isTeamDetail
                            ? `${teamGroups.length} 支队伍 (${matchDetail.playerCount} 人)`
                            : `${matchDetail.playerCount} 名探险家`}{' '}
                          · 共 {matchDetail.roundCount} 轮
                        </span>
                        {matchDetail.boardLength ? (
                          <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200/80">
                            {matchDetail.boardLength} 格地图
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[11px] font-semibold text-stone-500">
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="h-3.5 w-3.5 text-stone-400" />
                          开始：
                          <span
                            className={
                              matchDetail.startedAt ? 'text-stone-800 tabular-nums' : 'text-stone-400'
                            }
                          >
                            {matchDetail.startedAt
                              ? formatMatchDateTime(matchDetail.startedAt)
                              : '旧局未记录'}
                          </span>
                        </span>
                        <span>
                          结束：
                          <span className="text-stone-800 tabular-nums">
                            {formatMatchDateTime(matchDetail.finishedAt)}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Timer className="h-3.5 w-3.5 text-amber-600" />
                          对局时长：
                          {detailDurationText ? (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-black text-amber-800 tabular-nums">
                              {detailDurationText}
                            </span>
                          ) : (
                            <span className="text-stone-400">旧局未记录</span>
                          )}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 border-t border-dashed border-amber-900/15 pt-2.5 text-[11px]">
                        <span className="font-extrabold text-stone-600">
                          {isTeamDetail
                            ? `团队积分（${teamGroups.length} 队 · 同队共享）：`
                            : `积分结算（${matchDetail.playerCount}人局）：`}
                        </span>
                        {rewardList.map(({ rank, score }) => (
                          <span
                            key={rank}
                            className="rounded-full bg-amber-100/90 px-2 py-0.5 text-[10.5px] font-black text-amber-900 tabular-nums"
                          >
                            {isTeamDetail ? `第${rank}队` : `第${rank}名`} +{score}
                          </span>
                        ))}
                        <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10.5px] font-bold text-stone-500">
                          其余 +0
                        </span>
                      </div>
                    </div>

                    {/* 全员最终排名列表（组队局按队分组，混战局按个人排名） */}
                    {isTeamDetail && teamGroups.length > 0 ? (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between px-0.5 text-xs font-extrabold text-stone-700">
                          <span>队伍最终排名（{teamGroups.length} 队）</span>
                          <span className="text-[11px] font-medium text-stone-400">
                            同队共享名次与积分
                          </span>
                        </div>
                        {teamGroups.map((tg, idx) => {
                          const meta = TEAM_META[tg.teamId];
                          const isChamp = tg.teamRank === 1 || idx === 0;
                          return (
                            <div
                              key={tg.teamId}
                              className={`space-y-2 rounded-2xl border-2 p-3 ${
                                isChamp
                                  ? 'border-amber-400/75 bg-gradient-to-br from-amber-50/90 via-[#FFFDF8] to-orange-50/50'
                                  : 'border-stone-200/90 bg-stone-50/50'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`rounded-lg px-2 py-0.5 text-xs font-black ${
                                      isChamp
                                        ? 'bg-amber-400 text-amber-950'
                                        : 'bg-stone-200 text-stone-700'
                                    }`}
                                  >
                                    第 {tg.teamRank} 队
                                  </span>
                                  <span
                                    className={`rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${meta.badgeClass}`}
                                  >
                                    {meta.emoji} {meta.name}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 text-xs font-bold">
                                  <span className="text-stone-500">双人总进度 {tg.totalProg}格</span>
                                  <span
                                    className={`rounded-lg px-2 py-0.5 text-xs font-black tabular-nums ${
                                      tg.sharedScore > 0
                                        ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-white shadow-2xs'
                                        : 'bg-stone-200 text-stone-500'
                                    }`}
                                  >
                                    每人 +{tg.sharedScore} 积分
                                  </span>
                                </div>
                              </div>
                              <div className="space-y-2">
                                {tg.members.map((m) => renderParticipantCard(m, true))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between px-0.5 text-xs font-extrabold text-stone-700">
                          <span>全员最终排名（{matchDetail.participants.length} 人）</span>
                          <span className="text-[11px] font-medium text-stone-400">
                            按终局名次由高到低排序
                          </span>
                        </div>
                        {matchDetail.participants.map((p) => renderParticipantCard(p, false))}
                      </div>
                    )}
                  </div>
                );
              })()
            ) : null}
          </div>
        ) : (
          <>

        {/* 可折叠积分规则说明卡 */}
        {showRules && (
          <div className="shrink-0 border-b border-amber-900/15 bg-gradient-to-b from-amber-50 to-[#FAF3E2] px-4 py-3 sm:px-5">
            <div className="mb-2 flex items-center justify-between text-[11px]">
              <span className="font-extrabold text-amber-900">公会终局名次加分规则</span>
              <span className="text-stone-500">同周期榜单按名次积分自动累计</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
              {RULE_PLAYER_COUNTS.map((count) => {
                const rewards = RANK_SCORE_BY_PLAYERS[count] ?? [];
                return (
                  <div
                    key={count}
                    className="rounded-xl border border-amber-900/12 bg-white/90 px-2.5 py-1.5 shadow-2xs"
                  >
                    <div className="text-[10px] font-bold text-stone-500">{count}人局</div>
                    <div className="mt-0.5 text-xs font-black text-amber-800 tabular-nums">
                      {rewards.map((score) => `+${score}`).join(' / ')}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 筛选控制区 */}
        <div className="shrink-0 space-y-2 border-b border-amber-900/10 bg-amber-50/65 px-4 py-2.5 sm:px-5">
          {/* 第一行：4 等宽时间周期分段控制器 */}
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-amber-900/8 p-1">
            {LEADERBOARD_PERIOD_OPTIONS.map((opt) => {
              const active = period === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPeriod(opt.value)}
                  className={`h-7 cursor-pointer rounded-lg text-xs font-bold transition ${
                    active
                      ? 'bg-white text-amber-900 shadow-xs ring-1 ring-amber-900/10'
                      : 'text-stone-600 hover:text-amber-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* 第二行：排序选择、模式过滤、含 AI 胶囊开关、刷新按钮 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <CustomSelect
                size="sm"
                title="排行榜排序方式"
                value={sortBy}
                options={LEADERBOARD_SORT_OPTIONS}
                onChange={(nextSort) => setSortBy(nextSort)}
                className="h-8 rounded-xl border-amber-900/15 px-3"
              />

              <div className="inline-flex h-8 items-center rounded-xl border border-amber-900/15 bg-white p-0.5 text-[11px] font-bold">
                {(
                  [
                    { value: 'all', label: '全部' },
                    { value: 'ffa', label: '混战' },
                    { value: 'team_2v2', label: '组队' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setTeamModeFilter(item.value)}
                    className={`h-full cursor-pointer rounded-lg px-2 transition ${
                      teamModeFilter === item.value
                        ? 'bg-amber-700 text-white'
                        : 'text-stone-600 hover:text-amber-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                aria-pressed={includeAI}
                onClick={() => setIncludeAI((v) => !v)}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition ${
                  includeAI
                    ? 'border-amber-400 bg-amber-100/90 text-amber-900 shadow-2xs'
                    : 'border-amber-900/15 bg-white text-stone-600 hover:border-amber-400/60 hover:text-amber-900'
                }`}
              >
                <Bot className="h-3.5 w-3.5" />
                <span>含 AI</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => void loadBoard()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-amber-900/15 bg-white px-2.5 text-xs font-bold text-stone-700 transition hover:border-amber-400/60 hover:bg-amber-50/70 active:scale-95"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-amber-700 ${loading ? 'animate-spin' : ''}`} />
              <span>刷新</span>
            </button>
          </div>
        </div>

        {/* 移动端双 Tab 视图切换条 */}
        <div className="shrink-0 border-b border-amber-900/10 bg-white/75 px-4 py-2 lg:hidden">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-amber-900/8 p-1">
            <button
              type="button"
              onClick={() => setMobileTab('rank')}
              className={`flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-extrabold transition ${
                mobileTab === 'rank'
                  ? 'bg-white text-amber-950 shadow-xs ring-1 ring-amber-900/10'
                  : 'text-stone-600 hover:text-amber-900'
              }`}
            >
              <span>荣誉排行</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                  mobileTab === 'rank'
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-stone-200/80 text-stone-600'
                }`}
              >
                {records.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMobileTab('matches')}
              className={`flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-extrabold transition ${
                mobileTab === 'matches'
                  ? 'bg-white text-amber-950 shadow-xs ring-1 ring-amber-900/10'
                  : 'text-stone-600 hover:text-amber-900'
              }`}
            >
              <span>近期战绩</span>
              {selectedName && (
                <span
                  className={`max-w-[76px] truncate rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                    mobileTab === 'matches'
                      ? 'bg-amber-100 text-amber-900'
                      : 'bg-stone-200/80 text-stone-600'
                  }`}
                >
                  {selectedName}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* 主体区域：移动端单栏 Tab 切换，桌面端左 7 右 5 双栏 */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3 sm:p-4 lg:grid lg:grid-cols-12 lg:gap-4">
          {/* 左栏：排行榜列表 + 我的席位快捷栏 */}
          <div
            className={`min-h-0 flex-1 flex-col overflow-hidden lg:col-span-7 ${
              mobileTab === 'rank' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5 pb-1">
              {loading && records.length === 0 ? (
                <div className="space-y-2.5">
                  {[0, 1, 2].map((skeletonIdx) => (
                    <div
                      key={skeletonIdx}
                      className="flex animate-pulse items-center justify-between rounded-2xl border border-amber-900/10 bg-white/80 p-3"
                    >
                      <div className="flex items-center gap-3">
                        <div className="h-8 w-8 rounded-xl bg-amber-100/80" />
                        <div className="h-11 w-11 rounded-full bg-amber-100/70" />
                        <div className="space-y-2">
                          <div className="h-3.5 w-24 rounded bg-stone-200" />
                          <div className="h-2.5 w-36 rounded bg-stone-100" />
                        </div>
                      </div>
                      <div className="h-6 w-12 rounded bg-amber-100/80" />
                    </div>
                  ))}
                </div>
              ) : records.length === 0 ? (
                <div className="flex h-full min-h-[220px] flex-col items-center justify-center rounded-2xl border border-dashed border-amber-900/20 bg-white/70 px-6 py-10 text-center">
                  <div className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100/80 text-amber-700">
                    <Trophy className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-bold text-stone-700">暂无符合条件的积分记录</p>
                  <p className="mt-1 text-xs text-stone-500">
                    快开启一局探险，或切换时间范围查看榜单
                  </p>
                </div>
              ) : (
                records.map((r, idx) => {
                  const winRate = getWinRate(r);
                  const avgScore = getAvgScoreText(r);
                  const sortBadge = getSortMetricBadge(r, sortBy);
                  const isSelected = selectedName === r.name;
                  const isMe = Boolean(trimmedMyName && trimmedMyName === r.name);

                  const cardSurfaceClass =
                    idx === 0
                      ? 'border-amber-400/75 bg-gradient-to-r from-amber-50 via-[#FFFBF0] to-amber-100/75'
                      : idx === 1
                      ? 'border-slate-300/80 bg-gradient-to-r from-slate-50 to-stone-100/70'
                      : idx === 2
                      ? 'border-orange-300/75 bg-gradient-to-r from-orange-50/85 to-amber-50/55'
                      : 'border-amber-900/10 bg-white hover:border-amber-400/60';

                  const rankBadgeClass =
                    idx === 0
                      ? 'bg-gradient-to-br from-amber-400 to-amber-500 text-amber-950 shadow-xs'
                      : idx === 1
                      ? 'bg-gradient-to-br from-slate-300 to-slate-400 text-slate-900 shadow-xs'
                      : idx === 2
                      ? 'bg-gradient-to-br from-orange-300 to-amber-400 text-orange-950 shadow-xs'
                      : 'bg-stone-100 text-stone-600';

                  const avatarFrameClass =
                    idx === 0
                      ? 'h-11 w-11 border-2 border-amber-400 bg-amber-50 shadow-xs'
                      : idx === 1
                      ? 'h-11 w-11 border border-slate-300 bg-slate-50'
                      : idx === 2
                      ? 'h-11 w-11 border border-orange-300 bg-orange-50'
                      : 'h-11 w-11 border border-amber-200 bg-amber-50';

                  return (
                    <button
                      key={r.name}
                      type="button"
                      onClick={() => handleSelectPlayer(r.name, true)}
                      className={`group flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-2xl border p-3 text-left transition ${cardSurfaceClass} ${
                        isSelected
                          ? 'border-amber-500 shadow-sm ring-2 ring-amber-500/70'
                          : 'shadow-2xs hover:shadow-xs'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-black tabular-nums ${rankBadgeClass}`}
                        >
                          {idx === 0 ? (
                            <Crown className="h-4 w-4" />
                          ) : idx < 3 ? (
                            <Medal className="h-4 w-4" />
                          ) : (
                            idx + 1
                          )}
                        </span>

                        <PlayerAvatar
                          avatarEmoji={r.avatarEmoji}
                          avatarImage={r.avatarImage}
                          alt={r.name}
                          className={avatarFrameClass}
                          emojiClassName="text-xl"
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-extrabold text-stone-900">
                              {r.name}
                            </span>
                            {r.isAI && (
                              <span className="shrink-0 rounded-md bg-stone-200/90 px-1.5 py-0.5 text-[10px] font-bold text-stone-600">
                                AI
                              </span>
                            )}
                            {isMe && (
                              <span className="shrink-0 rounded-md bg-amber-200/90 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-950">
                                我
                              </span>
                            )}
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-medium text-stone-500 tabular-nums">
                            <span>{r.gamesPlayed}场</span>
                            <span className="text-stone-300">·</span>
                            <span>{r.firstCount}冠</span>
                            <span className="text-stone-300">·</span>
                            <span>胜率 {winRate}%</span>
                            <span className="text-stone-300">·</span>
                            <span>场均 {avgScore}</span>
                          </div>

                          {/* 细胜率进度条 */}
                          <div className="mt-1.5 h-[3px] w-full max-w-[180px] overflow-hidden rounded-full bg-stone-200/80">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-600 transition-all duration-300"
                              style={{ width: `${Math.max(0, Math.min(100, winRate))}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <div className="text-right">
                          <div className="text-lg leading-tight font-black text-amber-800 tabular-nums">
                            {r.totalScore}
                          </div>
                          <div className="text-[10px] font-semibold text-stone-400">
                            {periodLabel}
                          </div>
                          {sortBadge && (
                            <span className="mt-0.5 inline-block rounded-full bg-amber-200/75 px-1.5 py-0.2 text-[10px] font-bold text-amber-900 tabular-nums">
                              {sortBadge}
                            </span>
                          )}
                        </div>
                        <ChevronRight className="h-4 w-4 text-stone-300 transition group-hover:translate-x-0.5 group-hover:text-amber-600" />
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* 底部「我的公会席位」快捷栏 */}
            {trimmedMyName && (
              <div className="mt-2.5 shrink-0">
                {myRecord ? (
                  <button
                    type="button"
                    onClick={() => handleSelectPlayer(myRecord.name, true)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border border-amber-400/50 bg-gradient-to-r from-amber-100/80 to-orange-50/70 px-3 py-2 text-left transition hover:border-amber-500"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="rounded-lg bg-amber-700 px-2 py-0.5 text-[11px] font-black text-white tabular-nums">
                        #{myRankIndex + 1}
                      </span>
                      <PlayerAvatar
                        avatarEmoji={myRecord.avatarEmoji}
                        avatarImage={myRecord.avatarImage}
                        alt={myRecord.name}
                        className="h-7 w-7 border border-amber-300 bg-white"
                        emojiClassName="text-sm"
                      />
                      <span className="truncate text-xs font-extrabold text-amber-950">
                        {myRecord.name}
                      </span>
                      <span className="shrink-0 text-[11px] font-semibold text-amber-800/80">
                        我的席位
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 text-xs font-black text-amber-800 tabular-nums">
                      <span>{myRecord.totalScore}</span>
                      <span className="text-[10px] font-semibold text-amber-700/80">
                        {periodLabel}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-amber-700" />
                    </div>
                  </button>
                ) : (
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-900/12 bg-white/80 px-3 py-2 text-[11px] text-stone-500">
                    <span className="truncate">
                      当前昵称「<strong className="text-stone-700">{trimmedMyName}</strong>」暂未上榜
                    </span>
                    <span className="shrink-0 font-semibold text-amber-700">
                      完成 1 局即可计入排行
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 右栏：选中玩家荣誉名片 & 近期对局明细 */}
          <div
            className={`min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-amber-900/15 bg-white shadow-xs lg:col-span-5 ${
              mobileTab === 'matches' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            {selectedRecord ? (
              <div className="shrink-0 border-b border-amber-900/10 bg-gradient-to-br from-amber-50/90 via-[#FFFDF8] to-orange-50/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <PlayerAvatar
                      avatarEmoji={selectedRecord.avatarEmoji}
                      avatarImage={selectedRecord.avatarImage}
                      alt={selectedRecord.name}
                      className="h-10 w-10 border border-amber-300 bg-white shadow-2xs"
                      emojiClassName="text-lg"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-black text-stone-900">
                          {selectedRecord.name}
                        </span>
                        <span className="shrink-0 rounded-md bg-amber-700 px-1.5 py-0.5 text-[10px] font-black text-white tabular-nums">
                          #{selectedIndex + 1}
                        </span>
                        {selectedRecord.isAI && (
                          <span className="shrink-0 rounded-md bg-stone-200 px-1.5 py-0.5 text-[10px] font-bold text-stone-600">
                            AI
                          </span>
                        )}
                        {trimmedMyName === selectedRecord.name && (
                          <span className="shrink-0 rounded-md bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-950">
                            我
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-stone-500">
                        共出战 {selectedRecord.gamesPlayed} 场 · {selectedRecord.firstCount} 次夺冠
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setMobileTab('rank')}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-amber-900/15 bg-white px-2.5 py-1 text-[11px] font-bold text-stone-700 shadow-2xs transition hover:bg-amber-50 lg:hidden"
                  >
                    <ArrowLeft className="h-3 w-3" />
                    <span>返回榜单</span>
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-4 gap-1.5">
                  <div className="rounded-xl border border-amber-900/10 bg-white/90 px-2 py-1.5 text-center">
                    <div className="text-[10px] font-medium text-stone-500">{periodLabel}</div>
                    <div className="mt-0.5 text-sm font-black text-amber-800 tabular-nums">
                      {selectedRecord.totalScore}
                    </div>
                  </div>
                  <div className="rounded-xl border border-amber-900/10 bg-white/90 px-2 py-1.5 text-center">
                    <div className="text-[10px] font-medium text-stone-500">胜率</div>
                    <div className="mt-0.5 text-sm font-black text-stone-800 tabular-nums">
                      {getWinRate(selectedRecord)}%
                    </div>
                  </div>
                  <div className="rounded-xl border border-amber-900/10 bg-white/90 px-2 py-1.5 text-center">
                    <div className="text-[10px] font-medium text-stone-500">前3次数</div>
                    <div className="mt-0.5 text-sm font-black text-stone-800 tabular-nums">
                      {getTop3Count(selectedRecord)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-amber-900/10 bg-white/90 px-2 py-1.5 text-center">
                    <div className="text-[10px] font-medium text-stone-500">场均分</div>
                    <div className="mt-0.5 text-sm font-black text-stone-800 tabular-nums">
                      {getAvgScoreText(selectedRecord)}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-900/10 bg-amber-50/50 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-1.5 text-xs font-extrabold text-stone-800">
                  <Award className="h-4 w-4 shrink-0 text-amber-600" />
                  <span className="truncate">
                    {selectedName ? `${selectedName} 的近期战绩` : '点击榜单玩家查看近期战绩'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileTab('rank')}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-amber-900/15 bg-white px-2.5 py-1 text-[11px] font-bold text-stone-700 lg:hidden"
                >
                  <ArrowLeft className="h-3 w-3" />
                  <span>返回榜单</span>
                </button>
              </div>
            )}

            {/* 近期对局明细滚动列表 */}
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 text-xs">
              {!selectedName ? (
                <div className="flex h-full min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-stone-200 bg-stone-50/60 px-4 py-8 text-center text-stone-400">
                  <Award className="mb-2 h-7 w-7 text-amber-300" />
                  <p className="font-semibold text-stone-500">点击左侧榜单玩家</p>
                  <p className="mt-0.5 text-[11px]">查看该探险家的近期对局明细</p>
                </div>
              ) : matchesLoading ? (
                <div className="space-y-2">
                  {[0, 1, 2].map((idx) => (
                    <div
                      key={idx}
                      className="h-16 animate-pulse rounded-xl border border-stone-200/80 bg-stone-100/70"
                    />
                  ))}
                </div>
              ) : recentMatches.length === 0 ? (
                <div className="flex h-full min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-stone-200 bg-stone-50/60 px-4 py-8 text-center text-stone-400">
                  <Award className="mb-2 h-7 w-7 text-stone-300" />
                  <p className="font-semibold text-stone-500">暂无近期对局记录</p>
                  <p className="mt-0.5 text-[11px]">完成一局多人或 AI 对战后将自动记入</p>
                </div>
              ) : (
                recentMatches.map((m) => {
                  const matchRankStyle =
                    m.rank === 1
                      ? 'bg-amber-400/90 text-amber-950'
                      : m.rank === 2
                      ? 'bg-slate-300 text-slate-900'
                      : m.rank === 3
                      ? 'bg-orange-300 text-orange-950'
                      : 'bg-stone-200 text-stone-700';

                  const durationText = formatMatchDuration(
                    resolveMatchDurationMs(m.startedAt, m.finishedAt, m.durationMs)
                  );
                  const timeText = formatMatchTime(m.finishedAt);

                  return (
                    <button
                      key={m.matchId}
                      type="button"
                      onClick={() => openMatchDetail(m.matchId)}
                      className="group flex w-full cursor-pointer items-start justify-between gap-2.5 rounded-xl border border-stone-200/90 bg-stone-50/80 p-2.5 text-left transition hover:border-amber-400/80 hover:bg-amber-50/45 hover:shadow-2xs"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-black tabular-nums ${matchRankStyle}`}
                        >
                          #{m.rank}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="font-extrabold text-stone-900">
                              第 {m.rank} {m.teamMode === 'team_2v2' ? '队' : '名'} · {m.playerCount}人局
                            </span>
                            {m.teamMode === 'team_2v2' && (
                              <span className="rounded-full bg-indigo-100 px-1.5 py-0.2 text-[10px] font-extrabold text-indigo-800">
                                {m.teamId && TEAM_META[m.teamId] ? `${TEAM_META[m.teamId].emoji} ` : '🤝 '}
                                2v2组队
                              </span>
                            )}
                            <span className="text-[11px] text-stone-400">
                              房 {m.roomId}
                            </span>
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] text-stone-500">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <CalendarClock className="h-3 w-3 text-stone-400" />
                              {m.startedAt
                                ? `开始 ${formatMatchDateTime(m.startedAt)}`
                                : `结束 ${timeText || formatMatchDateTime(m.finishedAt)}`}
                            </span>
                            {durationText && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100/90 px-1.5 py-0.2 text-[10px] font-extrabold text-amber-800 tabular-nums">
                                <Timer className="h-2.5 w-2.5 text-amber-600" />
                                时长 {durationText}
                              </span>
                            )}
                          </div>

                          <div className="mt-1.5 flex flex-wrap gap-1">
                            <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-stone-600 ring-1 ring-stone-200/80 tabular-nums">
                              进度 {m.position}格
                            </span>
                            <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-stone-200/80 tabular-nums">
                              化解 {m.hazardsCountered}
                            </span>
                            <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-stone-200/80 tabular-nums">
                              回原点 {m.returnedCount}
                            </span>
                            <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-stone-500 ring-1 ring-stone-200/80 tabular-nums">
                              {m.roundCount}轮
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1 self-center">
                        <span
                          className={`rounded-lg px-2 py-1 text-xs font-black tabular-nums ${
                            m.scoreEarned > 0
                              ? 'bg-amber-100 text-amber-800 ring-1 ring-amber-300/70'
                              : 'bg-stone-200/80 text-stone-500'
                          }`}
                        >
                          +{m.scoreEarned}分
                        </span>
                        <ChevronRight className="h-4 w-4 text-stone-300 transition group-hover:translate-x-0.5 group-hover:text-amber-600" />
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
          </>
        )}
      </div>
    </div>
  );
}
