import { useEffect, useState } from 'react';
import {
  HAZARD_TAG_META,
  ITEM_CATEGORY_META,
  SHOP_ITEMS,
  TEAM_META,
  type BroadcastEvent,
  type GameState,
  type PlayerState,
  type TeamId,
} from '@risk-chess/shared';
import { BookOpen, LogOut, Trophy, X, RotateCcw } from 'lucide-react';
import { PlayerAvatar } from './PlayerAvatar';
import {
  getCounterItemsForTag,
  getDefenseCornerIcon,
  ItemDefenseBadges,
  TAG_EVENTS_MAP,
} from './ItemDefenseBadges';

/** 顶部全服轻量广播横幅 */
export function BroadcastOverlay({ broadcast }: { broadcast: BroadcastEvent | null }) {
  const [visibleBroadcastSeq, setVisibleBroadcastSeq] = useState<number | null>(null);

  useEffect(() => {
    if (!broadcast) return;
    setVisibleBroadcastSeq(broadcast.seq);
    const t = setTimeout(() => setVisibleBroadcastSeq(null), 2800);
    return () => clearTimeout(t);
  }, [broadcast?.seq]);

  const toneStyle: Record<BroadcastEvent['tone'], string> = {
    info: 'border-sky-300 bg-sky-900/90 text-sky-50',
    success: 'border-emerald-300 bg-emerald-900/90 text-emerald-50',
    warning: 'border-amber-300 bg-amber-900/90 text-amber-50',
    danger: 'border-rose-300 bg-rose-900/95 text-rose-50',
    victory: 'border-yellow-300 bg-amber-800/95 text-yellow-50',
  };

  if (!broadcast || visibleBroadcastSeq !== broadcast.seq) return null;

  return (
    <div className="pointer-events-none fixed top-14 left-1/2 z-40 w-[90vw] max-w-md -translate-x-1/2">
      <div
        className={`rounded-2xl border px-4 py-2 text-center shadow-2xl backdrop-blur ${toneStyle[broadcast.tone]}`}
      >
        <div className="text-xs font-extrabold sm:text-sm">{broadcast.title}</div>
        <div className="text-[11px] opacity-90">{broadcast.detail}</div>
      </div>
    </div>
  );
}

/** 秘境道具与危机克制速查图鉴弹窗 */
export function CodexModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-4 backdrop-blur-xs">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border-2 border-amber-700/30 bg-[#FCF8EE] shadow-2xl">
        <div className="flex items-center justify-between border-b border-amber-900/15 bg-stone-900 px-5 py-3.5 text-white">
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-amber-400" />
            <h3 className="text-base font-bold">秘境探险图鉴 · 危机标签与道具大全</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1 hover:bg-white/15"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto p-5">
          <div>
            <h4 className="mb-2 text-sm font-bold text-stone-800">4 大秘境危机核心系</h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {Object.values(HAZARD_TAG_META).map((t) => {
                const events = TAG_EVENTS_MAP[t.tag] ?? [];
                const counters = getCounterItemsForTag(t.tag);
                return (
                  <div key={t.tag} className={`rounded-xl border p-2.5 text-xs ${t.pillClass}`}>
                    <div className="flex items-center justify-between gap-1 font-bold">
                      <span>
                        {t.emoji} {t.name}
                      </span>
                      {events.length > 0 && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-white/75 px-1.5 py-0.5 text-[11px] leading-none">
                          {events.map((ev) => (
                            <span key={ev.emoji} title={ev.title}>
                              {ev.emoji}
                            </span>
                          ))}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[11px] opacity-85">{t.hint}</div>
                    {counters.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] font-bold">
                        <span className="opacity-75">防:</span>
                        {counters.map((c) => (
                          <span
                            key={c.id}
                            className="inline-flex items-center gap-0.5 rounded bg-white/85 px-1.5 py-0.5 text-stone-800 shadow-2xs"
                          >
                            <span>{c.emoji}</span>
                            <span>{c.name}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h4 className="mb-2 text-sm font-bold text-stone-800">
              全量商店道具（{SHOP_ITEMS.length} 件）
            </h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {SHOP_ITEMS.map((item) => {
                const cat = ITEM_CATEGORY_META[item.category];
                const corner = getDefenseCornerIcon(item);
                return (
                  <div
                    key={item.id}
                    className="flex items-start gap-2.5 rounded-xl border border-stone-200 bg-white p-2.5 text-xs"
                  >
                    <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-xl">
                      <span>{item.emoji}</span>
                      {corner && (
                        <span
                          title={corner.title}
                          className="pointer-events-none absolute -right-1 -bottom-1 flex h-4.5 w-4.5 items-center justify-center rounded-full border border-white bg-stone-900/90 text-[10px] leading-none shadow-xs"
                        >
                          {corner.emoji}
                        </span>
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-stone-900">{item.name}</span>
                        <span className="font-bold text-amber-700">{item.price}金</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-stone-500">
                        {cat.label} · 可用{item.maxDurability}次
                      </div>
                      <ItemDefenseBadges item={item} variant="full" />
                      <p className="mt-1.5 text-[11px] text-stone-600">{item.description}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 终局结算领奖台弹窗 */
export function VictoryModal({
  game,
  isHost,
  onRestart,
  onLeave,
}: {
  game: GameState;
  isHost: boolean;
  onRestart: () => void;
  onLeave?: () => void;
}) {
  if (game.phase !== 'GAME_OVER') return null;

  const isTeamMode = game.config.teamMode === 'team_2v2';
  const winnerTeamMeta =
    isTeamMode && game.winnerTeamId ? TEAM_META[game.winnerTeamId] : null;

  const ranked = [...game.players].sort((a, b) => {
    if (a.id === game.winnerId) return -1;
    if (b.id === game.winnerId) return 1;
    const ra = game.nodes[a.position]?.progressRank ?? a.position;
    const rb = game.nodes[b.position]?.progressRank ?? b.position;
    if (rb !== ra) return rb - ra;
    return b.cash - a.cash;
  });

  const winner = ranked[0];

  const getRankBadgeClass = (idx: number) => {
    if (idx === 0) return 'bg-amber-400 text-amber-950 shadow-2xs';
    if (idx === 1) return 'bg-stone-300 text-stone-800';
    if (idx === 2) return 'bg-orange-200 text-orange-900';
    return 'bg-stone-100 text-stone-600';
  };

  const teamGroups = isTeamMode
    ? (() => {
        const map = new Map<TeamId, PlayerState[]>();
        for (const p of game.players) {
          const tid = (p.teamId ?? 'red') as TeamId;
          const list = map.get(tid) ?? [];
          list.push(p);
          map.set(tid, list);
        }
        return [...map.entries()]
          .map(([teamId, members]) => {
            const rank = game.scoreRewards?.[members[0].id]?.rank ?? 99;
            const sharedScore = game.scoreRewards?.[members[0].id]?.scoreEarned ?? 0;
            const totalProg = members.reduce(
              (sum, m) => sum + Math.round(game.nodes[m.position]?.progressRank ?? m.position),
              0
            );
            return { teamId, members, rank, sharedScore, totalProg };
          })
          .sort((a, b) => {
            if (game.winnerTeamId) {
              if (a.teamId === game.winnerTeamId) return -1;
              if (b.teamId === game.winnerTeamId) return 1;
            }
            if (a.rank !== b.rank) return a.rank - b.rank;
            return b.totalProg - a.totalProg;
          });
      })()
    : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/70 p-2.5 backdrop-blur-xs sm:p-4">
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border-2 border-amber-400 bg-[#FCF8EE] shadow-2xl">
        {/* 顶部固定冠军横幅 */}
        <div className="shrink-0 bg-gradient-to-r from-amber-600 via-amber-500 to-yellow-500 px-4 py-3.5 text-center text-white sm:px-6 sm:py-5">
          <Trophy className="mx-auto h-8 w-8 drop-shadow sm:h-10 sm:w-10" />
          <h2 className="mt-1.5 flex flex-wrap items-center justify-center gap-1.5 text-lg leading-snug font-black sm:mt-2 sm:gap-2 sm:text-2xl">
            {winnerTeamMeta ? (
              <span>
                {winnerTeamMeta.emoji} {winnerTeamMeta.name} 登顶冠军！
              </span>
            ) : (
              <>
                {winner && (
                  <PlayerAvatar
                    avatarEmoji={winner.avatar}
                    avatarImage={winner.avatarImage}
                    alt={winner.name}
                    className="h-8 w-8 shrink-0 border-2 border-white bg-white/20 sm:h-9 sm:w-9"
                    emojiClassName="text-lg sm:text-xl"
                  />
                )}
                <span className="max-w-full break-words">{winner?.name} 登顶秘境冠军！</span>
              </>
            )}
          </h2>
          {game.winReason && (
            <p className="mt-1 text-[11px] font-medium text-amber-50 sm:text-xs">{game.winReason}</p>
          )}
          <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 text-[10.5px] font-bold">
            <span className="whitespace-nowrap rounded-full bg-white/20 px-2 py-0.5 text-amber-50">
              共 {game.round} 轮
            </span>
            <span className="whitespace-nowrap rounded-full bg-white/20 px-2 py-0.5 text-amber-50">
              {isTeamMode ? '🤝 双人组队 2v2' : `⚔️ ${game.players.length}人混战`}
            </span>
            <span className="whitespace-nowrap rounded-full bg-white/20 px-2 py-0.5 text-amber-50">
              {game.finishIndex} 格赛道
            </span>
          </div>
        </div>

        {/* 中间独立滚动列表区 */}
        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
          {isTeamMode && teamGroups.length > 0 ? (
            <div className="space-y-2.5 sm:space-y-3">
              {teamGroups.map((tg, idx) => {
                const meta = TEAM_META[tg.teamId];
                const isChamp = game.winnerTeamId ? tg.teamId === game.winnerTeamId : idx === 0;
                return (
                  <div
                    key={tg.teamId}
                    className={`rounded-2xl border-2 p-2.5 sm:p-3.5 ${
                      isChamp
                        ? 'border-amber-400 bg-amber-50/90 shadow-xs'
                        : 'border-stone-200 bg-white'
                    }`}
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span
                          className={`whitespace-nowrap rounded-lg px-2 py-0.5 text-[11px] font-black sm:text-xs ${getRankBadgeClass(idx)}`}
                        >
                          第 {idx + 1} 名
                        </span>
                        <span
                          className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-extrabold sm:px-2.5 sm:text-xs ${meta.badgeClass}`}
                        >
                          {meta.emoji} {meta.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] font-bold">
                        <span className="whitespace-nowrap rounded-full bg-stone-100 px-2 py-0.5 text-stone-600">
                          总进度 {tg.totalProg}格
                        </span>
                        <span
                          className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-black ${
                            tg.sharedScore > 0
                              ? 'bg-amber-200 text-amber-950'
                              : 'bg-stone-100 text-stone-500'
                          }`}
                        >
                          每人 +{tg.sharedScore} 分
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 sm:gap-2">
                      {tg.members.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-stone-200/80 bg-white/85 p-2 sm:p-2.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-white p-0.5 shadow"
                              style={{ backgroundColor: p.color }}
                            >
                              <PlayerAvatar
                                avatarEmoji={p.avatar}
                                avatarImage={p.avatarImage}
                                alt={p.name}
                                className="h-full w-full"
                                emojiClassName="text-base"
                              />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-bold text-stone-900">
                                {p.name} {p.finishedAtFinish ? '👑' : ''}
                              </div>
                              <div className="truncate text-[10.5px] text-stone-500">
                                进度 {Math.round(game.nodes[p.position]?.progressRank ?? p.position)}/
                                {game.finishIndex} · {p.cash}金
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1 text-[10px] font-bold">
                            <span className="whitespace-nowrap rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-800">
                              🛡️{p.stats.hazardsCountered}
                            </span>
                            <span className="whitespace-nowrap rounded bg-rose-50 px-1.5 py-0.5 text-rose-800">
                              💥{p.stats.returnedToStartCount}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2">
              {ranked.map((p, idx) => {
                const reward = game.scoreRewards?.[p.id];
                const rankProg = Math.round(game.nodes[p.position]?.progressRank ?? p.position);
                return (
                  <div
                    key={p.id}
                    className={`flex flex-col gap-2 rounded-xl border p-2.5 sm:flex-row sm:items-center sm:justify-between sm:p-3 ${
                      idx === 0
                        ? 'border-amber-400 bg-amber-50/90 shadow-2xs'
                        : 'border-stone-200 bg-white'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-black sm:text-xs ${getRankBadgeClass(idx)}`}
                        >
                          #{idx + 1}
                        </span>
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-white p-0.5 shadow sm:h-10 sm:w-10"
                          style={{ backgroundColor: p.color }}
                        >
                          <PlayerAvatar
                            avatarEmoji={p.avatar}
                            avatarImage={p.avatarImage}
                            alt={p.name}
                            className="h-full w-full"
                            emojiClassName="text-base sm:text-lg"
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-bold text-stone-900 sm:text-sm">
                            {p.name}
                          </div>
                          <div className="truncate text-[11px] text-stone-500">
                            进度 {rankProg}/{game.finishIndex} · 💰 {p.cash} 金
                          </div>
                        </div>
                      </div>

                      {reward && (
                        <span
                          className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-extrabold ${
                            reward.scoreEarned > 0
                              ? 'bg-amber-200 text-amber-950'
                              : 'bg-stone-100 text-stone-500'
                          }`}
                        >
                          +{reward.scoreEarned} 积分
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 border-t border-stone-100/90 pt-2 text-[10.5px] font-semibold text-stone-600 sm:shrink-0 sm:border-t-0 sm:pt-0 sm:text-[11px]">
                      <span className="whitespace-nowrap rounded bg-emerald-100 px-2 py-0.5 text-emerald-800">
                        🛡️ 化解 {p.stats.hazardsCountered}
                      </span>
                      <span className="whitespace-nowrap rounded bg-rose-100 px-2 py-0.5 text-rose-800">
                        💥 回原点 {p.stats.returnedToStartCount}
                      </span>
                      <span className="whitespace-nowrap rounded bg-sky-100 px-2 py-0.5 text-sky-800">
                        🛝 滑梯 {p.stats.slidesTaken}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 底部固定操作栏 */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-amber-900/10 bg-[#FAF3E3] px-3.5 py-3 sm:justify-end sm:px-5">
          {onLeave && (
            <button
              type="button"
              onClick={onLeave}
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-stone-700 hover:bg-stone-100 sm:text-sm"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>退出房间</span>
            </button>
          )}
          {isHost ? (
            <button
              type="button"
              onClick={onRestart}
              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-extrabold text-white shadow-md hover:bg-amber-500 sm:flex-none sm:px-5 sm:py-2.5 sm:text-sm"
            >
              <RotateCcw className="h-4 w-4" />
              <span>返回大厅再来一局</span>
            </button>
          ) : (
            <span className="flex-1 text-center text-xs font-medium text-stone-500 sm:flex-none">
              等待房主发起下一局探险…
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
