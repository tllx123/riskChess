import { useEffect, useState } from 'react';
import {
  LEADERBOARD_PERIOD_OPTIONS,
  LEADERBOARD_SORT_OPTIONS,
  RANK_SCORE_BY_PLAYERS,
  type LeaderboardPeriod,
  type LeaderboardSortBy,
  type PlayerHistoryRecord,
  type RecentMatchItem,
} from '@risk-chess/shared';
import { Award, Medal, RefreshCw, Trophy, X } from 'lucide-react';
import { PlayerAvatar } from './PlayerAvatar';
import { CustomSelect } from './CustomSelect';

interface LeaderboardModalProps {
  myName?: string | null;
  onClose: () => void;
}

/** 大厅全服积分排行榜 & 个人近期对局战绩弹窗 */
export function LeaderboardModal({ myName, onClose }: LeaderboardModalProps) {
  const [period, setPeriod] = useState<LeaderboardPeriod>('all');
  const [sortBy, setSortBy] = useState<LeaderboardSortBy>('score');
  const [includeAI, setIncludeAI] = useState(false);
  const [records, setRecords] = useState<PlayerHistoryRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedName, setSelectedName] = useState<string | null>(myName?.trim() || null);
  const [recentMatches, setRecentMatches] = useState<RecentMatchItem[]>([]);

  const loadBoard = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        period,
        sortBy,
        includeAI: includeAI ? '1' : '0',
      });
      const res = await fetch(`/api/leaderboard?${qs.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as { records: PlayerHistoryRecord[] };
        setRecords(data.records ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBoard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, sortBy, includeAI]);

  useEffect(() => {
    if (!selectedName) {
      setRecentMatches([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/profile/matches?name=${encodeURIComponent(selectedName)}`);
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { matches: RecentMatchItem[] };
          setRecentMatches(data.matches ?? []);
        }
      } catch {
        // 忽略网络错误
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedName]);

  const periodLabel =
    LEADERBOARD_PERIOD_OPTIONS.find((p) => p.value === period)?.scoreLabel ?? '积分';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-0 backdrop-blur-xs sm:p-4">
      <div className="flex h-[100dvh] w-full max-w-4xl flex-col overflow-hidden bg-[#FCF8EE] shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-2xl sm:border-2 sm:border-amber-700/35">
        <div className="flex items-center justify-between border-b border-amber-900/15 bg-gradient-to-r from-amber-800 to-amber-700 px-4 py-3 text-white sm:px-5">
          <div className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-amber-200" />
            <div>
              <h3 className="text-base font-extrabold sm:text-lg">冒险公会积分榜</h3>
              <p className="text-[11px] text-amber-100">
                2~8 人局按最终名次结算积分，点击玩家查看近期战绩
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1.5 hover:bg-white/15"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 筛选条 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-900/10 bg-amber-50/80 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {LEADERBOARD_PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setPeriod(opt.value)}
                className={`cursor-pointer rounded-lg px-2.5 py-1 font-bold transition ${
                  period === opt.value
                    ? 'bg-amber-700 text-white'
                    : 'bg-white text-stone-700 hover:bg-amber-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <CustomSelect
              size="sm"
              title="排行榜排序方式"
              value={sortBy}
              options={LEADERBOARD_SORT_OPTIONS}
              onChange={(nextSort) => setSortBy(nextSort)}
            />

            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-white px-2.5 py-1 font-semibold text-stone-700">
              <input
                type="checkbox"
                checked={includeAI}
                onChange={(e) => setIncludeAI(e.target.checked)}
                className="accent-amber-600"
              />
              含 AI
            </label>

            <button
              type="button"
              onClick={() => void loadBoard()}
              className="cursor-pointer rounded-lg bg-white p-1.5 text-stone-700 hover:bg-stone-100"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* 积分规则提示条 */}
        <div className="border-b border-stone-200 bg-white/80 px-4 py-1.5 text-[11px] text-stone-600">
          <span className="font-bold text-amber-800">积分规则：</span>
          4人局[第1名+5 / 第2名+2 / 第3名+1]，6人局[8/4/2/1]，8人局[10/6/3/2/1]（2人局胜者+
          {RANK_SCORE_BY_PLAYERS[2][0]}分）
        </div>

        {/* 主体：榜单 + 近期战绩 */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden p-4 lg:grid-cols-12">
          <div className="flex min-h-0 flex-col space-y-2 overflow-y-auto pr-1 lg:col-span-7">
            {records.length === 0 ? (
              <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-stone-300 py-12 text-xs text-stone-400">
                暂无符合条件的积分记录，快开一局吧！
              </div>
            ) : (
              records.map((r, idx) => {
                const winRate =
                  r.gamesPlayed > 0 ? Math.round((r.firstCount / r.gamesPlayed) * 100) : 0;
                const isSelected = selectedName === r.name;
                return (
                  <button
                    key={r.name}
                    type="button"
                    onClick={() => setSelectedName(r.name)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition ${
                      isSelected
                        ? 'border-amber-500 bg-amber-50 shadow-xs'
                        : 'border-stone-200 bg-white hover:border-amber-300'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                          idx === 0
                            ? 'bg-amber-400 text-stone-950'
                            : idx === 1
                            ? 'bg-stone-300 text-stone-900'
                            : idx === 2
                            ? 'bg-orange-300 text-orange-950'
                            : 'bg-stone-100 text-stone-600'
                        }`}
                      >
                        {idx < 3 ? <Medal className="h-4 w-4" /> : idx + 1}
                      </span>
                      <PlayerAvatar
                        avatarEmoji={r.avatarEmoji}
                        avatarImage={r.avatarImage}
                        alt={r.name}
                        className="h-9 w-9 border border-amber-300 bg-amber-50"
                        emojiClassName="text-lg"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
                          <span className="truncate">{r.name}</span>
                          {r.isAI && (
                            <span className="rounded bg-stone-200 px-1.5 py-0.2 text-[10px] text-stone-600">
                              AI
                            </span>
                          )}
                          {myName?.trim() === r.name && (
                            <span className="rounded bg-amber-200 px-1.5 py-0.2 text-[10px] text-amber-900">
                              我
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-stone-500">
                          {r.gamesPlayed} 场 · {r.firstCount} 冠 · 胜率 {winRate}%
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="text-base font-black text-amber-700">{r.totalScore}</div>
                      <div className="text-[10px] text-stone-400">{periodLabel}</div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* 选中玩家近期战绩 */}
          <div className="flex min-h-0 flex-col rounded-xl border border-amber-900/15 bg-white p-3.5 lg:col-span-5">
            <div className="mb-2 flex items-center gap-1.5 border-b border-stone-100 pb-2 text-xs font-extrabold text-stone-800">
              <Award className="h-4 w-4 text-amber-600" />
              {selectedName ? `${selectedName} 的近期战绩` : '点击左侧玩家查看近期战绩'}
            </div>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 text-xs">
              {recentMatches.length === 0 ? (
                <div className="py-10 text-center text-stone-400">暂无近期对局记录</div>
              ) : (
                recentMatches.map((m) => (
                  <div
                    key={m.matchId}
                    className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 p-2.5"
                  >
                    <div>
                      <div className="font-bold text-stone-900">
                        #{m.rank}/{m.playerCount}名 · 房 {m.roomId}
                      </div>
                      <div className="text-[11px] text-stone-500">
                        进度 {m.position} 格 · 化解 {m.hazardsCountered} 次 · 回原点{' '}
                        {m.returnedCount} 次
                      </div>
                    </div>
                    <span
                      className={`rounded-lg px-2 py-1 font-extrabold ${
                        m.scoreEarned > 0
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-stone-200 text-stone-500'
                      }`}
                    >
                      +{m.scoreEarned}分
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
