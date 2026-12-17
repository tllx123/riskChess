import {
  COLLISION_KICK_STEPS,
  COLLISION_STEAL_CASH,
  GAMBLE_SUCCESS_MIN_ROLL,
  HAZARD_EVENT_MAP,
  HAZARD_TAG_META,
  PENALTY_MODE_LABELS,
  PUSH_LUCK_BONUS_CASH,
  PUSH_LUCK_FAIL_PENALTY_CASH,
  RISK_BRANCH_BONUS_MULTIPLIER,
  RISK_BRANCH_DURABILITY_COST,
  RISK_BRANCH_FORBID_BRIBE,
  SHOP_ITEM_MAP,
  computeBribeRequirement,
  type GameState,
  type ItemDef,
  type OwnedItem,
  type PlayerState,
} from '@risk-chess/shared';
import {
  AlertTriangle,
  Anchor,
  Coins,
  Dices,
  Flame,
  GitFork,
  ShieldCheck,
  Swords,
} from 'lucide-react';
import { getDefenseCornerIcon, ItemDefenseBadges } from './ItemDefenseBadges';
import { PlayerAvatar } from './PlayerAvatar';

interface HazardModalProps {
  game: GameState;
  me: PlayerState;
  onResolveHazard: (payload: {
    useInstanceId: string | null;
    mode: 'item' | 'gamble' | 'bribe' | 'accept';
  }) => void;
  onResolveSlide: (useHookInstanceId: string | null) => void;
  onResolveBranch: (takeRiskBranch: boolean) => void;
  onResolveCollision: (choice: 'kick' | 'steal') => void;
  onResolvePushLuck: (push: boolean) => void;
}

export function HazardModal({
  game,
  me,
  onResolveHazard,
  onResolveSlide,
  onResolveBranch,
  onResolveCollision,
  onResolvePushLuck,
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
    const winPct = Math.round(((7 - minRoll) / 6) * 100);
    const itemBaseBonus = isRiskBranch
      ? Math.round(hz.successBonusCash * RISK_BRANCH_BONUS_MULTIPLIER)
      : hz.successBonusCash;
    const gambleBonus =
      hz.successBonusCash * 2 + (me.pushLuckActive ? PUSH_LUCK_BONUS_CASH : 0);

    const hasCashBribe = me.cash >= bribeReq.cashCost;
    const dropItem = me.inventory[0] ?? me.tacticCards[0];
    const dropItemDef = dropItem ? SHOP_ITEM_MAP[dropItem.itemId] : undefined;
    const hasDropItem = !bribeReq.requireDropItem || Boolean(dropItem);
    const canBribe = !bribeForbiddenInBranch && hasCashBribe && hasDropItem;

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
                    🎲 搏命硬闯（掷出 ≥{minRoll} 点即胜 · {winPct}%）
                  </div>
                  <div className="text-[11px] text-amber-800">
                    成功：双倍赏金 +{gambleBonus}金 + 前冲 1 格！失败：承受惩罚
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
                        💸 破财买命（-{bribeReq.cashCost} 金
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
                      ? `金币不足（${bribeReq.tierLabel}需 ${bribeReq.cashCost} 金）`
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

  return null;
}
