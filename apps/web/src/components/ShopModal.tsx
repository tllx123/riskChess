import { useEffect, useMemo, useState } from 'react';
import {
  BLESSING_MAP,
  HAZARD_EVENT_MAP,
  HAZARD_RADAR_LOOKAHEAD,
  HAZARD_TAG_META,
  ITEM_CATEGORY_META,
  MAX_DEFENSE_EQUIPPED,
  RARITY_META,
  SHOP_ITEM_MAP,
  SHOP_REFRESH_COST,
  TACTIC_SLOT_LIMIT,
  TEAM_META,
  TEAM_SHOP_MAX_TRANSFERS,
  TEAM_SHOP_TRANSFER_CASH,
  type BlessingId,
  type GameState,
  type HazardTag,
  type ItemCategory,
  type OwnedItem,
  type PlayerState,
  type ShopOffer,
} from '@risk-chess/shared';
import {
  Backpack,
  CheckCircle2,
  Coins,
  Gift,
  Map as MapIcon,
  Radar,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import { getDefenseCornerIcon, ItemDefenseBadges } from './ItemDefenseBadges';

interface ShopModalProps {
  game: GameState;
  me: PlayerState;
  reasonText: string;
  onBuy: (itemId: string, offerId?: string) => void;
  onSell: (instanceId: string) => void;
  onRefresh: () => void;
  onSelectBlessing?: (blessingId: BlessingId) => void;
  onTeamTransferCash?: () => void;
  onMinimize?: () => void;
  onDone: () => void;
}

export function ShopModal({
  game,
  me,
  reasonText,
  onBuy,
  onSell,
  onRefresh,
  onSelectBlessing,
  onTeamTransferCash,
  onMinimize,
  onDone,
}: ShopModalProps) {
  const [activeCat, setActiveCat] = useState<'all' | ItemCategory>('all');
  const [mobileTab, setMobileTab] = useState<'shop' | 'bag'>('shop');
  const [radarTarget, setRadarTarget] = useState<'self' | 'ally'>('self');

  const isTeamMode = game.config.teamMode === 'team_2v2';
  const teammate =
    isTeamMode && me.teamId
      ? game.players.find((p) => p.id !== me.id && p.teamId === me.teamId) ?? null
      : null;
  const teamMeta = isTeamMode && me.teamId ? TEAM_META[me.teamId] : null;
  const radarPlayer = radarTarget === 'ally' && teammate ? teammate : me;
  const transfersUsed = me.shopTransferCount ?? 0;
  const transfersLeft = Math.max(0, TEAM_SHOP_MAX_TRANSFERS - transfersUsed);

  // 支持桌面端按 ESC 暂时收起商店查看棋盘
  useEffect(() => {
    if (!onMinimize) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onMinimize();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onMinimize]);

  const offers: ShopOffer[] =
    game.phase === 'PREP_SHOP'
      ? me.prepShopOffers ?? []
      : game.pendingAction?.type === 'PASSING_SHOP'
      ? game.pendingAction.offers ?? []
      : [];

  const refreshesLeft =
    game.phase === 'PREP_SHOP'
      ? me.prepShopRefreshesLeft ?? 0
      : game.pendingAction?.type === 'PASSING_SHOP'
      ? game.pendingAction.refreshesLeft ?? 0
      : 0;

  // 沿地图拓扑向前扫描可达格（含险道岔路）中的明牌危机与滑梯
  const radar = useMemo(() => {
    const tagCounts: Partial<Record<HazardTag, number>> = {};
    let slideCount = 0;
    const visited = new Set<number>();
    const queue: Array<{ idx: number; dist: number }> = [{ idx: radarPlayer.position, dist: 0 }];

    while (queue.length > 0) {
      const { idx, dist } = queue.shift()!;
      if (dist >= HAZARD_RADAR_LOOKAHEAD) continue;
      const node = game.nodes[idx];
      if (!node) continue;

      const nextList: number[] = [];
      if (typeof node.nextIndex === 'number') nextList.push(node.nextIndex);
      if (node.branchEntryId) {
        const br = game.branches?.find((b) => b.id === node.branchEntryId);
        if (br && br.nodeIndices.length > 0) nextList.push(br.nodeIndices[0]);
      }

      for (const nIdx of nextList) {
        if (visited.has(nIdx)) continue;
        visited.add(nIdx);
        const target = game.nodes[nIdx];
        if (!target) continue;
        if (target.type === 'slide_down') slideCount++;
        if (target.type === 'hazard' && target.hazardId) {
          const visibleHazard = target.isRiskBranch
            ? Boolean(target.revealed)
            : game.config.hazardVisibility === 'open' || Boolean(target.revealed);
          if (visibleHazard) {
            const hz = HAZARD_EVENT_MAP[target.hazardId];
            if (hz) tagCounts[hz.tag] = (tagCounts[hz.tag] ?? 0) + 1;
          }
        }
        queue.push({ idx: nIdx, dist: dist + 1 });
      }
    }
    return { tagCounts, slideCount };
  }, [game.branches, game.config.hazardVisibility, game.nodes, radarPlayer.position]);

  // 当前雷达对象的克制标签集合
  const coveredTags = useMemo(() => {
    const set = new Set<HazardTag>();
    for (const own of radarPlayer.inventory) {
      SHOP_ITEM_MAP[own.itemId]?.countersTags?.forEach((t) => set.add(t));
    }
    return set;
  }, [radarPlayer.inventory]);

  // 过滤当前动态货架并把雷达推荐与特卖优先排在前面
  const displayedOffers = useMemo(() => {
    const isOfferRecommended = (offer: ShopOffer) => {
      const item = SHOP_ITEM_MAP[offer.itemId];
      if (!item) return false;
      return (
        (item.countersTags?.some((t) => (radar.tagCounts[t] ?? 0) > 0 && !coveredTags.has(t)) ??
          false) ||
        (item.passiveKind === 'prevent_slide' && radar.slideCount > 0)
      );
    };

    return offers
      .filter((offer) => {
        const it = SHOP_ITEM_MAP[offer.itemId];
        if (!it) return false;
        if (!game.config.enableSabotageItems && it.category === 'sabotage') return false;
        if (activeCat !== 'all' && it.category !== activeCat) return false;
        return true;
      })
      .sort((a, b) => {
        if (Boolean(a.sold) !== Boolean(b.sold)) return Number(Boolean(a.sold)) - Number(Boolean(b.sold));
        const recDiff = Number(isOfferRecommended(b)) - Number(isOfferRecommended(a));
        if (recDiff !== 0) return recDiff;
        return Number(Boolean(b.discountLabel)) - Number(Boolean(a.discountLabel));
      });
  }, [activeCat, coveredTags, game.config.enableSabotageItems, offers, radar.slideCount, radar.tagCounts]);

  const bagFull = me.inventory.length >= game.config.inventoryLimit;
  const defenseCount = me.inventory.filter(
    (it) => SHOP_ITEM_MAP[it.itemId]?.category === 'defense'
  ).length;
  const defenseFull = defenseCount >= MAX_DEFENSE_EQUIPPED;
  const tacticFull = (me.tacticCards?.length ?? 0) >= TACTIC_SLOT_LIMIT;
  const doneLabel = game.phase === 'PREP_SHOP' ? '整备完毕出发' : '离开商店';

  const renderOwnedCard = (owned: OwnedItem) => {
    const def = SHOP_ITEM_MAP[owned.itemId];
    if (!def) return null;
    const isFullRefund =
      typeof owned.boughtThisShopPrice === 'number' && owned.durability === owned.maxDurability;
    const refund = isFullRefund
      ? owned.boughtThisShopPrice!
      : Math.max(
          10,
          Math.round(
            def.price *
              game.config.sellRefundRate *
              (owned.durability / Math.max(1, owned.maxDurability))
          )
        );
    return (
      <div
        key={owned.instanceId}
        className="rounded-xl border border-stone-200 bg-stone-50/90 p-2.5"
      >
        {/* 第一行：标题与耐久 */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-bold text-stone-900">
            <span className="shrink-0">{def.emoji}</span>
            <span className="truncate" title={def.name}>
              {def.name}
            </span>
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-md border border-stone-200/80 bg-white px-1.5 py-0.5 text-[10.5px] font-bold text-stone-600">
            耐久 {owned.durability}/{owned.maxDurability}
          </span>
        </div>

        {/* 第二行：防御徽章全宽舒展排布 */}
        <ItemDefenseBadges item={def} variant="compact" className="mt-1.5" />

        {/* 第三行：简述与原价/折价退款按钮 */}
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-stone-200/70 pt-2">
          <span className="min-w-0 flex-1 truncate text-[11px] text-stone-500" title={def.shortDesc}>
            {def.shortDesc}
          </span>
          <button
            type="button"
            onClick={() => onSell(owned.instanceId)}
            className={`inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
              isFullRefund
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            <Trash2 className="h-3 w-3" />
            {isFullRefund ? `原价退 +${refund}金` : `折价 +${refund}金`}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      onClick={() => onMinimize?.()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-0 backdrop-blur-xs sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[100dvh] w-full max-w-5xl flex-col overflow-hidden rounded-none border-0 border-amber-700/35 bg-[#FCF8EE] shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-2xl sm:border-2"
      >
        {/* 商店顶栏 */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-900/15 bg-gradient-to-r from-amber-800 to-amber-700 px-3.5 py-2.5 text-white sm:px-5 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <ShoppingBag className="h-5 w-5 shrink-0 text-amber-200 sm:h-6 sm:w-6" />
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold sm:text-lg">秘境黑市商栈</h2>
              <p className="hidden truncate text-xs text-amber-100 sm:block">{reasonText}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <div className="whitespace-nowrap rounded-xl bg-black/25 px-2.5 py-1 text-xs font-bold text-amber-200 sm:px-3 sm:py-1.5 sm:text-sm">
              <Coins className="mr-1 inline h-3.5 w-3.5 sm:h-4 sm:w-4" />
              {me.cash}金
            </div>
            <div className="whitespace-nowrap rounded-xl bg-black/25 px-2 py-1 text-[11px] font-semibold sm:px-2.5 sm:py-1.5 sm:text-xs">
              🛡️{me.inventory.length}/{game.config.inventoryLimit} · ⚡{me.tacticCards?.length ?? 0}/
              {TACTIC_SLOT_LIMIT}
            </div>
            {onMinimize && (
              <button
                type="button"
                onClick={onMinimize}
                title="暂时收起商店，查看棋盘格子后再回来购买（快捷键 ESC）"
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl border border-white/30 bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white transition hover:bg-white/25 sm:px-3 sm:py-2"
              >
                <MapIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span>看地图</span>
              </button>
            )}
            <button
              type="button"
              onClick={onDone}
              className="hidden shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-white shadow-md transition hover:bg-emerald-400 lg:inline-flex"
            >
              <CheckCircle2 className="h-4 w-4" />
              {doneLabel}
            </button>
          </div>
        </div>

        <div className="shrink-0 truncate border-b border-amber-900/10 bg-amber-100/70 px-3.5 py-1 text-[11px] font-medium text-amber-950 sm:hidden">
          {reasonText}
        </div>

        {/* 开局肉鸽秘境祝福三选一（仅开局整备阶段且房主启用时显示） */}
        {game.phase === 'PREP_SHOP' &&
          game.config.enableBlessings &&
          onSelectBlessing &&
          (me.prepBlessingChoices?.length ?? 0) > 0 && (
            <div className="shrink-0 border-b border-amber-900/15 bg-gradient-to-r from-violet-50/90 via-amber-50/85 to-rose-50/80 px-3.5 py-2 sm:px-5">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-amber-950">
                  <Sparkles className="h-3.5 w-3.5 text-violet-600" />
                  开局秘境祝福 · 三选一流派天赋
                </span>
                <span className="text-[11px] font-semibold text-stone-600">
                  {me.blessingId
                    ? `已锁定：${BLESSING_MAP[me.blessingId]?.emoji ?? ''} ${BLESSING_MAP[me.blessingId]?.name ?? ''}（出发前可切换）`
                    : '点击选择一项本局被动祝福（未选出发将自动锁定首项）'}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {me.prepBlessingChoices!.map((bid) => {
                  const def = BLESSING_MAP[bid];
                  if (!def) return null;
                  const selected = me.blessingId === bid;
                  return (
                    <button
                      key={bid}
                      type="button"
                      onClick={() => onSelectBlessing(bid)}
                      className={`flex cursor-pointer items-start gap-2 rounded-xl border-2 px-2.5 py-1.5 text-left transition ${
                        selected
                          ? 'border-violet-500 bg-white shadow-sm ring-2 ring-violet-300/70'
                          : 'border-amber-200/80 bg-white/80 hover:border-amber-400 hover:bg-white'
                      }`}
                    >
                      <span className="mt-0.5 text-xl leading-none">{def.emoji}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-xs font-black text-stone-900">
                            {def.name}
                          </span>
                          {selected && (
                            <span className="shrink-0 rounded-full bg-violet-600 px-1.5 py-0.2 text-[9.5px] font-bold text-white">
                              已选
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[10.5px] leading-snug font-semibold text-stone-600">
                          {def.tagline}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

        {/* 前方危机雷达条 + 组队协同切换/转账 */}
        <div className="no-scrollbar flex shrink-0 flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-amber-900/10 bg-amber-50/90 px-3.5 py-2.5 text-xs sm:px-5 lg:flex-wrap lg:gap-2 lg:overflow-visible">
          {teammate && (
            <div className="inline-flex shrink-0 items-center rounded-lg border border-indigo-200 bg-white p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setRadarTarget('self')}
                className={`cursor-pointer rounded-md px-2 py-0.5 transition ${
                  radarTarget === 'self'
                    ? 'bg-amber-600 text-white'
                    : 'text-stone-600 hover:text-amber-800'
                }`}
              >
                看自己
              </button>
              <button
                type="button"
                onClick={() => setRadarTarget('ally')}
                className={`cursor-pointer rounded-md px-2 py-0.5 transition ${
                  radarTarget === 'ally'
                    ? 'bg-indigo-600 text-white'
                    : 'text-stone-600 hover:text-indigo-800'
                }`}
              >
                <Users className="mr-0.5 inline h-3 w-3" />
                看队友({teammate.name})
              </button>
            </div>
          )}

          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-bold text-amber-900">
            <Radar className="h-3.5 w-3.5 text-amber-600 sm:h-4 sm:w-4" />
            {radarTarget === 'ally' && teammate
              ? `${teammate.name} 前方${HAZARD_RADAR_LOOKAHEAD}步:`
              : `前方${HAZARD_RADAR_LOOKAHEAD}步:`}
          </span>
          {Object.entries(radar.tagCounts).length === 0 && radar.slideCount === 0 ? (
            <span className="shrink-0 whitespace-nowrap text-stone-500">
              {game.config.hazardVisibility === 'open'
                ? '前方暂未侦测到高危陷阱'
                : '迷雾/盲盒模式，建议常备万能包或回溯锚'}
            </span>
          ) : (
            <>
              {(Object.entries(radar.tagCounts) as [HazardTag, number][]).map(([tag, count]) => {
                const meta = HAZARD_TAG_META[tag];
                const isCovered = coveredTags.has(tag);
                return (
                  <span
                    key={tag}
                    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold sm:px-2.5 sm:text-xs ${
                      isCovered ? 'border-emerald-300 bg-emerald-100 text-emerald-800' : meta.pillClass
                    }`}
                  >
                    <span>{meta.emoji}</span>
                    <span>
                      {meta.name}×{count}
                    </span>
                    {isCovered ? (
                      <span className="text-[10px]">✓已配</span>
                    ) : (
                      <span className="text-[10px] font-bold text-rose-700">缺</span>
                    )}
                  </span>
                );
              })}
              {radar.slideCount > 0 && (
                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-rose-300 bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800 sm:px-2.5 sm:text-xs">
                  🛝 滑梯×{radar.slideCount}(推荐钩爪)
                </span>
              )}
            </>
          )}

          {teammate && onTeamTransferCash && (
            <button
              type="button"
              disabled={transfersLeft <= 0 || me.cash < TEAM_SHOP_TRANSFER_CASH}
              onClick={onTeamTransferCash}
              title={`队友 ${teammate.name} 当前 ${teammate.cash} 金（每次逛店限 ${TEAM_SHOP_MAX_TRANSFERS} 次）`}
              className={`ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-extrabold transition ${
                transfersLeft > 0 && me.cash >= TEAM_SHOP_TRANSFER_CASH
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                  : 'cursor-not-allowed border-stone-200 bg-stone-100 text-stone-400'
              }`}
            >
              <Gift className="h-3.5 w-3.5" />
              <span>
                {teamMeta?.emoji ?? '🤝'} 赠{teammate.name} {TEAM_SHOP_TRANSFER_CASH}金 (剩{transfersLeft}次 · 友{teammate.cash}金)
              </span>
            </button>
          )}
        </div>

        {/* 移动端双 Tab 切换 */}
        <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-amber-900/10 bg-white/75 px-3.5 py-2 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileTab('shop')}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-bold transition ${
              mobileTab === 'shop'
                ? 'bg-amber-700 text-white shadow-xs'
                : 'bg-stone-100 text-stone-700'
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            当期货架 ({displayedOffers.filter((o) => !o.sold).length})
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('bag')}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-bold transition ${
              mobileTab === 'bag'
                ? 'bg-amber-700 text-white shadow-xs'
                : 'bg-stone-100 text-stone-700'
            }`}
          >
            <Backpack className="h-3.5 w-3.5" />
            行囊与战术卡 ({me.inventory.length}+{me.tacticCards?.length ?? 0})
          </button>
        </div>

        {/* 主内容 */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden p-3 sm:p-4 lg:grid-cols-12 lg:gap-4">
          <div
            className={`${
              mobileTab === 'shop' ? 'flex' : 'hidden'
            } min-h-0 flex-col lg:col-span-8 lg:flex`}
          >
            {/* 分类页签 + 换一批刷新按钮 */}
            <div className="mb-2.5 flex items-center justify-between gap-2 lg:mb-3">
              <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap gap-1.5 overflow-x-auto pb-0.5 lg:flex-wrap">
                <button
                  type="button"
                  onClick={() => setActiveCat('all')}
                  className={`shrink-0 cursor-pointer whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    activeCat === 'all'
                      ? 'bg-stone-900 text-white'
                      : 'bg-stone-200/80 text-stone-700 hover:bg-stone-300'
                  }`}
                >
                  当期货架 ({offers.length})
                </button>
                {(Object.keys(ITEM_CATEGORY_META) as ItemCategory[]).map((cat) => {
                  if (!game.config.enableSabotageItems && cat === 'sabotage') return null;
                  const m = ITEM_CATEGORY_META[cat];
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setActiveCat(cat)}
                      className={`shrink-0 cursor-pointer whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                        activeCat === cat
                          ? 'bg-amber-700 text-white'
                          : 'bg-amber-100/80 text-amber-900 hover:bg-amber-200'
                      }`}
                    >
                      {m.emoji} {m.label}
                    </button>
                  );
                })}
              </div>

              {(() => {
                const isFreeShadowRefresh =
                  me.blessingId === 'shadow_merchant' && !me.freeRefreshUsedInShop;
                const effectiveRefreshCost = isFreeShadowRefresh ? 0 : SHOP_REFRESH_COST;
                const canRefresh = refreshesLeft > 0 && me.cash >= effectiveRefreshCost;
                return (
                  <button
                    type="button"
                    disabled={!canRefresh}
                    onClick={onRefresh}
                    title={
                      isFreeShadowRefresh
                        ? '暗影商贩祝福：本次进店首次刷新免费！'
                        : `花费 ${SHOP_REFRESH_COST} 金币刷新一批新货架`
                    }
                    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-xs font-extrabold transition ${
                      canRefresh
                        ? isFreeShadowRefresh
                          ? 'cursor-pointer border-violet-400 bg-violet-100 text-violet-900 hover:bg-violet-200'
                          : 'cursor-pointer border-violet-300 bg-violet-50 text-violet-800 hover:bg-violet-100'
                        : 'cursor-not-allowed border-stone-200 bg-stone-100 text-stone-400'
                    }`}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{isFreeShadowRefresh ? '首刷免费' : `换一批 ${SHOP_REFRESH_COST}金`}</span>
                    <span className="text-[10px] opacity-75">({refreshesLeft})</span>
                  </button>
                );
              })()}
            </div>

            {/* 动态货架网格 */}
            <div className="grid min-h-0 flex-1 auto-rows-max grid-cols-1 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2 sm:gap-2.5">
              {displayedOffers.map((offer) => {
                const item = SHOP_ITEM_MAP[offer.itemId];
                if (!item) return null;
                const isSold = Boolean(offer.sold);
                const isDefenseBlocked = item.category === 'defense' && defenseFull;
                const slotFull =
                  item.slotKind === 'tactic' ? tacticFull : bagFull || isDefenseBlocked;
                const canAfford = me.cash >= offer.price;
                const isSurvivalSlotPrompt =
                  !isSold && !bagFull && defenseFull && item.category === 'survival';
                const isRecommended =
                  !isSold &&
                  !isDefenseBlocked &&
                  ((item.countersTags?.some(
                    (t) => (radar.tagCounts[t] ?? 0) > 0 && !coveredTags.has(t)
                  ) ??
                    false) ||
                    (item.passiveKind === 'prevent_slide' && radar.slideCount > 0));
                const rarityMeta = RARITY_META[item.rarity];
                const catMeta = ITEM_CATEGORY_META[item.category];
                const corner = getDefenseCornerIcon(item);

                return (
                  <div
                    key={offer.offerId}
                    className={`flex flex-col justify-between rounded-xl border-2 bg-white p-2.5 shadow-2xs transition sm:p-3 ${
                      isSold
                        ? 'border-stone-200 bg-stone-50/70 opacity-60'
                        : isRecommended
                        ? 'border-amber-500 ring-2 ring-amber-300/60'
                        : offer.isBlackMarket
                        ? 'border-purple-400'
                        : rarityMeta.borderClass
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-lg sm:h-9 sm:w-9 sm:text-xl">
                            <span>{item.emoji}</span>
                            {corner && (
                              <span
                                title={corner.title}
                                className="pointer-events-none absolute -right-1 -bottom-1 flex h-4.5 w-4.5 items-center justify-center rounded-full border border-white bg-stone-900/90 text-[10px] leading-none shadow-xs sm:h-5 sm:w-5 sm:text-[11px]"
                              >
                                {corner.emoji}
                              </span>
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="truncate text-sm font-bold text-stone-900">
                                {item.name}
                              </span>
                              {offer.discountLabel && !isSold && (
                                <span className="shrink-0 rounded bg-rose-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                                  🏷️ {offer.discountLabel}
                                </span>
                              )}
                              {offer.isBlackMarket && !isSold && (
                                <span className="shrink-0 rounded bg-purple-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  ✨ 黑市稀有
                                </span>
                              )}
                              {isRecommended && (
                                <span className="shrink-0 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  雷达推荐
                                </span>
                              )}
                              {isSurvivalSlotPrompt && !isRecommended && (
                                <span className="shrink-0 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  保命位推荐
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1">
                              <span
                                className={`inline-block rounded border px-1.5 py-0.2 text-[10px] font-semibold ${catMeta.badgeClass}`}
                              >
                                {catMeta.label}
                              </span>
                              <span className="rounded bg-stone-100 px-1.5 py-0.2 text-[10px] font-semibold text-stone-600">
                                {item.slotKind === 'tactic' ? '⚡ 进战术卡槽' : '🛡️ 进防具行囊'}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="block whitespace-nowrap rounded-lg bg-amber-100 px-2 py-0.5 text-xs font-extrabold text-amber-900">
                            {offer.price}金
                          </span>
                          {offer.discountLabel && offer.originalPrice > offer.price && (
                            <span className="mt-0.5 block text-[10px] text-stone-400 line-through">
                              {offer.originalPrice}金
                            </span>
                          )}
                        </div>
                      </div>

                      <ItemDefenseBadges item={item} variant="full" />

                      <p className="mt-1.5 text-xs leading-snug text-stone-600 sm:mt-2 sm:leading-relaxed">
                        {item.description}
                      </p>
                    </div>

                    <div className="mt-2 flex items-center justify-between sm:mt-2.5">
                      <span className="text-[11px] font-semibold text-stone-500">
                        可用 {item.maxDurability} 次
                      </span>
                      <button
                        type="button"
                        disabled={isSold || !canAfford || slotFull}
                        onClick={() => onBuy(item.id, offer.offerId)}
                        className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                          !isSold && canAfford && !slotFull
                            ? 'cursor-pointer bg-amber-600 text-white hover:bg-amber-500'
                            : 'cursor-not-allowed bg-stone-200 text-stone-400'
                        }`}
                      >
                        {isSold
                          ? '已购入'
                          : isDefenseBlocked
                          ? `专项已满(${MAX_DEFENSE_EQUIPPED}/${MAX_DEFENSE_EQUIPPED})`
                          : slotFull
                          ? item.slotKind === 'tactic'
                            ? '战术卡已满'
                            : '行囊已满'
                          : canAfford
                          ? '购买装备'
                          : '金币不足'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 右侧：防具行囊 + 独立战术卡槽管理 */}
          <div
            className={`${
              mobileTab === 'bag' ? 'flex' : 'hidden'
            } min-h-0 flex-col rounded-xl border border-amber-900/15 bg-white p-3.5 lg:col-span-4 lg:flex`}
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-1 border-b border-stone-100 pb-2">
              <span className="text-sm font-bold text-stone-800">我的装备与战术卡</span>
              <span className="whitespace-nowrap text-[11px] text-stone-500">
                新购原价退 · 旧装返 {Math.round(game.config.sellRefundRate * 100)}%
              </span>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5">
              {/* 防具行囊 */}
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-1 text-xs font-extrabold text-emerald-900">
                  <span className="inline-flex items-center gap-1">
                    <Backpack className="h-3.5 w-3.5" />
                    防具与保命行囊 ({me.inventory.length}/{game.config.inventoryLimit})
                  </span>
                  <span
                    title="无论背包容量多少，专项防护装最多同时携带 3 件，剩余格位请配备保命神器"
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      defenseFull
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    专项 {defenseCount}/{MAX_DEFENSE_EQUIPPED}
                  </span>
                </div>
                {defenseFull && !bagFull && (
                  <div className="mb-2 rounded-lg border border-amber-300/80 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900">
                    专项防具已达上限（{MAX_DEFENSE_EQUIPPED}/{MAX_DEFENSE_EQUIPPED}），剩余{' '}
                    {game.config.inventoryLimit - me.inventory.length} 格可配备保命神器！
                  </div>
                )}
                {me.inventory.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-stone-200 py-4 text-center text-xs text-stone-400">
                    暂未配备防具或保命神器
                  </div>
                ) : (
                  <div className="space-y-2">{me.inventory.map(renderOwnedCard)}</div>
                )}
              </div>

              {/* 独立战术秘卡槽 */}
              <div>
                <div className="mb-1.5 flex items-center gap-1 text-xs font-extrabold text-sky-900">
                  <Zap className="h-3.5 w-3.5 text-sky-600" />
                  独立战术秘卡槽 ({me.tacticCards?.length ?? 0}/{TACTIC_SLOT_LIMIT})
                </div>
                {!me.tacticCards || me.tacticCards.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-sky-200 bg-sky-50/40 py-4 text-center text-xs text-stone-400">
                    不占防具位！可装配推进或互坑战术卡
                  </div>
                ) : (
                  <div className="space-y-2">{me.tacticCards.map(renderOwnedCard)}</div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 移动端底部固定确认栏 */}
        <div className="flex items-center justify-between gap-2 border-t border-amber-900/15 bg-white px-3.5 py-2.5 lg:hidden">
          <div className="min-w-0 truncate text-xs font-semibold text-stone-600">
            余额 <span className="font-extrabold text-amber-700">{me.cash}金</span> · 🛡️
            {me.inventory.length}/{game.config.inventoryLimit} ⚡{me.tacticCards?.length ?? 0}/
            {TACTIC_SLOT_LIMIT}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {onMinimize && (
              <button
                type="button"
                onClick={onMinimize}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-900 transition hover:bg-amber-100"
              >
                <MapIcon className="h-3.5 w-3.5" />
                看地图
              </button>
            )}
            <button
              type="button"
              onClick={onDone}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-white shadow-md transition hover:bg-emerald-400"
            >
              <CheckCircle2 className="h-4 w-4" />
              {doneLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
