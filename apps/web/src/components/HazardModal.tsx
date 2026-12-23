import {
  COLLISION_KICK_STEPS,
  COLLISION_STEAL_CASH,
  GAMBLER_SOUL_EXTRA_BONUS,
  GAMBLE_SUCCESS_MIN_ROLL,
  HAZARD_EVENT_MAP,
  HAZARD_TAG_META,
  ITEM_CATEGORY_META,
  MAX_DEFENSE_EQUIPPED,
  PENALTY_MODE_LABELS,
  PUSH_LUCK_BONUS_CASH,
  PUSH_LUCK_FAIL_PENALTY_CASH,
  RISK_BRANCH_BONUS_MULTIPLIER,
  RISK_BRANCH_DURABILITY_COST,
  RISK_BRANCH_FORBID_BRIBE,
  SHADOW_MERCHANT_BRIBE_DISCOUNT,
  SHOP_ITEM_MAP,
  TACTIC_SLOT_LIMIT,
  TEAM_ALLY_MEET_INSPIRE_CASH,
  TEAM_ASSIST_MAX_DISTANCE,
  TEAM_ASSIST_REWARD_CASH,
  TEAM_BOND_GAIN_ALLY_MEET,
  TEAM_BOND_GAIN_ASSIST,
  TEAM_BOND_GAIN_PIONEER,
  TEAM_META,
  TEAM_PIONEER_CASH_GRANT,
  TEAM_PIONEER_ROLL_MAX,
  TEAM_PIONEER_ROLL_MIN,
  computeBribeRequirement,
  type GameState,
  type ItemDef,
  type OwnedItem,
  type PlayerState,
} from '@risk-chess/shared';
import {
  AlertTriangle,
  Anchor,
  ArrowLeftRight,
  Coins,
  Dices,
  Flame,
  Gift,
  GitFork,
  ShieldCheck,
  Sparkles,
  Swords,
  Trash2,
  Users,
} from 'lucide-react';
import { getDefenseCornerIcon, ItemDefenseBadges } from './ItemDefenseBadges';
import { PlayerAvatar } from './PlayerAvatar';

interface HazardModalProps {
  game: GameState;
  me: PlayerState;
  onResolveHazard: (payload: {
    useInstanceId: string | null;
    mode: 'item' | 'ally_assist' | 'gamble' | 'bribe' | 'accept';
  }) => void;
  onResolveSlide: (useHookInstanceId: string | null) => void;
  onResolveBranch: (takeRiskBranch: boolean) => void;
  onResolveCollision: (choice: 'kick' | 'steal') => void;
  onResolvePushLuck: (push: boolean) => void;
  onResolveAllyMeet: (payload: { choice: 'inspire' | 'give_item'; instanceId?: string }) => void;
  onResolvePioneerAssist: (payload: {
    choice: 'boost_roll' | 'grant_cash' | 'transfer_item';
    instanceId?: string;
  }) => void;
  onResolveItemReplace: (discardInstanceId: string | null) => void;
}

export function HazardModal({
  game,
  me,
  onResolveHazard,
  onResolveSlide,
  onResolveBranch,
  onResolveCollision,
  onResolvePushLuck,
  onResolveAllyMeet,
  onResolvePioneerAssist,
  onResolveItemReplace,
}: HazardModalProps) {
  // 1. 危机四选一风险博弈弹窗
  if (game.phase === 'HAZARD_DECISION' && game.pendingAction?.type === 'HAZARD_DECISION') {
    if (game.pendingAction.playerId !== me.id) return null;
    const hz = HAZARD_EVENT_MAP[game.pendingAction.hazardId];
    if (!hz) return null;
    const tagMeta = HAZARD_TAG_META[hz.tag];

    const matchingItems: Array<{ owned: OwnedItem; def: ItemDef }> = [];
    for (const owned of me.inventory) {
      const def = SHOP_ITEM_MAP[owned.itemId];
      if (!def) continue;
      if (def.countersAnyHazard || def.countersTags?.includes(hz.tag)) {
        matchingItems.push({ owned, def });
      }
    }

    const pendingNode = game.nodes[game.pendingAction.nodeIndex];
    const isRiskBranch = Boolean(pendingNode?.isRiskBranch);
    const progressRank = pendingNode?.progressRank ?? game.pendingAction.nodeIndex;
    const progressRatio = progressRank / Math.max(1, game.finishIndex);
    const bribeReq = computeBribeRequirement(hz.dangerLevel, progressRatio);
    const bribeForbiddenInBranch = isRiskBranch && RISK_BRANCH_FORBID_BRIBE;

    const hasAnchor = me.inventory.some(
      (it) => SHOP_ITEM_MAP[it.itemId]?.passiveKind === 'prevent_return_start'
    );
    const minRoll = GAMBLE_SUCCESS_MIN_ROLL[hz.dangerLevel];
    const hasGamblerSoul = me.blessingId === 'gambler_soul';
    const effectiveRawMin = hasGamblerSoul ? Math.max(1, minRoll - 1) : minRoll;
    const winPct = Math.round(((7 - effectiveRawMin) / 6) * 100);
    const itemBaseBonus = isRiskBranch
      ? Math.round(hz.successBonusCash * RISK_BRANCH_BONUS_MULTIPLIER)
      : hz.successBonusCash;
    const gambleBonus =
      hz.successBonusCash * 2 +
      (me.pushLuckActive ? PUSH_LUCK_BONUS_CASH : 0) +
      (hasGamblerSoul ? GAMBLER_SOUL_EXTRA_BONUS : 0);

    const isShadowMerchant = me.blessingId === 'shadow_merchant';
    const finalBribeCost = isShadowMerchant
      ? Math.round(bribeReq.cashCost * SHADOW_MERCHANT_BRIBE_DISCOUNT)
      : bribeReq.cashCost;
    const hasCashBribe = me.cash >= finalBribeCost;
    const dropItem = me.inventory[0] ?? me.tacticCards[0];
    const dropItemDef = dropItem ? SHOP_ITEM_MAP[dropItem.itemId] : undefined;
    const hasDropItem = !bribeReq.requireDropItem || Boolean(dropItem);
    const canBribe = !bribeForbiddenInBranch && hasCashBribe && hasDropItem;

    // 双人组队：计算队友近距援护资格（6 格以内且持有可用防具）
    const isTeamMode = game.config.teamMode === 'team_2v2';
    const teammate =
      isTeamMode && me.teamId
        ? game.players.find((p) => p.id !== me.id && p.teamId === me.teamId && !p.finishedAtFinish) ?? null
        : null;
    const myRank = game.nodes[me.position]?.progressRank ?? me.position;
    const allyRank = teammate ? game.nodes[teammate.position]?.progressRank ?? teammate.position : 0;
    const allyDistance = teammate ? Math.abs(myRank - allyRank) : Infinity;
    const allyInRange = Boolean(teammate && allyDistance <= TEAM_ASSIST_MAX_DISTANCE);
    const allyMatchingItems: Array<{ owned: OwnedItem; def: ItemDef }> = [];
    if (teammate && allyInRange) {
      for (const owned of teammate.inventory) {
        const def = SHOP_ITEM_MAP[owned.itemId];
        if (def && (def.countersAnyHazard || def.countersTags?.includes(hz.tag))) {
          allyMatchingItems.push({ owned, def });
        }
      }
    }

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-3 backdrop-blur-xs sm:p-4">
        <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl border-2 border-rose-500/40 bg-[#FFFDF8] shadow-2xl">
          <div className="bg-gradient-to-r from-rose-700 to-orange-600 px-5 py-4 text-white">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-0.5 text-xs font-bold">
                <AlertTriangle className="h-3.5 w-3.5" />
                {pendingNode?.isRiskBranch
                  ? `🔀 秘境险道极危（破甲-${RISK_BRANCH_DURABILITY_COST}耐久 · 禁买命）`
                  : `第 ${game.pendingAction.nodeIndex} 格突发意外`}
              </span>
              <span className="text-xs font-bold text-amber-200">
                危险度 {'★'.repeat(hz.dangerLevel)}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-3xl">
                {hz.emoji}
              </span>
              <div className="min-w-0">
                <h3 className="text-lg font-extrabold sm:text-xl">{hz.title}</h3>
                <span className="inline-block rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold">
                  {tagMeta.emoji} {tagMeta.name}系 · {tagMeta.hint}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-3 p-4 sm:p-5">
            <p className="text-xs leading-relaxed text-stone-700 sm:text-sm">{hz.description}</p>

            {/* 1. 防具化解 */}
            {matchingItems.length > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                  <ShieldCheck className="h-4 w-4" />
                  可用防具（化解赏金 +{itemBaseBonus} 金
                  {isRiskBranch ? ` · 险道破甲-${RISK_BRANCH_DURABILITY_COST}耐久` : ''}
                  {me.pushLuckActive ? ` + 连掷+${PUSH_LUCK_BONUS_CASH}金` : ''}）：
                </div>
                {matchingItems.map(({ owned, def }) => {
                  const corner = getDefenseCornerIcon(def);
                  const durabilityCost = isRiskBranch ? RISK_BRANCH_DURABILITY_COST : 1;
                  return (
                    <button
                      key={owned.instanceId}
                      type="button"
                      onClick={() =>
                        onResolveHazard({ useInstanceId: owned.instanceId, mode: 'item' })
                      }
                      className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border-2 border-emerald-400 bg-emerald-50 px-3.5 py-2.5 text-left transition hover:bg-emerald-100"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-2xl shadow-2xs">
                          <span>{def.emoji}</span>
                          {corner && (
                            <span
                              title={corner.title}
                              className="pointer-events-none absolute -right-1 -bottom-1 flex h-4.5 w-4.5 items-center justify-center rounded-full border border-white bg-stone-900/90 text-[10px] leading-none shadow-xs"
                            >
                              {corner.emoji}
                            </span>
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-emerald-950">{def.name}</div>
                          <ItemDefenseBadges item={def} variant="compact" className="mt-0.5" />
                          <div className="mt-0.5 text-[11px] text-emerald-700">
                            耐久 {owned.durability}/{owned.maxDurability}（本次耗{' '}
                            {durabilityCost}）·{' '}
                            {isRiskBranch
                              ? `悬赏×${RISK_BRANCH_BONUS_MULTIPLIER} (+${itemBaseBonus}金)`
                              : '稳妥过关拿赏金'}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white">
                        立即化解
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                行囊缺少【{tagMeta.emoji} {tagMeta.name}】克制装备，请选择以下风险应对策略！
              </div>
            )}

            {/* 1.5 双人组队近距借装联防援护 */}
            {teammate && allyMatchingItems.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-indigo-200 bg-indigo-50/75 p-2.5">
                <div className="flex items-center justify-between gap-1.5 text-xs font-extrabold text-indigo-900">
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5 text-indigo-600" />
                    🤝 呼叫队友【{teammate.name}】近距借装援护（距 {allyDistance} 格）
                  </span>
                  <span className="text-[10.5px] font-bold text-indigo-700">
                    队友+{TEAM_ASSIST_REWARD_CASH}金 · 羁绊+{TEAM_BOND_GAIN_ASSIST}
                  </span>
                </div>
                {allyMatchingItems.map(({ owned, def }) => (
                  <button
                    key={owned.instanceId}
                    type="button"
                    onClick={() =>
                      onResolveHazard({ useInstanceId: owned.instanceId, mode: 'ally_assist' })
                    }
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-indigo-300 bg-white px-3 py-2 text-left transition hover:bg-indigo-100/70"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="text-xl">{def.emoji}</span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-extrabold text-indigo-950">
                          借用 {def.name}
                        </div>
                        <div className="text-[10.5px] text-indigo-700">
                          队友耐久 {owned.durability}/{owned.maxDurability}（耗{' '}
                          {isRiskBranch ? RISK_BRANCH_DURABILITY_COST : 1}）
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-bold text-white">
                      借装化解
                    </span>
                  </button>
                ))}
              </div>
            )}
            {teammate && !allyInRange && matchingItems.length === 0 && (
              <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-[11px] text-stone-500">
                队友 {teammate.name} 距离你 {allyDistance} 格（需 ≤ {TEAM_ASSIST_MAX_DISTANCE} 格才可借装联防）
              </div>
            )}

            {/* 2. 搏命硬闯生死骰 */}
            <button
              type="button"
              onClick={() => onResolveHazard({ useInstanceId: null, mode: 'gamble' })}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border-2 border-amber-400 bg-gradient-to-r from-amber-50 to-orange-50 px-3.5 py-2.5 text-left transition hover:border-amber-500 hover:brightness-98"
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white shadow-xs">
                  <Dices className="h-5 w-5" />
                </span>
                <div>
                  <div className="text-xs font-black text-amber-950 sm:text-sm">
                    🎲 搏命硬闯（掷出 ≥{minRoll} 点即胜 · 胜率 {winPct}%
                    {hasGamblerSoul ? ' · 赌徒之魂+1点' : ''}）
                  </div>
                  <div className="text-[11px] text-amber-800">
                    慢放刹停生死骰！成功：双倍赏金 +{gambleBonus}金 + 前冲 1 格；失败：承受惩罚
                  </div>
                </div>
              </div>
              <span className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-bold text-white">
                赌一把
              </span>
            </button>

            {/* 3. 阶梯高价买命（越往后越贵+必弃装，退3格；险道禁止买命） */}
            <button
              type="button"
              disabled={!canBribe}
              onClick={() => onResolveHazard({ useInstanceId: null, mode: 'bribe' })}
              className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition ${
                canBribe
                  ? 'cursor-pointer border-yellow-300 bg-yellow-50/70 hover:bg-yellow-100'
                  : 'cursor-not-allowed border-stone-200 bg-stone-100 opacity-60'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-yellow-400 text-stone-950">
                  <Coins className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-stone-900 sm:text-sm">
                    {bribeForbiddenInBranch ? (
                      '🚫 秘境险道禁止破财买命'
                    ) : (
                      <>
                        💸 破财买命（-{finalBribeCost} 金
                        {isShadowMerchant ? `·暗影7折(原${bribeReq.cashCost})` : ''}
                        {bribeReq.extraCash > 0 ? `含路段+${bribeReq.extraCash}` : ''}
                        {bribeReq.requireDropItem
                          ? dropItemDef
                            ? ` + 必弃 ${dropItemDef.emoji}${dropItemDef.name}`
                            : ' + 需丢1件装备'
                          : ''}
                        ）
                      </>
                    )}
                  </div>
                  <div className="text-[11px] text-stone-600">
                    {bribeForbiddenInBranch
                      ? '险道绝境无路可贿，只能用防具硬扛、搏命赌骰或认栽受罚'
                      : !hasCashBribe
                      ? `金币不足（${bribeReq.tierLabel}需 ${finalBribeCost} 金）`
                      : !hasDropItem
                      ? `${bribeReq.tierLabel}还必须丢弃 1 件装备，当前无装备可弃`
                      : `${bribeReq.tierLabel}：免回原点，但退 ${bribeReq.retreatSteps} 格并承担高额代价`}
                  </div>
                </div>
              </div>
              <span className="shrink-0 rounded-lg bg-stone-800 px-2.5 py-1 text-xs font-bold text-white">
                {bribeForbiddenInBranch ? '禁买命' : `保位退${bribeReq.retreatSteps}格`}
              </span>
            </button>

            {/* 4. 认栽承受失败惩罚 */}
            <button
              type="button"
              onClick={() => onResolveHazard({ useInstanceId: null, mode: 'accept' })}
              className="w-full cursor-pointer rounded-xl border border-stone-300 bg-stone-100 px-3 py-2 text-xs font-bold text-stone-700 transition hover:bg-rose-600 hover:text-white"
            >
              认栽承受惩罚：
              {game.config.penaltyMode === 'tiered' && hz.dangerLevel === 1
                ? `扣 ${hz.tieredLoseCash ?? 100} 金并退 ${hz.tieredRetreatSteps ?? 3} 格`
                : game.config.penaltyMode === 'checkpoint'
                ? `退回安全营地（#${me.checkpointIndex}）`
                : hasAnchor
                ? '触发【时空回溯锚】仅退 2 格'
                : `飞回起点（领 ${game.config.restartSubsidy} 金补贴）`}
              {me.pushLuckActive ? `（连掷失败额外 -${PUSH_LUCK_FAIL_PENALTY_CASH}金）` : ''}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2. 秘境险道岔路口抉择弹窗
  if (game.phase === 'BRANCH_DECISION' && game.pendingAction?.type === 'BRANCH_DECISION') {
    const pending = game.pendingAction;
    if (pending.playerId !== me.id) return null;
    const branch = game.branches.find((b) => b.id === pending.branchId);
    if (!branch) return null;

    const coveredTags = new Set(
      me.inventory.flatMap((it) => SHOP_ITEM_MAP[it.itemId]?.countersTags ?? [])
    );
    const hasOmni = me.inventory.some((it) => SHOP_ITEM_MAP[it.itemId]?.countersAnyHazard);

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-3 backdrop-blur-xs sm:p-4">
        <div className="w-full max-w-lg overflow-hidden rounded-2xl border-2 border-purple-400/60 bg-[#FFFDF8] shadow-2xl">
          <div className="bg-gradient-to-r from-purple-700 to-indigo-700 px-5 py-4 text-white">
            <div className="flex items-center justify-between text-xs font-bold text-purple-200">
              <span className="inline-flex items-center gap-1">
                <GitFork className="h-4 w-4" />
                分岔路口抉择
              </span>
              <span>还剩 {game.pendingAction.remainingSteps} 步待走</span>
            </div>
            <h3 className="mt-1 text-lg font-extrabold">{branch.name}</h3>
            <p className="text-xs text-purple-100">
              前方出现近道险途！选择冒着高危抄近道超车，还是稳妥绕行大道？
            </p>
          </div>

          <div className="space-y-3 p-4 sm:p-5">
            <button
              type="button"
              onClick={() => onResolveBranch(true)}
              className="w-full cursor-pointer rounded-2xl border-2 border-purple-400 bg-gradient-to-r from-purple-50 to-fuchsia-50 p-3.5 text-left transition hover:border-purple-600"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-black text-purple-950">
                  🔀 杀入秘境险道（省 {branch.savedSteps} 步直通！）
                </span>
                <span className="rounded-lg bg-purple-600 px-2.5 py-1 text-xs font-bold text-white">
                  走近道
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                {branch.nodeIndices.map((idx, i) => {
                  const n = game.nodes[idx];
                  if (!n) return null;
                  if (n.type === 'treasure') {
                    return (
                      <span
                        key={idx}
                        className="rounded-lg border border-amber-300 bg-amber-100 px-2 py-0.5 font-bold text-amber-900"
                      >
                        {i + 1}. 💰 +{n.treasureCash}金
                      </span>
                    );
                  }
                  if (!n.revealed) {
                    return (
                      <span
                        key={idx}
                        className="rounded-lg border border-purple-300 bg-purple-100 px-2 py-0.5 font-bold text-purple-900"
                      >
                        {i + 1}. ❓ 未知暗雷★★★
                      </span>
                    );
                  }
                  const hz = n.hazardId ? HAZARD_EVENT_MAP[n.hazardId] : undefined;
                  const covered = hz ? coveredTags.has(hz.tag) || hasOmni : false;
                  return (
                    <span
                      key={idx}
                      className={`rounded-lg border px-2 py-0.5 font-bold ${
                        covered
                          ? 'border-emerald-300 bg-emerald-100 text-emerald-800'
                          : 'border-rose-300 bg-rose-100 text-rose-800'
                      }`}
                    >
                      {i + 1}.{' '}
                      {hz
                        ? `${hz.emoji} ${'★'.repeat(hz.dangerLevel)}${covered ? '✓有防' : '⚠️缺'}`
                        : '⚠️危机'}
                    </span>
                  );
                })}
              </div>
              <div className="mt-2 rounded-lg bg-purple-100/80 px-2.5 py-1 text-[11px] font-bold text-purple-900">
                ⚠️ 高危禁区：未知暗雷 · 化解扣 {RISK_BRANCH_DURABILITY_COST} 点耐久（赏金×
                {RISK_BRANCH_BONUS_MULTIPLIER}）· 禁破财买命
              </div>
            </button>

            <button
              type="button"
              onClick={() => onResolveBranch(false)}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border border-stone-300 bg-stone-50 p-3.5 text-left transition hover:bg-stone-100"
            >
              <div>
                <div className="text-sm font-extrabold text-stone-900">🛣️ 沿安全大道前进</div>
                <div className="text-xs text-stone-500">
                  路途较长（含补给箱与营地），适合暂缺防具时稳健发育
                </div>
              </div>
              <span className="shrink-0 rounded-lg bg-stone-800 px-2.5 py-1 text-xs font-bold text-white">
                走大道
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. 同格狭路相逢碰撞抉择
  if (game.phase === 'COLLISION_DECISION' && game.pendingAction?.type === 'COLLISION_DECISION') {
    const pending = game.pendingAction;
    if (pending.playerId !== me.id) return null;
    const target = game.players.find((p) => p.id === pending.targetPlayerId);
    if (!target) return null;
    const stealAmount = Math.min(target.cash, COLLISION_STEAL_CASH);

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-3 backdrop-blur-xs sm:p-4">
        <div className="w-full max-w-md overflow-hidden rounded-2xl border-2 border-orange-400 bg-[#FFFDF8] shadow-2xl">
          <div className="bg-gradient-to-r from-orange-600 to-rose-600 px-5 py-4 text-white">
            <div className="flex items-center gap-2 text-xs font-bold text-orange-100">
              <Swords className="h-4 w-4" />
              第 {game.pendingAction.nodeIndex} 格狭路相逢！
            </div>
            <div className="mt-2 flex items-center gap-3">
              <span
                className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-white p-0.5"
                style={{ backgroundColor: target.color }}
              >
                <PlayerAvatar
                  avatarEmoji={target.avatar}
                  avatarImage={target.avatarImage}
                  alt={target.name}
                  className="h-full w-full"
                  emojiClassName="text-xl"
                />
              </span>
              <div>
                <h3 className="text-lg font-extrabold">你撞上了 {target.name}！</h3>
                <p className="text-xs text-orange-100">
                  对方持有 {target.cash} 金币 · 挑一种方式教训 TA！
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 p-4 sm:p-5">
            <button
              type="button"
              onClick={() => onResolveCollision('kick')}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border-2 border-orange-400 bg-orange-50 px-4 py-3 text-left transition hover:bg-orange-100"
            >
              <div>
                <div className="text-sm font-black text-orange-950">
                  💥 猛撞踹飞（退 {COLLISION_KICK_STEPS} 格）
                </div>
                <div className="text-xs text-orange-800">
                  将 {target.name} 狠狠踹退 {COLLISION_KICK_STEPS} 格打乱节奏
                </div>
              </div>
              <span className="shrink-0 rounded-lg bg-orange-600 px-3 py-1 text-xs font-bold text-white">
                踹飞！
              </span>
            </button>

            <button
              type="button"
              onClick={() => onResolveCollision('steal')}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3 text-left transition hover:bg-amber-100"
            >
              <div>
                <div className="text-sm font-black text-amber-950">
                  💰 顺手劫财（抢 +{stealAmount} 金）
                </div>
                <div className="text-xs text-amber-800">
                  从 {target.name} 口袋里顺走 {stealAmount} 金币充实经费
                </div>
              </div>
              <span className="shrink-0 rounded-lg bg-amber-600 px-3 py-1 text-xs font-bold text-white">
                抢钱！
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 4. 贪心连掷 Push Your Luck 抉择
  if (game.phase === 'PUSH_LUCK_DECISION' && game.pendingAction?.type === 'PUSH_LUCK_DECISION') {
    if (game.pendingAction.playerId !== me.id) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-3 backdrop-blur-xs sm:p-4">
        <div className="w-full max-w-md overflow-hidden rounded-2xl border-2 border-rose-400 bg-[#FFFDF8] shadow-2xl">
          <div className="bg-gradient-to-r from-amber-600 via-orange-600 to-rose-600 px-5 py-4 text-white">
            <div className="flex items-center gap-1.5 text-xs font-bold text-amber-100">
              <Flame className="h-4 w-4" />
              安全增益格触发 · 乘胜追击机会！
            </div>
            <h3 className="mt-1 text-lg font-extrabold">是否贪心再掷一次？</h3>
            <p className="text-xs text-amber-50">
              本回合你安全停留在补给/营地，可以选择见好就收，或者再赌一把狂飙冲刺！
            </p>
          </div>

          <div className="space-y-2.5 p-4 sm:p-5">
            <button
              type="button"
              onClick={() => onResolvePushLuck(true)}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border-2 border-rose-400 bg-gradient-to-r from-rose-50 to-orange-50 px-4 py-3 text-left transition hover:brightness-98"
            >
              <div>
                <div className="text-sm font-black text-rose-950">🔥 贪心再掷一次狂飙骰！</div>
                <div className="text-[11px] text-rose-800">
                  成功化解危机额外赏 +{PUSH_LUCK_BONUS_CASH} 金；若遇险失败多扣{' '}
                  {PUSH_LUCK_FAIL_PENALTY_CASH} 金
                </div>
              </div>
              <span className="shrink-0 rounded-lg bg-rose-600 px-3 py-1 text-xs font-bold text-white">
                冲一把
              </span>
            </button>

            <button
              type="button"
              onClick={() => onResolvePushLuck(false)}
              className="w-full cursor-pointer rounded-xl border border-stone-300 bg-stone-100 py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-200"
            >
              ✅ 见好就收，稳稳结束本回合
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 5. 滑梯钩爪拦截弹窗
  if (game.phase === 'SLIDE_DECISION' && game.pendingAction?.type === 'SLIDE_DECISION') {
    if (game.pendingAction.playerId !== me.id) return null;
    const hooks = me.inventory.filter(
      (it) => SHOP_ITEM_MAP[it.itemId]?.passiveKind === 'prevent_slide'
    );

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-4 backdrop-blur-xs">
        <div className="w-full max-w-md overflow-hidden rounded-2xl border-2 border-rose-500/40 bg-[#FFFDF8] shadow-2xl">
          <div className="bg-gradient-to-r from-rose-600 to-rose-700 px-5 py-4 text-white">
            <h3 className="flex items-center gap-2 text-lg font-extrabold">
              <Anchor className="h-5 w-5" />
              踩入危崖滑道！
            </h3>
            <p className="mt-1 text-xs text-rose-100">
              {game.pendingAction.slideLabel}（即将滑退{' '}
              {game.pendingAction.nodeIndex - game.pendingAction.targetIndex} 格）
            </p>
          </div>
          <div className="space-y-3 p-5">
            {hooks.map((hook) => (
              <button
                key={hook.instanceId}
                type="button"
                onClick={() => onResolveSlide(hook.instanceId)}
                className="flex w-full cursor-pointer items-center justify-between rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3 font-bold text-amber-950 hover:bg-amber-100"
              >
                <span>🪝 甩出【飞岩钩爪】死死扣住崖壁！</span>
                <span className="rounded-lg bg-amber-600 px-2.5 py-1 text-xs text-white">免坠落</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => onResolveSlide(null)}
              className="w-full cursor-pointer rounded-xl bg-stone-200 py-2.5 text-xs font-bold text-stone-700 hover:bg-rose-600 hover:text-white"
            >
              省下钩爪，直接顺滑梯飞落
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 6. 双人组队：同格双人集结弹窗
  if (game.phase === 'ALLY_MEET_DECISION' && game.pendingAction?.type === 'ALLY_MEET_DECISION') {
    const pending = game.pendingAction;
    if (pending.playerId !== me.id) return null;
    const teammate = game.players.find((p) => p.id === pending.teammateId);
    if (!teammate) return null;

    const myShareItems = [
      ...me.inventory.map((it) => ({ owned: it, isTactic: false, def: SHOP_ITEM_MAP[it.itemId] })),
      ...me.tacticCards.map((it) => ({ owned: it, isTactic: true, def: SHOP_ITEM_MAP[it.itemId] })),
    ].filter((x) => Boolean(x.def));
    const bagFull = teammate.inventory.length >= game.config.inventoryLimit;
    const allyDefenseCount = teammate.inventory.filter(
      (it) => SHOP_ITEM_MAP[it.itemId]?.category === 'defense'
    ).length;
    const allyDefenseFull = allyDefenseCount >= MAX_DEFENSE_EQUIPPED;
    const tacticFull = teammate.tacticCards.length >= TACTIC_SLOT_LIMIT;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-4 backdrop-blur-xs">
        <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-indigo-400/60 bg-[#FFFDF8] shadow-2xl">
          <div className="bg-gradient-to-r from-indigo-700 to-blue-600 px-5 py-4 text-white">
            <div className="flex items-center gap-2 text-xs font-bold text-indigo-100">
              <Users className="h-4 w-4" />
              第 {pending.nodeIndex} 格双人会师
            </div>
            <h3 className="mt-1 text-lg font-extrabold">🤝 队友同格集结！</h3>
            <p className="text-xs text-indigo-100">
              你与队友 {teammate.name} 在秘境同格相逢，选择协作方式（羁绊 +{TEAM_BOND_GAIN_ALLY_MEET}）
            </p>
          </div>

          <div className="space-y-3 p-4 sm:p-5">
            <div className="flex items-center justify-center gap-3 rounded-xl bg-indigo-50/70 p-2.5 text-xs font-bold text-indigo-950">
              <span className="inline-flex items-center gap-1.5">
                <PlayerAvatar avatarEmoji={me.avatar} avatarImage={me.avatarImage} alt={me.name} className="h-8 w-8 border border-amber-300 bg-white" emojiClassName="text-base" />
                {me.name}
              </span>
              <span className="text-indigo-500">🤝</span>
              <span className="inline-flex items-center gap-1.5">
                <PlayerAvatar avatarEmoji={teammate.avatar} avatarImage={teammate.avatarImage} alt={teammate.name} className="h-8 w-8 border border-indigo-300 bg-white" emojiClassName="text-base" />
                {teammate.name}
              </span>
            </div>

            <button
              type="button"
              onClick={() => onResolveAllyMeet({ choice: 'inspire' })}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-left transition hover:bg-amber-100"
            >
              <div>
                <div className="flex items-center gap-1 text-sm font-black text-amber-950">
                  <Sparkles className="h-4 w-4 text-amber-600" />
                  ✨ 合力鼓舞
                </div>
                <div className="text-[11px] text-amber-800">
                  你与队友各获 +{TEAM_ALLY_MEET_INSPIRE_CASH} 金币，羁绊 +{TEAM_BOND_GAIN_ALLY_MEET}
                </div>
              </div>
              <span className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white">
                各领{TEAM_ALLY_MEET_INSPIRE_CASH}金
              </span>
            </button>

            <div className="space-y-1.5 rounded-xl border border-indigo-200 bg-white p-3">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-900">
                <Gift className="h-4 w-4 text-indigo-600" />
                🎁 或赠送 1 件装备给队友（行囊 {teammate.inventory.length}/{game.config.inventoryLimit} · 专项 {allyDefenseCount}/{MAX_DEFENSE_EQUIPPED} · 战术 {teammate.tacticCards.length}/{TACTIC_SLOT_LIMIT}）
              </div>
              {myShareItems.length === 0 ? (
                <p className="py-2 text-center text-[11px] text-stone-400">当前身上没有可赠送的装备</p>
              ) : (
                <div className="space-y-1.5">
                  {myShareItems.map(({ owned, isTactic, def }) => {
                    const isDefenseBlocked = !isTactic && def!.category === 'defense' && allyDefenseFull;
                    const targetFull = isTactic ? tacticFull : bagFull || isDefenseBlocked;
                    return (
                      <button
                        key={owned.instanceId}
                        type="button"
                        disabled={targetFull}
                        onClick={() =>
                          onResolveAllyMeet({ choice: 'give_item', instanceId: owned.instanceId })
                        }
                        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                          targetFull
                            ? 'cursor-not-allowed border-stone-200 bg-stone-50 opacity-50'
                            : 'cursor-pointer border-indigo-200 bg-indigo-50/50 hover:bg-indigo-100'
                        }`}
                      >
                        <span className="truncate font-bold text-stone-800">
                          {def!.emoji} {def!.name}（耐久 {owned.durability}/{owned.maxDurability}）
                        </span>
                        <span className="shrink-0 rounded bg-indigo-600 px-2 py-0.5 text-[11px] font-bold text-white">
                          {isDefenseBlocked ? `专项已满(${MAX_DEFENSE_EQUIPPED}/${MAX_DEFENSE_EQUIPPED})` : targetFull ? '队友槽满' : '赠送'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 7. 双人组队：先驱守望援护弹窗
  if (game.phase === 'PIONEER_ASSIST' && game.pendingAction?.type === 'PIONEER_ASSIST') {
    const pending = game.pendingAction;
    if (pending.playerId !== me.id) return null;
    const teammate = game.players.find((p) => p.id === pending.teammateId);
    if (!teammate) return null;

    const teamMeta = me.teamId ? TEAM_META[me.teamId] : null;
    const allyRank = game.nodes[teammate.position]?.progressRank ?? teammate.position;
    const myShareItems = [
      ...me.inventory.map((it) => ({ owned: it, isTactic: false, def: SHOP_ITEM_MAP[it.itemId] })),
      ...me.tacticCards.map((it) => ({ owned: it, isTactic: true, def: SHOP_ITEM_MAP[it.itemId] })),
    ].filter((x) => Boolean(x.def));
    const bagFull = teammate.inventory.length >= game.config.inventoryLimit;
    const allyDefenseCount = teammate.inventory.filter(
      (it) => SHOP_ITEM_MAP[it.itemId]?.category === 'defense'
    ).length;
    const allyDefenseFull = allyDefenseCount >= MAX_DEFENSE_EQUIPPED;
    const tacticFull = teammate.tacticCards.length >= TACTIC_SLOT_LIMIT;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-4 backdrop-blur-xs">
        <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-amber-400/70 bg-[#FFFDF8] shadow-2xl">
          <div className="bg-gradient-to-r from-amber-600 via-orange-600 to-indigo-700 px-5 py-4 text-white">
            <div className="text-xs font-bold text-amber-100">
              {teamMeta ? `${teamMeta.emoji} ${teamMeta.name}` : '🤝 双人协战'} · 已登顶守望回合
            </div>
            <h3 className="mt-1 text-lg font-extrabold">👑 先驱守望援护</h3>
            <p className="text-xs text-amber-50">
              队友 {teammate.name} 当前进度 {allyRank}/{game.finishIndex} 格 · {teammate.cash} 金币，选择援护行动（羁绊 +{TEAM_BOND_GAIN_PIONEER}）
            </p>
          </div>

          <div className="space-y-3 p-4 sm:p-5">
            <button
              type="button"
              onClick={() => onResolvePioneerAssist({ choice: 'boost_roll' })}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border-2 border-emerald-400 bg-emerald-50 p-3 text-left transition hover:bg-emerald-100"
            >
              <div>
                <div className="text-sm font-black text-emerald-950">
                  🎲 掷先驱助推骰（{TEAM_PIONEER_ROLL_MIN}~{TEAM_PIONEER_ROLL_MAX} 步）
                </div>
                <div className="text-[11px] text-emerald-800">
                  远程推动队友 {teammate.name} 立即前进并结算落地格
                </div>
              </div>
              <span className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white">
                立即助推
              </span>
            </button>

            <button
              type="button"
              onClick={() => onResolvePioneerAssist({ choice: 'grant_cash' })}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-left transition hover:bg-amber-100"
            >
              <div>
                <div className="text-sm font-black text-amber-950">
                  💰 先驱空投 +{TEAM_PIONEER_CASH_GRANT} 金币
                </div>
                <div className="text-[11px] text-amber-800">
                  为队友 {teammate.name} 补充买防具与应对危机的军费
                </div>
              </div>
              <span className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white">
                空投军费
              </span>
            </button>

            {myShareItems.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-indigo-200 bg-white p-3">
                <div className="text-xs font-extrabold text-indigo-900">
                  🎁 远程传送 1 件富余装备给队友（行囊 {teammate.inventory.length}/{game.config.inventoryLimit} · 专项 {allyDefenseCount}/{MAX_DEFENSE_EQUIPPED} · 战术 {teammate.tacticCards.length}/{TACTIC_SLOT_LIMIT}）：
                </div>
                {myShareItems.map(({ owned, isTactic, def }) => {
                  const isDefenseBlocked = !isTactic && def!.category === 'defense' && allyDefenseFull;
                  const targetFull = isTactic ? tacticFull : bagFull || isDefenseBlocked;
                  return (
                    <button
                      key={owned.instanceId}
                      type="button"
                      disabled={targetFull}
                      onClick={() =>
                        onResolvePioneerAssist({
                          choice: 'transfer_item',
                          instanceId: owned.instanceId,
                        })
                      }
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                        targetFull
                          ? 'cursor-not-allowed border-stone-200 bg-stone-50 opacity-50'
                          : 'cursor-pointer border-indigo-200 bg-indigo-50/50 hover:bg-indigo-100'
                      }`}
                    >
                      <span className="truncate font-bold text-stone-800">
                        {def!.emoji} {def!.name}（耐久 {owned.durability}/{owned.maxDurability}）
                      </span>
                      <span className="shrink-0 rounded bg-indigo-600 px-2 py-0.5 text-[11px] font-bold text-white">
                        {isDefenseBlocked ? `专项已满(${MAX_DEFENSE_EQUIPPED}/${MAX_DEFENSE_EQUIPPED})` : targetFull ? '队友槽满' : '传送'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 8. 掠夺或补充道具超格/达上限：选择丢弃旧道具替换或放弃折现
  if (game.phase === 'ITEM_REPLACE_DECISION' && game.pendingAction?.type === 'ITEM_REPLACE_DECISION') {
    const pending = game.pendingAction;
    if (pending.playerId !== me.id) return null;
    const incomingDef = SHOP_ITEM_MAP[pending.incomingItem.itemId];
    if (!incomingDef) return null;
    const incomingCat = ITEM_CATEGORY_META[incomingDef.category];
    const incomingCorner = getDefenseCornerIcon(incomingDef);
    const currentList = pending.slotKind === 'tactic' ? me.tacticCards : me.inventory;
    const slotLimit = pending.slotKind === 'tactic' ? TACTIC_SLOT_LIMIT : game.config.inventoryLimit;
    const reasonHint =
      pending.reason === 'defense_cap'
        ? `专项防护装已达上限（${MAX_DEFENSE_EQUIPPED}/${MAX_DEFENSE_EQUIPPED}），仅可丢弃已有专项防具进行替换`
        : pending.reason === 'tactic_full'
        ? `独立战术秘卡槽已满（${currentList.length}/${slotLimit}），请选择丢弃 1 张旧战术卡或放弃`
        : `防具与保命行囊已满（${currentList.length}/${slotLimit}），请选择丢弃 1 件旧装备或放弃`;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-4 backdrop-blur-xs">
        <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-amber-500/70 bg-[#FFFDF8] shadow-2xl">
          <div className="bg-gradient-to-r from-amber-700 via-orange-600 to-rose-600 px-5 py-4 text-white">
            <div className="flex items-center gap-1.5 text-xs font-bold text-amber-100">
              <ArrowLeftRight className="h-4 w-4" />
              栏位超限 · 丢弃替换抉择
            </div>
            <h3 className="mt-1 text-lg font-extrabold">
              {pending.sourceEmoji} {pending.sourceTitle}
            </h3>
            <p className="mt-0.5 text-xs text-amber-50">{pending.sourceDetail}</p>
          </div>

          <div className="space-y-3 p-4 sm:p-5">
            {/* 新获得的道具预览 */}
            <div className="rounded-xl border-2 border-emerald-400/80 bg-emerald-50/70 p-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                  新获道具
                </span>
                <span className="rounded bg-white px-1.5 py-0.5 text-[10.5px] font-bold text-stone-600">
                  耐久 {pending.incomingItem.durability}/{pending.incomingItem.maxDurability}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-xl shadow-2xs">
                  <span>{incomingDef.emoji}</span>
                  {incomingCorner && (
                    <span
                      title={incomingCorner.title}
                      className="pointer-events-none absolute -right-1 -bottom-1 flex h-4.5 w-4.5 items-center justify-center rounded-full border border-white bg-stone-900/90 text-[10px] leading-none"
                    >
                      {incomingCorner.emoji}
                    </span>
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-black text-stone-900">
                      {incomingDef.name}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.2 text-[10px] font-semibold ${incomingCat.badgeClass}`}
                    >
                      {incomingCat.label}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-stone-600">{incomingDef.shortDesc}</p>
                </div>
              </div>
              <ItemDefenseBadges item={incomingDef} variant="compact" className="mt-1.5" />
            </div>

            <div className="rounded-lg border border-amber-300/80 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900">
              {reasonHint}
            </div>

            {/* 当前栏位已有道具列表 */}
            <div className="space-y-1.5">
              <div className="text-xs font-extrabold text-stone-700">
                选择要丢弃的现有{pending.slotKind === 'tactic' ? '战术卡' : '装备'}：
              </div>
              {currentList.map((owned) => {
                const def = SHOP_ITEM_MAP[owned.itemId];
                if (!def) return null;
                const cat = ITEM_CATEGORY_META[def.category];
                const lockedByDefenseCap =
                  pending.reason === 'defense_cap' && def.category !== 'defense';
                return (
                  <button
                    key={owned.instanceId}
                    type="button"
                    disabled={lockedByDefenseCap}
                    onClick={() => onResolveItemReplace(owned.instanceId)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition ${
                      lockedByDefenseCap
                        ? 'cursor-not-allowed border-stone-200 bg-stone-50 opacity-55'
                        : 'cursor-pointer border-stone-200 bg-white hover:border-rose-400 hover:bg-rose-50/40'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-stone-900">
                        <span>{def.emoji}</span>
                        <span className="truncate">{def.name}</span>
                        <span
                          className={`rounded border px-1 py-0.2 text-[9.5px] font-semibold ${cat.badgeClass}`}
                        >
                          {cat.label}
                        </span>
                        <span className="text-[10.5px] font-semibold text-stone-500">
                          耐久 {owned.durability}/{owned.maxDurability}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-stone-500">{def.shortDesc}</p>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                        lockedByDefenseCap
                          ? 'bg-stone-200 text-stone-500'
                          : 'bg-rose-600 text-white'
                      }`}
                    >
                      {lockedByDefenseCap ? (
                        '保命位不占防具'
                      ) : (
                        <>
                          <Trash2 className="h-3 w-3" />
                          丢弃换新
                        </>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* 放弃新道具按钮 */}
            <button
              type="button"
              onClick={() => onResolveItemReplace(null)}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-100 px-4 py-2.5 text-xs font-extrabold text-stone-700 transition hover:bg-stone-200"
            >
              {pending.fallbackCash > 0
                ? `放弃【${incomingDef.name}】· 折现 +${pending.fallbackCash} 金`
                : `放弃【${incomingDef.name}】· 保留现有装备`}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
