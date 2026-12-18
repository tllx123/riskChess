import {
  HAZARD_EVENT_MAP,
  HAZARD_RADAR_LOOKAHEAD,
  RISK_BRANCH_FORBID_BRIBE,
  SHOP_ITEM_MAP,
  SHOP_REFRESH_COST,
  SWAP_FINISH_SAFE_ZONE,
  SWAP_SCROLL_MAX_DISTANCE,
  TACTIC_SLOT_LIMIT,
  TEAM_ASSIST_MAX_DISTANCE,
  TEAM_BOND_MAX,
  TEAM_ULTIMATE_PULL_BEHIND_STEPS,
  computeBribeRequirement,
  type GameActionPayload,
  type GameState,
  type HazardTag,
  type OwnedItem,
  type PlayerState,
  type ShopOffer,
} from '@risk-chess/shared';

/**
 * 探险 AI 控制器 2.0：支持肉鸽动态货架、险道岔路评估、同格碰撞、贪心连掷、双模式骰与风险搏命。
 */
export class AIController {
  static decideAction(state: GameState, targetPlayerId?: string): {
    playerId: string;
    action: GameActionPayload;
  } | null {
    if (state.phase === 'GAME_OVER') return null;

    // 1. 开局整备：从个人动态货架采购防具与战术卡
    if (state.phase === 'PREP_SHOP') {
      const target = targetPlayerId
        ? state.players.find((p) => p.id === targetPlayerId && !p.prepReady)
        : state.players.find((p) => p.isAI && !p.prepReady);
      if (!target) return null;

      const buyAction = this.pickBestOfferToBuy(state, target, target.prepShopOffers);
      if (buyAction) return { playerId: target.id, action: buyAction };

      return { playerId: target.id, action: { type: 'SHOP_DONE' } };
    }

    // 2. 路过/停靠/返起点/随身动态商店
    if (state.phase === 'PASSING_SHOP' && state.pendingAction?.type === 'PASSING_SHOP') {
      const pid = state.pendingAction.playerId;
      const player = state.players.find((p) => p.id === pid);
      if (!player) return null;

      // 防具满时先卖掉无前置需求的旧专项防具
      if (player.inventory.length >= state.config.inventoryLimit) {
        const sellAction = this.pickUselessItemToSell(state, player);
        if (sellAction) return { playerId: pid, action: sellAction };
      }

      const buyAction = this.pickBestOfferToBuy(state, player, state.pendingAction.offers);
      if (buyAction) return { playerId: pid, action: buyAction };

      // 货架全没合适防具且手头充裕时尝试刷新一次货架
      if (
        state.pendingAction.refreshesLeft > 0 &&
        player.cash >= SHOP_REFRESH_COST + 220 &&
        player.inventory.length < state.config.inventoryLimit &&
        state.pendingAction.offers.every((o) => o.sold || SHOP_ITEM_MAP[o.itemId]?.category !== 'defense')
      ) {
        return { playerId: pid, action: { type: 'SHOP_REFRESH' } };
      }

      return { playerId: pid, action: { type: 'SHOP_DONE' } };
    }

    // 3. 秘境险道岔路口选择
    if (state.phase === 'BRANCH_DECISION' && state.pendingAction?.type === 'BRANCH_DECISION') {
      const pending = state.pendingAction;
      const pid = pending.playerId;
      const player = state.players.find((p) => p.id === pid);
      const branch = state.branches.find((b) => b.id === pending.branchId);
      if (!player || !branch) {
        return { playerId: pid, action: { type: 'RESOLVE_BRANCH', takeRiskBranch: false } };
      }

      const coveredTags = this.getCoveredTags(player);
      const hasOmni = player.inventory.some((it) => SHOP_ITEM_MAP[it.itemId]?.countersAnyHazard);
      // 险道未揭示暗雷时 AI 不偷看具体系别，仅凭自身多系防具覆面与性格决定是否冒险冲近道
      let revealedCoverage = 0;
      let unrevealedHazards = 0;
      let totalBranchHazards = 0;
      for (const nIdx of branch.nodeIndices) {
        const n = state.nodes[nIdx];
        if (n?.type === 'hazard' && n.hazardId) {
          totalBranchHazards++;
          if (n.revealed) {
            const hz = HAZARD_EVENT_MAP[n.hazardId];
            if (hz && (coveredTags.has(hz.tag) || hasOmni)) revealedCoverage++;
          } else {
            unrevealedHazards++;
          }
        }
      }

      const takeRisk =
        hasOmni ||
        (unrevealedHazards === 0 && totalBranchHazards > 0 && revealedCoverage >= totalBranchHazards) ||
        coveredTags.size >= 3 ||
        (player.aiPersonality === 'gambler' && coveredTags.size >= 2);

      return {
        playerId: pid,
        action: { type: 'RESOLVE_BRANCH', takeRiskBranch: takeRisk },
      };
    }

    // 4. 同格碰撞抉择：领先度高优先踹飞，否则劫财
    if (state.phase === 'COLLISION_DECISION' && state.pendingAction?.type === 'COLLISION_DECISION') {
      const pending = state.pendingAction;
      const pid = pending.playerId;
      const player = state.players.find((p) => p.id === pid);
      const target = state.players.find((p) => p.id === pending.targetPlayerId);
      const myRank = this.getRank(state, player?.position ?? 0);
      const targetRank = this.getRank(state, target?.position ?? 0);
      const choice: 'kick' | 'steal' =
        player?.aiPersonality === 'trickster' ||
        targetRank >= myRank ||
        (target?.cash ?? 0) < 80
          ? 'kick'
          : 'steal';
      return {
        playerId: pid,
        action: { type: 'RESOLVE_COLLISION', choice },
      };
    }

    // 4.5 双人组队同格集结抉择：队友缺装备时赠送防具，否则合力鼓舞
    if (state.phase === 'ALLY_MEET_DECISION' && state.pendingAction?.type === 'ALLY_MEET_DECISION') {
      const pending = state.pendingAction;
      const pid = pending.playerId;
      const player = state.players.find((p) => p.id === pid);
      const teammate = state.players.find((p) => p.id === pending.teammateId);
      if (player && teammate && teammate.inventory.length < state.config.inventoryLimit) {
        const allyCovered = this.getCoveredTags(teammate);
        const gift = player.inventory.find((it) => {
          const def = SHOP_ITEM_MAP[it.itemId];
          return def?.category === 'defense' && def.countersTags?.some((t) => !allyCovered.has(t));
        });
        if (gift && player.inventory.length >= 2) {
          return {
            playerId: pid,
            action: { type: 'RESOLVE_ALLY_MEET', choice: 'give_item', instanceId: gift.instanceId },
          };
        }
      }
      return {
        playerId: pid,
        action: { type: 'RESOLVE_ALLY_MEET', choice: 'inspire' },
      };
    }

    // 4.8 先驱守望援护：先送多余防具 -> 队友缺金则空投 -> 否则直接助推骰
    if (state.phase === 'PIONEER_ASSIST' && state.pendingAction?.type === 'PIONEER_ASSIST') {
      const pending = state.pendingAction;
      const pid = pending.playerId;
      const player = state.players.find((p) => p.id === pid);
      const teammate = state.players.find((p) => p.id === pending.teammateId);
      if (player && teammate && !teammate.finishedAtFinish) {
        if (player.inventory.length > 0 && teammate.inventory.length < state.config.inventoryLimit) {
          return {
            playerId: pid,
            action: {
              type: 'RESOLVE_PIONEER_ASSIST',
              choice: 'transfer_item',
              instanceId: player.inventory[0].instanceId,
            },
          };
        }
        if (player.tacticCards.length > 0 && teammate.tacticCards.length < TACTIC_SLOT_LIMIT) {
          return {
            playerId: pid,
            action: {
              type: 'RESOLVE_PIONEER_ASSIST',
              choice: 'transfer_item',
              instanceId: player.tacticCards[0].instanceId,
            },
          };
        }
        if (teammate.cash < 200) {
          return {
            playerId: pid,
            action: { type: 'RESOLVE_PIONEER_ASSIST', choice: 'grant_cash' },
          };
        }
      }
      return {
        playerId: pid,
        action: { type: 'RESOLVE_PIONEER_ASSIST', choice: 'boost_roll' },
      };
    }

    // 5. 贪心连掷决策
    if (state.phase === 'PUSH_LUCK_DECISION' && state.pendingAction?.type === 'PUSH_LUCK_DECISION') {
      const pid = state.pendingAction.playerId;
      const player = state.players.find((p) => p.id === pid);
      if (!player) return { playerId: pid, action: { type: 'RESOLVE_PUSH_LUCK', push: false } };
      const distLeft = state.finishIndex - this.getRank(state, player.position);
      const defenseCount = player.inventory.length;
      const shouldPush =
        distLeft > 2 &&
        (player.aiPersonality === 'gambler' || defenseCount >= 2);
      return {
        playerId: pid,
        action: { type: 'RESOLVE_PUSH_LUCK', push: shouldPush },
      };
    }

    // 6. 意外危机四选一博弈
    if (state.phase === 'HAZARD_DECISION' && state.pendingAction?.type === 'HAZARD_DECISION') {
      const pid = state.pendingAction.playerId;
      const player = state.players.find((p) => p.id === pid);
      if (!player) return null;
      const hz = HAZARD_EVENT_MAP[state.pendingAction.hazardId];

      if (hz) {
        const directMatch = player.inventory.find((it) =>
          SHOP_ITEM_MAP[it.itemId]?.countersTags?.includes(hz.tag)
        );
        if (directMatch) {
          return {
            playerId: pid,
            action: { type: 'RESOLVE_HAZARD', useInstanceId: directMatch.instanceId, mode: 'item' },
          };
        }

        const shouldSaveOmni =
          state.config.penaltyMode === 'tiered' &&
          hz.dangerLevel === 1 &&
          player.aiPersonality === 'gambler';
        if (!shouldSaveOmni) {
          const omni = player.inventory.find(
            (it) => SHOP_ITEM_MAP[it.itemId]?.countersAnyHazard === true
          );
          if (omni) {
            return {
              playerId: pid,
              action: { type: 'RESOLVE_HAZARD', useInstanceId: omni.instanceId, mode: 'item' },
            };
          }
        }

        // 双人组队近距（<= 6 格）借用队友匹配防具援护
        if (state.config.teamMode === 'team_2v2' && player.teamId) {
          const teammate = state.players.find(
            (p) => this.isTeammate(state, player, p) && !p.finishedAtFinish
          );
          if (teammate) {
            const dist = Math.abs(
              this.getRank(state, player.position) - this.getRank(state, teammate.position)
            );
            if (dist <= TEAM_ASSIST_MAX_DISTANCE) {
              const allyMatch =
                teammate.inventory.find((it) => SHOP_ITEM_MAP[it.itemId]?.countersTags?.includes(hz.tag)) ??
                teammate.inventory.find((it) => SHOP_ITEM_MAP[it.itemId]?.countersAnyHazard === true);
              if (allyMatch) {
                return {
                  playerId: pid,
                  action: {
                    type: 'RESOLVE_HAZARD',
                    useInstanceId: allyMatch.instanceId,
                    mode: 'ally_assist',
                  },
                };
              }
            }
          }
        }

        const node = state.nodes[state.pendingAction.nodeIndex];
        const isRiskBranch = Boolean(node?.isRiskBranch);
        const rank = this.getRank(state, state.pendingAction.nodeIndex);
        const progressRatio = rank / Math.max(1, state.finishIndex);
        const req = computeBribeRequirement(hz.dangerLevel, progressRatio);
        const hasDropEquip = player.inventory.length > 0 || player.tacticCards.length > 0;
        const canBribe =
          !(isRiskBranch && RISK_BRANCH_FORBID_BRIBE) &&
          player.cash >= req.cashCost &&
          (!req.requireDropItem || hasDropEquip);

        // 在中后段高身位且付得起阶梯高价与必弃装代价时，才破财买命保位
        if (canBribe && rank >= state.finishIndex * 0.52 && hz.dangerLevel >= 2) {
          return {
            playerId: pid,
            action: { type: 'RESOLVE_HAZARD', useInstanceId: null, mode: 'bribe' },
          };
        }
        // 赌徒或前段低星时敢于搏命赌骰一把
        if (
          player.aiPersonality === 'gambler' ||
          hz.dangerLevel === 1 ||
          rank >= state.finishIndex * 0.25
        ) {
          return {
            playerId: pid,
            action: { type: 'RESOLVE_HAZARD', useInstanceId: null, mode: 'gamble' },
          };
        }
      }

      return {
        playerId: pid,
        action: { type: 'RESOLVE_HAZARD', useInstanceId: null, mode: 'accept' },
      };
    }

    // 7. 滑梯拦截决策
    if (state.phase === 'SLIDE_DECISION' && state.pendingAction?.type === 'SLIDE_DECISION') {
      const pid = state.pendingAction.playerId;
      const player = state.players.find((p) => p.id === pid);
      if (!player) return null;
      const hook = player.inventory.find(
        (it) => SHOP_ITEM_MAP[it.itemId]?.passiveKind === 'prevent_slide'
      );
      const dropDistance = state.pendingAction.nodeIndex - state.pendingAction.targetIndex;
      return {
        playerId: pid,
        action: {
          type: 'RESOLVE_SLIDE',
          useHookInstanceId: hook && dropDistance >= 4 ? hook.instanceId : null,
        },
      };
    }

    // 8. 回合行动：合体技 -> 主动战术卡 -> 评估稳步骰 vs 狂飙骰
    if (state.phase === 'TURN_ACTION') {
      const current = state.players[state.currentPlayerIndex];
      if (!current) return null;
      if (targetPlayerId && current.id !== targetPlayerId) return null;

      if (state.config.teamMode === 'team_2v2' && current.teamId && !current.finishedAtFinish) {
        const bond = state.teamBonds?.[current.teamId];
        if (bond && bond.energy >= TEAM_BOND_MAX) {
          const teammate = state.players.find((p) => this.isTeammate(state, current, p));
          if (teammate && !teammate.finishedAtFinish) {
            const diff = Math.abs(
              this.getRank(state, current.position) - this.getRank(state, teammate.position)
            );
            if (diff > Math.max(8, TEAM_ULTIMATE_PULL_BEHIND_STEPS)) {
              return { playerId: current.id, action: { type: 'TEAM_ULTIMATE', kind: 'wind_pull' } };
            }
          }
          if (bond.shieldCount === 0) {
            return { playerId: current.id, action: { type: 'TEAM_ULTIMATE', kind: 'team_shield' } };
          }
          return { playerId: current.id, action: { type: 'TEAM_ULTIMATE', kind: 'supply_drop' } };
        }
      }

      if (!current.usedActiveThisTurn) {
        const activeAction = this.pickActiveItemAction(state, current);
        if (activeAction) {
          return { playerId: current.id, action: activeAction };
        }
      }

      const rollMode = this.pickDiceMode(state, current);
      return { playerId: current.id, action: { type: 'ROLL_DICE', mode: rollMode } };
    }

    return null;
  }

  private static isTeammate(state: GameState, a: PlayerState, b: PlayerState): boolean {
    return (
      state.config.teamMode === 'team_2v2' &&
      Boolean(a.teamId && b.teamId && a.id !== b.id && a.teamId === b.teamId)
    );
  }

  private static getRank(state: GameState, pos: number): number {
    return state.nodes[pos]?.progressRank ?? pos;
  }

  private static getCoveredTags(player: PlayerState): Set<HazardTag> {
    const covered = new Set<HazardTag>();
    for (const owned of player.inventory) {
      SHOP_ITEM_MAP[owned.itemId]?.countersTags?.forEach((t) => covered.add(t));
    }
    return covered;
  }

  /** 评估本回合用稳步精准骰(1-3)还是狂飙骰(1-6) */
  private static pickDiceMode(state: GameState, player: PlayerState): 'steady' | 'sprint' {
    if (
      player.activeRollBuffs.doubleDice ||
      typeof player.activeRollBuffs.remoteDiceValue === 'number'
    ) {
      return 'sprint';
    }
    const distToFinish = state.finishIndex - this.getRank(state, player.position);
    if (state.config.finishRule === 'exact_bounce' && distToFinish <= 3) {
      return 'steady';
    }

    const covered = this.getCoveredTags(player);
    let steadyScore = 0;
    let sprintScore = 0;
    let cur = player.position;
    for (let step = 1; step <= 6; step++) {
      const next = state.nodes[cur]?.nextIndex;
      if (typeof next !== 'number') break;
      cur = next;
      const n = state.nodes[cur];
      let s = 0;
      if (cur === state.finishIndex) s += 80;
      else if (n.type === 'shop' || n.type === 'treasure' || n.type === 'checkpoint') s += 14;
      else if (n.type === 'slide_down') s -= 26;
      else if (n.type === 'hazard' && n.hazardId) {
        const hz = HAZARD_EVENT_MAP[n.hazardId];
        s += hz && covered.has(hz.tag) ? 10 : -14;
      }
      if (step <= 3) steadyScore += s;
      sprintScore += s;
    }

    if (steadyScore > 12 && sprintScore < steadyScore - 16 && player.aiPersonality !== 'gambler') {
      return 'steady';
    }
    return 'sprint';
  }

  /** 从动态货架中选择最优可购买商品 */
  private static pickBestOfferToBuy(
    state: GameState,
    player: PlayerState,
    offers: ShopOffer[]
  ): GameActionPayload | null {
    const tagCounts = this.scanUpcomingHazardTags(state, player.position);
    const hasUpcomingSlide = this.hasUpcomingSlide(state, player.position);
    const coveredTags = this.getCoveredTags(player);
    const ownedItemIds = new Set([
      ...player.inventory.map((i) => i.itemId),
      ...player.tacticCards.map((i) => i.itemId),
    ]);

    let bestOffer: ShopOffer | null = null;
    let bestScore = 0;

    for (const offer of offers) {
      if (offer.sold) continue;
      const def = SHOP_ITEM_MAP[offer.itemId];
      if (!def) continue;
      if (!state.config.enableSabotageItems && def.category === 'sabotage') continue;
      if (player.cash < offer.price) continue;

      if (def.slotKind === 'tactic') {
        if (player.tacticCards.length >= TACTIC_SLOT_LIMIT) continue;
      } else {
        if (player.inventory.length >= state.config.inventoryLimit) continue;
      }

      if (ownedItemIds.has(def.id) && def.category !== 'defense') continue;

      let score = 0;
      if (def.category === 'defense' && def.countersTags) {
        for (const tag of def.countersTags) {
          const hits = tagCounts[tag] ?? 0;
          if (hits > 0 && !coveredTags.has(tag)) {
            score += 68 + hits * 24;
          } else if (!coveredTags.has(tag)) {
            score += 30;
          }
        }
        if (player.aiPersonality === 'steady') score *= 1.25;
      }

      if (def.passiveKind === 'prevent_slide' && hasUpcomingSlide) score += 76;
      if (def.passiveKind === 'prevent_return_start') {
        score += this.getRank(state, player.position) > state.finishIndex * 0.35 ? 72 : 42;
      }
      if (def.countersAnyHazard) score += state.config.hazardVisibility === 'open' ? 54 : 84;
      if (def.passiveKind === 'insurance_payout') score += 35;

      if (def.category === 'mobility') {
        score += player.aiPersonality === 'gambler' ? 76 : 48;
      }
      if (def.category === 'sabotage') {
        score += player.aiPersonality === 'trickster' ? 82 : 42;
      }

      if (offer.discountLabel) score += 22;
      score -= Math.round(offer.price * 0.04);

      if (score > bestScore) {
        bestScore = score;
        bestOffer = offer;
      }
    }

    if (!bestOffer || bestScore < 28) return null;
    return { type: 'SHOP_BUY', itemId: bestOffer.itemId, offerId: bestOffer.offerId };
  }

  /** 如果防具行囊已满且携带已无前置需求的专项防具，卖出换钱 */
  private static pickUselessItemToSell(
    state: GameState,
    player: PlayerState
  ): GameActionPayload | null {
    const tagCounts = this.scanUpcomingHazardTags(state, player.position);
    for (const owned of player.inventory) {
      const def = SHOP_ITEM_MAP[owned.itemId];
      if (def?.category === 'defense' && def.countersTags) {
        const neededAhead = def.countersTags.some((tag) => (tagCounts[tag] ?? 0) > 0);
        if (!neededAhead && state.config.hazardVisibility === 'open') {
          return { type: 'SHOP_SELL', instanceId: owned.instanceId };
        }
      }
    }
    return null;
  }

  /** 掷骰前决定是否使用战术卡 */
  private static pickActiveItemAction(
    state: GameState,
    player: PlayerState
  ): GameActionPayload | null {
    const finishIndex = state.finishIndex;
    const myRank = this.getRank(state, player.position);
    const enemies = state.players.filter(
      (p) =>
        p.id !== player.id &&
        !p.finishedAtFinish &&
        p.position !== finishIndex &&
        !this.isTeammate(state, player, p)
    );
    const leader = [...enemies].sort(
      (a, b) => this.getRank(state, b.position) - this.getRank(state, a.position)
    )[0];

    const pool: OwnedItem[] = [...player.tacticCards, ...player.inventory];

    for (const owned of pool) {
      const def = SHOP_ITEM_MAP[owned.itemId];
      if (!def?.activeEffect) continue;

      switch (def.activeEffect) {
        case 'remote_dice': {
          let bestRoll = 6;
          let bestRollScore = -999;
          let cur = player.position;
          for (let d = 1; d <= 6; d++) {
            const next = state.nodes[cur]?.nextIndex;
            if (typeof next !== 'number') break;
            cur = next;
            const node = state.nodes[cur];
            let s = d * 4;
            if (cur === finishIndex) s += 500;
            else if (node.type === 'shortcut_up') s += 120;
            else if (node.type === 'treasure' || node.type === 'shop') s += 60;
            else if (node.type === 'slide_down') s -= 150;
            else if (node.type === 'hazard') s -= 30;
            if (s > bestRollScore) {
              bestRollScore = s;
              bestRoll = d;
            }
          }
          return { type: 'USE_ITEM', instanceId: owned.instanceId, diceValue: bestRoll };
        }
        case 'double_dice':
        case 'wind_scroll': {
          if (myRank < finishIndex - 4) {
            return { type: 'USE_ITEM', instanceId: owned.instanceId };
          }
          break;
        }
        case 'glide_skip': {
          return { type: 'USE_ITEM', instanceId: owned.instanceId };
        }
        case 'swap_scroll': {
          const validTarget = [...enemies]
            .filter((p) => {
              const rank = this.getRank(state, p.position);
              const dist = rank - myRank;
              return (
                finishIndex - rank > SWAP_FINISH_SAFE_ZONE &&
                dist >= 5 &&
                dist <= SWAP_SCROLL_MAX_DISTANCE
              );
            })
            .sort((a, b) => this.getRank(state, b.position) - this.getRank(state, a.position))[0];
          if (validTarget) {
            return { type: 'USE_ITEM', instanceId: owned.instanceId, targetPlayerId: validTarget.id };
          }
          break;
        }
        case 'gust_horn':
        case 'web_bola': {
          if (leader && this.getRank(state, leader.position) > myRank) {
            return { type: 'USE_ITEM', instanceId: owned.instanceId, targetPlayerId: leader.id };
          }
          break;
        }
        case 'thief_fox': {
          const victim = enemies.find(
            (p) => p.inventory.length > 0 || p.tacticCards.length > 0
          );
          if (victim) {
            return { type: 'USE_ITEM', instanceId: owned.instanceId, targetPlayerId: victim.id };
          }
          break;
        }
        case 'place_banana': {
          if (leader && !state.nodes[leader.position]?.isRiskBranch) {
            let targetIdx = leader.position;
            for (let k = 0; k < 3; k++) {
              const nx = state.nodes[targetIdx]?.nextIndex;
              if (typeof nx === 'number' && nx !== finishIndex) targetIdx = nx;
            }
            const node = state.nodes[targetIdx];
            if (node && !node.trap && node.type !== 'start' && node.type !== 'finish') {
              return {
                type: 'USE_ITEM',
                instanceId: owned.instanceId,
                targetNodeIndex: targetIdx,
              };
            }
          }
          break;
        }
      }
    }
    return null;
  }

  /** 沿图拓扑统计前方 HAZARD_RADAR_LOOKAHEAD 步内可见危机标签频次 */
  private static scanUpcomingHazardTags(
    state: GameState,
    fromPos: number
  ): Partial<Record<HazardTag, number>> {
    const counts: Partial<Record<HazardTag, number>> = {};
    const visited = new Set<number>();
    const queue: Array<{ idx: number; dist: number }> = [{ idx: fromPos, dist: 0 }];

    while (queue.length > 0) {
      const { idx, dist } = queue.shift()!;
      if (dist >= HAZARD_RADAR_LOOKAHEAD) continue;
      const node = state.nodes[idx];
      if (!node) continue;

      const nextList: number[] = [];
      if (typeof node.nextIndex === 'number') nextList.push(node.nextIndex);
      if (node.branchEntryId) {
        const br = state.branches.find((b) => b.id === node.branchEntryId);
        if (br && br.nodeIndices.length > 0) nextList.push(br.nodeIndices[0]);
      }

      for (const nIdx of nextList) {
        if (visited.has(nIdx)) continue;
        visited.add(nIdx);
        const n = state.nodes[nIdx];
        if (!n) continue;
        if (n.type === 'hazard' && n.hazardId) {
          if (state.config.hazardVisibility === 'open' || n.revealed) {
            const hz = HAZARD_EVENT_MAP[n.hazardId];
            if (hz) counts[hz.tag] = (counts[hz.tag] ?? 0) + 1;
          }
        }
        queue.push({ idx: nIdx, dist: dist + 1 });
      }
    }
    return counts;
  }

  private static hasUpcomingSlide(state: GameState, fromPos: number): boolean {
    let cur = fromPos;
    for (let i = 0; i < HAZARD_RADAR_LOOKAHEAD; i++) {
      const next = state.nodes[cur]?.nextIndex;
      if (typeof next !== 'number') break;
      cur = next;
      if (state.nodes[cur]?.type === 'slide_down') return true;
    }
    return false;
  }
}
