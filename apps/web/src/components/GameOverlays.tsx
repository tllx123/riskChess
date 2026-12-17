import { useEffect, useState } from 'react';
import {
  HAZARD_TAG_META,
  ITEM_CATEGORY_META,
  SHOP_ITEMS,
  type BroadcastEvent,
  type GameState,
} from '@risk-chess/shared';
import { BookOpen, Trophy, X, RotateCcw } from 'lucide-react';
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
}: {
  game: GameState;
  isHost: boolean;
  onRestart: () => void;
}) {
  if (game.phase !== 'GAME_OVER') return null;

  const ranked = [...game.players].sort((a, b) => {
    if (a.id === game.winnerId) return -1;
    if (b.id === game.winnerId) return 1;
    const ra = game.nodes[a.position]?.progressRank ?? a.position;
    const rb = game.nodes[b.position]?.progressRank ?? b.position;
    if (rb !== ra) return rb - ra;
    return b.cash - a.cash;
  });

  const winner = ranked[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border-2 border-amber-400 bg-[#FCF8EE] shadow-2xl">
        <div className="bg-gradient-to-r from-amber-600 via-amber-500 to-yellow-500 px-6 py-5 text-center text-white">
          <Trophy className="mx-auto h-10 w-10 drop-shadow" />
          <h2 className="mt-2 flex items-center justify-center gap-2 text-2xl font-black">
            {winner && (
              <PlayerAvatar
                avatarEmoji={winner.avatar}
                avatarImage={winner.avatarImage}
                alt={winner.name}
                className="h-9 w-9 border-2 border-white bg-white/20"
                emojiClassName="text-xl"
              />
            )}
            <span>{winner?.name} 登顶秘境冠军！</span>
          </h2>
          <p className="mt-1 text-xs font-medium text-amber-50">{game.winReason}</p>
        </div>

        <div className="space-y-3 p-5">
          <div className="space-y-2">
            {ranked.map((p, idx) => {
              const reward = game.scoreRewards?.[p.id];
              return (
                <div
                  key={p.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 ${
                    idx === 0
                      ? 'border-amber-400 bg-amber-50/90'
                      : 'border-stone-200 bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 text-center text-sm font-black text-amber-700">
                      #{idx + 1}
                    </span>
                    <span
                      className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-white p-0.5 shadow"
                      style={{ backgroundColor: p.color }}
                    >
                      <PlayerAvatar
                        avatarEmoji={p.avatar}
                        avatarImage={p.avatarImage}
                        alt={p.name}
                        className="h-full w-full"
                        emojiClassName="text-lg"
                      />
                    </span>
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
                        <span>{p.name}</span>
                        {reward && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                              reward.scoreEarned > 0
                                ? 'bg-amber-200 text-amber-950'
                                : 'bg-stone-100 text-stone-500'
                            }`}
                          >
                            +{reward.scoreEarned} 积分
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-stone-500">
                        终点进度 {Math.round(game.nodes[p.position]?.progressRank ?? p.position)}/
                        {game.finishIndex} · 余钱 {p.cash} 金
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 text-[11px] text-stone-600">
                    <span className="rounded bg-emerald-100 px-2 py-0.5 text-emerald-800">
                      化解 {p.stats.hazardsCountered}
                    </span>
                    <span className="rounded bg-rose-100 px-2 py-0.5 text-rose-800">
                      回原点 {p.stats.returnedToStartCount}
                    </span>
                    <span className="rounded bg-sky-100 px-2 py-0.5 text-sky-800">
                      滑梯 {p.stats.slidesTaken}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end pt-2">
            {isHost ? (
              <button
                type="button"
                onClick={onRestart}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-bold text-white shadow-md hover:bg-amber-500"
              >
                <RotateCcw className="h-4 w-4" />
                返回大厅再来一局
              </button>
            ) : (
              <span className="text-xs font-medium text-stone-500">
                等待房主发起下一局探险…
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
