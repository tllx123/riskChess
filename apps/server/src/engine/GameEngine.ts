import { randomUUID } from 'node:crypto';
import {
  BANANA_RETREAT_STEPS,
  BLESSINGS,
  BLESSING_MAP,
  CHRONO_ANCHOR_RETREAT_STEPS,
  COLLISION_KICK_STEPS,
  COLLISION_STEAL_CASH,
  FATE_EVENTS,
  FATE_STAR_CHASE_STEPS,
  FLIGHT_STYLE_CONFIG,
  GAMBLER_SOUL_EXTRA_BONUS,
  GAMBLE_SUCCESS_MIN_ROLL,
  GUST_HORN_RETREAT_STEPS,
  HAZARD_EVENT_MAP,
  HAZARD_RADAR_LOOKAHEAD,
  HAZARD_STREAK_BONUS_PER_STACK,
  HAZARD_STREAK_MAX_STACK,
  HAZARD_TAG_META,
  LEADER_BOUNTY_MIN_LEAD,
  LEADER_BOUNTY_REWARD_CASH,
  MAX_CHAIN_DEPTH,
  MAX_DEFENSE_EQUIPPED,
  MAX_LOG_HISTORY,
  PUSH_LUCK_BONUS_CASH,
  PUSH_LUCK_FAIL_PENALTY_CASH,
  REVENGE_BONUS_STEPS,
  REVENGE_MIN_PROGRESS_RANK,
  REVENGE_TURNS_GRANTED,
  RISK_BRANCH_BONUS_MULTIPLIER,
  RISK_BRANCH_DURABILITY_COST,
  RISK_BRANCH_FORBID_BRIBE,
  ROAD_BULLY_EXTRA_CASH,
  ROAD_BULLY_EXTRA_KICK,
  SHADOW_MERCHANT_BRIBE_DISCOUNT,
  SHOP_DISCOUNT_RATE,
  SHOP_ITEMS,
  SHOP_ITEM_MAP,
  SHOP_MAX_REFRESHES,
  SHOP_REFRESH_COST,
  SWAP_FINISH_SAFE_ZONE,
  SWAP_SCROLL_MAX_DISTANCE,
  TACTIC_SLOT_LIMIT,
  TEAM_ALLY_MEET_INSPIRE_CASH,
  TEAM_ASSIST_MAX_DISTANCE,
  TEAM_ASSIST_REWARD_CASH,
  TEAM_BOND_GAIN_ALLY_MEET,
  TEAM_BOND_GAIN_ASSIST,
  TEAM_BOND_GAIN_FINISH_FIRST,
  TEAM_BOND_GAIN_HAZARD_COUNTER,
  TEAM_BOND_GAIN_PIONEER,
  TEAM_BOND_GAIN_SHOP_TRANSFER,
  TEAM_BOND_GAIN_SHORTCUT,
  TEAM_BOND_MAX,
  TEAM_META,
  TEAM_PIONEER_CASH_GRANT,
  TEAM_PIONEER_ROLL_MAX,
  TEAM_PIONEER_ROLL_MIN,
  TEAM_SHOP_MAX_TRANSFERS,
  TEAM_SHOP_TRANSFER_CASH,
  TEAM_ULTIMATE_PULL_BEHIND_STEPS,
  TEAM_ULTIMATE_SUPPLY_CASH,
  WEB_BOLA_STEP_CAP,
  WIND_SCROLL_BONUS_STEPS,
  computeBribeRequirement,
  generateBoard,
  getFateCategory,
  pickWeightedFateEvent,
  sanitizeGameConfig,
  type BlessingId,
  type BroadcastEvent,
  type DiceRollEvent,
  type EventOutcomeCard,
  type FlightKind,
  type FlightMoveEvent,
  type GameActionPayload,
  type GameConfig,
  type GameLogEntry,
  type GameState,
  type HazardEventDef,
  type HazardTag,
  type ItemDef,
  type OwnedItem,
  type PendingItemReplacement,
  type PlayerState,
  type RoomSlot,
  type ShopOffer,
  type TeamBondState,
  type TeamId,
  type TeamUltimateKind,
} from '@risk-chess/shared';

export interface EngineResult {
  ok: boolean;
  error?: string;
}

/** 秘境危途 2.0 权威规则状态机（4系危机博弈 · 险道岔路 · 同格碰撞 · 战术秘卡 · 贪心连掷 · 动态肉鸽商店） */
export class GameEngine {
  public state: GameState;
  private rng: () => number;
  private actionFlights: FlightMoveEvent[] = [];

  constructor(initialState: GameState, rng: () => number = Math.random) {
    this.state = initialState;
    this.rng = rng;
  }

  /** 根据大厅槽位与规则配置创建初始对局状态 */
  static createInitialState(
    slots: RoomSlot[],
    rawConfig: Partial<GameConfig> | GameConfig,
    options?: { seed?: number; rng?: () => number }
  ): GameState {
    const config = sanitizeGameConfig(rawConfig);
    const rng = options?.rng ?? Math.random;
    const { nodes, slides, branches, finishIndex } = generateBoard(config, options?.seed);

    const orderedSlots = [...slots];
    if (config.randomTurnOrder) {
      for (let i = orderedSlots.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [orderedSlots[i], orderedSlots[j]] = [orderedSlots[j], orderedSlots[i]];
      }
    }

    const players: PlayerState[] = orderedSlots.map((slot) => ({
      id: slot.slotId,
      name: slot.name,
      avatar: slot.avatar,
      avatarImage: slot.avatarImage ?? null,
      color: slot.color,
      isAI: slot.isAI,
      aiPersonality: slot.aiPersonality,
      cash: config.startingCash,
      position: 0,
      checkpointIndex: 0,
      inventory: [],
      tacticCards: [],
      prepShopOffers: [],
      prepShopRefreshesLeft: SHOP_MAX_REFRESHES,
      prepReady: false,
      usedActiveThisTurn: false,
      activeRollBuffs: {},
      debuffs: {},
      skipTurns: 0,
      connected: slot.connected,
      teamId: slot.teamId,
      finishedAtFinish: false,
      shopTransferCount: 0,
      blessingId: null,
      prepBlessingChoices: [],
      hazardStreak: 0,
      revengeTurns: 0,
      freeRefreshUsedInShop: false,
      stats: {
        hazardsCountered: 0,
        hazardsFailed: 0,
        returnedToStartCount: 0,
        slidesTaken: 0,
        shortcutsTaken: 0,
        itemsBought: 0,
        sabotagesUsed: 0,
        totalStepsMoved: 0,
      },
    }));

    const teamBonds: Partial<Record<TeamId, TeamBondState>> = {};
    if (config.teamMode === 'team_2v2') {
      for (const p of players) {
        if (p.teamId && !teamBonds[p.teamId]) {
          teamBonds[p.teamId] = { energy: 0, shieldCount: 0, usedCount: 0 };
        }
      }
    }

    const now = Date.now();
    const deadline =
      config.turnTimeoutSeconds > 0 ? now + config.turnTimeoutSeconds * 1000 : null;

    const initialState: GameState = {
      config,
      phase: 'PREP_SHOP',
      round: 1,
      finishIndex,
      nodes,
      slides,
      branches,
      players,
      currentPlayerIndex: 0,
      pendingAction: { type: 'PREP_SHOP' },
      lastFlight: null,
      lastFlightBatch: [],
      lastDice: null,
      lastWalk: null,
      lastEventCard: null,
      lastFateSpin: null,
      lastBroadcast: {
        seq: 1,
        tone: 'info',
        title: config.teamMode === 'team_2v2' ? '双人组队整备开启' : '探险整备阶段开启',
        detail:
          config.teamMode === 'team_2v2'
            ? `全员发放 ${config.startingCash} 金币！可与队友商议分工配装或直接赠金支援。`
            : `全员发放 ${config.startingCash} 金币！快逛动态货架采买防具与战术卡吧。`,
      },
      logs: [
        {
          id: randomUUID(),
          round: 1,
          tone: 'system',
          text: `${
            config.teamMode === 'team_2v2' ? '🤝 双人组队秘境征途开启' : '秘境征途开启'
          }（主路 ${config.boardLength} 格${branches.length > 0 ? ` + ${branches.length} 处险道岔路` : ''}）！全员获得 ${config.startingCash} 金币启动资金，进入起点商店整备。`,
          timestamp: now,
        },
      ],
      winnerId: null,
      winnerTeamId: null,
      winReason: null,
      teamBonds: config.teamMode === 'team_2v2' ? teamBonds : undefined,
      startedAt: now,
      turnDeadlineAt: deadline,
      seqCounter: 1,
    };

    const helperEngine = new GameEngine(initialState, rng);
    for (const p of initialState.players) {
      p.prepShopOffers = helperEngine.generateShopOffers(p, 1, true);
      // 仅在开启秘境祝福时为每位玩家随机发放 3 个不重复的开局祝福选项
      if (config.enableBlessings) {
        const pool = BLESSINGS.map((b) => b.id);
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        p.prepBlessingChoices = pool.slice(0, 3);
      } else {
        p.prepBlessingChoices = [];
      }
    }

    return initialState;
  }

  /** 统一入口：校验权限并分发游戏动作 */
  public handleAction(playerId: string, action: GameActionPayload): EngineResult {
    if (this.state.phase === 'GAME_OVER') {
      return { ok: false, error: '本局游戏已结束' };
    }
    this.actionFlights = [];

    switch (action.type) {
      case 'SHOP_BUY':
        return this.handleShopBuy(playerId, action.itemId, action.offerId);
      case 'SHOP_SELL':
        return this.handleShopSell(playerId, action.instanceId);
      case 'SHOP_REFRESH':
        return this.handleShopRefresh(playerId);
      case 'SELECT_BLESSING':
        return this.handleSelectBlessing(playerId, action.blessingId);
      case 'SHOP_DONE':
        return this.handleShopDone(playerId);
      case 'OPEN_ANYWHERE_SHOP':
        return this.handleOpenAnywhereShop(playerId);
      case 'USE_ITEM':
        return this.handleUseItem(playerId, action);
      case 'ROLL_DICE':
        return this.handleRollDice(playerId, action.mode);
      case 'RESOLVE_HAZARD':
        return this.handleResolveHazard(playerId, action.useInstanceId, action.mode);
      case 'RESOLVE_SLIDE':
        return this.handleResolveSlide(playerId, action.useHookInstanceId);
      case 'RESOLVE_BRANCH':
        return this.handleResolveBranch(playerId, action.takeRiskBranch);
      case 'RESOLVE_COLLISION':
        return this.handleResolveCollision(playerId, action.choice);
      case 'RESOLVE_PUSH_LUCK':
        return this.handleResolvePushLuck(playerId, action.push);
      case 'SPIN_FATE':
        return this.handleSpinFate(playerId);
      case 'RESOLVE_ALLY_MEET':
        return this.handleResolveAllyMeet(playerId, action.choice, action.instanceId);
      case 'RESOLVE_PIONEER_ASSIST':
        return this.handleResolvePioneerAssist(playerId, action.choice, action.instanceId);
      case 'RESOLVE_ITEM_REPLACE':
        return this.handleResolveItemReplace(playerId, action.discardInstanceId);
      case 'TEAM_TRANSFER_CASH':
        return this.handleTeamTransferCash(playerId);
      case 'TEAM_ULTIMATE':
        return this.handleTeamUltimate(playerId, action.kind);
      default:
        return { ok: false, error: '未知操作指令' };
    }
  }

  private nextSeq(): number {
    this.state.seqCounter += 1;
    return this.state.seqCounter;
  }

  private pushLog(tone: GameLogEntry['tone'], text: string): void {
    this.state.logs.push({
      id: randomUUID(),
      round: this.state.round,
      tone,
      text,
      timestamp: Date.now(),
    });
    if (this.state.logs.length > MAX_LOG_HISTORY) {
      this.state.logs.splice(0, this.state.logs.length - MAX_LOG_HISTORY);
    }
  }

  private emitBroadcast(
    tone: BroadcastEvent['tone'],
    title: string,
    detail: string
  ): void {
    this.state.lastBroadcast = {
      seq: this.nextSeq(),
      tone,
      title,
      detail,
    };
  }

  private emitFlight(
    kind: FlightKind,
    playerId: string,
    fromIndex: number,
    toIndex: number,
    label: string,
    partner?: { id: string; fromIndex: number; toIndex: number }
  ): void {
    const durationMs = FLIGHT_STYLE_CONFIG[kind].durationMs;
    const flight: FlightMoveEvent = {
      seq: this.nextSeq(),
      kind,
      playerId,
      fromIndex,
      toIndex,
      label,
      partnerId: partner?.id,
      partnerFromIndex: partner?.fromIndex,
      partnerToIndex: partner?.toIndex,
      durationMs,
    };
    this.state.lastFlight = flight;
    this.actionFlights.push(flight);
    this.state.lastFlightBatch = [...this.actionFlights];
  }

  private emitDice(
    playerId: string,
    values: number[],
    bonusSteps: number,
    totalSteps: number,
    isRemote?: boolean,
    label?: string,
    gamble?: DiceRollEvent['gamble']
  ): number {
    const seq = this.nextSeq();
    this.state.lastDice = {
      seq,
      playerId,
      values,
      bonusSteps,
      totalSteps,
      isRemote,
      label,
      gamble,
    };
    return seq;
  }

  private emitWalk(playerId: string, path: number[], diceSeq?: number): void {
    if (path.length < 2) return;
    this.state.lastWalk = {
      seq: this.nextSeq(),
      playerId,
      path,
      diceSeq,
    };
  }

  private emitEventCard(
    player: PlayerState,
    card: Omit<
      EventOutcomeCard,
      'seq' | 'playerId' | 'playerName' | 'playerAvatar' | 'playerAvatarImage' | 'playerColor'
    >
  ): void {
    this.state.lastEventCard = {
      seq: this.nextSeq(),
      playerId: player.id,
      playerName: player.name,
      playerAvatar: player.avatar,
      playerAvatarImage: player.avatarImage ?? null,
      playerColor: player.color,
      ...card,
    };
  }

  private getCurrentPlayer(): PlayerState {
    return this.state.players[this.state.currentPlayerIndex];
  }

  private getPlayer(playerId: string): PlayerState | undefined {
    return this.state.players.find((p) => p.id === playerId);
  }

  private refreshDeadline(): void {
    const sec = this.state.config.turnTimeoutSeconds;
    this.state.turnDeadlineAt = sec > 0 ? Date.now() + sec * 1000 : null;
  }

  private getProgressRank(pos: number): number {
    return this.state.nodes[pos]?.progressRank ?? pos;
  }

  private isTeamMode(): boolean {
    return this.state.config.teamMode === 'team_2v2';
  }

  private areTeammates(a?: PlayerState | null, b?: PlayerState | null): boolean {
    return Boolean(this.isTeamMode() && a?.teamId && b?.teamId && a.id !== b.id && a.teamId === b.teamId);
  }

  private getTeammate(player: PlayerState): PlayerState | undefined {
    if (!this.isTeamMode() || !player.teamId) return undefined;
    return this.state.players.find((p) => this.areTeammates(player, p));
  }

  private addTeamBond(teamId: TeamId | undefined, delta: number, reason?: string): void {
    if (!this.isTeamMode() || !teamId || delta <= 0) return;
    if (!this.state.teamBonds) this.state.teamBonds = {};
    const cur = this.state.teamBonds[teamId] ?? { energy: 0, shieldCount: 0, usedCount: 0 };
    const prev = cur.energy;
    cur.energy = Math.min(TEAM_BOND_MAX, prev + delta);
    this.state.teamBonds[teamId] = cur;
    if (prev < TEAM_BOND_MAX && cur.energy >= TEAM_BOND_MAX) {
      const meta = TEAM_META[teamId];
      this.emitBroadcast(
        'success',
        `${meta.emoji} ${meta.shortName} 合体技就绪！`,
        `${reason ? `${reason}，` : ''}羁绊能量已满 100，回合行动前可随时释放合体技！`
      );
    }
  }

  private stepForwardFrom(pos: number): number {
    const node = this.state.nodes[pos];
    if (!node) return Math.min(this.state.finishIndex, pos + 1);
    return node.nextIndex ?? Math.min(this.state.finishIndex, pos + 1);
  }

  private stepBackwardFrom(pos: number, steps: number): number {
    let cur = pos;
    for (let i = 0; i < steps; i++) {
      if (cur <= 0) return 0;
      const node = this.state.nodes[cur];
      cur = node?.prevIndex ?? Math.max(0, cur - 1);
    }
    return Math.max(0, cur);
  }

  private advanceStepsOnBoard(pos: number, steps: number): number {
    let cur = pos;
    for (let i = 0; i < steps; i++) {
      if (cur === this.state.finishIndex) break;
      cur = this.stepForwardFrom(cur);
    }
    return cur;
  }

  /** 扫描玩家前方可达节点的危机标签频次（用于动态商店精准推荐） */
  private scanAheadTags(fromPos: number): Partial<Record<HazardTag, number>> {
    const counts: Partial<Record<HazardTag, number>> = {};
    const visited = new Set<number>();
    const queue: Array<{ idx: number; dist: number }> = [{ idx: fromPos, dist: 0 }];

    while (queue.length > 0) {
      const { idx, dist } = queue.shift()!;
      if (dist >= HAZARD_RADAR_LOOKAHEAD) continue;
      const node = this.state.nodes[idx];
      if (!node) continue;

      const nextCandidates: number[] = [];
      if (typeof node.nextIndex === 'number') nextCandidates.push(node.nextIndex);
      if (node.branchEntryId) {
        const br = this.state.branches.find((b) => b.id === node.branchEntryId);
        if (br && br.nodeIndices.length > 0) {
          nextCandidates.push(br.nodeIndices[0]);
        }
      }

      for (const nIdx of nextCandidates) {
        if (visited.has(nIdx)) continue;
        visited.add(nIdx);
        const nextNode = this.state.nodes[nIdx];
        if (!nextNode) continue;
        if (
          nextNode.type === 'hazard' &&
          nextNode.hazardId &&
          (this.state.config.hazardVisibility === 'open' || nextNode.revealed)
        ) {
          const hz = HAZARD_EVENT_MAP[nextNode.hazardId];
          if (hz) {
            counts[hz.tag] = (counts[hz.tag] ?? 0) + 1;
          }
        }
        queue.push({ idx: nIdx, dist: dist + 1 });
      }
    }
    return counts;
  }

  /** 生成动态肉鸽商店货架（开局 8 件含 4 核心防具；局内 6 件随机 + 7折特卖 + 黑市） */
  private generateShopOffers(
    player: PlayerState,
    markupRate: number,
    isPrep: boolean
  ): ShopOffer[] {
    const allowedItems = SHOP_ITEMS.filter(
      (it) => this.state.config.enableSabotageItems || it.category !== 'sabotage'
    );

    const picked: ItemDef[] = [];
    const pickedIds = new Set<string>();
    const addItem = (def?: ItemDef) => {
      if (!def || pickedIds.has(def.id)) return;
      pickedIds.add(def.id);
      picked.push(def);
    };

    const weightedPickOne = (pool: ItemDef[]): ItemDef | undefined => {
      const avail = pool.filter((it) => !pickedIds.has(it.id));
      if (avail.length === 0) return undefined;
      const totalW = avail.reduce((s, it) => s + it.shopWeight, 0);
      let roll = this.rng() * totalW;
      for (const it of avail) {
        roll -= it.shopWeight;
        if (roll <= 0) return it;
      }
      return avail[avail.length - 1];
    };

    if (isPrep) {
      // 开局商店：保证 4 件核心防具都在（方便玩家按雷达 4 选 3）+ 保底 2 件保命神器激活第 4 格 + 战术卡
      allowedItems.filter((it) => it.category === 'defense').forEach(addItem);
      const survivalPool = allowedItems.filter((it) => it.category === 'survival');
      addItem(weightedPickOne(survivalPool));
      addItem(weightedPickOne(survivalPool));
      addItem(weightedPickOne(allowedItems.filter((it) => it.category === 'mobility')));
      if (this.state.config.enableSabotageItems) {
        addItem(weightedPickOne(allowedItems.filter((it) => it.category === 'sabotage')));
      }
      while (picked.length < 8) {
        const next = weightedPickOne(allowedItems);
        if (!next) break;
        addItem(next);
      }
    } else {
      // 局内动态商店：优先 1~2 件贴合前方危机的防具 + 保命神器 + 推进/互坑战术卡，总计 6 件
      // 若玩家已携带满额专项防具，则保底提供 2 件保命神器方便填满剩余行囊格位
      const defenseAtCap = this.countDefenseItems(player) >= MAX_DEFENSE_EQUIPPED;
      const aheadTags = this.scanAheadTags(player.position);
      const defensePool = allowedItems.filter((it) => it.category === 'defense');
      defensePool.sort((a, b) => {
        const aHits = a.countersTags?.reduce((s, t) => s + (aheadTags[t] ?? 0), 0) ?? 0;
        const bHits = b.countersTags?.reduce((s, t) => s + (aheadTags[t] ?? 0), 0) ?? 0;
        return bHits - aHits;
      });
      addItem(defensePool[0]);
      if (!defenseAtCap && defensePool.length > 1 && this.rng() < 0.72) {
        addItem(defensePool[1]);
      }

      const survivalPool = allowedItems.filter((it) => it.category === 'survival');
      addItem(weightedPickOne(survivalPool));
      if (defenseAtCap) {
        addItem(weightedPickOne(survivalPool));
      }
      addItem(weightedPickOne(allowedItems.filter((it) => it.category === 'mobility')));
      if (this.state.config.enableSabotageItems) {
        addItem(weightedPickOne(allowedItems.filter((it) => it.category === 'sabotage')));
      }

      const fillerPool = defenseAtCap
        ? allowedItems.filter((it) => it.category !== 'defense')
        : allowedItems;
      while (picked.length < 6) {
        const next = weightedPickOne(fillerPool) ?? weightedPickOne(allowedItems);
        if (!next) break;
        addItem(next);
      }
    }

    // 挑出 1 件作为今日 7 折特卖（开局尽量避开防具以外也可，随机抽 1 个索引）
    const discountCandidates = picked.filter((it) => !isPrep || it.category !== 'defense');
    const discountItem =
      discountCandidates.length > 0
        ? discountCandidates[Math.floor(this.rng() * discountCandidates.length)]
        : picked[0];

    return picked.map((def) => {
      const originalPrice = Math.round(def.price * markupRate);
      const isDiscount = discountItem?.id === def.id;
      const price = isDiscount
        ? Math.max(50, Math.round(originalPrice * SHOP_DISCOUNT_RATE))
        : originalPrice;
      const isBlackMarket = def.rarity === 'epic' || def.rarity === 'legendary';
      return {
        offerId: randomUUID(),
        itemId: def.id,
        price,
        originalPrice,
        discountLabel: isDiscount ? '7折特卖' : undefined,
        isBlackMarket,
        sold: false,
      };
    });
  }

  /** 统计玩家当前防具行囊中已携带的专项防护装件数 */
  private countDefenseItems(player: PlayerState): number {
    let count = 0;
    for (const it of player.inventory) {
      if (SHOP_ITEM_MAP[it.itemId]?.category === 'defense') {
        count += 1;
      }
    }
    return count;
  }

  /** 判断某件入背包类道具能否放入玩家防具行囊（校验总容量 + 专项防具固定 3 件上限） */
  private canAddToInventory(player: PlayerState, itemId: string): { ok: boolean; error?: string } {
    if (player.inventory.length >= this.state.config.inventoryLimit) {
      return {
        ok: false,
        error: `防具行囊已满（上限 ${this.state.config.inventoryLimit} 件），请先回收旧装备`,
      };
    }
    const def = SHOP_ITEM_MAP[itemId];
    if (def?.category === 'defense' && this.countDefenseItems(player) >= MAX_DEFENSE_EQUIPPED) {
      return {
        ok: false,
        error: `专项防护装最多携带 ${MAX_DEFENSE_EQUIPPED} 件，剩余格位请配备保命神器`,
      };
    }
    return { ok: true };
  }

  /** 判断某件道具入槽时触发的超限原因（null 表示可直接入槽） */
  private getSlotOverflowReason(
    player: PlayerState,
    itemId: string
  ): PendingItemReplacement['reason'] | null {
    const def = SHOP_ITEM_MAP[itemId];
    if (!def) return null;
    if (def.slotKind === 'tactic') {
      return player.tacticCards.length >= TACTIC_SLOT_LIMIT ? 'tactic_full' : null;
    }
    if (def.category === 'defense' && this.countDefenseItems(player) >= MAX_DEFENSE_EQUIPPED) {
      return 'defense_cap';
    }
    if (player.inventory.length >= this.state.config.inventoryLimit) {
      return 'bag_full';
    }
    return null;
  }

  /** 进入超格/达上限道具替换丢弃抉择阶段（支持多成员依次排队） */
  private enterItemReplaceDecision(
    replacements: PendingItemReplacement[],
    afterAction:
      | { kind: 'return_turn_action' }
      | { kind: 'advance_turn' }
      | { kind: 'checkpoint_push_luck'; nodeIndex: number }
  ): void {
    if (replacements.length === 0) return;
    const [first, ...rest] = replacements;
    this.state.phase = 'ITEM_REPLACE_DECISION';
    this.state.pendingAction = {
      type: 'ITEM_REPLACE_DECISION',
      ...first,
      afterAction,
      queuedReplacements: rest.length > 0 ? rest : undefined,
    };
    this.refreshDeadline();
  }

  /** 处理掠夺或补充获得道具超格时的丢弃替换或放弃折现抉择 */
  private handleResolveItemReplace(
    playerId: string,
    discardInstanceId: string | null
  ): EngineResult {
    if (
      this.state.phase !== 'ITEM_REPLACE_DECISION' ||
      this.state.pendingAction?.type !== 'ITEM_REPLACE_DECISION'
    ) {
      return { ok: false, error: '当前不在道具替换抉择阶段' };
    }
    const pending = this.state.pendingAction;
    if (pending.playerId !== playerId) {
      return { ok: false, error: '当前不是你的道具替换操作权' };
    }
    const player = this.getPlayer(playerId);
    if (!player) return { ok: false, error: '玩家不存在' };

    const incomingDef = SHOP_ITEM_MAP[pending.incomingItem.itemId];
    const incomingName = `${incomingDef?.emoji ?? '🎒'} ${incomingDef?.name ?? '道具'}`;

    if (discardInstanceId) {
      const targetList = pending.slotKind === 'tactic' ? player.tacticCards : player.inventory;
      const idx = targetList.findIndex((it) => it.instanceId === discardInstanceId);
      if (idx === -1) {
        return { ok: false, error: '未找到要丢弃的旧道具' };
      }
      const oldItem = targetList[idx];
      const oldDef = SHOP_ITEM_MAP[oldItem.itemId];
      if (pending.reason === 'defense_cap' && oldDef?.category !== 'defense') {
        return {
          ok: false,
          error: `专项防护装已达上限（${MAX_DEFENSE_EQUIPPED} 件），只能丢弃已有专项防具进行替换`,
        };
      }
      targetList.splice(idx, 1);
      delete pending.incomingItem.boughtThisShopPrice;
      delete pending.incomingItem.offerId;
      targetList.push(pending.incomingItem);
      this.pushLog(
        'good',
        `${player.avatar} ${player.name} 丢弃了【${oldDef?.emoji ?? '🎒'} ${oldDef?.name ?? '旧道具'}】，换装收下【${incomingName}】！`
      );
    } else {
      if (pending.fallbackCash > 0) {
        player.cash += pending.fallbackCash;
        this.pushLog(
          'neutral',
          `${player.avatar} ${player.name} 放弃了【${incomingName}】，保留原装备并折现 +${pending.fallbackCash} 金！`
        );
      } else {
        this.pushLog(
          'neutral',
          `${player.avatar} ${player.name} 放弃了【${incomingName}】，保留原有装备。`
        );
      }
    }

    const queue = pending.queuedReplacements ?? [];
    if (queue.length > 0) {
      this.enterItemReplaceDecision(queue, pending.afterAction);
      return { ok: true };
    }

    this.state.pendingAction = null;
    if (pending.afterAction.kind === 'return_turn_action') {
      this.state.phase = 'TURN_ACTION';
      this.refreshDeadline();
    } else if (pending.afterAction.kind === 'checkpoint_push_luck') {
      if (!this.tryEnterPushLuck(player, pending.afterAction.nodeIndex)) {
        this.advanceTurn();
      }
    } else {
      this.advanceTurn();
    }
    return { ok: true };
  }

  /** 判断当前玩家是否处于商店可买卖状态，并返回货架上下文 */
  private getShopAccess(playerId: string): {
    allowed: boolean;
    markupRate: number;
    offers?: ShopOffer[];
    error?: string;
  } {
    if (this.state.phase === 'PREP_SHOP') {
      const player = this.getPlayer(playerId);
      if (!player) return { allowed: false, markupRate: 1, error: '玩家不存在' };
      if (player.prepReady) {
        return { allowed: false, markupRate: 1, error: '你已点击整备完毕，等待其他探险家' };
      }
      return { allowed: true, markupRate: 1, offers: player.prepShopOffers };
    }
    if (
      this.state.phase === 'PASSING_SHOP' &&
      this.state.pendingAction?.type === 'PASSING_SHOP' &&
      this.state.pendingAction.playerId === playerId
    ) {
      return {
        allowed: true,
        markupRate: this.state.pendingAction.markupRate,
        offers: this.state.pendingAction.offers,
      };
    }
    return { allowed: false, markupRate: 1, error: '当前不在商店购物阶段' };
  }

  /** 购买道具（按 slotKind 分别入防具行囊或独立战术秘卡槽） */
  private handleShopBuy(playerId: string, itemId: string, offerId?: string): EngineResult {
    const access = this.getShopAccess(playerId);
    if (!access.allowed) return { ok: false, error: access.error };

    const player = this.getPlayer(playerId);
    if (!player) return { ok: false, error: '玩家不存在' };

    const offers = access.offers ?? [];
    let matchedOffer: ShopOffer | undefined;
    if (offerId) {
      matchedOffer = offers.find((o) => o.offerId === offerId && !o.sold);
      if (!matchedOffer) {
        return { ok: false, error: '该货架商品已售罄或已刷新' };
      }
    } else {
      matchedOffer = offers.find((o) => o.itemId === itemId && !o.sold);
    }

    const effectiveItemId = matchedOffer ? matchedOffer.itemId : itemId;
    const def = SHOP_ITEM_MAP[effectiveItemId];
    if (!def) return { ok: false, error: '道具不存在' };

    if (!this.state.config.enableSabotageItems && def.category === 'sabotage') {
      return { ok: false, error: '本局未启用互坑战术卡' };
    }

    if (def.slotKind === 'tactic') {
      if (player.tacticCards.length >= TACTIC_SLOT_LIMIT) {
        return {
          ok: false,
          error: `战术卡槽已满（上限 ${TACTIC_SLOT_LIMIT} 张），请先退掉或回收旧战术卡`,
        };
      }
    } else {
      const check = this.canAddToInventory(player, def.id);
      if (!check.ok) {
        return check;
      }
    }

    const finalPrice = matchedOffer
      ? matchedOffer.price
      : Math.round(def.price * access.markupRate);
    if (player.cash < finalPrice) {
      return { ok: false, error: `金币不足，需要 ${finalPrice} 金币` };
    }

    player.cash -= finalPrice;
    if (matchedOffer) matchedOffer.sold = true;

    const newItem: OwnedItem = {
      instanceId: randomUUID(),
      itemId: def.id,
      durability: def.maxDurability,
      maxDurability: def.maxDurability,
      acquiredRound: this.state.round,
      boughtThisShopPrice: finalPrice,
      offerId: matchedOffer?.offerId,
    };

    if (def.slotKind === 'tactic') {
      player.tacticCards.push(newItem);
    } else {
      player.inventory.push(newItem);
    }
    player.stats.itemsBought += 1;

    this.pushLog(
      'neutral',
      `${player.avatar} ${player.name} 花费 ${finalPrice} 金币购入【${def.emoji} ${def.name}】`
    );
    return { ok: true };
  }

  /** 退货/折价回收道具（同时支持防具行囊与独立战术卡槽） */
  private handleShopSell(playerId: string, instanceId: string): EngineResult {
    const access = this.getShopAccess(playerId);
    if (!access.allowed) return { ok: false, error: access.error };

    const player = this.getPlayer(playerId);
    if (!player) return { ok: false, error: '玩家不存在' };

    let list = player.inventory;
    let idx = list.findIndex((it) => it.instanceId === instanceId);
    if (idx === -1) {
      list = player.tacticCards;
      idx = list.findIndex((it) => it.instanceId === instanceId);
    }
    if (idx === -1) return { ok: false, error: '未找到该道具' };

    const owned = list[idx];
    const def = SHOP_ITEM_MAP[owned.itemId];
    if (!def) return { ok: false, error: '道具配置异常' };

    const isFullRefund =
      typeof owned.boughtThisShopPrice === 'number' && owned.durability === owned.maxDurability;
    const durabilityRatio = owned.durability / Math.max(1, owned.maxDurability);
    const refund = isFullRefund
      ? owned.boughtThisShopPrice!
      : Math.max(
          10,
          Math.round(def.price * this.state.config.sellRefundRate * durabilityRatio)
        );

    list.splice(idx, 1);
    player.cash += refund;

    if (isFullRefund) {
      player.stats.itemsBought = Math.max(0, player.stats.itemsBought - 1);
      if (owned.offerId && access.offers) {
        const offer = access.offers.find((o) => o.offerId === owned.offerId);
        if (offer) offer.sold = false;
      }
    }

    this.pushLog(
      'neutral',
      isFullRefund
        ? `${player.avatar} ${player.name} 原价退回了【${def.emoji} ${def.name}】，全额退还 ${refund} 金币`
        : `${player.avatar} ${player.name} 回收了【${def.emoji} ${def.name}】，收回 ${refund} 金币`
    );
    return { ok: true };
  }

  /** 花费金币刷新当次商店动态货架 */
  /** 开局整备阶段选择秘境祝福流派（支持在整备完成前自由切换） */
  private handleSelectBlessing(playerId: string, blessingId: BlessingId): EngineResult {
    if (!this.state.config.enableBlessings) {
      return { ok: false, error: '本局未开启开局秘境祝福' };
    }
    if (this.state.phase !== 'PREP_SHOP') {
      return { ok: false, error: '只能在开局整备阶段选择秘境祝福' };
    }
    const player = this.getPlayer(playerId);
    if (!player) return { ok: false, error: '玩家不存在' };
    if (player.prepReady) {
      return { ok: false, error: '你已完成开局整备，无法再更换祝福' };
    }
    const choices = player.prepBlessingChoices ?? [];
    if (choices.length > 0 && !choices.includes(blessingId)) {
      return { ok: false, error: '该秘境祝福不在你的可选列表内' };
    }
    const def = BLESSING_MAP[blessingId];
    if (!def) return { ok: false, error: '未知的秘境祝福' };
    player.blessingId = blessingId;
    this.pushLog('good', `${player.avatar} ${player.name} 锁定了开局祝福【${def.emoji} ${def.name}】`);
    return { ok: true };
  }

  /** 计算当前触发“领跑悬赏”的唯一第一名玩家 ID（需领先第二名至少 4 格） */
  private getLeaderBountyTargetId(): string | null {
    if (!this.state.config.enableComebackMechanics) return null;
    const active = this.state.players.filter((p) => !p.finishedAtFinish);
    if (active.length < 2) return null;
    const ranked = active
      .map((p) => ({ id: p.id, rank: this.getProgressRank(p.position) }))
      .sort((a, b) => b.rank - a.rank);
    if (ranked[0].rank - ranked[1].rank >= LEADER_BOUNTY_MIN_LEAD) {
      return ranked[0].id;
    }
    return null;
  }

  /** 若攻击/整蛊命中领跑悬赏目标，立即发放悬赏奖金 */
  private awardLeaderBountyIfHit(
    attacker: PlayerState,
    target: PlayerState,
    sourceLabel: string
  ): number {
    if (attacker.id === target.id || this.areTeammates(attacker, target)) return 0;
    const leaderId = this.getLeaderBountyTargetId();
    if (!leaderId || leaderId !== target.id) return 0;
    attacker.cash += LEADER_BOUNTY_REWARD_CASH;
    this.pushLog(
      'good',
      `🎯 ${attacker.avatar} ${attacker.name} 用「${sourceLabel}」重创领跑者 ${target.name}，斩获悬赏奖金 +${LEADER_BOUNTY_REWARD_CASH} 金！`
    );
    return LEADER_BOUNTY_REWARD_CASH;
  }

  /** 递增危机化解连击层数并计算额外连击赏金 */
  private awardHazardStreakBonus(player: PlayerState): { streak: number; streakBonus: number } {
    if (!this.state.config.enableComebackMechanics) {
      return { streak: 0, streakBonus: 0 };
    }
    const nextStreak = (player.hazardStreak ?? 0) + 1;
    player.hazardStreak = nextStreak;
    if (nextStreak < 2) {
      return { streak: nextStreak, streakBonus: 0 };
    }
    const stacks = Math.min(nextStreak - 1, HAZARD_STREAK_MAX_STACK);
    const perStack =
      player.blessingId === 'bounty_hunter'
        ? HAZARD_STREAK_BONUS_PER_STACK * 2
        : HAZARD_STREAK_BONUS_PER_STACK;
    return { streak: nextStreak, streakBonus: stacks * perStack };
  }

  private handleShopRefresh(playerId: string): EngineResult {
    const access = this.getShopAccess(playerId);
    if (!access.allowed) return { ok: false, error: access.error };

    const player = this.getPlayer(playerId);
    if (!player) return { ok: false, error: '玩家不存在' };

    const isFreeShadowRefresh =
      player.blessingId === 'shadow_merchant' && !player.freeRefreshUsedInShop;
    const refreshCost = isFreeShadowRefresh ? 0 : SHOP_REFRESH_COST;

    if (this.state.phase === 'PREP_SHOP') {
      if (player.prepShopRefreshesLeft <= 0) {
        return { ok: false, error: '本轮商店换批次数已用完' };
      }
      if (player.cash < refreshCost) {
        return { ok: false, error: `刷新货架需要 ${refreshCost} 金币` };
      }
      player.cash -= refreshCost;
      if (isFreeShadowRefresh) player.freeRefreshUsedInShop = true;
      player.prepShopRefreshesLeft -= 1;
      player.prepShopOffers = this.generateShopOffers(player, 1, true);
      this.pushLog(
        'neutral',
        `${player.avatar} ${player.name} ${
          isFreeShadowRefresh ? '触发暗影商贩免费' : `花费 ${refreshCost} 金`
        }刷新了起点货架`
      );
      return { ok: true };
    }

    if (
      this.state.phase === 'PASSING_SHOP' &&
      this.state.pendingAction?.type === 'PASSING_SHOP'
    ) {
      if (this.state.pendingAction.refreshesLeft <= 0) {
        return { ok: false, error: '本次逛店刷新次数已用完' };
      }
      if (player.cash < refreshCost) {
        return { ok: false, error: `刷新货架需要 ${refreshCost} 金币` };
      }
      player.cash -= refreshCost;
      if (isFreeShadowRefresh) player.freeRefreshUsedInShop = true;
      this.state.pendingAction.refreshesLeft -= 1;
      this.state.pendingAction.offers = this.generateShopOffers(
        player,
        this.state.pendingAction.markupRate,
        false
      );
      this.pushLog(
        'neutral',
        `${player.avatar} ${player.name} ${
          isFreeShadowRefresh ? '触发暗影商贩免费' : `花费 ${refreshCost} 金`
        }刷新了商栈货架`
      );
      return { ok: true };
    }

    return { ok: false, error: '当前阶段不可刷新货架' };
  }

  /** 离店时清除当次购入标记，使其转为正式旧装备 */
  private clearShopSessionMarks(player: PlayerState, resetFreeRefresh = true): void {
    player.shopTransferCount = 0;
    if (resetFreeRefresh) {
      player.freeRefreshUsedInShop = false;
    }
    for (const item of player.inventory) {
      delete item.boughtThisShopPrice;
      delete item.offerId;
    }
    for (const card of player.tacticCards) {
      delete card.boughtThisShopPrice;
      delete card.offerId;
    }
  }

  /** 双人组队：在商店阶段向队友转账支援金币 */
  private handleTeamTransferCash(playerId: string): EngineResult {
    if (!this.isTeamMode()) {
      return { ok: false, error: '仅双人组队模式支持队内转账' };
    }
    const player = this.getPlayer(playerId);
    if (!player) return { ok: false, error: '玩家不存在' };
    const teammate = this.getTeammate(player);
    if (!teammate) return { ok: false, error: '未找到你的队友' };

    const canTransferInPrep = this.state.phase === 'PREP_SHOP' && !player.prepReady;
    const canTransferInPassing =
      this.state.phase === 'PASSING_SHOP' &&
      this.state.pendingAction?.type === 'PASSING_SHOP' &&
      this.state.pendingAction.playerId === playerId;
    if (!canTransferInPrep && !canTransferInPassing) {
      return { ok: false, error: '只能在商店整备期间向队友赠金' };
    }

    const usedTransfers = player.shopTransferCount ?? 0;
    if (usedTransfers >= TEAM_SHOP_MAX_TRANSFERS) {
      return { ok: false, error: `每次逛店最多只能向队友转账 ${TEAM_SHOP_MAX_TRANSFERS} 次` };
    }
    if (player.cash < TEAM_SHOP_TRANSFER_CASH) {
      return { ok: false, error: `金币不足 ${TEAM_SHOP_TRANSFER_CASH}，无法赠金支援队友` };
    }

    player.cash -= TEAM_SHOP_TRANSFER_CASH;
    teammate.cash += TEAM_SHOP_TRANSFER_CASH;
    player.shopTransferCount = usedTransfers + 1;
    this.addTeamBond(player.teamId, TEAM_BOND_GAIN_SHOP_TRANSFER, '队内支援');

    this.pushLog(
      'good',
      `🤝 ${player.avatar} ${player.name} 在商栈向队友 ${teammate.name} 支援 ${TEAM_SHOP_TRANSFER_CASH} 金币（羁绊 +${TEAM_BOND_GAIN_SHOP_TRANSFER}）！`
    );
    this.emitBroadcast(
      'info',
      '🤝 队内资金支援！',
      `${player.name} 给队友 ${teammate.name} 转账 ${TEAM_SHOP_TRANSFER_CASH} 金`
    );
    return { ok: true };
  }

  /** 离开商店（开局整备或局内商店） */
  private handleShopDone(playerId: string): EngineResult {
    if (this.state.phase === 'PREP_SHOP') {
      const player = this.getPlayer(playerId);
      if (!player) return { ok: false, error: '玩家不存在' };
      if (
        this.state.config.enableBlessings &&
        !player.blessingId &&
        player.prepBlessingChoices &&
        player.prepBlessingChoices.length > 0
      ) {
        const autoBlessingId = player.prepBlessingChoices[0];
        player.blessingId = autoBlessingId;
        const autoDef = BLESSING_MAP[autoBlessingId];
        if (autoDef) {
          this.pushLog(
            'good',
            `${player.avatar} ${player.name} 出发前未选择祝福，已自动锁定【${autoDef.emoji} ${autoDef.name}】`
          );
        }
      }
      this.clearShopSessionMarks(player);
      player.prepReady = true;

      const allReady = this.state.players.every((p) => p.prepReady);
      if (allReady) {
        this.state.phase = 'TURN_ACTION';
        this.state.pendingAction = null;
        this.state.currentPlayerIndex = 0;
        this.refreshDeadline();
        const first = this.getCurrentPlayer();
        this.pushLog('system', `全员整备完毕！正式踏上征途，由 ${first.avatar} ${first.name} 先手出发！`);
        this.emitBroadcast('success', '探险全员出发！', `首棒行动者：${first.name}`);
      }
      return { ok: true };
    }

    if (
      this.state.phase === 'PASSING_SHOP' &&
      this.state.pendingAction?.type === 'PASSING_SHOP' &&
      this.state.pendingAction.playerId === playerId
    ) {
      const pending = this.state.pendingAction;
      const player = this.getPlayer(playerId)!;
      // 随身商店模式下同回合允许反复开合，离店不重置暗影商贩免费刷新标记（改由回合切换时重置）
      this.clearShopSessionMarks(player, pending.reason !== 'anywhere');
      this.state.pendingAction = null;

      if (pending.reason === 'anywhere') {
        this.state.phase = 'TURN_ACTION';
        this.refreshDeadline();
        return { ok: true };
      }

      if (pending.reason === 'restart') {
        this.advanceTurn();
        return { ok: true };
      }

      if (pending.remainingSteps > 0) {
        this.state.phase = 'TURN_ACTION';
        this.movePlayerSteps(player, pending.remainingSteps, true);
        return { ok: true };
      }

      this.advanceTurn();
      return { ok: true };
    }

    return { ok: false, error: '当前不在可关闭商店的阶段' };
  }

  /** 随时随地网购模式下，当前玩家主动打开随身商店 */
  private handleOpenAnywhereShop(playerId: string): EngineResult {
    if (this.state.config.shopTiming !== 'anywhere') {
      return { ok: false, error: '当前房间未开启随时随地网购模式' };
    }
    if (this.state.phase !== 'TURN_ACTION') {
      return { ok: false, error: '只能在掷骰行动前打开随身商店' };
    }
    const current = this.getCurrentPlayer();
    if (current.id !== playerId) {
      return { ok: false, error: '还没轮到你的回合' };
    }

    const markupRate = this.state.config.anywhereShopMarkup;
    this.state.phase = 'PASSING_SHOP';
    this.state.pendingAction = {
      type: 'PASSING_SHOP',
      playerId,
      shopNodeIndex: current.position,
      remainingSteps: 0,
      reason: 'anywhere',
      markupRate,
      offers: this.generateShopOffers(current, markupRate, false),
      refreshesLeft: SHOP_MAX_REFRESHES,
    };
    this.refreshDeadline();
    return { ok: true };
  }

  /** 掷骰前使用主动战术卡（从 tacticCards 或兼容旧 inventory 查找） */
  private handleUseItem(
    playerId: string,
    action: Extract<GameActionPayload, { type: 'USE_ITEM' }>
  ): EngineResult {
    if (this.state.phase !== 'TURN_ACTION') {
      return { ok: false, error: '只能在自己回合掷骰前使用战术卡' };
    }
    const player = this.getCurrentPlayer();
    if (player.id !== playerId) {
      return { ok: false, error: '还没轮到你的回合' };
    }
    if (player.usedActiveThisTurn) {
      return { ok: false, error: '每回合掷骰前最多主动使用 1 张战术卡' };
    }

    let sourceList = player.tacticCards;
    let itemIdx = sourceList.findIndex((it) => it.instanceId === action.instanceId);
    if (itemIdx === -1) {
      sourceList = player.inventory;
      itemIdx = sourceList.findIndex((it) => it.instanceId === action.instanceId);
    }
    if (itemIdx === -1) return { ok: false, error: '战术卡槽中找不到该卡牌' };
    const owned = sourceList[itemIdx];
    const def = SHOP_ITEM_MAP[owned.itemId];
    if (!def || !def.activeEffect) {
      return { ok: false, error: '该道具不是主动战术卡' };
    }
    if (!this.state.config.enableSabotageItems && def.category === 'sabotage') {
      return { ok: false, error: '本局禁用了互坑战术卡' };
    }

    const consumeUsed = () => {
      sourceList[itemIdx].durability -= 1;
      if (sourceList[itemIdx].durability <= 0) {
        sourceList.splice(itemIdx, 1);
      }
    };

    switch (def.activeEffect) {
      case 'double_dice': {
        player.activeRollBuffs.doubleDice = true;
        consumeUsed();
        player.usedActiveThisTurn = true;
        this.pushLog('good', `${player.avatar} ${player.name} 激活【${def.name}】，本回合将掷双骰！`);
        return { ok: true };
      }
      case 'wind_scroll': {
        player.activeRollBuffs.windBonus =
          (player.activeRollBuffs.windBonus ?? 0) + WIND_SCROLL_BONUS_STEPS;
        consumeUsed();
        player.usedActiveThisTurn = true;
        this.pushLog('good', `${player.avatar} ${player.name} 激活【${def.name}】，本回合点数 +${WIND_SCROLL_BONUS_STEPS}！`);
        return { ok: true };
      }
      case 'glide_skip': {
        player.activeRollBuffs.glideSkip = true;
        consumeUsed();
        player.usedActiveThisTurn = true;
        this.pushLog('good', `${player.avatar} ${player.name} 展开【${def.name}】，落入危机或滑梯时将向前滑翔 1 格！`);
        return { ok: true };
      }
      case 'remote_dice': {
        const val = Math.round(Number(action.diceValue));
        if (!Number.isFinite(val) || val < 1 || val > 6) {
          return { ok: false, error: '命运遥控骰点数必须在 1~6 之间' };
        }
        player.activeRollBuffs.remoteDiceValue = val;
        consumeUsed();
        player.usedActiveThisTurn = true;
        this.pushLog('good', `${player.avatar} ${player.name} 使用【${def.name}】，锁定本回合骰子点数为 ${val}！`);
        return { ok: true };
      }
      case 'place_banana': {
        const idx = Math.round(Number(action.targetNodeIndex));
        const node = this.state.nodes[idx];
        if (!node || node.type === 'start' || node.type === 'finish') {
          return { ok: false, error: '不能在起点或终点埋放香蕉皮' };
        }
        if (node.trap) {
          return { ok: false, error: '该格子已经埋有陷阱了' };
        }
        node.trap = {
          itemId: def.id,
          ownerId: player.id,
          ownerName: player.name,
        };
        consumeUsed();
        player.usedActiveThisTurn = true;
        player.stats.sabotagesUsed += 1;
        this.pushLog(
          'sabotage',
          `${player.avatar} ${player.name} 在第 ${idx} 格偷偷埋下【🍌 ${def.name}】！`
        );
        return { ok: true };
      }
      case 'gust_horn':
      case 'web_bola':
      case 'thief_fox':
      case 'swap_scroll': {
        const target = this.getPlayer(action.targetPlayerId ?? '');
        if (!target || target.id === player.id) {
          return { ok: false, error: '请选择有效的目标玩家' };
        }
        if (target.finishedAtFinish || target.position === this.state.finishIndex) {
          return { ok: false, error: '该探险家已抵达终点，无法指定为目标' };
        }
        const isTargetTeammate = this.areTeammates(player, target);
        if (def.activeEffect !== 'swap_scroll' && isTargetTeammate) {
          return { ok: false, error: '双人组队模式下不可对队友使用互坑战术卡！' };
        }
        if (def.activeEffect === 'swap_scroll') {
          const targetDistToFinish =
            this.state.finishIndex - this.getProgressRank(target.position);
          if (targetDistToFinish <= SWAP_FINISH_SAFE_ZONE) {
            return {
              ok: false,
              error: `${target.name} 已进入终点 ${SWAP_FINISH_SAFE_ZONE} 格冲刺保护区，免疫空间换位！`,
            };
          }
          const swapDist = Math.abs(
            this.getProgressRank(player.position) - this.getProgressRank(target.position)
          );
          if (swapDist > SWAP_SCROLL_MAX_DISTANCE) {
            return {
              ok: false,
              error: `目标距离你 ${swapDist} 格，超出空间错位卷轴 ${SWAP_SCROLL_MAX_DISTANCE} 格最大射程！`,
            };
          }
        }
        if (
          def.activeEffect === 'thief_fox' &&
          target.inventory.length === 0 &&
          target.tacticCards.length === 0
        ) {
          return { ok: false, error: '目标对手身上空无一物，无装备可偷' };
        }

        consumeUsed();
        player.usedActiveThisTurn = true;
        if (!isTargetTeammate) {
          player.stats.sabotagesUsed += 1;
        }

        if (!isTargetTeammate && this.tryBlockSabotageWithDoll(target, player, def.name)) {
          return { ok: true };
        }

        if (def.activeEffect === 'gust_horn') {
          const bountyCash = this.awardLeaderBountyIfHit(player, target, def.name);
          const from = target.position;
          const to = this.stepBackwardFrom(from, GUST_HORN_RETREAT_STEPS);
          target.position = to;
          this.emitFlight('slide_down', target.id, from, to, `📯 狂风吹退 ${GUST_HORN_RETREAT_STEPS} 格`);
          this.emitEventCard(target, {
            kind: 'sabotage',
            heroEmoji: '📯',
            title: '遭狂风号角袭击！',
            subtitle: `${player.name} 吹响号角将你吹退`,
            badgeText: bountyCash > 0 ? '悬赏命中' : '互坑整蛊',
            itemEmoji: def.emoji,
            itemName: def.name,
            chips: [
              { label: `后退 ${GUST_HORN_RETREAT_STEPS} 格 (#${from} → #${to})`, tone: 'bad' },
              ...(bountyCash > 0
                ? [{ label: `${player.name} 领跑悬赏 +${bountyCash}金`, tone: 'gold' as const }]
                : []),
            ],
          });
          this.pushLog(
            'sabotage',
            `${player.avatar} ${player.name} 吹响【狂风号角】，将 ${target.name} 从 #${from} 吹退至 #${to}！`
          );
          return { ok: true };
        }

        if (def.activeEffect === 'web_bola') {
          const bountyCash = this.awardLeaderBountyIfHit(player, target, def.name);
          target.debuffs.slowCap = WEB_BOLA_STEP_CAP;
          this.emitEventCard(target, {
            kind: 'sabotage',
            heroEmoji: '🕸️',
            title: '蛛网束缚命中！',
            subtitle: `${player.name} 对你投出束缚魔网`,
            badgeText: bountyCash > 0 ? '悬赏命中' : '互坑整蛊',
            itemEmoji: def.emoji,
            itemName: def.name,
            chips: [
              { label: `下回合至多走 ${WEB_BOLA_STEP_CAP} 步`, tone: 'bad' },
              ...(bountyCash > 0
                ? [{ label: `${player.name} 领跑悬赏 +${bountyCash}金`, tone: 'gold' as const }]
                : []),
            ],
          });
          this.pushLog(
            'sabotage',
            `${player.avatar} ${player.name} 投出【蛛网束缚球】，${target.name} 下回合最多只能走 ${WEB_BOLA_STEP_CAP} 步！`
          );
          this.emitBroadcast('warning', '蛛网束缚！', `${target.name} 被缠住了脚步`);
          return { ok: true };
        }

        if (def.activeEffect === 'thief_fox') {
          const bountyCash = this.awardLeaderBountyIfHit(player, target, def.name);
          const allTargetItems: Array<{ from: OwnedItem[]; index: number }> = [
            ...target.inventory.map((_, i) => ({ from: target.inventory, index: i })),
            ...target.tacticCards.map((_, i) => ({ from: target.tacticCards, index: i })),
          ];
          const pick = allTargetItems[Math.floor(this.rng() * allTargetItems.length)];
          const [stolen] = pick.from.splice(pick.index, 1);
          delete stolen.boughtThisShopPrice;
          delete stolen.offerId;
          const stolenDef = SHOP_ITEM_MAP[stolen.itemId];
          const isTacticStolen = stolenDef?.slotKind === 'tactic';
          const overflowReason = this.getSlotOverflowReason(player, stolen.itemId);
          const cashGain = Math.round((stolenDef?.price ?? 160) * 0.6);

          if (!overflowReason) {
            (isTacticStolen ? player.tacticCards : player.inventory).push(stolen);
            this.pushLog(
              'sabotage',
              `${player.avatar} ${player.name} 派出【盗宝飞狐】，从 ${target.name} 偷走了【${stolenDef?.name ?? '道具'}】！`
            );
          } else {
            this.pushLog(
              'sabotage',
              `${player.avatar} ${player.name} 派出【盗宝飞狐】顺走了 ${target.name} 的【${stolenDef?.name ?? '道具'}】，因栏位已满需选择丢弃旧道具或折现 ${cashGain} 金！`
            );
            this.enterItemReplaceDecision(
              [
                {
                  playerId: player.id,
                  incomingItem: stolen,
                  slotKind: isTacticStolen ? 'tactic' : 'bag',
                  reason: overflowReason,
                  sourceTitle: '盗宝飞狐掠夺得手',
                  sourceEmoji: '🦊',
                  sourceDetail: `从 ${target.name} 处顺走【${stolenDef?.emoji ?? '🎒'} ${stolenDef?.name ?? '道具'}】`,
                  fallbackCash: cashGain,
                },
              ],
              { kind: 'return_turn_action' }
            );
          }
          this.emitEventCard(player, {
            kind: 'sabotage',
            heroEmoji: '🦊',
            title: '盗宝飞狐得手！',
            subtitle: `成功从 ${target.name} 顺走装备`,
            badgeText: bountyCash > 0 ? '悬赏窃宝' : '窃宝成功',
            itemEmoji: stolenDef?.emoji,
            itemName: stolenDef?.name,
            chips: [
              {
                label: overflowReason
                  ? `夺取【${stolenDef?.name ?? '道具'}】· 待选替换`
                  : `夺取【${stolenDef?.name ?? '道具'}】`,
                tone: 'good',
              },
              ...(bountyCash > 0
                ? [{ label: `领跑悬赏 +${bountyCash}金`, tone: 'gold' as const }]
                : []),
            ],
          });
          return { ok: true };
        }

        if (def.activeEffect === 'swap_scroll') {
          const isTacticalAllySwap = this.areTeammates(player, target);
          const bountyCash = isTacticalAllySwap
            ? 0
            : this.awardLeaderBountyIfHit(player, target, def.name);
          const myOld = player.position;
          const targetOld = target.position;
          player.position = targetOld;
          target.position = myOld;
          this.emitFlight(
            'swap',
            player.id,
            myOld,
            targetOld,
            `${isTacticalAllySwap ? '🤝 队友战术换位' : '🌀 空间换位'} #${myOld}⇄#${targetOld}`,
            { id: target.id, fromIndex: targetOld, toIndex: myOld }
          );
          this.emitEventCard(player, {
            kind: isTacticalAllySwap ? 'ally_assist' : 'sabotage',
            heroEmoji: '🌀',
            title: isTacticalAllySwap ? '队友战术空间换位！' : '空间错位大挪移！',
            subtitle: `${player.name} 与${isTacticalAllySwap ? '队友 ' : ' '}${target.name} 互换位置`,
            badgeText: isTacticalAllySwap ? '双人协同' : bountyCash > 0 ? '悬赏换位' : '空间换位',
            itemEmoji: def.emoji,
            itemName: def.name,
            chips: [
              { label: `${player.name} #${myOld} → #${targetOld}`, tone: 'good' },
              {
                label: `${target.name} #${targetOld} → #${myOld}`,
                tone: isTacticalAllySwap ? 'neutral' : 'bad',
              },
              ...(bountyCash > 0
                ? [{ label: `领跑悬赏 +${bountyCash}金`, tone: 'gold' as const }]
                : []),
              { label: '本回合行动结束', tone: 'neutral' },
            ],
          });
          this.pushLog(
            isTacticalAllySwap ? 'good' : 'sabotage',
            `${player.avatar} ${player.name} 撕开【空间错位卷轴】，与${isTacticalAllySwap ? '队友 ' : ''}${target.name} 互换位置（#${myOld} ⇄ #${targetOld}）并结束本回合！`
          );
          this.emitBroadcast('warning', '空间大挪移！', `${player.name} 与 ${target.name} 互换了位置！`);
          this.advanceTurn();
          return { ok: true };
        }

        return { ok: true };
      }
      default:
        return { ok: false, error: '暂不支持的主动战术卡类型' };
    }
  }

  /** 检测目标背包是否有替身秘偶自动挡住整蛊或同格撞击 */
  private tryBlockSabotageWithDoll(
    target: PlayerState,
    attacker: PlayerState,
    attackLabel: string
  ): boolean {
    const idx = target.inventory.findIndex(
      (it) => SHOP_ITEM_MAP[it.itemId]?.passiveKind === 'block_sabotage'
    );
    if (idx === -1) return false;

    this.consumeItemAt(target, idx);
    this.emitEventCard(target, {
      kind: 'anchor_save',
      heroEmoji: '🎎',
      title: '替身秘偶挡下暗算！',
      subtitle: `${attacker.name} 的「${attackLabel}」被替身化解`,
      badgeText: '被动挡灾',
      itemEmoji: '🎎',
      itemName: '替身稻草秘偶',
      chips: [{ label: `免疫 ${attackLabel}`, tone: 'good' }],
    });
    this.pushLog(
      'good',
      `${target.avatar} ${target.name} 的【🎎 替身稻草秘偶】碎裂，成功挡住了 ${attacker.name} 的「${attackLabel}」！`
    );
    this.emitBroadcast('info', '替身秘偶生效！', `${target.name} 完美挡住了 ${attackLabel}`);
    return true;
  }

  /** 消耗背包内指定下标道具的耐久（归零则移除） */
  private consumeItemAt(player: PlayerState, index: number, cost = 1): void {
    const item = player.inventory[index];
    if (!item) return;
    item.durability -= cost;
    if (item.durability <= 0) {
      player.inventory.splice(index, 1);
    }
  }

  /** 掷骰入口（支持稳步骰 1-3 vs 狂飙骰 1-6） */
  private handleRollDice(playerId: string, mode: 'steady' | 'sprint' = 'sprint'): EngineResult {
    if (this.state.phase !== 'TURN_ACTION') {
      return { ok: false, error: '当前阶段不能掷骰子' };
    }
    const player = this.getCurrentPlayer();
    if (player.id !== playerId) {
      return { ok: false, error: '还没轮到你的回合' };
    }
    if (player.finishedAtFinish) {
      return { ok: false, error: '你已抵达终点，请使用先驱守望援护队友' };
    }
    this.executeRollDice(player, mode);
    return { ok: true };
  }

  /** 执行掷骰与步进启动（常规回合或贪心连掷共用） */
  private executeRollDice(player: PlayerState, mode: 'steady' | 'sprint'): void {
    const rollD6 = () => 1 + Math.floor(this.rng() * 6);
    const rollD3 = () => 1 + Math.floor(this.rng() * 3);
    const buffs = player.activeRollBuffs;
    let values: number[] = [];
    let isRemote = false;

    if (typeof buffs.remoteDiceValue === 'number') {
      values = [buffs.remoteDiceValue];
      isRemote = true;
    } else if (buffs.doubleDice) {
      values = [rollD6(), rollD6()];
    } else if (mode === 'steady') {
      values = [rollD3()];
    } else {
      values = [rollD6()];
    }

    const windBonus = buffs.windBonus ?? 0;
    const revengeBonus = (player.revengeTurns ?? 0) > 0 ? REVENGE_BONUS_STEPS : 0;
    if (revengeBonus > 0) {
      player.revengeTurns = Math.max(0, (player.revengeTurns ?? 0) - 1);
    }
    const bonus = windBonus + revengeBonus;
    let totalSteps = values.reduce((a, b) => a + b, 0) + bonus;

    let capNote = '';
    if (typeof player.debuffs.slowCap === 'number') {
      if (totalSteps > player.debuffs.slowCap) {
        totalSteps = player.debuffs.slowCap;
      }
      capNote = `（受蛛网束缚至多 ${player.debuffs.slowCap} 步）`;
      delete player.debuffs.slowCap;
    }

    const diceLabel = isRemote
      ? '命运遥控骰'
      : buffs.doubleDice
      ? '疾风双骰'
      : revengeBonus > 0
      ? `⚡ 复仇疾行 (+${revengeBonus}步)`
      : player.pushLuckActive
      ? '🔥 贪心连掷狂飙骰'
      : mode === 'steady'
      ? '🎯 稳步精准骰 (1-3)'
      : '🎲 狂飙探险骰 (1-6)';

    const diceSeq = this.emitDice(player.id, values, bonus, totalSteps, isRemote, diceLabel);

    const diceText = values.join('+');
    const bonusParts: string[] = [];
    if (windBonus > 0) bonusParts.push(`+顺风${windBonus}`);
    if (revengeBonus > 0) bonusParts.push(`+复仇${revengeBonus}`);
    const bonusText = bonusParts.join('');
    this.pushLog(
      'neutral',
      `${player.avatar} ${player.name} 掷出 ${mode === 'steady' && !isRemote && !buffs.doubleDice ? '【稳步骰】' : ''}[${diceText}]${bonusText} → 前进 ${totalSteps} 步${capNote}`
    );

    delete player.activeRollBuffs.doubleDice;
    delete player.activeRollBuffs.windBonus;
    delete player.activeRollBuffs.remoteDiceValue;

    this.movePlayerSteps(player, totalSteps, false, diceSeq);
  }

  /** 按地图拓扑推进棋子，处理岔路分支、途经商店、香蕉皮与终点判定 */
  private movePlayerSteps(
    player: PlayerState,
    steps: number,
    resumingFromShop: boolean,
    diceSeq?: number,
    forcedFirstNodeIndex?: number
  ): void {
    const finishIndex = this.state.finishIndex;
    let currentPos = player.position;
    let remaining = steps;
    let direction = 1;
    const walkPath: number[] = [currentPos];
    let pendingForcedNext = forcedFirstNodeIndex;

    while (remaining > 0) {
      if (direction === 1 && currentPos === finishIndex) {
        if (this.state.config.finishRule === 'overshoot_win') {
          break;
        }
        direction = -1;
      }

      let nextPos: number;
      if (typeof pendingForcedNext === 'number') {
        nextPos = pendingForcedNext;
        pendingForcedNext = undefined;
      } else if (direction === 1) {
        nextPos = this.stepForwardFrom(currentPos);
      } else {
        nextPos = this.stepBackwardFrom(currentPos, 1);
      }

      if (nextPos < 0) {
        currentPos = 0;
        walkPath.push(currentPos);
        direction = 1;
        remaining--;
        continue;
      }

      currentPos = nextPos;
      walkPath.push(currentPos);
      remaining--;
      player.stats.totalStepsMoved += 1;

      const node = this.state.nodes[currentPos];

      if (node.type === 'checkpoint' && currentPos > player.checkpointIndex && !node.isRiskBranch) {
        player.checkpointIndex = currentPos;
      }

      // 到达终点判定
      if (currentPos === finishIndex) {
        if (this.state.config.finishRule === 'overshoot_win' || remaining === 0) {
          player.position = finishIndex;
          delete player.activeRollBuffs.glideSkip;
          this.emitWalk(player.id, walkPath, diceSeq);
          this.handlePlayerReachFinish(player, '率先成功抵达星陨荣耀终点！');
          return;
        }
        direction = -1;
        this.pushLog('bad', `${player.avatar} ${player.name} 冲过终点线，剩余 ${remaining} 步向后反弹！`);
      }

      // 途经玩家埋放的香蕉皮陷阱（自身与队友免疫友伤，不触发不销毁）
      if (node.trap && node.trap.itemId === 'item_banana_trap') {
        const trapOwnerPlayer = this.getPlayer(node.trap.ownerId);
        const isFriendlyTrap =
          node.trap.ownerId === player.id || this.areTeammates(player, trapOwnerPlayer);
        if (!isFriendlyTrap) {
          const trapOwner = node.trap.ownerName;
          node.trap = null;
          const retreatTo = this.stepBackwardFrom(currentPos, BANANA_RETREAT_STEPS);
          player.position = retreatTo;
          delete player.activeRollBuffs.glideSkip;
          this.emitWalk(player.id, walkPath, diceSeq);
          this.emitFlight(
            'slide_down',
            player.id,
            currentPos,
            retreatTo,
            `🍌 踩中香蕉皮退 ${BANANA_RETREAT_STEPS} 格`
          );
          this.emitEventCard(player, {
            kind: 'banana_slip',
            heroEmoji: '🍌',
            title: '踩中秘境香蕉皮！',
            subtitle: `${trapOwner} 偷偷埋下的恶作剧陷阱`,
            badgeText: '陷阱触发',
            chips: [{ label: `滑退 ${BANANA_RETREAT_STEPS} 格 (#${currentPos} → #${retreatTo})`, tone: 'bad' }],
          });
          this.pushLog(
            'sabotage',
            `${player.avatar} ${player.name} 在第 ${currentPos} 格踩到 ${trapOwner} 埋的香蕉皮，滑退至第 ${retreatTo} 格！`
          );
          this.emitBroadcast('warning', '哎呀滑倒啦！', `${player.name} 踩中香蕉皮滑退 ${BANANA_RETREAT_STEPS} 格`);
          this.advanceTurn();
          return;
        }
      }

      // 途经秘境险道岔路口（且仍有剩余步数需要走出）
      if (
        direction === 1 &&
        node.branchEntryId &&
        remaining > 0 &&
        this.state.config.enableRiskBranches &&
        forcedFirstNodeIndex === undefined
      ) {
        const branch = this.state.branches.find((b) => b.id === node.branchEntryId);
        if (branch && branch.nodeIndices.length > 0) {
          player.position = currentPos;
          this.emitWalk(player.id, walkPath, diceSeq);
          this.state.phase = 'BRANCH_DECISION';
          this.state.pendingAction = {
            type: 'BRANCH_DECISION',
            playerId: player.id,
            branchId: branch.id,
            entryIndex: currentPos,
            remainingSteps: remaining,
          };
          this.refreshDeadline();
          this.pushLog(
            'neutral',
            `${player.avatar} ${player.name} 来到【${branch.name}】岔路口（余 ${remaining} 步），正在抉择近道还是大道…`
          );
          return;
        }
      }

      // 路过商店格暂停购物
      if (
        node.type === 'shop' &&
        remaining > 0 &&
        this.state.config.shopTiming === 'pass_or_land' &&
        !(resumingFromShop && currentPos === player.position)
      ) {
        player.position = currentPos;
        this.emitWalk(player.id, walkPath, diceSeq);
        this.state.phase = 'PASSING_SHOP';
        this.state.pendingAction = {
          type: 'PASSING_SHOP',
          playerId: player.id,
          shopNodeIndex: currentPos,
          remainingSteps: remaining,
          reason: 'pass',
          markupRate: 1,
          offers: this.generateShopOffers(player, 1, false),
          refreshesLeft: SHOP_MAX_REFRESHES,
        };
        this.refreshDeadline();
        this.pushLog(
          'neutral',
          `${player.avatar} ${player.name} 路过【${node.name}】（还剩 ${remaining} 步），进店采购补给中…`
        );
        return;
      }
    }

    player.position = currentPos;
    this.emitWalk(player.id, walkPath, diceSeq);

    // 羽翼滑翔伞：如果刚好落在意外格或滑梯格上，自动滑翔向前 1 格
    const landedNode = this.state.nodes[currentPos];
    if (
      player.activeRollBuffs.glideSkip &&
      (landedNode.type === 'hazard' || landedNode.type === 'slide_down') &&
      currentPos !== finishIndex
    ) {
      delete player.activeRollBuffs.glideSkip;
      const glideTo = this.stepForwardFrom(currentPos);
      player.position = glideTo;
      this.emitFlight('glide', player.id, currentPos, glideTo, '🪂 滑翔跳过危险格');
      this.pushLog(
        'good',
        `${player.avatar} ${player.name} 触发【羽翼滑翔伞】，凌空越过第 ${currentPos} 格安全落在第 ${glideTo} 格！`
      );
      if (glideTo === finishIndex) {
        this.handlePlayerReachFinish(player, '借助羽翼滑翔伞飞越天堑夺冠！');
        return;
      }
      this.resolveLandingNode(player, glideTo, 0);
      return;
    }

    delete player.activeRollBuffs.glideSkip;
    this.resolveLandingNode(player, currentPos, 0);
  }

  /** 处理秘境险道岔路选择 */
  private handleResolveBranch(playerId: string, takeRiskBranch: boolean): EngineResult {
    if (
      this.state.phase !== 'BRANCH_DECISION' ||
      this.state.pendingAction?.type !== 'BRANCH_DECISION'
    ) {
      return { ok: false, error: '当前不在岔路口选择阶段' };
    }
    const pending = this.state.pendingAction;
    if (pending.playerId !== playerId) {
      return { ok: false, error: '不是你的岔路抉择' };
    }

    const player = this.getPlayer(playerId)!;
    const branch = this.state.branches.find((b) => b.id === pending.branchId);
    this.state.pendingAction = null;
    this.state.phase = 'TURN_ACTION';

    if (takeRiskBranch && branch && branch.nodeIndices.length > 0) {
      this.pushLog(
        'system',
        `${player.avatar} ${player.name} 毅然拐入【${branch.name}】（高危省 ${branch.savedSteps} 步）！`
      );
      this.movePlayerSteps(player, pending.remainingSteps, false, undefined, branch.nodeIndices[0]);
    } else {
      this.pushLog(
        'neutral',
        `${player.avatar} ${player.name} 选择稳扎稳打走安全大道。`
      );
      this.movePlayerSteps(player, pending.remainingSteps, false, undefined, pending.entryIndex + 1);
    }
    return { ok: true };
  }

  /** 解析玩家最终停靠格子触发的事件（先判定同格碰撞搞事，再结算格子事件） */
  private resolveLandingNode(player: PlayerState, nodeIndex: number, chainDepth: number): void {
    const node = this.state.nodes[nodeIndex];
    const finishIndex = this.state.finishIndex;

    if (nodeIndex === finishIndex) {
      this.handlePlayerReachFinish(player, '率先登顶星陨荣耀终点！');
      return;
    }

    // 同格交互：非起点/终点/营地/商店格时，先检测敌方碰撞，否则在双人组队模式下触发同格双人集结
    if (
      chainDepth === 0 &&
      node.type !== 'start' &&
      node.type !== 'finish' &&
      node.type !== 'checkpoint' &&
      node.type !== 'shop'
    ) {
      const opponents = this.state.players.filter(
        (p) =>
          p.id !== player.id &&
          !p.finishedAtFinish &&
          p.position === nodeIndex &&
          !this.areTeammates(player, p)
      );
      if (opponents.length > 0) {
        opponents.sort(
          (a, b) =>
            this.getProgressRank(b.position) - this.getProgressRank(a.position) || b.cash - a.cash
        );
        const target = opponents[0];
        this.state.phase = 'COLLISION_DECISION';
        this.state.pendingAction = {
          type: 'COLLISION_DECISION',
          playerId: player.id,
          nodeIndex,
          targetPlayerId: target.id,
          chainDepth: 1,
        };
        this.refreshDeadline();
        this.pushLog(
          'sabotage',
          `${player.avatar} ${player.name} 与 ${target.name} 在第 ${nodeIndex} 格狭路相逢！`
        );
        return;
      }

      if (this.isTeamMode()) {
        const teammateOnSameTile = this.state.players.find(
          (p) => this.areTeammates(player, p) && !p.finishedAtFinish && p.position === nodeIndex
        );
        if (teammateOnSameTile) {
          this.state.phase = 'ALLY_MEET_DECISION';
          this.state.pendingAction = {
            type: 'ALLY_MEET_DECISION',
            playerId: player.id,
            teammateId: teammateOnSameTile.id,
            nodeIndex,
            chainDepth: 1,
          };
          this.refreshDeadline();
          this.pushLog(
            'good',
            `🤝 ${player.avatar} ${player.name} 与队友 ${teammateOnSameTile.name} 在第 ${nodeIndex} 格会师集结！`
          );
          return;
        }
      }
    }

    switch (node.type) {
      case 'start': {
        this.pushLog('neutral', `${player.avatar} ${player.name} 回到探险起点营地。`);
        this.advanceTurn();
        return;
      }
      case 'checkpoint': {
        if (nodeIndex > player.checkpointIndex && !node.isRiskBranch) {
          player.checkpointIndex = nodeIndex;
        }
        player.cash += 80;
        let tacticGiftNote = '';
        let checkpointPendingReplace: PendingItemReplacement | null = null;
        const tacticPool = SHOP_ITEMS.filter(
          (it) =>
            it.slotKind === 'tactic' &&
            it.price <= 230 &&
            (this.state.config.enableSabotageItems || it.category !== 'sabotage')
        );
        if (tacticPool.length > 0) {
          const gift = tacticPool[Math.floor(this.rng() * tacticPool.length)];
          const newCard: OwnedItem = {
            instanceId: randomUUID(),
            itemId: gift.id,
            durability: gift.maxDurability,
            maxDurability: gift.maxDurability,
            acquiredRound: this.state.round,
          };
          if (player.tacticCards.length < TACTIC_SLOT_LIMIT) {
            player.tacticCards.push(newCard);
            tacticGiftNote = ` 并获赠战术卡【${gift.emoji} ${gift.name}】！`;
          } else {
            checkpointPendingReplace = {
              playerId: player.id,
              incomingItem: newCard,
              slotKind: 'tactic',
              reason: 'tactic_full',
              sourceTitle: '安全营地战术补给',
              sourceEmoji: '⛺',
              sourceDetail: `营地补给箱开出【${gift.emoji} ${gift.name}】，战术卡槽已满`,
              fallbackCash: 0,
            };
            tacticGiftNote = ` 并发现战术补给【${gift.emoji} ${gift.name}】（槽满待选替换）！`;
          }
        }
        this.pushLog(
          'good',
          `${player.avatar} ${player.name} 抵达安全营地【${node.name}】，绑定复活点 +80 金${tacticGiftNote}`
        );
        if (checkpointPendingReplace) {
          this.enterItemReplaceDecision([checkpointPendingReplace], {
            kind: 'checkpoint_push_luck',
            nodeIndex,
          });
          return;
        }
        if (this.tryEnterPushLuck(player, nodeIndex)) return;
        this.advanceTurn();
        return;
      }
      case 'shop': {
        if (this.state.config.shopTiming === 'pass_or_land' || this.state.config.shopTiming === 'land_only') {
          this.state.phase = 'PASSING_SHOP';
          this.state.pendingAction = {
            type: 'PASSING_SHOP',
            playerId: player.id,
            shopNodeIndex: nodeIndex,
            remainingSteps: 0,
            reason: 'land',
            markupRate: 1,
            offers: this.generateShopOffers(player, 1, false),
            refreshesLeft: SHOP_MAX_REFRESHES,
          };
          this.refreshDeadline();
          this.pushLog('neutral', `${player.avatar} ${player.name} 停靠在【${node.name}】，进店选购道具。`);
          return;
        }
        player.cash += 100;
        this.pushLog('good', `${player.avatar} ${player.name} 路过商栈获赠贵宾券 +100 金币！`);
        this.advanceTurn();
        return;
      }
      case 'treasure': {
        const reward = node.treasureCash ?? 200;
        player.cash += reward;
        this.emitEventCard(player, {
          kind: 'treasure',
          heroEmoji: '💰',
          title: node.isRiskBranch ? '洗劫险道秘宝库！' : '开启远古探险宝箱！',
          subtitle: `第 ${nodeIndex} 格发现尘封的秘境财宝`,
          badgeText: '秘境宝藏',
          chips: [{ label: `+${reward} 金币`, tone: 'gold' }],
        });
        this.pushLog(
          'good',
          `${player.avatar} ${player.name} 开启${node.isRiskBranch ? '险道' : '远古'}宝箱，获得 ${reward} 金币！`
        );
        this.emitBroadcast('success', '开启探险宝箱！', `${player.name} 收获 ${reward} 金币`);
        if (this.tryEnterPushLuck(player, nodeIndex)) return;
        this.advanceTurn();
        return;
      }
      case 'fate': {
        this.state.phase = 'FATE_DECISION';
        this.state.pendingAction = {
          type: 'FATE_DECISION',
          playerId: player.id,
          nodeIndex,
          chainDepth,
        };
        this.refreshDeadline();
        this.pushLog(
          'neutral',
          `✨ ${player.avatar} ${player.name} 踩中星象奇遇格（#${nodeIndex}），命运转盘已开启！`
        );
        return;
      }
      case 'shortcut_up': {
        const targetIndex = node.slideTargetIndex ?? Math.min(finishIndex - 1, nodeIndex + 6);
        player.position = targetIndex;
        player.stats.shortcutsTaken += 1;
        this.addTeamBond(player.teamId, TEAM_BOND_GAIN_SHORTCUT, '风洞捷径协同');
        this.emitFlight(
          'shortcut_up',
          player.id,
          nodeIndex,
          targetIndex,
          `🚀 风洞飞跃 ${nodeIndex}→${targetIndex}`
        );
        this.emitEventCard(player, {
          kind: 'shortcut_up',
          heroEmoji: '🚀',
          title: '风洞索道全速飞跃！',
          subtitle: `借助秘境上升气流越过前方险阻`,
          badgeText: '幸运捷径',
          chips: [{ label: `前飞 ${targetIndex - nodeIndex} 格 (#${nodeIndex} → #${targetIndex})`, tone: 'good' }],
        });
        this.pushLog(
          'good',
          `${player.avatar} ${player.name} 乘上风洞索道，从 ${nodeIndex} 格一路飞跃至 ${targetIndex} 格！`
        );
        this.emitBroadcast('success', '风洞索道起飞！', `${player.name} 捷径飞跃至第 ${targetIndex} 格`);

        if (this.state.config.chainTrigger && chainDepth < MAX_CHAIN_DEPTH) {
          this.resolveLandingNode(player, targetIndex, chainDepth + 1);
          return;
        }
        this.advanceTurn();
        return;
      }
      case 'slide_down': {
        const targetIndex = node.slideTargetIndex ?? Math.max(0, nodeIndex - 8);
        const teamBond = player.teamId ? this.state.teamBonds?.[player.teamId] : undefined;
        if (this.isTeamMode() && teamBond && teamBond.shieldCount > 0) {
          teamBond.shieldCount -= 1;
          this.emitEventCard(player, {
            kind: 'hook_save',
            heroEmoji: '🛡️',
            title: '秘境双人结界生效！',
            subtitle: `消耗 1 层团队结界护盾，稳稳托住滑崖坠落`,
            badgeText: '结界护佑',
            chips: [
              { label: `保住身位 #${nodeIndex}`, tone: 'good' },
              { label: `剩余结界 ${teamBond.shieldCount} 层`, tone: 'neutral' },
            ],
          });
          this.pushLog(
            'good',
            `🛡️ ${player.avatar} ${player.name} 触发【秘境双人结界】护盾，完美免疫第 ${nodeIndex} 格滑梯坠落！`
          );
          this.advanceTurn();
          return;
        }

        const hasHook = player.inventory.some(
          (it) => SHOP_ITEM_MAP[it.itemId]?.passiveKind === 'prevent_slide'
        );
        if (hasHook) {
          this.state.phase = 'SLIDE_DECISION';
          this.state.pendingAction = {
            type: 'SLIDE_DECISION',
            playerId: player.id,
            nodeIndex,
            targetIndex,
            slideLabel: `坠落滑道 ${nodeIndex} → ${targetIndex}`,
            chainDepth,
          };
          this.refreshDeadline();
          this.pushLog(
            'bad',
            `${player.avatar} ${player.name} 滑入危崖滑道（${nodeIndex}→${targetIndex}），可甩出【飞岩钩爪】保命！`
          );
          return;
        }
        this.executeSlideDown(player, nodeIndex, targetIndex, chainDepth);
        return;
      }
      case 'hazard': {
        node.revealed = true;
        const hazardId = node.hazardId ?? 'hz_fire_ember';
        const hz = HAZARD_EVENT_MAP[hazardId];
        const teamBond = player.teamId ? this.state.teamBonds?.[player.teamId] : undefined;
        if (this.isTeamMode() && teamBond && teamBond.shieldCount > 0 && hz && hz.dangerLevel <= 2) {
          teamBond.shieldCount -= 1;
          player.stats.hazardsCountered += 1;
          const bonus = hz.successBonusCash + (player.pushLuckActive ? PUSH_LUCK_BONUS_CASH : 0);
          player.cash += bonus;
          this.emitEventCard(player, {
            kind: 'hazard_success',
            heroEmoji: '🛡️',
            title: `秘境双人结界抵御【${hz.title}】！`,
            subtitle: `消耗 1 层团队结界护盾挡下 ${hz.dangerLevel}★ 危机`,
            badgeText: '结界挡灾',
            chips: [
              { label: `+${bonus} 金币`, tone: 'gold' },
              { label: `剩余结界 ${teamBond.shieldCount} 层`, tone: 'neutral' },
            ],
          });
          this.pushLog(
            'good',
            `🛡️ ${player.avatar} ${player.name} 消耗 1 层【秘境双人结界】直接化解【${hz.title}】并获 ${bonus} 金！`
          );
          this.advanceTurn();
          return;
        }

        this.state.phase = 'HAZARD_DECISION';
        this.state.pendingAction = {
          type: 'HAZARD_DECISION',
          playerId: player.id,
          nodeIndex,
          hazardId,
          chainDepth,
        };
        this.refreshDeadline();
        this.pushLog(
          'bad',
          `${player.avatar} ${player.name} 遭遇意外【${hz?.emoji ?? '⚠️'} ${hz?.title ?? '秘境危机'}】！等待博弈抉择…`
        );
        return;
      }
      default: {
        this.advanceTurn();
      }
    }
  }

  /** 处理同格碰撞抉择（猛撞踹飞退 3 格 vs 顺手劫财 +140 金） */
  private handleResolveCollision(playerId: string, choice: 'kick' | 'steal'): EngineResult {
    if (
      this.state.phase !== 'COLLISION_DECISION' ||
      this.state.pendingAction?.type !== 'COLLISION_DECISION'
    ) {
      return { ok: false, error: '当前不在同格碰撞抉择阶段' };
    }
    const pending = this.state.pendingAction;
    if (pending.playerId !== playerId) {
      return { ok: false, error: '不是你的同格碰撞抉择' };
    }

    const player = this.getPlayer(playerId)!;
    const target = this.getPlayer(pending.targetPlayerId);
    this.state.pendingAction = null;

    if (target && target.id !== player.id) {
      if (!this.tryBlockSabotageWithDoll(target, player, choice === 'kick' ? '同格撞飞' : '同格劫财')) {
        const bountyCash = this.awardLeaderBountyIfHit(
          player,
          target,
          choice === 'kick' ? '同格撞飞' : '同格劫财'
        );
        const isRoadBully = player.blessingId === 'road_bully';
        if (choice === 'kick') {
          const from = target.position;
          const to = this.stepBackwardFrom(from, COLLISION_KICK_STEPS);
          target.position = to;
          let extraStolen = 0;
          if (isRoadBully) {
            extraStolen = Math.min(target.cash, ROAD_BULLY_EXTRA_CASH);
            target.cash -= extraStolen;
            player.cash += extraStolen;
          }
          this.emitFlight(
            'slide_down',
            target.id,
            from,
            to,
            `💥 被 ${player.name} 撞退 ${COLLISION_KICK_STEPS} 格`
          );
          this.emitEventCard(target, {
            kind: 'collision_kick',
            heroEmoji: '💥',
            title: '狭路相逢被撞飞！',
            subtitle: `${player.name} 一脚将你踹出战局${extraStolen > 0 ? `并顺手抢走 ${extraStolen} 金` : ''}`,
            badgeText: bountyCash > 0 ? '悬赏撞击' : isRoadBully ? '路霸双效' : '同格撞击',
            chips: [
              { label: `后退 ${COLLISION_KICK_STEPS} 格 (#${from} → #${to})`, tone: 'bad' },
              ...(extraStolen > 0
                ? [{ label: `路霸顺手劫财 -${extraStolen}金`, tone: 'bad' as const }]
                : []),
              ...(bountyCash > 0
                ? [{ label: `${player.name} 悬赏 +${bountyCash}金`, tone: 'gold' as const }]
                : []),
            ],
          });
          this.pushLog(
            'sabotage',
            `${player.avatar} ${player.name} 在第 ${pending.nodeIndex} 格一脚将 ${target.name} 撞退至 #${to}${
              extraStolen > 0 ? `（暴躁路霸额外抢走 ${extraStolen} 金）` : ''
            }！`
          );
          this.emitBroadcast('warning', '同格猛撞！', `${player.name} 把 ${target.name} 踹退了 ${COLLISION_KICK_STEPS} 格！`);
        } else {
          const stolen = Math.min(target.cash, COLLISION_STEAL_CASH);
          target.cash -= stolen;
          player.cash += stolen;
          let bullyKickTo: number | null = null;
          if (isRoadBully) {
            const from = target.position;
            const to = this.stepBackwardFrom(from, ROAD_BULLY_EXTRA_KICK);
            if (to !== from) {
              target.position = to;
              bullyKickTo = to;
              this.emitFlight(
                'slide_down',
                target.id,
                from,
                to,
                `💥 路霸顺脚踹退 ${ROAD_BULLY_EXTRA_KICK} 格`
              );
            }
          }
          this.emitEventCard(player, {
            kind: 'collision_steal',
            heroEmoji: '💰',
            title: '狭路顺手劫财！',
            subtitle: `从同格对手 ${target.name} 口袋顺走路费${bullyKickTo !== null ? `并顺脚踹退至 #${bullyKickTo}` : ''}`,
            badgeText: bountyCash > 0 ? '悬赏劫财' : isRoadBully ? '路霸双效' : '同格劫财',
            chips: [
              { label: `+${stolen} 金币`, tone: 'gold' },
              ...(bullyKickTo !== null
                ? [{ label: `路霸踹退 ${ROAD_BULLY_EXTRA_KICK} 格 (#${bullyKickTo})`, tone: 'good' as const }]
                : []),
              ...(bountyCash > 0
                ? [{ label: `领跑悬赏 +${bountyCash}金`, tone: 'gold' as const }]
                : []),
            ],
          });
          this.pushLog(
            'sabotage',
            `${player.avatar} ${player.name} 在第 ${pending.nodeIndex} 格趁乱从 ${target.name} 顺走 ${stolen} 金${
              bullyKickTo !== null ? `（暴躁路霸顺脚踹退至 #${bullyKickTo}）` : ''
            }！`
          );
          this.emitBroadcast('info', '同格劫财！', `${player.name} 从 ${target.name} 处抢走 ${stolen} 金！`);
        }
      }
    }

    // 碰撞处理完后继续结算本节点原有事件（chainDepth=1 防止再次触发碰撞）
    this.resolveLandingNode(player, pending.nodeIndex, pending.chainDepth);
    return { ok: true };
  }

  /** 双人组队：处理同格双人集结抉择（合力鼓舞 vs 赠予装备） */
  private handleResolveAllyMeet(
    playerId: string,
    choice: 'inspire' | 'give_item',
    instanceId?: string
  ): EngineResult {
    if (
      this.state.phase !== 'ALLY_MEET_DECISION' ||
      this.state.pendingAction?.type !== 'ALLY_MEET_DECISION'
    ) {
      return { ok: false, error: '当前不在双人同格集结阶段' };
    }
    const pending = this.state.pendingAction;
    if (pending.playerId !== playerId) {
      return { ok: false, error: '不是你的同格集结抉择' };
    }

    const player = this.getPlayer(playerId)!;
    const teammate = this.getPlayer(pending.teammateId);
    this.state.pendingAction = null;

    if (teammate && !teammate.finishedAtFinish) {
      if (choice === 'give_item') {
        if (!instanceId) {
          this.state.phase = 'ALLY_MEET_DECISION';
          this.state.pendingAction = pending;
          return { ok: false, error: '请选择要传给队友的装备' };
        }
        let sourceList = player.inventory;
        let idx = sourceList.findIndex((it) => it.instanceId === instanceId);
        let isTactic = false;
        if (idx === -1) {
          sourceList = player.tacticCards;
          idx = sourceList.findIndex((it) => it.instanceId === instanceId);
          isTactic = true;
        }
        if (idx === -1) {
          this.state.phase = 'ALLY_MEET_DECISION';
          this.state.pendingAction = pending;
          return { ok: false, error: '背包或战术卡槽中找不到该装备' };
        }
        const destList = isTactic ? teammate.tacticCards : teammate.inventory;
        if (isTactic) {
          if (destList.length >= TACTIC_SLOT_LIMIT) {
            this.state.phase = 'ALLY_MEET_DECISION';
            this.state.pendingAction = pending;
            return { ok: false, error: `队友 ${teammate.name} 的战术卡槽已满` };
          }
        } else {
          const check = this.canAddToInventory(teammate, sourceList[idx].itemId);
          if (!check.ok) {
            this.state.phase = 'ALLY_MEET_DECISION';
            this.state.pendingAction = pending;
            return { ok: false, error: `队友 ${teammate.name}：${check.error}` };
          }
        }

        const [transferred] = sourceList.splice(idx, 1);
        delete transferred.boughtThisShopPrice;
        delete transferred.offerId;
        destList.push(transferred);
        const def = SHOP_ITEM_MAP[transferred.itemId];
        this.addTeamBond(player.teamId, TEAM_BOND_GAIN_ALLY_MEET, '双人同格传装');

        this.emitEventCard(player, {
          kind: 'ally_assist',
          heroEmoji: '🤝',
          title: '双人同格集结 · 装备补给！',
          subtitle: `${player.name} 将【${def?.name ?? '装备'}】传给了队友 ${teammate.name}`,
          badgeText: '同格互助',
          itemEmoji: def?.emoji,
          itemName: def?.name,
          chips: [
            { label: `传递【${def?.name ?? '装备'}】`, tone: 'good' },
            { label: `羁绊 +${TEAM_BOND_GAIN_ALLY_MEET}`, tone: 'gold' },
          ],
        });
        this.pushLog(
          'good',
          `🤝 ${player.avatar} ${player.name} 与队友 ${teammate.name} 在第 ${pending.nodeIndex} 格集结，赠出【${def?.emoji ?? '🎒'} ${def?.name ?? '装备'}】（羁绊 +${TEAM_BOND_GAIN_ALLY_MEET}）！`
        );
      } else {
        player.cash += TEAM_ALLY_MEET_INSPIRE_CASH;
        teammate.cash += TEAM_ALLY_MEET_INSPIRE_CASH;
        this.addTeamBond(player.teamId, TEAM_BOND_GAIN_ALLY_MEET, '双人同格鼓舞');

        this.emitEventCard(player, {
          kind: 'ally_assist',
          heroEmoji: '✨',
          title: '双人同格集结 · 合力鼓舞！',
          subtitle: `${player.name} 与队友 ${teammate.name} 会师士气大振`,
          badgeText: '同格鼓舞',
          chips: [
            { label: `双方各 +${TEAM_ALLY_MEET_INSPIRE_CASH} 金`, tone: 'gold' },
            { label: `羁绊 +${TEAM_BOND_GAIN_ALLY_MEET}`, tone: 'good' },
          ],
        });
        this.pushLog(
          'good',
          `🤝 ${player.avatar} ${player.name} 与队友 ${teammate.name} 同格会师鼓舞，双方各获 ${TEAM_ALLY_MEET_INSPIRE_CASH} 金（羁绊 +${TEAM_BOND_GAIN_ALLY_MEET}）！`
        );
      }
    }

    this.resolveLandingNode(player, pending.nodeIndex, pending.chainDepth);
    return { ok: true };
  }

  /** 双人组队：已登顶玩家的先驱守望援护回合 */
  private handleResolvePioneerAssist(
    playerId: string,
    choice: 'boost_roll' | 'grant_cash' | 'transfer_item',
    instanceId?: string
  ): EngineResult {
    if (
      this.state.phase !== 'PIONEER_ASSIST' ||
      this.state.pendingAction?.type !== 'PIONEER_ASSIST'
    ) {
      return { ok: false, error: '当前不在先驱守望援护阶段' };
    }
    const pending = this.state.pendingAction;
    if (pending.playerId !== playerId) {
      return { ok: false, error: '不是你的先驱守望回合' };
    }

    const player = this.getPlayer(playerId)!;
    const teammate = this.getPlayer(pending.teammateId);
    if (!teammate || teammate.finishedAtFinish) {
      this.state.pendingAction = null;
      this.advanceTurn();
      return { ok: true };
    }

    if (choice === 'transfer_item') {
      if (!instanceId) {
        return { ok: false, error: '请选择要传送给队友的装备' };
      }
      let sourceList = player.inventory;
      let idx = sourceList.findIndex((it) => it.instanceId === instanceId);
      let isTactic = false;
      if (idx === -1) {
        sourceList = player.tacticCards;
        idx = sourceList.findIndex((it) => it.instanceId === instanceId);
        isTactic = true;
      }
      if (idx === -1) {
        return { ok: false, error: '背包或战术卡槽中找不到该装备' };
      }
      const destList = isTactic ? teammate.tacticCards : teammate.inventory;
      if (isTactic) {
        if (destList.length >= TACTIC_SLOT_LIMIT) {
          return { ok: false, error: `队友 ${teammate.name} 的战术卡槽已满` };
        }
      } else {
        const check = this.canAddToInventory(teammate, sourceList[idx].itemId);
        if (!check.ok) {
          return { ok: false, error: `队友 ${teammate.name}：${check.error}` };
        }
      }

      this.state.pendingAction = null;
      const [transferred] = sourceList.splice(idx, 1);
      delete transferred.boughtThisShopPrice;
      delete transferred.offerId;
      destList.push(transferred);
      const def = SHOP_ITEM_MAP[transferred.itemId];
      this.addTeamBond(player.teamId, TEAM_BOND_GAIN_PIONEER, '先驱传装');

      this.emitEventCard(teammate, {
        kind: 'ally_assist',
        heroEmoji: '🎁',
        title: '先驱终点传送装备！',
        subtitle: `已登顶队友 ${player.name} 远距传送补给`,
        badgeText: '先驱守望',
        itemEmoji: def?.emoji,
        itemName: def?.name,
        chips: [
          { label: `获得【${def?.name ?? '装备'}】`, tone: 'good' },
          { label: `羁绊 +${TEAM_BOND_GAIN_PIONEER}`, tone: 'gold' },
        ],
      });
      this.pushLog(
        'good',
        `👑 ${player.avatar} ${player.name} 发动先驱守望，将【${def?.emoji ?? '🎒'} ${def?.name ?? '装备'}】传送给队友 ${teammate.name}！`
      );
      this.advanceTurn();
      return { ok: true };
    }

    if (choice === 'grant_cash') {
      this.state.pendingAction = null;
      teammate.cash += TEAM_PIONEER_CASH_GRANT;
      this.addTeamBond(player.teamId, TEAM_BOND_GAIN_PIONEER, '先驱空投');
      this.emitEventCard(teammate, {
        kind: 'ally_assist',
        heroEmoji: '💰',
        title: '先驱空投补给金！',
        subtitle: `已登顶队友 ${player.name} 空投探险军费`,
        badgeText: '先驱空投',
        chips: [
          { label: `+${TEAM_PIONEER_CASH_GRANT} 金币`, tone: 'gold' },
          { label: `羁绊 +${TEAM_BOND_GAIN_PIONEER}`, tone: 'good' },
        ],
      });
      this.pushLog(
        'good',
        `👑 ${player.avatar} ${player.name} 发动先驱空投，赠予队友 ${teammate.name} +${TEAM_PIONEER_CASH_GRANT} 金币！`
      );
      this.advanceTurn();
      return { ok: true };
    }

    // boost_roll：先驱掷 1~3 点援护骰，直接推动队友前进并结算落地
    this.state.pendingAction = null;
    this.state.phase = 'TURN_ACTION';
    const span = TEAM_PIONEER_ROLL_MAX - TEAM_PIONEER_ROLL_MIN + 1;
    const roll = TEAM_PIONEER_ROLL_MIN + Math.floor(this.rng() * span);
    const diceSeq = this.emitDice(player.id, [roll], 0, roll, false, `👑 先驱助推骰 (+${roll}步)`);
    this.addTeamBond(player.teamId, TEAM_BOND_GAIN_PIONEER, '先驱助推');
    this.pushLog(
      'good',
      `👑 ${player.avatar} ${player.name} 掷出先驱援护骰 ${roll} 点，助推队友 ${teammate.name} 向前推进！`
    );
    this.emitBroadcast('info', '👑 先驱援护助推！', `${player.name} 掷出 ${roll} 点助推 ${teammate.name}`);
    this.movePlayerSteps(teammate, roll, false, diceSeq);
    return { ok: true };
  }

  /** 双人组队：满 100 羁绊值在自己回合掷骰前释放 3 选 1 合体技 */
  private handleTeamUltimate(playerId: string, kind: TeamUltimateKind): EngineResult {
    if (!this.isTeamMode()) {
      return { ok: false, error: '仅双人组队模式支持合体技' };
    }
    if (this.state.phase !== 'TURN_ACTION') {
      return { ok: false, error: '只能在自己回合掷骰前释放双人合体技' };
    }
    const player = this.getCurrentPlayer();
    if (player.id !== playerId) {
      return { ok: false, error: '还没轮到你的回合' };
    }
    if (player.finishedAtFinish) {
      return { ok: false, error: '你已抵达终点，请使用先驱守望援护队友' };
    }
    const teamId = player.teamId;
    if (!teamId || !this.state.teamBonds?.[teamId]) {
      return { ok: false, error: '未找到所属队伍羁绊状态' };
    }
    const bond = this.state.teamBonds[teamId]!;
    if (bond.energy < TEAM_BOND_MAX) {
      return { ok: false, error: `队伍羁绊能量不足 ${TEAM_BOND_MAX}（当前 ${bond.energy}）` };
    }

    const teammate = this.getTeammate(player);
    const teamMeta = TEAM_META[teamId];

    if (kind === 'team_shield') {
      bond.energy -= TEAM_BOND_MAX;
      bond.shieldCount += 2;
      bond.usedCount += 1;
      this.emitEventCard(player, {
        kind: 'team_ultimate',
        heroEmoji: '🛡️',
        title: `合体技 · 秘境双人结界！`,
        subtitle: `${teamMeta.emoji} ${teamMeta.name} 激活全队 2 层守护结界`,
        badgeText: '双人合体技',
        chips: [
          { label: `结界护盾 +2 层（现 ${bond.shieldCount} 层）`, tone: 'good' },
          { label: '可抵挡 1~2★ 危机或滑梯', tone: 'neutral' },
        ],
      });
      this.pushLog(
        'good',
        `✨ ${player.avatar} ${player.name} 释放合体技【🛡️ 秘境双人结界】，${teamMeta.shortName}获得 2 层守护护盾！`
      );
      this.emitBroadcast('success', `${teamMeta.emoji} 释放秘境双人结界！`, `${teamMeta.shortName}获得 2 层自动护盾`);
      return { ok: true };
    }

    if (kind === 'wind_pull') {
      if (!teammate || teammate.finishedAtFinish) {
        return { ok: false, error: '队友已登顶或不存在，无法发动疾风牵引' };
      }
      const myRank = this.getProgressRank(player.position);
      const allyRank = this.getProgressRank(teammate.position);
      if (Math.abs(myRank - allyRank) <= TEAM_ULTIMATE_PULL_BEHIND_STEPS) {
        return {
          ok: false,
          error: `你们距离已足够近（差 ≤ ${TEAM_ULTIMATE_PULL_BEHIND_STEPS} 格），请选择结界或补给空投`,
        };
      }
      const leader = myRank >= allyRank ? player : teammate;
      const trailer = myRank >= allyRank ? teammate : player;
      const fromIndex = trailer.position;
      const destIndex = this.stepBackwardFrom(leader.position, TEAM_ULTIMATE_PULL_BEHIND_STEPS);
      if (this.getProgressRank(destIndex) <= this.getProgressRank(fromIndex)) {
        return { ok: false, error: '目标落点未能领先于当前位置，无法发动疾风牵引' };
      }

      bond.energy -= TEAM_BOND_MAX;
      bond.usedCount += 1;
      trailer.position = destIndex;
      this.emitFlight(
        'shortcut_up',
        trailer.id,
        fromIndex,
        destIndex,
        `🚀 疾风牵引 #${fromIndex}→#${destIndex}`
      );
      this.emitEventCard(player, {
        kind: 'team_ultimate',
        heroEmoji: '🚀',
        title: `合体技 · 疾风牵引！`,
        subtitle: `${leader.name} 甩出牵引索将 ${trailer.name} 飞拉至前线身边`,
        badgeText: '双人合体技',
        chips: [
          { label: `${trailer.name} #${fromIndex} → #${destIndex}`, tone: 'good' },
          { label: '会师前线共进退', tone: 'gold' },
        ],
      });
      this.pushLog(
        'good',
        `🚀 ${player.avatar} ${player.name} 释放合体技【疾风牵引】，将队友 ${trailer.name} 从 #${fromIndex} 一路飞拉至 #${destIndex}！`
      );
      this.emitBroadcast('success', `${teamMeta.emoji} 疾风牵引起飞！`, `${trailer.name} 飞跃至 #${destIndex} 与队友会师`);
      return { ok: true };
    }

    // supply_drop：全队每人 +300 金 + 随机 1 张战术卡
    bond.energy -= TEAM_BOND_MAX;
    bond.usedCount += 1;
    const tacticPool = SHOP_ITEMS.filter(
      (it) => it.slotKind === 'tactic' && (this.state.config.enableSabotageItems || it.category !== 'sabotage')
    );
    const members = this.state.players.filter((p) => p.teamId === teamId);
    const notes: string[] = [];
    const pendingReplacements: PendingItemReplacement[] = [];
    for (const m of members) {
      m.cash += TEAM_ULTIMATE_SUPPLY_CASH;
      if (tacticPool.length > 0) {
        const gift = tacticPool[Math.floor(this.rng() * tacticPool.length)];
        const newCard: OwnedItem = {
          instanceId: randomUUID(),
          itemId: gift.id,
          durability: gift.maxDurability,
          maxDurability: gift.maxDurability,
          acquiredRound: this.state.round,
        };
        if (m.tacticCards.length < TACTIC_SLOT_LIMIT) {
          m.tacticCards.push(newCard);
          notes.push(`${m.name}+${gift.emoji}${gift.name}`);
        } else {
          pendingReplacements.push({
            playerId: m.id,
            incomingItem: newCard,
            slotKind: 'tactic',
            reason: 'tactic_full',
            sourceTitle: '公会补给空投',
            sourceEmoji: '💰',
            sourceDetail: `空投获赠【${gift.emoji} ${gift.name}】，战术卡槽已满`,
            fallbackCash: 100,
          });
          notes.push(`${m.name}卡满待选替换`);
        }
      } else {
        m.cash += 100;
        notes.push(`${m.name}折现+100金`);
      }
    }

    if (pendingReplacements.length > 0) {
      this.enterItemReplaceDecision(pendingReplacements, { kind: 'return_turn_action' });
    }

    this.emitEventCard(player, {
      kind: 'team_ultimate',
      heroEmoji: '💰',
      title: `合体技 · 公会补给空投！`,
      subtitle: `${teamMeta.emoji} ${teamMeta.name} 全员获得豪华远征空投`,
      badgeText: '双人合体技',
      chips: [
        { label: `全队各 +${TEAM_ULTIMATE_SUPPLY_CASH} 金`, tone: 'gold' },
        { label: notes.join(' / '), tone: 'good' },
      ],
    });
    this.pushLog(
      'good',
      `💰 ${player.avatar} ${player.name} 释放合体技【公会补给空投】，全队各获 ${TEAM_ULTIMATE_SUPPLY_CASH} 金（${notes.join('，')}）！`
    );
    this.emitBroadcast('success', `${teamMeta.emoji} 公会补给空投！`, `${teamMeta.shortName}全员收获 +${TEAM_ULTIMATE_SUPPLY_CASH} 金与战术卡`);
    return { ok: true };
  }

  /** 判断是否进入贪心连掷决策 */
  private tryEnterPushLuck(player: PlayerState, nodeIndex: number): boolean {
    if (
      !this.state.config.enablePushLuck ||
      player.usedPushLuckThisTurn ||
      nodeIndex === this.state.finishIndex
    ) {
      return false;
    }
    this.state.phase = 'PUSH_LUCK_DECISION';
    this.state.pendingAction = {
      type: 'PUSH_LUCK_DECISION',
      playerId: player.id,
      nodeIndex,
    };
    this.refreshDeadline();
    return true;
  }

  /** 处理贪心连掷抉择 */
  private handleResolvePushLuck(playerId: string, push: boolean): EngineResult {
    if (
      this.state.phase !== 'PUSH_LUCK_DECISION' ||
      this.state.pendingAction?.type !== 'PUSH_LUCK_DECISION'
    ) {
      return { ok: false, error: '当前不在贪心连掷选择阶段' };
    }
    const pending = this.state.pendingAction;
    if (pending.playerId !== playerId) {
      return { ok: false, error: '不是你的连掷抉择' };
    }

    const player = this.getPlayer(playerId)!;
    this.state.pendingAction = null;

    if (!push) {
      this.pushLog('neutral', `${player.avatar} ${player.name} 选择见好就收，稳稳结束本回合。`);
      this.advanceTurn();
      return { ok: true };
    }

    player.usedPushLuckThisTurn = true;
    player.pushLuckActive = true;
    this.state.phase = 'TURN_ACTION';
    this.pushLog(
      'system',
      `🔥 ${player.avatar} ${player.name} 触发【贪心连掷】！再掷一次狂飙冲刺（化解危机赏金 +${PUSH_LUCK_BONUS_CASH} 金）！`
    );
    this.emitBroadcast('warning', '🔥 贪心连掷！', `${player.name} 乘胜追击再掷一次！`);
    this.executeRollDice(player, 'sprint');
    return { ok: true };
  }

  /** 处理滑梯坠落选择（是否使用飞岩钩爪） */
  private handleResolveSlide(playerId: string, useHookInstanceId: string | null): EngineResult {
    if (
      this.state.phase !== 'SLIDE_DECISION' ||
      this.state.pendingAction?.type !== 'SLIDE_DECISION'
    ) {
      return { ok: false, error: '当前不在滑梯拦截选择阶段' };
    }
    const pending = this.state.pendingAction;
    if (pending.playerId !== playerId) {
      return { ok: false, error: '不是你的滑梯抉择' };
    }

    const player = this.getPlayer(playerId)!;
    this.state.pendingAction = null;

    if (useHookInstanceId) {
      const idx = player.inventory.findIndex((it) => it.instanceId === useHookInstanceId);
      const def = idx >= 0 ? SHOP_ITEM_MAP[player.inventory[idx].itemId] : undefined;
      if (idx === -1 || def?.passiveKind !== 'prevent_slide') {
        return { ok: false, error: '所选道具无法勾住滑梯' };
      }
      this.consumeItemAt(player, idx);
      this.emitEventCard(player, {
        kind: 'hook_save',
        heroEmoji: '🪝',
        title: '飞岩钩爪惊险扣崖！',
        subtitle: `死死钩住第 ${pending.nodeIndex} 格岩壁，免疫滑梯坠落`,
        badgeText: '保命成功',
        itemEmoji: '🪝',
        itemName: '飞岩钩爪',
        chips: [{ label: `保住身位 #${pending.nodeIndex}`, tone: 'good' }],
      });
      this.pushLog(
        'good',
        `${player.avatar} ${player.name} 甩出【🪝 飞岩钩爪】死死扣住崖壁，成功免疫了滑梯坠落！`
      );
      this.emitBroadcast('success', '惊险钩爪保命！', `${player.name} 停留在第 ${pending.nodeIndex} 格`);
      this.advanceTurn();
      return { ok: true };
    }

    this.executeSlideDown(player, pending.nodeIndex, pending.targetIndex, pending.chainDepth);
    return { ok: true };
  }

  /** 执行坠落滑梯飞线与保单理赔 */
  private executeSlideDown(
    player: PlayerState,
    fromIndex: number,
    toIndex: number,
    chainDepth: number
  ): void {
    player.position = toIndex;
    player.stats.slidesTaken += 1;
    this.emitFlight(
      'slide_down',
      player.id,
      fromIndex,
      toIndex,
      `🛝 滑梯坠落 ${fromIndex}→${toIndex}`
    );
    this.pushLog(
      'bad',
      `${player.avatar} ${player.name} 顺着危崖滑道飞落，从 ${fromIndex} 格摔回 ${toIndex} 格！`
    );
    this.emitBroadcast('danger', '危崖滑道坠落！', `${player.name} 滑飞至第 ${toIndex} 格`);

    const payout = this.triggerInsuranceIfOwned(player, '滑梯坠落');
    this.emitEventCard(player, {
      kind: 'slide_down',
      heroEmoji: '🛝',
      title: '危崖滑道坠落！',
      subtitle: `未配飞岩钩爪，顺着陡峭滑道飞回低处`,
      badgeText: '滑梯坠落',
      chips: [
        { label: `滑退 ${fromIndex - toIndex} 格 (#${fromIndex} → #${toIndex})`, tone: 'bad' },
        ...(payout > 0 ? [{ label: `保单理赔 +${payout}金`, tone: 'gold' as const }] : []),
      ],
      extraNote: payout > 0 ? `📜 公会高额险保单自动生效，赔付 ${payout} 金币！` : undefined,
    });

    if (this.state.config.chainTrigger && chainDepth < MAX_CHAIN_DEPTH) {
      this.resolveLandingNode(player, toIndex, chainDepth + 1);
      return;
    }
    this.advanceTurn();
  }

  /** 处理意外危机四选一博弈（防具化解 / 队友近距借装 / 搏命赌骰 / 破财买命 / 认栽承受） */
  private handleResolveHazard(
    playerId: string,
    useInstanceId: string | null,
    explicitMode?: 'item' | 'ally_assist' | 'gamble' | 'bribe' | 'accept'
  ): EngineResult {
    if (
      this.state.phase !== 'HAZARD_DECISION' ||
      this.state.pendingAction?.type !== 'HAZARD_DECISION'
    ) {
      return { ok: false, error: '当前不在意外危机处理阶段' };
    }
    const pending = this.state.pendingAction;
    if (pending.playerId !== playerId) {
      return { ok: false, error: '不是你的危机抉择' };
    }

    const player = this.getPlayer(playerId)!;
    const hz = HAZARD_EVENT_MAP[pending.hazardId] ?? {
      id: pending.hazardId,
      tag: 'elemental',
      title: '未知危机',
      emoji: '⚠️',
      dangerLevel: 2,
      successBonusCash: 120,
      tieredPenalty: 'return_start',
      description: '秘境突发危险',
    } satisfies HazardEventDef;

    const node = this.state.nodes[pending.nodeIndex];
    const isRiskBranch = Boolean(node?.isRiskBranch);
    const mode = explicitMode ?? (useInstanceId ? 'item' : 'accept');

    // 1. 使用防具/万能包化解
    if (mode === 'item') {
      if (!useInstanceId) return { ok: false, error: '请选择要使用的防护道具' };
      const idx = player.inventory.findIndex((it) => it.instanceId === useInstanceId);
      if (idx === -1) return { ok: false, error: '背包中不存在该道具' };
      const owned = player.inventory[idx];
      const def = SHOP_ITEM_MAP[owned.itemId];
      const canCounter =
        def &&
        (def.countersAnyHazard === true || (def.countersTags?.includes(hz.tag) ?? false));
      if (!canCounter) {
        return { ok: false, error: `该道具无法应对【${HAZARD_TAG_META[hz.tag].name}】类危机` };
      }

      const durabilityCost = isRiskBranch ? RISK_BRANCH_DURABILITY_COST : 1;
      this.state.pendingAction = null;
      this.consumeItemAt(player, idx, durabilityCost);
      player.stats.hazardsCountered += 1;
      this.addTeamBond(player.teamId, TEAM_BOND_GAIN_HAZARD_COUNTER, '化解危机');
      const baseBonus = isRiskBranch
        ? Math.round(hz.successBonusCash * RISK_BRANCH_BONUS_MULTIPLIER)
        : hz.successBonusCash;
      const luckExtra = player.pushLuckActive ? PUSH_LUCK_BONUS_CASH : 0;
      const { streak, streakBonus } = this.awardHazardStreakBonus(player);
      const totalBonus = baseBonus + luckExtra + streakBonus;
      player.cash += totalBonus;

      const chips: Array<{ label: string; tone: 'good' | 'bad' | 'neutral' | 'gold' }> = [
        { label: `+${totalBonus} 金币`, tone: 'gold' },
      ];
      if (streak >= 2 && streakBonus > 0) {
        chips.push({ label: `🔥 ${streak}连击 +${streakBonus}金`, tone: 'gold' });
      }
      if (isRiskBranch) {
        chips.push({ label: `险道破甲 -${durabilityCost}耐久`, tone: 'bad' });
        chips.push({ label: `险道悬赏 ×${RISK_BRANCH_BONUS_MULTIPLIER}`, tone: 'gold' });
      }
      if (luckExtra > 0) {
        chips.push({ label: `含连掷赏金 +${luckExtra}`, tone: 'gold' });
      }
      let stepNote = '';
      if (hz.successBonusSteps && hz.successBonusSteps > 0) {
        const prevPos = player.position;
        const nextIdx = this.advanceStepsOnBoard(prevPos, hz.successBonusSteps);
        player.position = nextIdx;
        if (nextIdx !== prevPos) {
          this.emitFlight(
            'shortcut_up',
            player.id,
            prevPos,
            nextIdx,
            `⚡ 化险前冲 +${hz.successBonusSteps} 格`
          );
        }
        stepNote = `并顺势前冲 ${hz.successBonusSteps} 格！`;
        chips.push({ label: `前冲 +${hz.successBonusSteps} 格`, tone: 'good' });
      }

      this.emitEventCard(player, {
        kind: 'hazard_success',
        heroEmoji: hz.emoji,
        title: `成功抵御【${hz.title}】！`,
        subtitle: isRiskBranch ? `险道重压破甲（消耗 ${durabilityCost} 耐久）· ${hz.description}` : hz.description,
        badgeText: isRiskBranch ? '险道破关' : '化险为夷',
        itemEmoji: def.emoji,
        itemName: def.name,
        chips,
      });

      this.pushLog(
        'good',
        `${player.avatar} ${player.name} 使用【${def.emoji} ${def.name}】${
          isRiskBranch ? `（险道破甲 -${durabilityCost}耐久）` : ''
        }完美化解【${hz.title}】，获赏 ${totalBonus} 金币${stepNote}`
      );
      this.emitBroadcast(
        'success',
        '化险为夷！',
        `${player.name} 用 ${def.name} 破除 ${hz.title} (+${totalBonus}金)`
      );

      if (player.position === this.state.finishIndex) {
        this.handlePlayerReachFinish(player, `化解【${hz.title}】并借势冲过终点！`);
        return { ok: true };
      }

      this.advanceTurn();
      return { ok: true };
    }

    // 1.5 双人组队：近距借用队友防具联防援护（6 格以内）
    if (mode === 'ally_assist') {
      if (!this.isTeamMode()) {
        return { ok: false, error: '仅双人组队模式支持队友借装援护' };
      }
      const teammate = this.getTeammate(player);
      if (!teammate || teammate.finishedAtFinish) {
        return { ok: false, error: '当前没有可援护的场上队友' };
      }
      const distance = Math.abs(
        this.getProgressRank(player.position) - this.getProgressRank(teammate.position)
      );
      if (distance > TEAM_ASSIST_MAX_DISTANCE) {
        return {
          ok: false,
          error: `队友 ${teammate.name} 距离你 ${distance} 格，超出 ${TEAM_ASSIST_MAX_DISTANCE} 格援护范围！`,
        };
      }
      if (!useInstanceId) return { ok: false, error: '请选择要借用的队友防具' };
      const idx = teammate.inventory.findIndex((it) => it.instanceId === useInstanceId);
      if (idx === -1) return { ok: false, error: '队友行囊中找不到该防具' };
      const owned = teammate.inventory[idx];
      const def = SHOP_ITEM_MAP[owned.itemId];
      const canCounter =
        def &&
        (def.countersAnyHazard === true || (def.countersTags?.includes(hz.tag) ?? false));
      if (!canCounter) {
        return { ok: false, error: `队友的该道具无法应对【${HAZARD_TAG_META[hz.tag].name}】类危机` };
      }

      const durabilityCost = isRiskBranch ? RISK_BRANCH_DURABILITY_COST : 1;
      this.state.pendingAction = null;
      this.consumeItemAt(teammate, idx, durabilityCost);
      player.stats.hazardsCountered += 1;

      const baseBonus = isRiskBranch
        ? Math.round(hz.successBonusCash * RISK_BRANCH_BONUS_MULTIPLIER)
        : hz.successBonusCash;
      const luckExtra = player.pushLuckActive ? PUSH_LUCK_BONUS_CASH : 0;
      const { streak, streakBonus } = this.awardHazardStreakBonus(player);
      const totalBonus = baseBonus + luckExtra + streakBonus;
      player.cash += totalBonus;
      teammate.cash += TEAM_ASSIST_REWARD_CASH;
      this.addTeamBond(player.teamId, TEAM_BOND_GAIN_ASSIST, '近距联防援护');

      const chips: Array<{ label: string; tone: 'good' | 'bad' | 'neutral' | 'gold' }> = [
        { label: `化解赏金 +${totalBonus}金`, tone: 'gold' },
        ...(streak >= 2 && streakBonus > 0
          ? [{ label: `🔥 ${streak}连击 +${streakBonus}金`, tone: 'gold' as const }]
          : []),
        { label: `${teammate.name} 援护 +${TEAM_ASSIST_REWARD_CASH}金`, tone: 'good' },
        { label: `羁绊 +${TEAM_BOND_GAIN_ASSIST}`, tone: 'gold' },
      ];
      if (hz.successBonusSteps && hz.successBonusSteps > 0) {
        const prevPos = player.position;
        const nextIdx = this.advanceStepsOnBoard(prevPos, hz.successBonusSteps);
        player.position = nextIdx;
        if (nextIdx !== prevPos) {
          this.emitFlight(
            'shortcut_up',
            player.id,
            prevPos,
            nextIdx,
            `🤝 联防前冲 +${hz.successBonusSteps} 格`
          );
        }
        chips.push({ label: `前冲 +${hz.successBonusSteps} 格`, tone: 'good' });
      }

      this.emitEventCard(player, {
        kind: 'ally_assist',
        heroEmoji: '🤝',
        title: `队友联防借装化解【${hz.title}】！`,
        subtitle: `${teammate.name} 在 ${distance} 格内火线借出【${def.name}】`,
        badgeText: '双人联防',
        itemEmoji: def.emoji,
        itemName: def.name,
        chips,
      });
      this.pushLog(
        'good',
        `🤝 ${teammate.avatar} ${teammate.name} 隔空借出【${def.emoji} ${def.name}】助 ${player.name} 化解【${hz.title}】，队友获 ${TEAM_ASSIST_REWARD_CASH} 金援护赏金（羁绊 +${TEAM_BOND_GAIN_ASSIST}）！`
      );
      this.emitBroadcast(
        'success',
        '🤝 双人危机联防！',
        `${teammate.name} 火线借装助 ${player.name} 破除 ${hz.title}`
      );

      if (player.position === this.state.finishIndex) {
        this.handlePlayerReachFinish(player, `队友联防化解【${hz.title}】并借势冲过终点！`);
        return { ok: true };
      }

      this.advanceTurn();
      return { ok: true };
    }

    // 2. 搏命硬闯：再掷 1 颗生死骰，成功拿双倍赏金+前冲 1 格，失败照常受罚
    if (mode === 'gamble') {
      this.state.pendingAction = null;
      const minRoll = GAMBLE_SUCCESS_MIN_ROLL[hz.dangerLevel];
      const rawRoll = 1 + Math.floor(this.rng() * 6);
      const hasGamblerSoul = player.blessingId === 'gambler_soul';
      const roll = hasGamblerSoul ? Math.min(6, rawRoll + 1) : rawRoll;
      const gambleBonus = roll - rawRoll;
      const gambleSuccess = roll >= minRoll;
      const gambleNearMiss = !gambleSuccess && roll === minRoll - 1;
      this.emitDice(
        player.id,
        [rawRoll],
        gambleBonus,
        roll,
        false,
        `🎲 搏命生死骰 (需≥${minRoll}${hasGamblerSoul ? ' · 赌徒+1' : ''})`,
        {
          targetMin: minRoll,
          success: gambleSuccess,
          nearMiss: gambleNearMiss,
          bonusApplied: gambleBonus > 0,
        }
      );

      if (gambleSuccess) {
        player.stats.hazardsCountered += 1;
        const luckExtra = player.pushLuckActive ? PUSH_LUCK_BONUS_CASH : 0;
        const soulExtra = hasGamblerSoul ? GAMBLER_SOUL_EXTRA_BONUS : 0;
        const { streak, streakBonus } = this.awardHazardStreakBonus(player);
        const rewardCash = hz.successBonusCash * 2 + luckExtra + soulExtra + streakBonus;
        player.cash += rewardCash;
        const prevPos = player.position;
        const nextIdx = this.advanceStepsOnBoard(prevPos, 1);
        player.position = nextIdx;
        if (nextIdx !== prevPos) {
          this.emitFlight('shortcut_up', player.id, prevPos, nextIdx, '🎲 搏命前冲 +1 格');
        }

        this.emitEventCard(player, {
          kind: 'gamble_win',
          heroEmoji: '🎲',
          title: `搏命硬闯奇迹生还！`,
          subtitle: `生死骰掷出 ${roll} 点（≥${minRoll}${hasGamblerSoul ? ' · 含赌徒之魂+1' : ''}），徒手杀出【${hz.title}】！`,
          badgeText: '赌骰大胜',
          chips: [
            { label: `双倍赏金 +${rewardCash}金`, tone: 'gold' },
            ...(streak >= 2 && streakBonus > 0
              ? [{ label: `🔥 ${streak}连击 +${streakBonus}金`, tone: 'gold' as const }]
              : []),
            { label: `乘势前冲 1 格 (#${nextIdx})`, tone: 'good' },
          ],
        });
        this.pushLog(
          'good',
          `🎲 ${player.avatar} ${player.name} 搏命掷出 ${roll} 点（需≥${minRoll}），奇迹硬闯【${hz.title}】狂揽 ${rewardCash} 金并前冲至 #${nextIdx}！`
        );
        this.emitBroadcast('success', '搏命赌骰大胜！', `${player.name} 掷出 ${roll} 点硬闯过关 (+${rewardCash}金)`);

        if (player.position === this.state.finishIndex) {
          this.handlePlayerReachFinish(player, `搏命掷出 ${roll} 点绝杀冲过终点！`);
          return { ok: true };
        }
        this.advanceTurn();
        return { ok: true };
      }

      // 搏命失败
      player.hazardStreak = 0;
      player.stats.hazardsFailed += 1;
      if (player.pushLuckActive) {
        player.cash = Math.max(0, player.cash - PUSH_LUCK_FAIL_PENALTY_CASH);
      }
      this.pushLog(
        'bad',
        `🎲 ${player.avatar} ${player.name} 搏命硬闯【${hz.title}】仅掷出 ${roll} 点（需≥${minRoll}${gambleNearMiss ? '，差之毫厘只差1点！' : ''}），惨遭重创！`
      );
      this.applyHazardFailure(
        player,
        pending.nodeIndex,
        hz,
        gambleNearMiss
          ? `差之毫厘！掷出 ${roll} 点仅差 1 点（需≥${minRoll}）`
          : `搏命仅掷 ${roll} 点（需≥${minRoll}）`
      );
      return { ok: true };
    }

    // 3. 破财买命（越往后段加价越多 + 中后段必弃 1 件装备，退 3 格；秘境险道禁止买命）
    if (mode === 'bribe') {
      if (isRiskBranch && RISK_BRANCH_FORBID_BRIBE) {
        return {
          ok: false,
          error: '秘境险道绝境禁止破财买命！只能用防具硬扛、搏命赌骰或认栽受罚',
        };
      }
      const progressRatio = this.getProgressRank(pending.nodeIndex) / Math.max(1, this.state.finishIndex);
      const req = computeBribeRequirement(hz.dangerLevel, progressRatio);
      const isShadowMerchant = player.blessingId === 'shadow_merchant';
      const finalBribeCost = isShadowMerchant
        ? Math.round(req.cashCost * SHADOW_MERCHANT_BRIBE_DISCOUNT)
        : req.cashCost;
      if (player.cash < finalBribeCost) {
        return {
          ok: false,
          error: `${req.tierLabel}破财买命需 ${finalBribeCost} 金币（当前仅 ${player.cash} 金）`,
        };
      }
      if (req.requireDropItem && player.inventory.length === 0 && player.tacticCards.length === 0) {
        return {
          ok: false,
          error: `${req.tierLabel}买命除支付 ${finalBribeCost} 金外，还必须同时丢弃 1 件装备（当前无装备可弃）`,
        };
      }

      player.cash -= finalBribeCost;
      player.hazardStreak = 0;
      let dropDesc = '';
      let droppedTag: string | null = null;
      if (req.requireDropItem) {
        const arr = player.inventory.length > 0 ? player.inventory : player.tacticCards;
        const [dropped] = arr.splice(0, 1);
        const dropDef = SHOP_ITEM_MAP[dropped.itemId];
        const dropLabel = `${dropDef?.emoji ?? '🎒'}${dropDef?.name ?? '装备'}`;
        dropDesc = `并丢弃【${dropLabel}】`;
        droppedTag = `弃装 ${dropLabel}`;
      }

      this.state.pendingAction = null;
      const toIndex = this.stepBackwardFrom(pending.nodeIndex, req.retreatSteps);
      player.position = toIndex;
      this.emitFlight(
        'glide',
        player.id,
        pending.nodeIndex,
        toIndex,
        `💸 买命退 ${req.retreatSteps} 格至 #${toIndex}`
      );
      this.emitEventCard(player, {
        kind: 'bribe_escape',
        heroEmoji: '💸',
        title: `破财买命 · 勉强保住前线`,
        subtitle: `遭遇【${hz.title}】花费 ${finalBribeCost} 金${isShadowMerchant ? '（暗影商贩7折）' : ''}${dropDesc}，免于遣返原点`,
        badgeText: req.tierLabel,
        chips: [
          { label: `-${finalBribeCost} 金币`, tone: 'bad' },
          ...(droppedTag ? [{ label: droppedTag, tone: 'bad' as const }] : []),
          { label: `后退 ${req.retreatSteps} 格 (#${toIndex})`, tone: 'neutral' },
        ],
      });
      this.pushLog(
        'bad',
        `💸 ${player.avatar} ${player.name} 在【${hz.title}】触发「${req.tierLabel}」破财买命：付出 ${finalBribeCost} 金${dropDesc}，退至 #${toIndex}。`
      );
      this.advanceTurn();
      return { ok: true };
    }

    // 4. 认栽承受失败惩罚
    this.state.pendingAction = null;
    player.hazardStreak = 0;
    player.stats.hazardsFailed += 1;
    if (player.pushLuckActive) {
      player.cash = Math.max(0, player.cash - PUSH_LUCK_FAIL_PENALTY_CASH);
    }
    this.applyHazardFailure(player, pending.nodeIndex, hz);
    return { ok: true };
  }

  /** 执行危机应对失败后的惩罚（含回溯锚、保单、回原点+补贴+开店） */
  private applyHazardFailure(
    player: PlayerState,
    nodeIndex: number,
    hz: HazardEventDef,
    failNote?: string
  ): void {
    const mode = this.state.config.penaltyMode;

    if (mode === 'tiered' && hz.dangerLevel === 1) {
      const cashLoss = Math.min(player.cash, hz.tieredLoseCash ?? 100);
      const retreatSteps = hz.tieredRetreatSteps ?? 3;
      const toIndex = this.stepBackwardFrom(nodeIndex, retreatSteps);
      player.cash -= cashLoss;
      player.position = toIndex;
      this.emitFlight(
        'slide_down',
        player.id,
        nodeIndex,
        toIndex,
        `⚠️ 轻伤退 ${retreatSteps} 格`
      );
      this.emitEventCard(player, {
        kind: failNote ? 'gamble_fail' : 'hazard_fail',
        heroEmoji: hz.emoji,
        title: `未能抵御【${hz.title}】`,
        subtitle: failNote ?? hz.description,
        badgeText: '轻危受挫',
        chips: [
          { label: `-${cashLoss} 金币`, tone: 'bad' },
          { label: `后退 ${retreatSteps} 格 (#${toIndex})`, tone: 'bad' },
        ],
      });
      this.pushLog(
        'bad',
        `${player.avatar} ${player.name} 未能抵御【${hz.title}】（轻危），损失 ${cashLoss} 金并退至 #${toIndex}。`
      );
      this.advanceTurn();
      return;
    }

    if (mode === 'checkpoint') {
      const targetIdx = player.checkpointIndex;
      player.position = targetIdx;
      this.emitFlight(
        targetIdx === 0 ? 'return_start' : 'slide_down',
        player.id,
        nodeIndex,
        targetIdx,
        targetIdx === 0 ? '💥 遣返起点' : `🏕️ 退回营地 #${targetIdx}`
      );
      if (targetIdx === 0) {
        player.stats.returnedToStartCount += 1;
        this.grantRestartSubsidyAndShop(player, hz.title, 0, failNote);
        return;
      }
      this.pushLog(
        'bad',
        `${player.avatar} ${player.name} 应对【${hz.title}】失败，退回安全营地（第 ${targetIdx} 格）！`
      );
      this.emitBroadcast('danger', '退回安全营地！', `${player.name} 遭遇 ${hz.title} 退至第 ${targetIdx} 格`);
      const cpPayout = this.triggerInsuranceIfOwned(player, hz.title);
      this.emitEventCard(player, {
        kind: failNote ? 'gamble_fail' : 'hazard_fail',
        heroEmoji: hz.emoji,
        title: `应对【${hz.title}】失败！`,
        subtitle: failNote ?? `退回安全营地第 ${targetIdx} 格休整`,
        badgeText: '营地复活',
        chips: [
          { label: `退至营地 #${targetIdx}`, tone: 'bad' },
          ...(cpPayout > 0 ? [{ label: `保单理赔 +${cpPayout}金`, tone: 'gold' as const }] : []),
        ],
        extraNote: cpPayout > 0 ? `📜 公会保单生效，理赔 ${cpPayout} 金币！` : undefined,
      });
      this.advanceTurn();
      return;
    }

    const anchorIdx = player.inventory.findIndex(
      (it) => SHOP_ITEM_MAP[it.itemId]?.passiveKind === 'prevent_return_start'
    );
    if (anchorIdx !== -1) {
      this.consumeItemAt(player, anchorIdx);
      const anchorTo = this.stepBackwardFrom(nodeIndex, CHRONO_ANCHOR_RETREAT_STEPS);
      player.position = anchorTo;
      this.emitFlight(
        'glide',
        player.id,
        nodeIndex,
        anchorTo,
        `⚓ 时空锚保命退至 #${anchorTo}`
      );
      this.emitEventCard(player, {
        kind: 'anchor_save',
        heroEmoji: '⚓',
        title: '时空回溯锚碎裂救主！',
        subtitle: `未能防住【${hz.title}】，但免疫了遣返原点`,
        badgeText: '时空锚保命',
        itemEmoji: '⚓',
        itemName: '时空回溯锚',
        chips: [
          { label: `保住前线位置`, tone: 'good' },
          { label: `仅退 ${CHRONO_ANCHOR_RETREAT_STEPS} 格 (#${anchorTo})`, tone: 'neutral' },
        ],
      });
      this.pushLog(
        'good',
        `${player.avatar} ${player.name} 的【⚓ 时空回溯锚】碎裂生效！免疫回原点，仅从 #${nodeIndex} 退至 #${anchorTo}！`
      );
      this.emitBroadcast('info', '时空回溯锚救场！', `${player.name} 免于飞回原点！`);
      this.advanceTurn();
      return;
    }

    // 正式击飞回原点（0号格）
    const lostRank = this.getProgressRank(nodeIndex);
    player.position = 0;
    player.stats.returnedToStartCount += 1;
    if (this.state.config.enableComebackMechanics && lostRank >= REVENGE_MIN_PROGRESS_RANK) {
      player.revengeTurns = REVENGE_TURNS_GRANTED;
      this.pushLog(
        'good',
        `⚡ ${player.avatar} ${player.name} 惨遭击飞回原点，激活「复仇疾行」：接下来 ${REVENGE_TURNS_GRANTED} 回合掷骰自动 +${REVENGE_BONUS_STEPS} 步！`
      );
    }
    this.emitFlight('return_start', player.id, nodeIndex, 0, '💥 击飞回原点！');
    const payout = this.triggerInsuranceIfOwned(player, hz.title);
    this.grantRestartSubsidyAndShop(player, hz.title, payout, failNote);
  }

  /** 检查并触发公会冒险保单理赔（返回理赔金额） */
  private triggerInsuranceIfOwned(player: PlayerState, reason: string): number {
    const idx = player.inventory.findIndex(
      (it) => SHOP_ITEM_MAP[it.itemId]?.passiveKind === 'insurance_payout'
    );
    if (idx === -1) return 0;
    const def = SHOP_ITEM_MAP[player.inventory[idx].itemId];
    const payout = def?.payoutAmount ?? 450;
    this.consumeItemAt(player, idx);
    player.cash += payout;
    this.pushLog(
      'good',
      `${player.avatar} ${player.name} 的【📜 公会高额险保单】因「${reason}」触发理赔，获赔 ${payout} 金币！`
    );
    return payout;
  }

  /** 回原点后发放东山再起补贴并开启起点重整商店 */
  private grantRestartSubsidyAndShop(
    player: PlayerState,
    hazardTitle: string,
    insurancePayout = 0,
    failNote?: string
  ): void {
    const subsidy = this.state.config.restartSubsidy;
    player.cash += subsidy;
    this.emitEventCard(player, {
      kind: failNote ? 'gamble_fail' : 'hazard_fail',
      heroEmoji: '💥',
      title: failNote ? `搏命失败，遣返原点！` : `未能防住【${hazardTitle}】！`,
      subtitle: failNote ? `${failNote}，被剧烈冲击弹飞回起点营地` : '探险失手，被剧烈冲击弹飞回起点营地',
      badgeText: '遣返原点',
      chips: [
        { label: '飞回 #0 起点', tone: 'bad' },
        ...(subsidy > 0 ? [{ label: `补贴 +${subsidy}金`, tone: 'gold' as const }] : []),
        ...(insurancePayout > 0
          ? [{ label: `保单理赔 +${insurancePayout}金`, tone: 'gold' as const }]
          : []),
      ],
      extraNote:
        insurancePayout > 0
          ? `📜 公会保单同时理赔 ${insurancePayout} 金，即将打开起点商店重整出发！`
          : '即将开启起点商栈，重新配装东山再起！',
    });
    this.pushLog(
      'bad',
      `${player.avatar} ${player.name} 未能防住【${hazardTitle}】，被狠狠弹飞回起点！发放 ${subsidy} 金东山再起补贴。`
    );
    this.emitBroadcast(
      'danger',
      '💥 惨遭遣返原点！',
      `${player.name} 应对 ${hazardTitle} 失败飞回起点（补贴 +${subsidy}金）`
    );

    this.state.phase = 'PASSING_SHOP';
    this.state.pendingAction = {
      type: 'PASSING_SHOP',
      playerId: player.id,
      shopNodeIndex: 0,
      remainingSteps: 0,
      reason: 'restart',
      markupRate: 1,
      offers: this.generateShopOffers(player, 1, false),
      refreshesLeft: SHOP_MAX_REFRESHES,
    };
    this.refreshDeadline();
  }

  /** 玩家或 AI 点击开启奇遇转盘并结算抽中的星象事件 */
  private handleSpinFate(playerId: string): EngineResult {
    if (
      this.state.phase !== 'FATE_DECISION' ||
      this.state.pendingAction?.type !== 'FATE_DECISION'
    ) {
      return { ok: false, error: '当前不在奇遇转盘抽奖阶段' };
    }
    const pending = this.state.pendingAction;
    if (pending.playerId !== playerId) {
      return { ok: false, error: '当前不是你的奇遇转盘操作权' };
    }
    const player = this.getPlayer(playerId);
    if (!player) return { ok: false, error: '玩家不存在' };

    this.state.pendingAction = null;
    this.resolveFateNode(player, pending.nodeIndex, pending.chainDepth);
    return { ok: true };
  }

  /** 结算星象奇遇格（同步广播全员可见的转盘演出数据） */
  private resolveFateNode(player: PlayerState, nodeIndex: number, chainDepth: number): void {
    const ev = pickWeightedFateEvent(this.rng);
    const finishIndex = this.state.finishIndex;
    const category = getFateCategory(ev.effectKind);
    let outcomeSummary = '星象降临';
    let outcomeTone: 'good' | 'bad' | 'gold' | 'neutral' = 'gold';
    let reachedFinishReason: string | null = null;
    let chainNextNode: number | null = null;
    let openMobileShop = false;
    let pendingReplacement: PendingItemReplacement | null = null;

    switch (ev.effectKind) {
      case 'gain_cash': {
        player.cash += ev.value;
        outcomeSummary = `+${ev.value} 金币`;
        outcomeTone = 'gold';
        this.pushLog('good', `${player.avatar} ${player.name} 触发奇遇【${ev.emoji} ${ev.title}】，+${ev.value} 金币！`);
        break;
      }
      case 'all_gain_cash': {
        for (const p of this.state.players) p.cash += ev.value;
        outcomeSummary = `全员 +${ev.value} 金币`;
        outcomeTone = 'gold';
        this.pushLog('good', `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，全场每人 +${ev.value} 金币！`);
        break;
      }
      case 'progress_cash': {
        const rank = Math.round(this.getProgressRank(nodeIndex));
        const reward = ev.value + rank * 3;
        player.cash += reward;
        outcomeSummary = `掘金暴击 +${reward} 金`;
        outcomeTone = 'gold';
        this.pushLog('good', `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，按进度斩获 ${reward} 金币！`);
        break;
      }
      case 'generous_cash': {
        player.cash += ev.value;
        const aid = ev.bonusCash ?? 100;
        const others = this.state.players
          .filter((p) => p.id !== player.id && !p.finishedAtFinish)
          .sort((a, b) => this.getProgressRank(a.position) - this.getProgressRank(b.position));
        const lastPlayer = others[0];
        if (lastPlayer) {
          lastPlayer.cash += aid;
          outcomeSummary = `你 +${ev.value} 金 · ${lastPlayer.name} +${aid} 金`;
          this.pushLog(
            'good',
            `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，独得 ${ev.value} 金，并接济垫底的 ${lastPlayer.name} +${aid} 金！`
          );
        } else {
          outcomeSummary = `+${ev.value} 金币`;
          this.pushLog('good', `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，收获 ${ev.value} 金币！`);
        }
        outcomeTone = 'gold';
        break;
      }
      case 'advance_steps': {
        const to = this.advanceStepsOnBoard(nodeIndex, ev.value);
        player.position = to;
        const extraCash = ev.bonusCash ?? 0;
        if (extraCash > 0) player.cash += extraCash;
        outcomeSummary =
          extraCash > 0
            ? `前进 +${ev.value} 格 (#${to}) · +${extraCash} 金`
            : `前进 +${ev.value} 格 (#${to})`;
        outcomeTone = 'good';
        this.emitFlight('shortcut_up', player.id, nodeIndex, to, `${ev.emoji} 顺风前进 +${ev.value}`);
        this.pushLog(
          'good',
          `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，推进至第 ${to} 格${extraCash > 0 ? `并拾获 ${extraCash} 金` : ''}！`
        );
        if (to === finishIndex) {
          reachedFinishReason = `借助奇遇【${ev.title}】顺风冲线！`;
        } else if (this.state.config.chainTrigger && chainDepth < MAX_CHAIN_DEPTH) {
          chainNextNode = to;
        }
        break;
      }
      case 'retreat_steps': {
        const to = this.stepBackwardFrom(nodeIndex, ev.value);
        player.position = to;
        outcomeSummary = `被迫后退 ${ev.value} 格 (#${to})`;
        outcomeTone = 'bad';
        this.emitFlight('slide_down', player.id, nodeIndex, to, `${ev.emoji} 迷途退 ${ev.value} 格`);
        this.pushLog('bad', `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，退至第 ${to} 格。`);
        break;
      }
      case 'free_random_item': {
        const defenseItems = SHOP_ITEMS.filter((it) => it.category === 'defense');
        const gift = defenseItems[Math.floor(this.rng() * defenseItems.length)];
        const newItem: OwnedItem = {
          instanceId: randomUUID(),
          itemId: gift.id,
          durability: gift.maxDurability,
          maxDurability: gift.maxDurability,
          acquiredRound: this.state.round,
        };
        const overflowReason = this.getSlotOverflowReason(player, gift.id);
        if (!overflowReason) {
          player.inventory.push(newItem);
          outcomeSummary = `白嫖 ${gift.emoji} ${gift.name}`;
          outcomeTone = 'good';
          this.pushLog('good', `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，白嫖【${gift.emoji} ${gift.name}】！`);
        } else {
          pendingReplacement = {
            playerId: player.id,
            incomingItem: newItem,
            slotKind: 'bag',
            reason: overflowReason,
            sourceTitle: ev.title,
            sourceEmoji: ev.emoji,
            sourceDetail: `拾获【${gift.emoji} ${gift.name}】，可选择丢弃旧装备替换或折现 160 金`,
            fallbackCash: 160,
          };
          outcomeSummary = `拾获 ${gift.emoji} ${gift.name}（待选替换）`;
          outcomeTone = 'good';
          this.pushLog('good', `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，拾获【${gift.emoji} ${gift.name}】（栏位已满待选替换）！`);
        }
        break;
      }
      case 'repair_all_items': {
        let repaired = 0;
        for (const it of player.inventory) {
          if (it.durability < it.maxDurability) {
            it.durability = it.maxDurability;
            repaired++;
          }
        }
        if (repaired > 0) {
          outcomeSummary = `修复 ${repaired} 件防具耐久`;
          outcomeTone = 'good';
          this.pushLog('good', `${player.avatar} ${player.name} 遇到【${ev.emoji} ${ev.title}】，修复了 ${repaired} 件装备耐久！`);
        } else {
          player.cash += 150;
          outcomeSummary = '装备完好 · 赠 +150 金';
          outcomeTone = 'gold';
          this.pushLog('good', `${player.avatar} ${player.name} 遇到【${ev.emoji} ${ev.title}】，装备全满赠 150 金币！`);
        }
        break;
      }
      case 'free_random_tactic': {
        const tacticPool = SHOP_ITEMS.filter(
          (it) =>
            it.slotKind === 'tactic' &&
            (this.state.config.enableSabotageItems || it.category !== 'sabotage')
        );
        const gift = tacticPool[Math.floor(this.rng() * tacticPool.length)];
        if (gift) {
          const newCard: OwnedItem = {
            instanceId: randomUUID(),
            itemId: gift.id,
            durability: gift.maxDurability,
            maxDurability: gift.maxDurability,
            acquiredRound: this.state.round,
          };
          if (player.tacticCards.length < TACTIC_SLOT_LIMIT) {
            player.tacticCards.push(newCard);
            outcomeSummary = `获赠战术卡 ${gift.emoji} ${gift.name}`;
            outcomeTone = 'good';
            this.pushLog('good', `${player.avatar} ${player.name} 拆开【${ev.emoji} ${ev.title}】，获赠【${gift.emoji} ${gift.name}】！`);
          } else {
            pendingReplacement = {
              playerId: player.id,
              incomingItem: newCard,
              slotKind: 'tactic',
              reason: 'tactic_full',
              sourceTitle: ev.title,
              sourceEmoji: ev.emoji,
              sourceDetail: `开出战术卡【${gift.emoji} ${gift.name}】，战术卡槽已满`,
              fallbackCash: 180,
            };
            outcomeSummary = `开出 ${gift.emoji} ${gift.name}（待选替换）`;
            outcomeTone = 'good';
            this.pushLog('good', `${player.avatar} ${player.name} 拆开【${ev.emoji} ${ev.title}】，开出【${gift.emoji} ${gift.name}】（槽满待选替换）！`);
          }
        } else {
          player.cash += 180;
          outcomeSummary = '折现 +180 金';
          outcomeTone = 'gold';
          this.pushLog('good', `${player.avatar} ${player.name} 拆开【${ev.emoji} ${ev.title}】，折现 180 金！`);
        }
        break;
      }
      case 'open_mobile_shop': {
        openMobileShop = true;
        outcomeSummary = '原地开启免溢价游商特卖车';
        outcomeTone = 'good';
        this.pushLog('good', `${player.avatar} ${player.name} 偶遇【${ev.emoji} ${ev.title}】，可原地免溢价采购装备！`);
        break;
      }
      case 'tax_richest_to_self': {
        const others = this.state.players.filter((p) => p.id !== player.id);
        others.sort((a, b) => b.cash - a.cash);
        const richest = others[0];
        if (richest && richest.cash > 0) {
          const amount = Math.min(richest.cash, ev.value);
          richest.cash -= amount;
          player.cash += amount;
          outcomeSummary = `向 ${richest.name} 征收 +${amount} 金`;
          outcomeTone = 'gold';
          this.pushLog(
            'sabotage',
            `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，从首富 ${richest.name} 处征收 ${amount} 金！`
          );
        } else {
          player.cash += 120;
          outcomeSummary = '星象补助 +120 金';
          outcomeTone = 'gold';
        }
        break;
      }
      case 'steal_cash_leader': {
        const others = this.state.players.filter((p) => p.id !== player.id);
        others.sort((a, b) => this.getProgressRank(b.position) - this.getProgressRank(a.position));
        const leader = others[0];
        if (leader && leader.cash > 0) {
          const amount = Math.min(leader.cash, ev.value);
          leader.cash -= amount;
          player.cash += amount;
          outcomeSummary = `向领跑者 ${leader.name} 收税 +${amount} 金`;
          outcomeTone = 'gold';
          this.pushLog(
            'sabotage',
            `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，向领跑者 ${leader.name} 收税 ${amount} 金！`
          );
        } else {
          player.cash += 120;
          outcomeSummary = '星象补助 +120 金';
          outcomeTone = 'gold';
        }
        break;
      }
      case 'web_ahead_enemies': {
        const myRank = this.getProgressRank(player.position);
        const aheadEnemies = this.state.players.filter(
          (p) =>
            p.id !== player.id &&
            !p.finishedAtFinish &&
            !this.areTeammates(player, p) &&
            this.getProgressRank(p.position) > myRank
        );
        if (aheadEnemies.length > 0) {
          const cap = Math.max(1, ev.value || WEB_BOLA_STEP_CAP);
          for (const enemy of aheadEnemies) {
            enemy.debuffs.slowCap = Math.min(enemy.debuffs.slowCap ?? cap, cap);
          }
          outcomeSummary = `${aheadEnemies.length} 名领跑对手被蛛网限 ${cap} 步`;
          outcomeTone = 'good';
          this.pushLog(
            'sabotage',
            `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，${aheadEnemies.map((e) => e.name).join('、')} 下回合移动上限封顶 ${cap} 步！`
          );
        } else {
          const reward = ev.bonusCash ?? 150;
          player.cash += reward;
          outcomeSummary = `稳居第一 · 获赠 +${reward} 金`;
          outcomeTone = 'gold';
          this.pushLog('good', `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，已是领跑者改获 ${reward} 金！`);
        }
        break;
      }
      case 'drop_banana_leader': {
        const enemies = this.state.players
          .filter((p) => p.id !== player.id && !p.finishedAtFinish && !this.areTeammates(player, p))
          .sort((a, b) => this.getProgressRank(b.position) - this.getProgressRank(a.position));
        const leader = enemies[0];
        let placedIdx: number | null = null;
        if (leader) {
          for (const step of [2, 1, 3]) {
            const candIdx = this.advanceStepsOnBoard(leader.position, step);
            const candNode = this.state.nodes[candIdx];
            if (
              candNode &&
              candNode.type !== 'start' &&
              candNode.type !== 'finish' &&
              !candNode.trap
            ) {
              candNode.trap = {
                itemId: 'item_banana_trap',
                ownerId: player.id,
                ownerName: player.name,
              };
              placedIdx = candIdx;
              break;
            }
          }
        }
        if (leader && placedIdx !== null) {
          outcomeSummary = `在 ${leader.name} 前方 #${placedIdx} 埋下香蕉皮`;
          outcomeTone = 'good';
          this.pushLog(
            'sabotage',
            `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，在领跑者 ${leader.name} 前方 #${placedIdx} 格埋下香蕉皮！`
          );
        } else if (leader && leader.cash > 0) {
          const amount = Math.min(leader.cash, ev.value);
          leader.cash -= amount;
          player.cash += amount;
          outcomeSummary = `无空位 · 抢走 ${leader.name} +${amount} 金`;
          outcomeTone = 'gold';
          this.pushLog(
            'sabotage',
            `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，改为从 ${leader.name} 处抢走 ${amount} 金！`
          );
        } else {
          player.cash += ev.value;
          outcomeSummary = `星象补助 +${ev.value} 金`;
          outcomeTone = 'gold';
        }
        break;
      }
      case 'grant_double_dice': {
        player.pendingNextTurnBuffs = { ...(player.pendingNextTurnBuffs ?? {}), doubleDice: true };
        outcomeSummary = '下回合免费双骰冲刺 (2~12步)';
        outcomeTone = 'good';
        this.pushLog('good', `${player.avatar} ${player.name} 获得【${ev.emoji} ${ev.title}】，下回合自动激活双骰冲刺！`);
        break;
      }
      case 'grant_glide_skip': {
        player.pendingNextTurnBuffs = { ...(player.pendingNextTurnBuffs ?? {}), glideSkip: true };
        outcomeSummary = '下回合免费羽翼滑翔护身';
        outcomeTone = 'good';
        this.pushLog('good', `${player.avatar} ${player.name} 获得【${ev.emoji} ${ev.title}】，下回合遇危机或滑梯自动滑翔越过！`);
        break;
      }
      case 'grant_streak_boost': {
        const extraCash = ev.bonusCash ?? 100;
        player.cash += extraCash;
        if (this.state.config.enableComebackMechanics) {
          player.hazardStreak = (player.hazardStreak ?? 0) + ev.value;
          outcomeSummary = `连击 +${ev.value} (当前×${player.hazardStreak}) · +${extraCash} 金`;
          this.pushLog(
            'good',
            `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，危机连击升至 ×${player.hazardStreak} 并获 ${extraCash} 金！`
          );
        } else {
          player.cash += 80;
          outcomeSummary = `战意赏金 +${extraCash + 80} 金`;
          this.pushLog(
            'good',
            `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，获赠 ${extraCash + 80} 金！`
          );
        }
        outcomeTone = 'gold';
        break;
      }
      case 'free_omni_kit': {
        const omniDef = SHOP_ITEM_MAP['item_omni_kit'];
        const fallback = ev.bonusCash ?? 240;
        if (omniDef) {
          const newOmni: OwnedItem = {
            instanceId: randomUUID(),
            itemId: omniDef.id,
            durability: omniDef.maxDurability,
            maxDurability: omniDef.maxDurability,
            acquiredRound: this.state.round,
          };
          const overflowReason = this.getSlotOverflowReason(player, omniDef.id);
          if (!overflowReason) {
            player.inventory.push(newOmni);
            outcomeSummary = `获赠 ${omniDef.emoji} ${omniDef.name}`;
            outcomeTone = 'good';
            this.pushLog('good', `${player.avatar} ${player.name} 获得【${ev.emoji} ${ev.title}】，白嫖 1 个万能炼金应急包！`);
          } else {
            pendingReplacement = {
              playerId: player.id,
              incomingItem: newOmni,
              slotKind: 'bag',
              reason: overflowReason,
              sourceTitle: ev.title,
              sourceEmoji: ev.emoji,
              sourceDetail: `获赠【${omniDef.emoji} ${omniDef.name}】，行囊已满`,
              fallbackCash: fallback,
            };
            outcomeSummary = `获赠 ${omniDef.emoji} 万能包（待选替换）`;
            outcomeTone = 'good';
            this.pushLog('good', `${player.avatar} ${player.name} 获得【${ev.emoji} ${ev.title}】，行囊已满可选择替换旧装备或折现 ${fallback} 金！`);
          }
        } else {
          player.cash += fallback;
          outcomeSummary = `折现 +${fallback} 金`;
          outcomeTone = 'gold';
          this.pushLog('good', `${player.avatar} ${player.name} 获得【${ev.emoji} ${ev.title}】，折现 ${fallback} 金！`);
        }
        break;
      }
      case 'gamble_wheel': {
        const win = this.rng() >= 0.5;
        if (win) {
          player.cash += ev.value;
          outcomeSummary = `欧皇暴富 +${ev.value} 金！`;
          outcomeTone = 'gold';
          this.pushLog('good', `${player.avatar} ${player.name} 在【${ev.emoji} ${ev.title}】中押中头奖，暴富 +${ev.value} 金！`);
        } else {
          const loss = Math.min(player.cash, ev.bonusCash ?? 120);
          player.cash -= loss;
          outcomeSummary = `手气翻车 -${loss} 金`;
          outcomeTone = 'bad';
          this.pushLog('bad', `${player.avatar} ${player.name} 在【${ev.emoji} ${ev.title}】中惨遭反噬，破财 -${loss} 金！`);
        }
        break;
      }
      case 'robin_hood_balance': {
        const commission = ev.bonusCash ?? 100;
        player.cash += commission;
        const sortedByCash = [...this.state.players].sort((a, b) => b.cash - a.cash);
        const richest = sortedByCash[0];
        const poorest = sortedByCash[sortedByCash.length - 1];
        if (richest && poorest && richest.id !== poorest.id && richest.cash > 0) {
          const transfer = Math.min(richest.cash, ev.value);
          richest.cash -= transfer;
          poorest.cash += transfer;
          outcomeSummary = `${richest.name}→${poorest.name} ${transfer}金 · 你抽成+${commission}金`;
          outcomeTone = 'gold';
          this.pushLog(
            'sabotage',
            `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，首富 ${richest.name} 向 ${poorest.name} 转交 ${transfer} 金，${player.name} 抽成 +${commission} 金！`
          );
        } else {
          outcomeSummary = `见证抽成 +${commission} 金`;
          outcomeTone = 'gold';
        }
        break;
      }
      case 'magnet_steal_item': {
        const candidates = this.state.players.filter(
          (p) =>
            p.id !== player.id &&
            !this.areTeammates(player, p) &&
            (p.inventory.length > 0 || p.tacticCards.length > 0)
        );
        const victim =
          candidates.length > 0 ? candidates[Math.floor(this.rng() * candidates.length)] : null;
        if (victim) {
          if (this.tryBlockSabotageWithDoll(victim, player, '秘境磁铁')) {
            outcomeSummary = `${victim.name} 替身秘偶挡下磁铁`;
            outcomeTone = 'neutral';
          } else {
            const stealFromBag =
              victim.inventory.length > 0 &&
              (victim.tacticCards.length === 0 || this.rng() < 0.65);
            if (stealFromBag) {
              const idx = Math.floor(this.rng() * victim.inventory.length);
              const [stolen] = victim.inventory.splice(idx, 1);
              delete stolen.boughtThisShopPrice;
              delete stolen.offerId;
              const def = SHOP_ITEM_MAP[stolen.itemId];
              const overflowReason = this.getSlotOverflowReason(player, stolen.itemId);
              if (!overflowReason) {
                player.inventory.push(stolen);
                outcomeSummary = `顺走 ${victim.name} 的 ${def?.emoji ?? ''}${def?.name ?? '防具'}`;
              } else {
                const cashVal = Math.round((def?.price ?? 200) * 0.7);
                pendingReplacement = {
                  playerId: player.id,
                  incomingItem: stolen,
                  slotKind: 'bag',
                  reason: overflowReason,
                  sourceTitle: ev.title,
                  sourceEmoji: ev.emoji,
                  sourceDetail: `从 ${victim.name} 处吸走【${def?.emoji ?? '🎒'} ${def?.name ?? '装备'}】`,
                  fallbackCash: cashVal,
                };
                outcomeSummary = `吸走 ${victim.name} 的 ${def?.emoji ?? ''}${def?.name ?? '装备'}（待选替换）`;
              }
              outcomeTone = 'good';
              this.pushLog(
                'sabotage',
                `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，从 ${victim.name} 处吸走了【${def?.name ?? '装备'}】！`
              );
            } else {
              const idx = Math.floor(this.rng() * victim.tacticCards.length);
              const [stolen] = victim.tacticCards.splice(idx, 1);
              delete stolen.boughtThisShopPrice;
              delete stolen.offerId;
              const def = SHOP_ITEM_MAP[stolen.itemId];
              if (player.tacticCards.length < TACTIC_SLOT_LIMIT) {
                player.tacticCards.push(stolen);
                outcomeSummary = `顺走 ${victim.name} 的 ${def?.emoji ?? ''}${def?.name ?? '战术卡'}`;
              } else {
                const cashVal = Math.round((def?.price ?? 200) * 0.7);
                pendingReplacement = {
                  playerId: player.id,
                  incomingItem: stolen,
                  slotKind: 'tactic',
                  reason: 'tactic_full',
                  sourceTitle: ev.title,
                  sourceEmoji: ev.emoji,
                  sourceDetail: `从 ${victim.name} 处吸走【${def?.emoji ?? '⚡'} ${def?.name ?? '战术卡'}】`,
                  fallbackCash: cashVal,
                };
                outcomeSummary = `吸走 ${victim.name} 的 ${def?.emoji ?? ''}${def?.name ?? '战术卡'}（待选替换）`;
              }
              outcomeTone = 'good';
              this.pushLog(
                'sabotage',
                `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，从 ${victim.name} 处吸走了【${def?.name ?? '战术卡'}】！`
              );
            }
          }
        } else {
          player.cash += ev.value;
          outcomeSummary = `全场空包 · 磁铁寻宝 +${ev.value} 金`;
          outcomeTone = 'gold';
          this.pushLog('good', `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，吸来古金币 +${ev.value} 金！`);
        }
        break;
      }
      case 'random_lightning_push': {
        const enemies = this.state.players.filter(
          (p) => p.id !== player.id && !p.finishedAtFinish && !this.areTeammates(player, p)
        );
        const victim =
          enemies.length > 0 ? enemies[Math.floor(this.rng() * enemies.length)] : null;
        if (victim) {
          if (this.tryBlockSabotageWithDoll(victim, player, '随机天雷点名')) {
            outcomeSummary = `${victim.name} 替身秘偶挡下天雷`;
            outcomeTone = 'neutral';
          } else {
            const fromIdx = victim.position;
            const toIdx = this.stepBackwardFrom(fromIdx, ev.value);
            victim.position = toIdx;
            if (toIdx !== fromIdx) {
              this.emitFlight(
                'slide_down',
                victim.id,
                fromIdx,
                toIdx,
                `⚡ 天雷劈退 ${ev.value} 格`
              );
            }
            const bounty = this.awardLeaderBountyIfHit(player, victim, '随机天雷点名');
            outcomeSummary =
              bounty > 0
                ? `劈退 ${victim.name} ${ev.value} 格 · 悬赏 +${bounty} 金`
                : `天雷劈退 ${victim.name} ${ev.value} 格 (#${toIdx})`;
            outcomeTone = 'good';
            this.pushLog(
              'sabotage',
              `${player.avatar} ${player.name} 触发【${ev.emoji} ${ev.title}】，九霄落雷将 ${victim.name} 劈退至第 ${toIdx} 格！`
            );
          }
        } else {
          player.cash += 140;
          outcomeSummary = '天雷落空 · 获 +140 金';
          outcomeTone = 'gold';
        }
        break;
      }
      case 'swap_with_leader': {
        const enemyLeaders = this.state.players
          .filter(
            (p) =>
              p.id !== player.id &&
              !p.finishedAtFinish &&
              p.position !== finishIndex &&
              !this.areTeammates(player, p) &&
              this.getProgressRank(p.position) > this.getProgressRank(player.position)
          )
          .sort((a, b) => this.getProgressRank(b.position) - this.getProgressRank(a.position));
        const swappableLeader = enemyLeaders.find(
          (p) => finishIndex - this.getProgressRank(p.position) > SWAP_FINISH_SAFE_ZONE
        );
        if (swappableLeader) {
          const myOld = player.position;
          const leaderOld = swappableLeader.position;
          player.position = leaderOld;
          swappableLeader.position = myOld;
          outcomeSummary = `与 ${swappableLeader.name} 互换位置 (#${myOld}⇄#${leaderOld})`;
          outcomeTone = 'good';
          this.emitFlight(
            'swap',
            player.id,
            myOld,
            leaderOld,
            `🌌 星辰移位 ${myOld}⇄${leaderOld}`,
            { id: swappableLeader.id, fromIndex: leaderOld, toIndex: myOld }
          );
          this.pushLog(
            'sabotage',
            `${player.avatar} ${player.name} 触发【🌌 星辰移位奇迹】，与领先对手 ${swappableLeader.name} 互换位置！`
          );
        } else {
          const anyAheadEnemy = this.state.players
            .filter(
              (p) =>
                p.id !== player.id &&
                !this.areTeammates(player, p) &&
                this.getProgressRank(p.position) > this.getProgressRank(player.position)
            )
            .sort((a, b) => this.getProgressRank(b.position) - this.getProgressRank(a.position))[0];
          if (anyAheadEnemy) {
            const myOld = player.position;
            const myRank = this.getProgressRank(myOld);
            const maxSafeRank = Math.max(myRank, finishIndex - SWAP_FINISH_SAFE_ZONE - 1);
            const chaseSteps = Math.min(FATE_STAR_CHASE_STEPS, Math.max(0, maxSafeRank - myRank));
            if (chaseSteps > 0) {
              let to = this.advanceStepsOnBoard(myOld, chaseSteps);
              if (to >= finishIndex) {
                to = Math.max(myOld, finishIndex - 1);
              }
              if (to !== myOld) {
                player.position = to;
                outcomeSummary = `星光前冲追赶 +${chaseSteps} 格 (#${to})`;
                outcomeTone = 'good';
                this.emitFlight(
                  'shortcut_up',
                  player.id,
                  myOld,
                  to,
                  `🌌 星光追赶 +${chaseSteps} 格`
                );
                this.pushLog(
                  'good',
                  `${player.avatar} ${player.name} 触发【🌌 星辰移位奇迹】，因领先对手受终点保护，改为星光前冲追赶至第 ${to} 格！`
                );
              } else {
                player.cash += 200;
                outcomeSummary = '星阵赐福 +200 金';
                outcomeTone = 'gold';
                this.pushLog(
                  'good',
                  `${player.avatar} ${player.name} 触发【🌌 星辰移位奇迹】，星阵赐福 200 金币！`
                );
              }
            } else {
              player.cash += 200;
              outcomeSummary = '星阵赐福 +200 金';
              outcomeTone = 'gold';
              this.pushLog(
                'good',
                `${player.avatar} ${player.name} 已临近终点保护区，星阵赐福 200 金币！`
              );
            }
          } else {
            player.cash += 200;
            outcomeSummary = '领跑赐福 +200 金';
            outcomeTone = 'gold';
            this.pushLog(
              'good',
              `${player.avatar} ${player.name} 已是领跑者，星阵额外赐福 200 金币！`
            );
          }
        }
        break;
      }
    }

    // 发射全员可见的奇遇转盘抽奖演出（先大类旋转，再揭晓具体奇遇结果）
    this.state.lastFateSpin = {
      seq: this.nextSeq(),
      playerId: player.id,
      playerName: player.name,
      playerAvatar: player.avatar,
      playerAvatarImage: player.avatarImage ?? null,
      playerColor: player.color,
      nodeIndex,
      category,
      eventId: ev.id,
      eventTitle: ev.title,
      eventEmoji: ev.emoji,
      eventDescription: ev.description,
      eventRarity: ev.rarity,
      outcomeSummary,
      outcomeTone,
    };
    this.emitBroadcast('info', `${ev.emoji} ${ev.title}`, `${player.name}：${ev.description}`);

    if (openMobileShop) {
      player.freeRefreshUsedInShop = false;
      this.state.phase = 'PASSING_SHOP';
      this.state.pendingAction = {
        type: 'PASSING_SHOP',
        playerId: player.id,
        shopNodeIndex: nodeIndex,
        remainingSteps: 0,
        reason: 'land',
        markupRate: 1,
        offers: this.generateShopOffers(player, 1, false),
        refreshesLeft: SHOP_MAX_REFRESHES,
      };
      this.refreshDeadline();
      return;
    }

    if (pendingReplacement) {
      this.enterItemReplaceDecision([pendingReplacement], { kind: 'advance_turn' });
      return;
    }

    if (reachedFinishReason) {
      this.handlePlayerReachFinish(player, reachedFinishReason);
      return;
    }
    if (chainNextNode !== null) {
      this.resolveLandingNode(player, chainNextNode, chainDepth + 1);
      return;
    }
    this.advanceTurn();
  }

  /** 推进到下一位玩家回合（含限时总轮数结账） */
  private advanceTurn(): void {
    const prevPlayer = this.getCurrentPlayer();
    if (prevPlayer) {
      delete prevPlayer.pushLuckActive;
      delete prevPlayer.usedPushLuckThisTurn;
    }

    const count = this.state.players.length;
    if (count === 0) return;

    let nextIdx = (this.state.currentPlayerIndex + 1) % count;
    let wrapped = nextIdx === 0;

    let guard = 0;
    while (guard < count && this.state.players[nextIdx].skipTurns > 0) {
      const skipped = this.state.players[nextIdx];
      skipped.skipTurns -= 1;
      this.pushLog('neutral', `${skipped.avatar} ${skipped.name} 本回合停赛休整。`);
      nextIdx = (nextIdx + 1) % count;
      if (nextIdx === 0) wrapped = true;
      guard++;
    }

    if (wrapped) {
      this.state.round += 1;
      if (this.state.config.maxRounds > 0 && this.state.round > this.state.config.maxRounds) {
        this.declareRoundLimitWinner();
        return;
      }
    }

    this.state.currentPlayerIndex = nextIdx;
    const nextPlayer = this.getCurrentPlayer();
    nextPlayer.usedActiveThisTurn = false;
    nextPlayer.freeRefreshUsedInShop = false;
    nextPlayer.activeRollBuffs = {};
    if (nextPlayer.pendingNextTurnBuffs) {
      if (nextPlayer.pendingNextTurnBuffs.doubleDice) {
        nextPlayer.activeRollBuffs.doubleDice = true;
      }
      if (nextPlayer.pendingNextTurnBuffs.glideSkip) {
        nextPlayer.activeRollBuffs.glideSkip = true;
      }
      delete nextPlayer.pendingNextTurnBuffs;
    }
    delete nextPlayer.pushLuckActive;
    delete nextPlayer.usedPushLuckThisTurn;

    // 双人冲线模式下，已登顶玩家的回合进入「先驱守望援护」
    if (this.isTeamMode() && nextPlayer.finishedAtFinish) {
      const teammate = this.getTeammate(nextPlayer);
      if (teammate && !teammate.finishedAtFinish) {
        this.state.phase = 'PIONEER_ASSIST';
        this.state.pendingAction = {
          type: 'PIONEER_ASSIST',
          playerId: nextPlayer.id,
          teammateId: teammate.id,
        };
        this.refreshDeadline();
        return;
      }
    }

    this.state.phase = 'TURN_ACTION';
    this.state.pendingAction = null;
    this.refreshDeadline();
  }

  /** 统一处理玩家抵达终点格逻辑（兼容混战 / 单人冲线 / 双人全员冲线先驱守望） */
  private handlePlayerReachFinish(player: PlayerState, reason: string): void {
    delete player.pushLuckActive;
    delete player.usedPushLuckThisTurn;
    delete player.activeRollBuffs.glideSkip;

    if (!this.isTeamMode() || !player.teamId) {
      this.declareWinner(player, reason);
      return;
    }

    if (this.state.config.teamWinRule === 'first_finish') {
      player.finishedAtFinish = true;
      player.position = this.state.finishIndex;
      this.declareTeamWinner(player.teamId, player, `${player.name}${reason}`);
      return;
    }

    player.finishedAtFinish = true;
    player.position = this.state.finishIndex;
    const teammate = this.getTeammate(player);
    if (!teammate || teammate.finishedAtFinish) {
      this.declareTeamWinner(player.teamId, player, '双人全员成功会师星陨荣耀终点！');
      return;
    }

    const teamMeta = TEAM_META[player.teamId];
    this.addTeamBond(player.teamId, TEAM_BOND_GAIN_FINISH_FIRST, '队友率先登顶');
    this.emitEventCard(player, {
      kind: 'ally_assist',
      heroEmoji: '👑',
      title: `先驱率先登顶！进入守望援护`,
      subtitle: `${player.name} 已率先抵达终点，接下来每回合将远程援护队友 ${teammate.name} 冲刺！`,
      badgeText: `${teamMeta.emoji} ${teamMeta.shortName}`,
      chips: [
        { label: `羁绊 +${TEAM_BOND_GAIN_FINISH_FIRST}`, tone: 'gold' },
        { label: `待队友 ${teammate.name} 会师`, tone: 'good' },
      ],
    });
    this.pushLog(
      'system',
      `👑 ${player.avatar} ${player.name} 率先抵达终点，开启【先驱守望】全力协助队友 ${teammate.name} 冲线！`
    );
    this.emitBroadcast(
      'info',
      `${teamMeta.emoji} ${player.name} 率先登顶！`,
      `进入先驱守望模式，等待与 ${teammate.name} 双人会师`
    );
    this.advanceTurn();
  }

  /** 宣布混战终点获胜者 */
  private declareWinner(winner: PlayerState, reason: string): void {
    this.state.phase = 'GAME_OVER';
    this.state.pendingAction = null;
    this.state.winnerId = winner.id;
    this.state.winnerTeamId = null;
    this.state.winReason = reason;
    this.state.turnDeadlineAt = null;
    this.pushLog('system', `🏆 ${winner.avatar} ${winner.name} 赢得本局胜利！${reason}`);
    this.emitBroadcast('victory', `🏆 ${winner.name} 夺冠！`, reason);
  }

  /** 宣布双人组队全队胜利 */
  private declareTeamWinner(teamId: TeamId, leadPlayer: PlayerState, reason: string): void {
    const teamMeta = TEAM_META[teamId];
    const members = this.state.players.filter((p) => p.teamId === teamId);
    const namesText = members.map((m) => m.name).join(' & ') || leadPlayer.name;
    this.state.phase = 'GAME_OVER';
    this.state.pendingAction = null;
    this.state.winnerId = leadPlayer.id;
    this.state.winnerTeamId = teamId;
    this.state.winReason = reason;
    this.state.turnDeadlineAt = null;
    this.pushLog('system', `🏆 ${teamMeta.emoji} ${teamMeta.name}（${namesText}）赢得本局胜利！${reason}`);
    this.emitBroadcast('victory', `🏆 ${teamMeta.emoji} ${teamMeta.shortName} 夺冠！`, `${namesText}：${reason}`);
  }

  /** 达到限时总轮数上限时按个人或团队进度 + 现金综合判定冠军 */
  private declareRoundLimitWinner(): void {
    if (this.isTeamMode()) {
      const grouped = new Map<TeamId, PlayerState[]>();
      for (const p of this.state.players) {
        if (!p.teamId) continue;
        const arr = grouped.get(p.teamId) ?? [];
        arr.push(p);
        grouped.set(p.teamId, arr);
      }
      const teams = [...grouped.entries()].map(([teamId, members]) => {
        const finishedCount = members.filter((m) => m.finishedAtFinish).length;
        const sumProgress = members.reduce((s, m) => s + this.getProgressRank(m.position), 0);
        const maxProgress = Math.max(...members.map((m) => this.getProgressRank(m.position)));
        const sumCash = members.reduce((s, m) => s + m.cash, 0);
        const sortedMembers = [...members].sort(
          (a, b) => this.getProgressRank(b.position) - this.getProgressRank(a.position) || b.cash - a.cash
        );
        return { teamId, finishedCount, sumProgress, maxProgress, sumCash, lead: sortedMembers[0] };
      });
      teams.sort(
        (a, b) =>
          b.finishedCount - a.finishedCount ||
          b.sumProgress - a.sumProgress ||
          b.maxProgress - a.maxProgress ||
          b.sumCash - a.sumCash
      );
      if (teams[0]) {
        this.declareTeamWinner(
          teams[0].teamId,
          teams[0].lead,
          `已达 ${this.state.config.maxRounds} 轮上限，${TEAM_META[teams[0].teamId].shortName}以团队领先优势夺冠！`
        );
        return;
      }
    }

    const ranked = [...this.state.players].sort((a, b) => {
      const ra = this.getProgressRank(a.position);
      const rb = this.getProgressRank(b.position);
      if (rb !== ra) return rb - ra;
      return b.cash - a.cash;
    });
    const winner = ranked[0];
    this.declareWinner(
      winner,
      `已达 ${this.state.config.maxRounds} 轮上限，${winner.name} 以领先进度夺冠！`
    );
  }
}
