import { describe, expect, it } from 'vitest';
import {
  BRIBE_RETREAT_STEPS,
  COLLISION_KICK_STEPS,
  COLLISION_STEAL_CASH,
  DEFAULT_GAME_CONFIG,
  FATE_EVENTS,
  FATE_STAR_CHASE_STEPS,
  HAZARD_EVENT_MAP,
  PLAYER_COLORS,
  RISK_BRANCH_BONUS_MULTIPLIER,
  SHOP_ITEM_MAP,
  SHOP_REFRESH_COST,
  SWAP_FINISH_SAFE_ZONE,
  SWAP_SCROLL_MAX_DISTANCE,
  TEAM_ALLY_MEET_INSPIRE_CASH,
  TEAM_ASSIST_REWARD_CASH,
  TEAM_BOND_GAIN_ALLY_MEET,
  TEAM_BOND_GAIN_ASSIST,
  TEAM_BOND_GAIN_SHOP_TRANSFER,
  TEAM_BOND_MAX,
  TEAM_SHOP_TRANSFER_CASH,
  TEAM_ULTIMATE_PULL_BEHIND_STEPS,
  TEAM_ULTIMATE_SUPPLY_CASH,
  autoAssignBalancedTeams,
  computeBribeRequirement,
  validateTeam2v2Roster,
  type GameConfig,
  type RoomSlot,
} from '@risk-chess/shared';
import { GameEngine } from '../GameEngine.js';
import { AIController } from '../AIController.js';

function makeSlots(count = 2, allAI = false): RoomSlot[] {
  return Array.from({ length: count }, (_, idx) => ({
    slotId: `p${idx + 1}`,
    name: `探险家${idx + 1}`,
    avatar: '🧭',
    color: PLAYER_COLORS[idx],
    isAI: allAI,
    aiPersonality: idx % 2 === 0 ? 'steady' : 'gambler',
    isHost: idx === 0,
    connected: true,
  }));
}

function createReadyEngine(configPatch?: Partial<GameConfig>, rng?: () => number): GameEngine {
  const state = GameEngine.createInitialState(
    makeSlots(2),
    {
      ...DEFAULT_GAME_CONFIG,
      randomTurnOrder: false,
      dynamicMap: false,
      enablePushLuck: false,
      ...configPatch,
    },
    { seed: 42, rng }
  );
  const engine = new GameEngine(state, rng);
  engine.handleAction('p1', { type: 'SHOP_DONE' });
  engine.handleAction('p2', { type: 'SHOP_DONE' });
  return engine;
}

describe('GameEngine 2.0 核心规则状态机', () => {
  it('动态肉鸽商店：当次买错全额原价退还，支持刷新货架，离店后旧装按折价回收', () => {
    const state = GameEngine.createInitialState(makeSlots(2), {
      ...DEFAULT_GAME_CONFIG,
      startingCash: 1000,
      shopTiming: 'anywhere',
      sellRefundRate: 0.6,
      randomTurnOrder: false,
    });
    const engine = new GameEngine(state);

    expect(engine.state.phase).toBe('PREP_SHOP');
    const offer = engine.state.players[0].prepShopOffers[0];
    expect(offer).toBeDefined();
    expect(
      engine.handleAction('p1', { type: 'SHOP_BUY', itemId: offer.itemId, offerId: offer.offerId }).ok
    ).toBe(true);
    expect(engine.state.players[0].cash).toBe(1000 - offer.price);

    // 当次刚买就卖出，全额原价退回且货架恢复未售状态
    const def = SHOP_ITEM_MAP[offer.itemId]!;
    const inst =
      def.slotKind === 'tactic'
        ? engine.state.players[0].tacticCards[0]
        : engine.state.players[0].inventory[0];
    expect(engine.handleAction('p1', { type: 'SHOP_SELL', instanceId: inst.instanceId }).ok).toBe(true);
    expect(engine.state.players[0].cash).toBe(1000);
    expect(offer.sold).toBe(false);

    // 花费 50 金刷新货架
    expect(engine.handleAction('p1', { type: 'SHOP_REFRESH' }).ok).toBe(true);
    expect(engine.state.players[0].cash).toBe(1000 - SHOP_REFRESH_COST);

    // 购买固定防具并离店后标记清除，后续再进店卖出按折价返现
    expect(engine.handleAction('p1', { type: 'SHOP_BUY', itemId: 'item_elemental_cloak' }).ok).toBe(
      true
    );
    const keptId = engine.state.players[0].inventory[0].instanceId;
    expect(engine.handleAction('p1', { type: 'SHOP_DONE' }).ok).toBe(true);
    expect(engine.state.players[0].inventory[0].boughtThisShopPrice).toBeUndefined();
    expect(engine.handleAction('p2', { type: 'SHOP_DONE' }).ok).toBe(true);
    expect(engine.state.phase).toBe('TURN_ACTION');

    const cashAfterKeep = engine.state.players[0].cash;
    expect(engine.handleAction('p1', { type: 'OPEN_ANYWHERE_SHOP' }).ok).toBe(true);
    expect(engine.handleAction('p1', { type: 'SHOP_SELL', instanceId: keptId }).ok).toBe(true);
    const expectedDiscountRefund = Math.round(SHOP_ITEM_MAP.item_elemental_cloak.price * 0.6);
    expect(engine.state.players[0].cash).toBe(cashAfterKeep + expectedDiscountRefund);
  });

  it('意外危机：用对应道具化解拿赏金，未防住时支持认栽回原点与破财买命退2格', () => {
    const engine = createReadyEngine({ hazardVisibility: 'open', restartSubsidy: 350 });
    const hazardNode = engine.state.nodes.find(
      (n) => n.type === 'hazard' && !n.isRiskBranch && n.index > 3
    )!;
    const hz = HAZARD_EVENT_MAP[hazardNode.hazardId!]!;

    const matchDef = Object.values(SHOP_ITEM_MAP).find((d) => d.countersTags?.includes(hz.tag))!;
    engine.state.players[0].inventory.push({
      instanceId: 'test_match',
      itemId: matchDef.id,
      durability: 1,
      maxDurability: 1,
      acquiredRound: 1,
    });
    engine.state.players[0].position = hazardNode.index - 1;
    engine.state.players[0].activeRollBuffs.remoteDiceValue = 1;
    engine.handleAction('p1', { type: 'ROLL_DICE' });
    expect(engine.state.phase).toBe('HAZARD_DECISION');

    const cashBefore = engine.state.players[0].cash;
    const resCounter = engine.handleAction('p1', {
      type: 'RESOLVE_HAZARD',
      useInstanceId: 'test_match',
      mode: 'item',
    });
    expect(resCounter.ok).toBe(true);
    expect(engine.state.players[0].cash).toBe(cashBefore + hz.successBonusCash);

    // p2 踩前段意外格并使用破财买命退 3 格保住前线位置
    const hazardNode2 = engine.state.nodes.find(
      (n) => n.type === 'hazard' && !n.isRiskBranch && n.index > hazardNode.index
    )!;
    const hz2 = HAZARD_EVENT_MAP[hazardNode2.hazardId!]!;
    engine.state.players[1].position = hazardNode2.index - 1;
    engine.state.players[1].cash = 1000;
    engine.state.players[1].activeRollBuffs.remoteDiceValue = 1;
    engine.handleAction('p2', { type: 'ROLL_DICE' });
    expect(engine.state.phase).toBe('HAZARD_DECISION');

    const bribeReq = computeBribeRequirement(
      hz2.dangerLevel,
      hazardNode2.index / Math.max(1, engine.state.finishIndex)
    );
    const resBribe = engine.handleAction('p2', {
      type: 'RESOLVE_HAZARD',
      useInstanceId: null,
      mode: 'bribe',
    });
    expect(resBribe.ok).toBe(true);
    expect(engine.state.players[1].cash).toBe(1000 - bribeReq.cashCost);
    expect(engine.state.players[1].position).toBe(hazardNode2.index - BRIBE_RETREAT_STEPS);
  });

  it('后段破财买命：加价 +500 金且必须丢弃 1 件装备，无装备时禁止买命', () => {
    const engine = createReadyEngine({ hazardVisibility: 'open' });
    const lateHazard = engine.state.nodes.find(
      (n) =>
        n.type === 'hazard' &&
        !n.isRiskBranch &&
        n.index / Math.max(1, engine.state.finishIndex) >= 0.65
    )!;
    const hz = HAZARD_EVENT_MAP[lateHazard.hazardId!]!;
    const req = computeBribeRequirement(
      hz.dangerLevel,
      lateHazard.index / Math.max(1, engine.state.finishIndex)
    );
    expect(req.extraCash).toBe(500);
    expect(req.requireDropItem).toBe(true);

    engine.state.players[0].position = lateHazard.index - 1;
    engine.state.players[0].cash = 1500;
    engine.state.players[0].inventory = [];
    engine.state.players[0].tacticCards = [];
    engine.state.players[0].activeRollBuffs.remoteDiceValue = 1;
    engine.handleAction('p1', { type: 'ROLL_DICE' });
    expect(engine.state.phase).toBe('HAZARD_DECISION');

    // 无装备可弃时拒绝买命
    const failBribe = engine.handleAction('p1', {
      type: 'RESOLVE_HAZARD',
      useInstanceId: null,
      mode: 'bribe',
    });
    expect(failBribe.ok).toBe(false);

    // 塞入 1 件防具后成功买命：扣高价金币、丢掉装备并退 3 格
    engine.state.players[0].inventory.push({
      instanceId: 'drop_me',
      itemId: 'item_elemental_cloak',
      durability: 2,
      maxDurability: 2,
      acquiredRound: 1,
    });
    const okBribe = engine.handleAction('p1', {
      type: 'RESOLVE_HAZARD',
      useInstanceId: null,
      mode: 'bribe',
    });
    expect(okBribe.ok).toBe(true);
    expect(engine.state.players[0].cash).toBe(1500 - req.cashCost);
    expect(engine.state.players[0].inventory.length).toBe(0);
    expect(engine.state.players[0].position).toBe(lateHazard.index - BRIBE_RETREAT_STEPS);
  });

  it('危机搏命赌骰：掷出高点双倍赏金并前冲1格', () => {
    // 固定 rng = 0.95 保证骰出 6 点必定赌赢
    const engine = createReadyEngine({}, () => 0.95);
    const hazardNode = engine.state.nodes.find(
      (n) => n.type === 'hazard' && !n.isRiskBranch && n.index > 3
    )!;
    const hz = HAZARD_EVENT_MAP[hazardNode.hazardId!]!;
    engine.state.players[0].position = hazardNode.index - 1;
    engine.state.players[0].activeRollBuffs.remoteDiceValue = 1;
    engine.handleAction('p1', { type: 'ROLL_DICE' });
    expect(engine.state.phase).toBe('HAZARD_DECISION');

    const cashBefore = engine.state.players[0].cash;
    const resGamble = engine.handleAction('p1', {
      type: 'RESOLVE_HAZARD',
      useInstanceId: null,
      mode: 'gamble',
    });
    expect(resGamble.ok).toBe(true);
    expect(engine.state.players[0].cash).toBe(cashBefore + hz.successBonusCash * 2);
    expect(engine.state.players[0].position).toBe(hazardNode.index + 1);
    expect(engine.state.lastEventCard?.kind).toBe('gamble_win');
  });

  it('秘境险道岔路：暗雷默认未揭示，化解破甲扣2耐久且禁破财买命', () => {
    const engine = createReadyEngine({ enableRiskBranches: true, hazardVisibility: 'open' });
    const branch = engine.state.branches[0];
    expect(branch).toBeDefined();
    const branchHaz0 = engine.state.nodes[branch.nodeIndices[0]];
    const branchHaz2 = engine.state.nodes[branch.nodeIndices[2]];
    expect(branchHaz0.revealed).toBe(false);
    expect(branchHaz2.revealed).toBe(false);
    expect(HAZARD_EVENT_MAP[branchHaz0.hazardId!]?.dangerLevel).toBe(3);

    // 在岔路入口前 2 格投出 3 点（到达入口后余 1 步踏入险道第 1 格暗雷）
    engine.state.players[0].position = branch.entryIndex - 2;
    engine.state.players[0].cash = 2000;
    engine.state.players[0].activeRollBuffs.remoteDiceValue = 3;
    engine.handleAction('p1', { type: 'ROLL_DICE' });
    expect(engine.state.phase).toBe('BRANCH_DECISION');

    const res = engine.handleAction('p1', { type: 'RESOLVE_BRANCH', takeRiskBranch: true });
    expect(res.ok).toBe(true);
    expect(engine.state.players[0].position).toBe(branch.nodeIndices[0]);
    expect(engine.state.nodes[branch.nodeIndices[0]].revealed).toBe(true);
    expect(engine.state.phase).toBe('HAZARD_DECISION');

    // 险道禁止破财买命
    const forbidBribe = engine.handleAction('p1', {
      type: 'RESOLVE_HAZARD',
      useInstanceId: null,
      mode: 'bribe',
    });
    expect(forbidBribe.ok).toBe(false);

    // 用万能工具包（3耐久）化解险道暗雷应消耗 2 点耐久并获得 1.5 倍赏金
    const hz = HAZARD_EVENT_MAP[branchHaz0.hazardId!]!;
    engine.state.players[0].inventory.push({
      instanceId: 'omni_branch',
      itemId: 'item_omni_kit',
      durability: 3,
      maxDurability: 3,
      acquiredRound: 1,
    });
    const resItem = engine.handleAction('p1', {
      type: 'RESOLVE_HAZARD',
      useInstanceId: 'omni_branch',
      mode: 'item',
    });
    expect(resItem.ok).toBe(true);
    expect(engine.state.players[0].inventory[0]?.durability).toBe(1);
    expect(engine.state.players[0].cash).toBe(
      2000 + Math.round(hz.successBonusCash * RISK_BRANCH_BONUS_MULTIPLIER)
    );
  });

  it('同格碰撞搞事：停靠与对手同格可选择猛撞踹飞退3格或劫财', () => {
    const engine = createReadyEngine();
    const treasureNode = engine.state.nodes.find((n) => n.type === 'treasure' && !n.isRiskBranch)!;
    engine.state.players[1].position = treasureNode.index;
    engine.state.players[1].cash = 500;

    engine.state.players[0].position = treasureNode.index - 1;
    engine.state.players[0].cash = 500;
    engine.state.players[0].activeRollBuffs.remoteDiceValue = 1;
    engine.handleAction('p1', { type: 'ROLL_DICE' });
    expect(engine.state.phase).toBe('COLLISION_DECISION');

    // 选择猛撞踹飞
    engine.handleAction('p1', { type: 'RESOLVE_COLLISION', choice: 'kick' });
    expect(engine.state.players[1].position).toBe(
      Math.max(0, treasureNode.index - COLLISION_KICK_STEPS)
    );
    // 碰撞处理完后仍正常拾取本格宝箱奖励
    expect(engine.state.players[0].cash).toBe(500 + (treasureNode.treasureCash ?? 200));

    // 再测试劫财
    const engine2 = createReadyEngine();
    engine2.state.players[1].position = treasureNode.index;
    engine2.state.players[1].cash = 500;
    engine2.state.players[0].position = treasureNode.index - 1;
    engine2.state.players[0].cash = 500;
    engine2.state.players[0].activeRollBuffs.remoteDiceValue = 1;
    engine2.handleAction('p1', { type: 'ROLL_DICE' });
    expect(engine2.state.phase).toBe('COLLISION_DECISION');
    engine2.handleAction('p1', { type: 'RESOLVE_COLLISION', choice: 'steal' });
    expect(engine2.state.players[1].cash).toBe(500 - COLLISION_STEAL_CASH);
  });

  it('独立战术卡槽、稳步精准骰(1-3)与贪心连掷 Push Your Luck', () => {
    const engine = createReadyEngine({ enablePushLuck: true }, () => 0.99);
    const treasureNode = engine.state.nodes.find(
      (n) => n.type === 'treasure' && !n.isRiskBranch && n.index >= 4
    )!;

    // 战术卡装入 tacticCards 不占防具 inventory
    engine.state.players[0].tacticCards.push({
      instanceId: 'tc_1',
      itemId: 'item_wind_scroll',
      durability: 1,
      maxDurability: 1,
      acquiredRound: 1,
    });
    expect(engine.state.players[0].inventory.length).toBe(0);

    // 稳步骰 rng=0.99 应掷出 3 点
    engine.state.players[0].position = treasureNode.index - 3;
    engine.handleAction('p1', { type: 'ROLL_DICE', mode: 'steady' });
    expect(engine.state.lastDice?.values).toEqual([3]);
    expect(engine.state.players[0].position).toBe(treasureNode.index);
    expect(engine.state.phase).toBe('PUSH_LUCK_DECISION');

    // 选择贪心连掷一次
    engine.handleAction('p1', { type: 'RESOLVE_PUSH_LUCK', push: true });
    expect(engine.state.lastDice?.values).toEqual([6]);
  });

  it('路过商店格暂停选购，关闭商店后自动走完剩余步数', () => {
    const engine = createReadyEngine({ shopTiming: 'pass_or_land' });
    const shopNode = engine.state.nodes.find((n) => n.type === 'shop' && n.index > 3)!;
    engine.state.players[0].position = shopNode.index - 2;
    engine.state.players[0].activeRollBuffs.remoteDiceValue = 4;
    engine.handleAction('p1', { type: 'ROLL_DICE' });

    expect(engine.state.phase).toBe('PASSING_SHOP');
    expect(engine.state.players[0].position).toBe(shopNode.index);
    if (engine.state.pendingAction?.type === 'PASSING_SHOP') {
      expect(engine.state.pendingAction.remainingSteps).toBe(2);
    }

    engine.handleAction('p1', { type: 'SHOP_BUY', itemId: 'item_omni_kit' });
    engine.handleAction('p1', { type: 'SHOP_DONE' });
    expect(engine.state.players[0].position).toBe(shopNode.index + 2);
  });

  it('精确踩终点模式超出点数会向后反弹', () => {
    const engine = createReadyEngine({ finishRule: 'exact_bounce' });
    const finishIdx = engine.state.finishIndex;
    engine.state.players[0].position = finishIdx - 2;
    engine.state.players[0].activeRollBuffs.remoteDiceValue = 5;
    engine.handleAction('p1', { type: 'ROLL_DICE' });
    expect(engine.state.phase).not.toBe('GAME_OVER');
    expect(engine.state.players[0].position).toBe(finishIdx - 3);
  });

  it('4 名 AI 开启全部 2.0 新机制（岔路/连掷/碰撞/肉鸽商店）顺畅跑完一整局', () => {
    let seed = 98765;
    const detRng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const state = GameEngine.createInitialState(
      makeSlots(4, true),
      {
        ...DEFAULT_GAME_CONFIG,
        boardLength: 40,
        maxRounds: 30,
        enableRiskBranches: true,
        enablePushLuck: true,
      },
      { seed: 2026, rng: detRng }
    );
    const engine = new GameEngine(state, detRng);

    let steps = 0;
    while (engine.state.phase !== 'GAME_OVER' && steps < 3000) {
      const decision = AIController.decideAction(engine.state);
      expect(decision).not.toBeNull();
      const res = engine.handleAction(decision!.playerId, decision!.action);
      expect(res.ok).toBe(true);
      steps++;
    }

    expect(engine.state.phase).toBe('GAME_OVER');
    expect(engine.state.winnerId).not.toBeNull();
  });
});

function createTeam2v2Engine(configPatch?: Partial<GameConfig>, rng?: () => number): GameEngine {
  const slots: RoomSlot[] = makeSlots(4).map((s, idx) => ({
    ...s,
    teamId: idx % 2 === 0 ? 'red' : 'blue',
  }));
  const state = GameEngine.createInitialState(
    slots,
    {
      ...DEFAULT_GAME_CONFIG,
      teamMode: 'team_2v2',
      teamWinRule: 'both_finish',
      randomTurnOrder: false,
      dynamicMap: false,
      enablePushLuck: false,
      enableRiskBranches: false,
      ...configPatch,
    },
    { seed: 77, rng }
  );
  const engine = new GameEngine(state, rng);
  engine.handleAction('p1', { type: 'SHOP_DONE' });
  engine.handleAction('p2', { type: 'SHOP_DONE' });
  engine.handleAction('p3', { type: 'SHOP_DONE' });
  engine.handleAction('p4', { type: 'SHOP_DONE' });
  return engine;
}

describe('双人组队玩法 (team_2v2) 核心规则', () => {
  it('校验 4/6/8 人分队规则并支持均衡分配队伍', () => {
    const three = makeSlots(3);
    expect(validateTeam2v2Roster(three).ok).toBe(false);

    const four = makeSlots(4);
    autoAssignBalancedTeams(four, false);
    expect(validateTeam2v2Roster(four)).toEqual({ ok: true, teamCount: 2 });

    const six = makeSlots(6);
    autoAssignBalancedTeams(six, false);
    expect(validateTeam2v2Roster(six)).toEqual({ ok: true, teamCount: 3 });

    four[3].teamId = 'red';
    expect(validateTeam2v2Roster(four).ok).toBe(false);
  });

  it('商店队内转账支援、香蕉皮/互坑友伤免疫及队友战术换位', () => {
    const slots: RoomSlot[] = makeSlots(4).map((s, idx) => ({
      ...s,
      teamId: idx % 2 === 0 ? 'red' : 'blue',
    }));
    const state = GameEngine.createInitialState(slots, {
      ...DEFAULT_GAME_CONFIG,
      teamMode: 'team_2v2',
      randomTurnOrder: false,
      dynamicMap: false,
      startingCash: 800,
    });
    const engine = new GameEngine(state);

    const trRes = engine.handleAction('p1', { type: 'TEAM_TRANSFER_CASH' });
    expect(trRes.ok).toBe(true);
    expect(engine.state.players[0].cash).toBe(800 - TEAM_SHOP_TRANSFER_CASH);
    expect(engine.state.players[2].cash).toBe(800 + TEAM_SHOP_TRANSFER_CASH);
    expect(engine.state.teamBonds?.red?.energy).toBe(TEAM_BOND_GAIN_SHOP_TRANSFER);

    engine.handleAction('p1', { type: 'SHOP_DONE' });
    engine.handleAction('p2', { type: 'SHOP_DONE' });
    engine.handleAction('p3', { type: 'SHOP_DONE' });
    engine.handleAction('p4', { type: 'SHOP_DONE' });

    engine.state.players[0].tacticCards = [
      { instanceId: 'ban_1', itemId: 'item_banana_trap', durability: 1, maxDurability: 1, acquiredRound: 1 },
      { instanceId: 'horn_1', itemId: 'item_gust_horn', durability: 1, maxDurability: 1, acquiredRound: 1 },
    ];
    expect(engine.handleAction('p1', { type: 'USE_ITEM', instanceId: 'ban_1', targetNodeIndex: 4 }).ok).toBe(true);
    expect(engine.handleAction('p1', { type: 'USE_ITEM', instanceId: 'horn_1', targetPlayerId: 'p3' }).ok).toBe(false);

    engine.state.currentPlayerIndex = 2;
    engine.state.players[2].position = 2;
    const stepEngine = new GameEngine(engine.state, () => 0.49);
    stepEngine.handleAction('p3', { type: 'ROLL_DICE', mode: 'sprint' });
    expect(stepEngine.state.nodes[4].trap?.ownerId).toBe('p1');

    engine.state.phase = 'TURN_ACTION';
    engine.state.currentPlayerIndex = 0;
    engine.state.players[0].usedActiveThisTurn = false;
    engine.state.players[0].position = 4;
    engine.state.players[2].position = 14;
    engine.state.players[2].inventory = [
      { instanceId: 'doll_ally', itemId: 'item_substitute_doll', durability: 1, maxDurability: 1, acquiredRound: 1 },
    ];
    engine.state.players[0].tacticCards = [
      { instanceId: 'swap_1', itemId: 'item_swap_scroll', durability: 1, maxDurability: 1, acquiredRound: 1 },
    ];
    const swapRes = engine.handleAction('p1', { type: 'USE_ITEM', instanceId: 'swap_1', targetPlayerId: 'p3' });
    expect(swapRes.ok).toBe(true);
    expect(engine.state.players[0].position).toBe(14);
    expect(engine.state.players[2].position).toBe(4);
    expect(engine.state.players[2].inventory.length).toBe(1);
    expect(engine.state.currentPlayerIndex).toBe(1);
  });

  it('同格双人集结鼓舞、6格内借装援护与超距拦截', () => {
    const engine = createTeam2v2Engine({}, () => 0);

    engine.state.nodes[2].type = 'treasure';
    engine.state.nodes[2].treasureCash = 100;
    engine.state.players[0].position = 1;
    engine.state.players[2].position = 2;
    const p1CashBefore = engine.state.players[0].cash;
    const p3CashBefore = engine.state.players[2].cash;

    engine.handleAction('p1', { type: 'ROLL_DICE', mode: 'steady' });
    expect(engine.state.phase).toBe('ALLY_MEET_DECISION');
    expect(engine.handleAction('p1', { type: 'RESOLVE_ALLY_MEET', choice: 'inspire' }).ok).toBe(true);
    expect(engine.state.players[0].cash).toBe(p1CashBefore + TEAM_ALLY_MEET_INSPIRE_CASH + 100);
    expect(engine.state.players[2].cash).toBe(p3CashBefore + TEAM_ALLY_MEET_INSPIRE_CASH);
    expect(engine.state.teamBonds?.red?.energy).toBe(TEAM_BOND_GAIN_ALLY_MEET);

    const hzNode = engine.state.nodes.find((n) => n.index > 3 && n.type === 'hazard' && n.hazardId)!;
    const hz = HAZARD_EVENT_MAP[hzNode.hazardId!];
    const matchItem = Object.values(SHOP_ITEM_MAP).find((it) => it.countersTags?.includes(hz.tag))!;

    engine.state.phase = 'HAZARD_DECISION';
    engine.state.pendingAction = {
      type: 'HAZARD_DECISION',
      playerId: 'p1',
      nodeIndex: hzNode.index,
      hazardId: hz.id,
      chainDepth: 0,
    };
    engine.state.players[0].position = hzNode.index;
    engine.state.players[0].inventory = [];
    engine.state.players[2].inventory = [
      { instanceId: 'ally_shield', itemId: matchItem.id, durability: 2, maxDurability: 2, acquiredRound: 1 },
    ];

    engine.state.players[2].position = hzNode.index + 10;
    const farRes = engine.handleAction('p1', {
      type: 'RESOLVE_HAZARD',
      useInstanceId: 'ally_shield',
      mode: 'ally_assist',
    });
    expect(farRes.ok).toBe(false);

    engine.state.players[2].position = Math.max(0, hzNode.index - 4);
    const p3BeforeAssist = engine.state.players[2].cash;
    const okAssist = engine.handleAction('p1', {
      type: 'RESOLVE_HAZARD',
      useInstanceId: 'ally_shield',
      mode: 'ally_assist',
    });
    expect(okAssist.ok).toBe(true);
    expect(engine.state.players[2].cash).toBe(p3BeforeAssist + TEAM_ASSIST_REWARD_CASH);
    expect(engine.state.players[2].inventory[0].durability).toBe(1);
    expect(engine.state.teamBonds?.red?.energy).toBe(TEAM_BOND_GAIN_ALLY_MEET + TEAM_BOND_GAIN_ASSIST);
  });

  it('双人全员冲线：先到进入先驱守望，掷助推骰助队友冲线后全队获胜', () => {
    const engine = createTeam2v2Engine({}, () => 0.99);
    const finishIdx = engine.state.finishIndex;

    engine.state.players[0].position = finishIdx - 1;
    engine.state.players[2].position = finishIdx - 2;
    engine.state.currentPlayerIndex = 0;

    engine.handleAction('p1', { type: 'ROLL_DICE', mode: 'sprint' });
    expect(engine.state.phase).not.toBe('GAME_OVER');
    expect(engine.state.players[0].finishedAtFinish).toBe(true);

    engine.state.currentPlayerIndex = 3;
    engine.state.players[3].position = 4;
    engine.state.nodes[5].type = 'treasure';
    engine.state.nodes[5].treasureCash = 50;
    engine.state.phase = 'TURN_ACTION';
    new GameEngine(engine.state, () => 0).handleAction('p4', { type: 'ROLL_DICE', mode: 'steady' });

    expect(engine.state.phase).toBe('PIONEER_ASSIST');
    expect(engine.state.pendingAction).toEqual({
      type: 'PIONEER_ASSIST',
      playerId: 'p1',
      teammateId: 'p3',
    });

    const pioneerRes = new GameEngine(engine.state, () => 0.99).handleAction('p1', {
      type: 'RESOLVE_PIONEER_ASSIST',
      choice: 'boost_roll',
    });
    expect(pioneerRes.ok).toBe(true);
    expect(engine.state.phase).toBe('GAME_OVER');
    expect(engine.state.winnerTeamId).toBe('red');
  });

  it('满 100 羁绊释放合体技：结界自动挡灾、疾风牵引拉人与公会空投', () => {
    const engine = createTeam2v2Engine({}, () => 0.5);
    engine.state.teamBonds!.red = { energy: TEAM_BOND_MAX, shieldCount: 0, usedCount: 0 };

    expect(engine.handleAction('p1', { type: 'TEAM_ULTIMATE', kind: 'team_shield' }).ok).toBe(true);
    expect(engine.state.teamBonds!.red.shieldCount).toBe(2);
    expect(engine.state.teamBonds!.red.energy).toBe(0);

    const hzNode = engine.state.nodes.find(
      (n) => n.index > 3 && n.type === 'hazard' && n.hazardId && HAZARD_EVENT_MAP[n.hazardId].dangerLevel <= 2
    )!;
    engine.state.players[0].position = hzNode.index - 1;
    const shieldEngine = new GameEngine(engine.state, () => 0);
    shieldEngine.handleAction('p1', { type: 'ROLL_DICE', mode: 'steady' });
    expect(shieldEngine.state.teamBonds!.red!.shieldCount).toBe(1);
    expect(shieldEngine.state.phase).toBe('TURN_ACTION');

    engine.state.currentPlayerIndex = 0;
    engine.state.phase = 'TURN_ACTION';
    engine.state.teamBonds!.red!.energy = TEAM_BOND_MAX;
    engine.state.players[0].position = 20;
    engine.state.players[2].position = 2;
    expect(engine.handleAction('p1', { type: 'TEAM_ULTIMATE', kind: 'wind_pull' }).ok).toBe(true);
    expect(engine.state.players[2].position).toBe(20 - TEAM_ULTIMATE_PULL_BEHIND_STEPS);

    engine.state.teamBonds!.red!.energy = TEAM_BOND_MAX;
    const cash1 = engine.state.players[0].cash;
    const cash3 = engine.state.players[2].cash;
    expect(engine.handleAction('p1', { type: 'TEAM_ULTIMATE', kind: 'supply_drop' }).ok).toBe(true);
    expect(engine.state.players[0].cash).toBe(cash1 + TEAM_ULTIMATE_SUPPLY_CASH);
    expect(engine.state.players[2].cash).toBe(cash3 + TEAM_ULTIMATE_SUPPLY_CASH);
    expect(engine.state.players[0].tacticCards.length).toBeGreaterThanOrEqual(1);
  });

  it('4 AI 双人组队 2v2 全流程协同自动完赛不卡死', () => {
    let s = 13579;
    const detRng = () => {
      s = (s * 1664525 + 1013904223) % 4294967296;
      return s / 4294967296;
    };
    const slots = makeSlots(4, true).map((slot, idx) => ({
      ...slot,
      teamId: (idx % 2 === 0 ? 'red' : 'blue') as 'red' | 'blue',
    }));
    const state = GameEngine.createInitialState(
      slots,
      {
        ...DEFAULT_GAME_CONFIG,
        teamMode: 'team_2v2',
        teamWinRule: 'both_finish',
        boardLength: 40,
        maxRounds: 30,
        enableRiskBranches: true,
        enablePushLuck: true,
      },
      { seed: 303, rng: detRng }
    );
    const engine = new GameEngine(state, detRng);

    let steps = 0;
    while (engine.state.phase !== 'GAME_OVER' && steps < 4000) {
      const decision = AIController.decideAction(engine.state);
      expect(decision).not.toBeNull();
      const res = engine.handleAction(decision!.playerId, decision!.action);
      expect(res.ok).toBe(true);
      steps++;
    }

    expect(engine.state.phase).toBe('GAME_OVER');
    expect(engine.state.winnerTeamId).not.toBeNull();
  });

  it('搏命硬闯成功前冲 1 格应发出 lastFlight 与 lastFlightBatch（先锁起飞点再飞）', () => {
    const engine = createReadyEngine(undefined, () => 0.99);
    const p1 = engine.state.players[0];
    const hz = Object.values(HAZARD_EVENT_MAP).find((h) => h.dangerLevel === 1)!;
    const hazardIdx = 6;
    engine.state.nodes[hazardIdx] = {
      ...engine.state.nodes[hazardIdx],
      type: 'hazard',
      hazardId: hz.id,
      revealed: true,
    };
    p1.position = hazardIdx;
    engine.state.phase = 'HAZARD_DECISION';
    engine.state.pendingAction = {
      type: 'HAZARD_DECISION',
      playerId: p1.id,
      nodeIndex: hazardIdx,
      hazardId: hz.id,
      chainDepth: 0,
    };

    const res = engine.handleAction(p1.id, { type: 'RESOLVE_HAZARD', useInstanceId: null, mode: 'gamble' });
    expect(res.ok).toBe(true);
    expect(p1.position).toBe(hazardIdx + 1);
    expect(engine.state.lastFlight).not.toBeNull();
    expect(engine.state.lastFlight!.fromIndex).toBe(hazardIdx);
    expect(engine.state.lastFlight!.toIndex).toBe(hazardIdx + 1);
    expect(engine.state.lastFlightBatch?.length).toBe(1);
    expect(engine.state.lastFlightBatch![0].seq).toBe(engine.state.lastFlight!.seq);
  });

  it('单次动作触发多段位移（滑翔伞越格接风洞捷径）应按 seq 升序记录完整 lastFlightBatch', () => {
    const engine = createReadyEngine({ enableShortcuts: true, chainTrigger: true }, () => 0.99);
    const p1 = engine.state.players[0];
    const hazardIdx = 8;
    const shortcutIdx = 9;
    const shortcutTarget = 16;

    engine.state.nodes[hazardIdx] = {
      ...engine.state.nodes[hazardIdx],
      type: 'hazard',
      hazardId: Object.values(HAZARD_EVENT_MAP)[0].id,
      revealed: true,
      nextIndex: shortcutIdx,
    };
    engine.state.nodes[shortcutIdx] = {
      ...engine.state.nodes[shortcutIdx],
      type: 'shortcut_up',
      slideTargetIndex: shortcutTarget,
      nextIndex: shortcutIdx + 1,
    };
    engine.state.nodes[shortcutTarget] = {
      ...engine.state.nodes[shortcutTarget],
      type: 'checkpoint',
    };

    p1.position = 5;
    p1.activeRollBuffs.glideSkip = true;
    p1.activeRollBuffs.remoteDiceValue = 3;

    const res = engine.handleAction(p1.id, { type: 'ROLL_DICE', mode: 'steady' });
    expect(res.ok).toBe(true);
    expect(p1.position).toBe(shortcutTarget);

    const batch = engine.state.lastFlightBatch ?? [];
    expect(batch.length).toBe(2);
    expect(batch[0].kind).toBe('glide');
    expect(batch[0].fromIndex).toBe(hazardIdx);
    expect(batch[0].toIndex).toBe(shortcutIdx);
    expect(batch[1].kind).toBe('shortcut_up');
    expect(batch[1].fromIndex).toBe(shortcutIdx);
    expect(batch[1].toIndex).toBe(shortcutTarget);
    expect(batch[1].seq).toBeGreaterThan(batch[0].seq);
    expect(engine.state.lastFlight?.seq).toBe(batch[1].seq);
  });

  it('空间错位卷轴应受射程上限、终点保护区与已登顶拦截，且换位后直接结束回合', () => {
    const engine = createReadyEngine({ boardLength: 40 });
    const p1 = engine.state.players[0];
    const p2 = engine.state.players[1];
    const finishIdx = engine.state.finishIndex;
    p1.tacticCards = [
      { instanceId: 'swap_test', itemId: 'item_swap_scroll', durability: 1, maxDurability: 1, acquiredRound: 1 },
    ];

    // 1. 已登顶或处于终点格不可换
    p1.position = finishIdx - 10;
    p2.position = finishIdx;
    p2.finishedAtFinish = true;
    expect(
      engine.handleAction(p1.id, { type: 'USE_ITEM', instanceId: 'swap_test', targetPlayerId: p2.id }).ok
    ).toBe(false);

    // 2. 进入终点保护区（距终点 <= SWAP_FINISH_SAFE_ZONE）不可换
    p2.finishedAtFinish = false;
    p2.position = finishIdx - SWAP_FINISH_SAFE_ZONE;
    p1.position = finishIdx - SWAP_FINISH_SAFE_ZONE - 5;
    const safeZoneRes = engine.handleAction(p1.id, {
      type: 'USE_ITEM',
      instanceId: 'swap_test',
      targetPlayerId: p2.id,
    });
    expect(safeZoneRes.ok).toBe(false);
    expect(safeZoneRes.error).toContain('保护区');

    // 3. 超出最大射程 SWAP_SCROLL_MAX_DISTANCE 不可换
    p1.position = 2;
    p2.position = 2 + SWAP_SCROLL_MAX_DISTANCE + 3;
    const rangeRes = engine.handleAction(p1.id, {
      type: 'USE_ITEM',
      instanceId: 'swap_test',
      targetPlayerId: p2.id,
    });
    expect(rangeRes.ok).toBe(false);
    expect(rangeRes.error).toContain('射程');

    // 4. 合法射程且不在保护区内换位成功，并直接推进回合（无法继续掷骰）
    p1.position = 5;
    p2.position = 15;
    const okRes = engine.handleAction(p1.id, {
      type: 'USE_ITEM',
      instanceId: 'swap_test',
      targetPlayerId: p2.id,
    });
    expect(okRes.ok).toBe(true);
    expect(p1.position).toBe(15);
    expect(p2.position).toBe(5);
    expect(engine.state.currentPlayerIndex).toBe(1);
    expect(engine.handleAction(p1.id, { type: 'ROLL_DICE', mode: 'sprint' }).ok).toBe(false);
  });

  it('奇遇星辰移位应保护已登顶/终点冲刺区玩家与队友，改为星光前冲追赶', () => {
    const astralIdx = FATE_EVENTS.findIndex((ev) => ev.effectKind === 'swap_with_leader');
    expect(astralIdx).toBeGreaterThanOrEqual(0);
    const rngPickAstral = () => (astralIdx + 0.1) / FATE_EVENTS.length;

    const engine = createTeam2v2Engine({ boardLength: 40 }, rngPickAstral);
    const p1 = engine.state.players[0]; // red
    const p2 = engine.state.players[1]; // blue
    const p3 = engine.state.players[2]; // red (p1 队友)
    const finishIdx = engine.state.finishIndex;

    // p2 已登顶或处于终点冲刺区；p3 队友也领先很多，但都不应被星辰移位强换
    p2.position = finishIdx;
    p2.finishedAtFinish = true;
    p3.position = finishIdx - 2;
    p1.position = 5;

    const fateNodeIdx = 6;
    engine.state.nodes[fateNodeIdx] = {
      ...engine.state.nodes[fateNodeIdx],
      type: 'fate',
      nextIndex: 7,
    };
    p1.activeRollBuffs.remoteDiceValue = 1;

    const res = engine.handleAction(p1.id, { type: 'ROLL_DICE', mode: 'steady' });
    expect(res.ok).toBe(true);
    expect(p2.position).toBe(finishIdx);
    expect(p3.position).toBe(finishIdx - 2);
    expect(p1.position).toBe(fateNodeIdx + FATE_STAR_CHASE_STEPS);
    expect(engine.state.lastFlight?.kind).toBe('shortcut_up');
  });
});
