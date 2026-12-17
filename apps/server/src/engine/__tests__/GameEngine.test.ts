import { describe, expect, it } from 'vitest';
import {
  BRIBE_RETREAT_STEPS,
  COLLISION_KICK_STEPS,
  COLLISION_STEAL_CASH,
  DEFAULT_GAME_CONFIG,
  HAZARD_EVENT_MAP,
  PLAYER_COLORS,
  RISK_BRANCH_BONUS_MULTIPLIER,
  SHOP_ITEM_MAP,
  SHOP_REFRESH_COST,
  computeBribeRequirement,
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
