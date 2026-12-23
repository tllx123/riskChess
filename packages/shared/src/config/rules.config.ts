import type {
  AIPersonality,
  BlessingDef,
  BlessingId,
  FinishRule,
  GameConfig,
  GameConfigPreset,
  HazardVisibilityMode,
  PenaltyMode,
  ShopTimingMode,
  SlideDensity,
  TeamId,
  TeamMode,
  TeamWinRule,
} from '../types.js';
import { TEAM_IDS, TEAM_META } from './theme.config.js';

/** 游戏核心数值与动画常量（集中声明，避免魔法数字散落） */
export const MAX_PLAYERS_PER_ROOM = 8;
export const MIN_PLAYERS_TO_START = 2;
export const MAX_CHAIN_DEPTH = 4;
export const BANANA_RETREAT_STEPS = 3;
export const GUST_HORN_RETREAT_STEPS = 3;
export const WEB_BOLA_STEP_CAP = 2;
export const WIND_SCROLL_BONUS_STEPS = 3;
export const CHRONO_ANCHOR_RETREAT_STEPS = 2;
export const LAND_SHOP_BONUS_DISCOUNT = 1; // 停靠/路过原价 1.0
export const MAX_LOG_HISTORY = 120;

/** 独立战术秘卡槽上限 */
export const TACTIC_SLOT_LIMIT = 2;

/** 专项防护装最大携带件数（无论背包总容量为多少，均固定最多 3 件，剩余格位留给保命神器） */
export const MAX_DEFENSE_EQUIPPED = 3;

/** 肉鸽动态刷新商店常量 */
export const SHOP_REFRESH_COST = 50;
export const SHOP_MAX_REFRESHES = 2;
export const SHOP_DISCOUNT_RATE = 0.7;

/** 同格碰撞搞事常量 */
export const COLLISION_KICK_STEPS = 3;
export const COLLISION_STEAL_CASH = 140;

/** 危机搏命硬闯所需最小骰点与破财买命规则（按危险星级与进度阶梯加价） */
export const GAMBLE_SUCCESS_MIN_ROLL: Record<1 | 2 | 3, number> = {
  1: 4,
  2: 5,
  3: 6,
};
export const BRIBE_COST_BY_DANGER: Record<1 | 2 | 3, number> = {
  1: 180,
  2: 300,
  3: 420,
};
export const BRIBE_RETREAT_STEPS = 3;

/** 买命进度阶梯：越接近终点买命代价越高，中后段必须额外丢弃 1 件装备 */
export interface BribeProgressTier {
  minProgress: number;
  extraCash: number;
  requireDropItem: boolean;
  label: string;
}

export const BRIBE_PROGRESS_TIERS: BribeProgressTier[] = [
  { minProgress: 0, extraCash: 0, requireDropItem: false, label: '前段基础费' },
  { minProgress: 0.35, extraCash: 250, requireDropItem: true, label: '中段加价+必弃装' },
  { minProgress: 0.65, extraCash: 500, requireDropItem: true, label: '终段高价+必弃装' },
];

export interface BribeRequirement {
  baseCost: number;
  extraCash: number;
  cashCost: number;
  requireDropItem: boolean;
  retreatSteps: number;
  tierLabel: string;
}

/** 根据危机星级与当前格所在棋盘进度（0~1）计算本次破财买命的全部代价 */
export function computeBribeRequirement(
  dangerLevel: 1 | 2 | 3,
  progressRatio: number
): BribeRequirement {
  const clamped = Math.max(0, Math.min(1, progressRatio));
  let matched = BRIBE_PROGRESS_TIERS[0];
  for (const tier of BRIBE_PROGRESS_TIERS) {
    if (clamped >= tier.minProgress) {
      matched = tier;
    }
  }
  const baseCost = BRIBE_COST_BY_DANGER[dangerLevel];
  return {
    baseCost,
    extraCash: matched.extraCash,
    cashCost: baseCost + matched.extraCash,
    requireDropItem: matched.requireDropItem,
    retreatSteps: BRIBE_RETREAT_STEPS,
    tierLabel: matched.label,
  };
}

/** 秘境险道特殊高压机制常量 */
export const RISK_BRANCH_DURABILITY_COST = 2;
export const RISK_BRANCH_BONUS_MULTIPLIER = 1.5;
export const RISK_BRANCH_FORBID_BRIBE = true;

/** 贪心连掷赏罚常量 */
export const PUSH_LUCK_BONUS_CASH = 100;
export const PUSH_LUCK_FAIL_PENALTY_CASH = 100;

/** 危机连击、第一名悬赏、复仇疾行与开局秘境祝福常量 */
export const HAZARD_STREAK_BONUS_PER_STACK = 40;
export const HAZARD_STREAK_MAX_STACK = 4;
export const LEADER_BOUNTY_MIN_LEAD = 4;
export const LEADER_BOUNTY_REWARD_CASH = 150;
export const REVENGE_MIN_PROGRESS_RANK = 10;
export const REVENGE_TURNS_GRANTED = 2;
export const REVENGE_BONUS_STEPS = 2;
export const GAMBLER_SOUL_EXTRA_BONUS = 80;
export const ROAD_BULLY_EXTRA_CASH = 70;
export const ROAD_BULLY_EXTRA_KICK = 1;
export const SHADOW_MERCHANT_BRIBE_DISCOUNT = 0.7;

/** 4 大开局肉鸽秘境祝福定义 */
export const BLESSINGS: BlessingDef[] = [
  {
    id: 'gambler_soul',
    name: '赌徒之魂',
    emoji: '🎲',
    tagline: '生死骰 +1 点 · 搏命赢额外 +80 金',
    description: '搏命硬闯掷出的生死骰点数 +1（上限 6 点），且搏命成功时额外赢得 80 金币。',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-400',
  },
  {
    id: 'bounty_hunter',
    name: '赏金猎人',
    emoji: '🔥',
    tagline: '危机连击赏金翻倍（每层 +80 金）',
    description: '连续化解危机叠加的连击赏金翻倍，滚雪球赚金速度极快。',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-400',
  },
  {
    id: 'road_bully',
    name: '暴躁路霸',
    emoji: '💥',
    tagline: '同格碰撞双效触发（踹飞顺手劫财）',
    description: '同格狭路相逢时，选踹飞额外抢 70 金，选劫财额外把对手踹退 1 格。',
    badgeClass: 'bg-orange-100 text-orange-900 border-orange-400',
  },
  {
    id: 'shadow_merchant',
    name: '暗影商贩',
    emoji: '🕶️',
    tagline: '每次进店首刷免费 · 买命打 7 折',
    description: '每次进入商店首次刷新货架免费，且遭遇危机破财买命的金币费用享 7 折优惠。',
    badgeClass: 'bg-violet-100 text-violet-900 border-violet-400',
  },
];

export const BLESSING_MAP: Record<BlessingId, BlessingDef> = Object.fromEntries(
  BLESSINGS.map((b) => [b.id, b])
) as Record<BlessingId, BlessingDef>;

/** 棋盘前方危机雷达扫描格数 */
export const HAZARD_RADAR_LOOKAHEAD = 15;

/** 空间错位卷轴与星辰移位防偷鸡平衡常量 */
export const SWAP_SCROLL_MAX_DISTANCE = 12;
export const SWAP_FINISH_SAFE_ZONE = 8;
export const FATE_STAR_CHASE_STEPS = 8;

/** 双人组队核心协同常量 */
export const TEAM_ASSIST_MAX_DISTANCE = 6;
export const TEAM_ASSIST_REWARD_CASH = 80;
export const TEAM_ALLY_MEET_INSPIRE_CASH = 100;
export const TEAM_ALLY_MEET_INSPIRE_STEPS = 1;
export const TEAM_SHOP_TRANSFER_CASH = 150;
export const TEAM_SHOP_MAX_TRANSFERS = 2;
export const TEAM_PIONEER_CASH_GRANT = 180;
export const TEAM_PIONEER_ROLL_MIN = 1;
export const TEAM_PIONEER_ROLL_MAX = 3;
export const TEAM_BOND_MAX = 100;
export const TEAM_BOND_GAIN_ASSIST = 30;
export const TEAM_BOND_GAIN_ALLY_MEET = 25;
export const TEAM_BOND_GAIN_SHORTCUT = 15;
export const TEAM_BOND_GAIN_FINISH_FIRST = 25;
export const TEAM_BOND_GAIN_PIONEER = 15;
export const TEAM_BOND_GAIN_SHOP_TRANSFER = 10;
export const TEAM_BOND_GAIN_HAZARD_COUNTER = 10;
export const TEAM_ULTIMATE_SUPPLY_CASH = 300;
export const TEAM_ULTIMATE_PULL_BEHIND_STEPS = 2;

/** 默认对局规则配置 */
export const DEFAULT_GAME_CONFIG: GameConfig = {
  teamMode: 'ffa',
  teamWinRule: 'both_finish',
  startingCash: 800,
  restartSubsidy: 350,
  inventoryLimit: 4,
  sellRefundRate: 0.6,
  anywhereShopMarkup: 1.25,
  boardLength: 60,
  dynamicMap: true,
  shopTiming: 'pass_or_land',
  penaltyMode: 'return_start',
  hazardVisibility: 'open',
  finishRule: 'overshoot_win',
  slideDensity: 'medium',
  enableShortcuts: true,
  chainTrigger: false,
  enableSabotageItems: true,
  enableRiskBranches: true,
  enablePushLuck: true,
  enableBlessings: true,
  enableComebackMechanics: true,
  randomTurnOrder: true,
  maxRounds: 0,
  aiSpeed: 1,
  turnTimeoutSeconds: 0,
};

/** 4 套房主一键玩法预设 */
export const GAME_CONFIG_PRESETS: GameConfigPreset[] = [
  {
    id: 'classic_adventure',
    name: '标准秘境探险',
    emoji: '🧭',
    tagline: '4大危机博弈 + 险道岔路 + 贪心连掷 + 动态肉鸽商店',
    badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    config: {
      startingCash: 800,
      restartSubsidy: 350,
      inventoryLimit: 4,
      boardLength: 60,
      shopTiming: 'pass_or_land',
      penaltyMode: 'return_start',
      hazardVisibility: 'open',
      finishRule: 'overshoot_win',
      slideDensity: 'medium',
      enableShortcuts: true,
      chainTrigger: false,
      enableSabotageItems: true,
      enableRiskBranches: true,
      enablePushLuck: true,
      enableBlessings: true,
      enableComebackMechanics: true,
    },
  },
  {
    id: 'hell_pressure',
    name: '血压地狱模式',
    emoji: '🔥',
    tagline: '全盲盒未知危机 + 高密滑梯 + 险道岔路 + 精准踩终点',
    badgeColor: 'bg-rose-100 text-rose-800 border-rose-300',
    config: {
      startingCash: 700,
      restartSubsidy: 250,
      inventoryLimit: 4,
      boardLength: 60,
      shopTiming: 'land_only',
      penaltyMode: 'return_start',
      hazardVisibility: 'blind',
      finishRule: 'exact_bounce',
      slideDensity: 'high',
      enableShortcuts: true,
      chainTrigger: true,
      enableSabotageItems: true,
      enableRiskBranches: true,
      enablePushLuck: true,
      enableBlessings: true,
      enableComebackMechanics: true,
    },
  },
  {
    id: 'turbo_sprint',
    name: '极速狂飙爽局',
    emoji: '⚡',
    tagline: '40格短途 + 1600高额启动资金 + 随时网购 + 营地存档',
    badgeColor: 'bg-sky-100 text-sky-800 border-sky-300',
    config: {
      startingCash: 1600,
      restartSubsidy: 500,
      inventoryLimit: 5,
      boardLength: 40,
      shopTiming: 'anywhere',
      anywhereShopMarkup: 1.15,
      penaltyMode: 'checkpoint',
      hazardVisibility: 'open',
      finishRule: 'overshoot_win',
      slideDensity: 'low',
      enableShortcuts: true,
      chainTrigger: false,
      enableSabotageItems: true,
      enableRiskBranches: true,
      enablePushLuck: true,
      enableBlessings: true,
      enableComebackMechanics: true,
    },
  },
  {
    id: 'pure_strategy',
    name: '纯粹配装竞速',
    emoji: '🛡️',
    tagline: '关闭互坑战术卡，纯靠险道博弈、道具配比与风险赌骰',
    badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
    config: {
      startingCash: 1000,
      restartSubsidy: 350,
      inventoryLimit: 5,
      boardLength: 60,
      shopTiming: 'pass_or_land',
      penaltyMode: 'tiered',
      hazardVisibility: 'open',
      finishRule: 'overshoot_win',
      slideDensity: 'medium',
      enableShortcuts: true,
      chainTrigger: false,
      enableSabotageItems: false,
      enableRiskBranches: true,
      enablePushLuck: true,
      enableBlessings: false,
      enableComebackMechanics: false,
    },
  },
  {
    id: 'team_coop',
    name: '双人秘境协战',
    emoji: '🤝',
    tagline: '2人成队联防借装 + 同格集结 + 羁绊合体技 + 双人冲线',
    badgeColor: 'bg-indigo-100 text-indigo-800 border-indigo-300',
    config: {
      teamMode: 'team_2v2',
      teamWinRule: 'both_finish',
      startingCash: 800,
      restartSubsidy: 350,
      inventoryLimit: 4,
      boardLength: 60,
      shopTiming: 'pass_or_land',
      penaltyMode: 'return_start',
      hazardVisibility: 'open',
      finishRule: 'overshoot_win',
      slideDensity: 'medium',
      enableShortcuts: true,
      chainTrigger: false,
      enableSabotageItems: true,
      enableRiskBranches: true,
      enablePushLuck: true,
      enableBlessings: true,
      enableComebackMechanics: true,
    },
  },
];

/** AI 探险性格元数据 */
export const AI_PERSONALITY_META: Record<
  AIPersonality,
  { label: string; emoji: string; badgeClass: string; desc: string }
> = {
  steady: {
    label: '稳健囤货派',
    emoji: '🛡️',
    badgeClass: 'bg-emerald-100 text-emerald-800',
    desc: '优先扫光前方明牌危机的克制装备与保命钩爪',
  },
  gambler: {
    label: '极限赌徒派',
    emoji: '🎲',
    badgeClass: 'bg-violet-100 text-violet-800',
    desc: '热衷买双骰靴、遥控骰和加速卷轴搏高速反超',
  },
  trickster: {
    label: '整蛊猎手派',
    emoji: '🦊',
    badgeClass: 'bg-rose-100 text-rose-800',
    desc: '紧盯第一名，狂买香蕉皮、飞狐与换位卷轴搞破坏',
  },
};

export const SHOP_TIMING_LABELS: Record<ShopTimingMode, { name: string; desc: string }> = {
  pass_or_land: {
    name: '开局 + 路过/停靠商店',
    desc: '默认玩法：出发前买一次，途经或停在商店格可随时停下补货',
  },
  land_only: {
    name: '开局 + 仅精确停靠商店',
    desc: '硬核限制：必须刚好踩中商店格或回原点才能进店',
  },
  anywhere: {
    name: '随时随地远程网购',
    desc: '每回合掷骰前都能打开秘境商城（局外远程下单需支付溢价）',
  },
};

export const PENALTY_MODE_LABELS: Record<PenaltyMode, { name: string; desc: string }> = {
  return_start: {
    name: '经典回原点',
    desc: '应对失败直接弹飞回 0 号起点，领东山再起补贴重配装',
  },
  checkpoint: {
    name: '营地存档复活',
    desc: '应对失败退回最近经过的安全营地篝火',
  },
  tiered: {
    name: '危机分级惩罚',
    desc: '1星危仅扣金退格，2~3星高危直接遣返回原点',
  },
};

export const HAZARD_VISIBILITY_LABELS: Record<HazardVisibilityMode, { name: string; desc: string }> = {
  open: {
    name: '明牌预判',
    desc: '默认：直接显示全图所有意外事件图标，进店精准配装',
  },
  semi_fog: {
    name: '半迷雾勘探',
    desc: '仅显示危机大类图标，踩中后揭晓具体星级与名称',
  },
  blind: {
    name: '未知盲盒',
    desc: '所有意外格均显示为神秘问号，踩中瞬间揭晓命运',
  },
};

export const FINISH_RULE_LABELS: Record<FinishRule, { name: string; desc: string }> = {
  overshoot_win: {
    name: '抵达或超出即胜',
    desc: '到达或跨过终点线立即夺冠，节奏爽快',
  },
  exact_bounce: {
    name: '精准踩中终点（超出反弹）',
    desc: '必须刚好踩中终点格，多出的点数往回反弹（高血压）',
  },
};

export const TEAM_MODE_LABELS: Record<TeamMode, { name: string; desc: string }> = {
  ffa: {
    name: '个人混战',
    desc: '2~8 人各自为战，率先冲过终点线即刻夺冠',
  },
  team_2v2: {
    name: '双人组队 (2v2)',
    desc: '4/6/8 人分成 2/3/4 队，队友免疫互坑、6格内可借装援护并共享羁绊合体技',
  },
};

export const TEAM_WIN_RULE_LABELS: Record<TeamWinRule, { name: string; desc: string }> = {
  both_finish: {
    name: '双人全员冲线（先到先驱援护）',
    desc: '推荐：第1人冲线后转为先驱援护队友（助推骰/空投/传装），同队2人全部登顶获胜',
  },
  first_finish: {
    name: '任意一人登顶即全队获胜',
    desc: '快节奏保镖流：1 人护航喂装备与撒陷阱，另 1 人冲线即刻宣布全队获胜',
  },
};

const VALID_TEAM_MODES = new Set<TeamMode>(['ffa', 'team_2v2']);
const VALID_TEAM_WIN_RULES = new Set<TeamWinRule>(['both_finish', 'first_finish']);
const VALID_BOARD_LENGTHS = new Set<number>([40, 60, 80]);
const VALID_SHOP_TIMINGS = new Set<ShopTimingMode>(['pass_or_land', 'land_only', 'anywhere']);
const VALID_PENALTY_MODES = new Set<PenaltyMode>(['return_start', 'checkpoint', 'tiered']);
const VALID_HAZARD_VISIBILITY = new Set<HazardVisibilityMode>(['open', 'semi_fog', 'blind']);
const VALID_FINISH_RULES = new Set<FinishRule>(['overshoot_win', 'exact_bounce']);
const VALID_SLIDE_DENSITIES = new Set<SlideDensity>(['low', 'medium', 'high']);
const VALID_MAX_ROUNDS = new Set<number>([0, 15, 20, 30]);
const VALID_AI_SPEEDS = new Set<number>([1, 1.5, 2, 3]);
const VALID_TIMEOUTS = new Set<number>([0, 30, 45, 60]);

/** 对任意局部规则配置进行范围校验与安全兜底 */
export function sanitizeGameConfig(
  patch?: Partial<GameConfig> | null,
  base: GameConfig = DEFAULT_GAME_CONFIG
): GameConfig {
  const src = patch ?? {};

  const clampNum = (val: unknown, fallback: number, min: number, max: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };

  const boardLengthRaw = Number(src.boardLength ?? base.boardLength);
  const maxRoundsRaw = Number(src.maxRounds ?? base.maxRounds);
  const aiSpeedRaw = Number(src.aiSpeed ?? base.aiSpeed);
  const timeoutRaw = Number(src.turnTimeoutSeconds ?? base.turnTimeoutSeconds);

  return {
    teamMode: VALID_TEAM_MODES.has(src.teamMode as TeamMode)
      ? (src.teamMode as TeamMode)
      : base.teamMode,
    teamWinRule: VALID_TEAM_WIN_RULES.has(src.teamWinRule as TeamWinRule)
      ? (src.teamWinRule as TeamWinRule)
      : base.teamWinRule,
    startingCash: Math.round(clampNum(src.startingCash ?? base.startingCash, base.startingCash, 400, 5000) / 50) * 50,
    restartSubsidy: Math.round(clampNum(src.restartSubsidy ?? base.restartSubsidy, base.restartSubsidy, 0, 1500) / 50) * 50,
    inventoryLimit: Math.round(clampNum(src.inventoryLimit ?? base.inventoryLimit, base.inventoryLimit, 3, 8)),
    sellRefundRate: Number(clampNum(src.sellRefundRate ?? base.sellRefundRate, base.sellRefundRate, 0.4, 0.85).toFixed(2)),
    anywhereShopMarkup: Number(clampNum(src.anywhereShopMarkup ?? base.anywhereShopMarkup, base.anywhereShopMarkup, 1, 1.6).toFixed(2)),
    boardLength: VALID_BOARD_LENGTHS.has(boardLengthRaw) ? (boardLengthRaw as 40 | 60 | 80) : base.boardLength,
    dynamicMap: typeof src.dynamicMap === 'boolean' ? src.dynamicMap : base.dynamicMap,
    shopTiming: VALID_SHOP_TIMINGS.has(src.shopTiming as ShopTimingMode)
      ? (src.shopTiming as ShopTimingMode)
      : base.shopTiming,
    penaltyMode: VALID_PENALTY_MODES.has(src.penaltyMode as PenaltyMode)
      ? (src.penaltyMode as PenaltyMode)
      : base.penaltyMode,
    hazardVisibility: VALID_HAZARD_VISIBILITY.has(src.hazardVisibility as HazardVisibilityMode)
      ? (src.hazardVisibility as HazardVisibilityMode)
      : base.hazardVisibility,
    finishRule: VALID_FINISH_RULES.has(src.finishRule as FinishRule)
      ? (src.finishRule as FinishRule)
      : base.finishRule,
    slideDensity: VALID_SLIDE_DENSITIES.has(src.slideDensity as SlideDensity)
      ? (src.slideDensity as SlideDensity)
      : base.slideDensity,
    enableShortcuts: typeof src.enableShortcuts === 'boolean' ? src.enableShortcuts : base.enableShortcuts,
    chainTrigger: typeof src.chainTrigger === 'boolean' ? src.chainTrigger : base.chainTrigger,
    enableSabotageItems:
      typeof src.enableSabotageItems === 'boolean' ? src.enableSabotageItems : base.enableSabotageItems,
    enableRiskBranches:
      typeof src.enableRiskBranches === 'boolean' ? src.enableRiskBranches : base.enableRiskBranches,
    enablePushLuck:
      typeof src.enablePushLuck === 'boolean' ? src.enablePushLuck : base.enablePushLuck,
    enableBlessings:
      typeof src.enableBlessings === 'boolean' ? src.enableBlessings : base.enableBlessings,
    enableComebackMechanics:
      typeof src.enableComebackMechanics === 'boolean'
        ? src.enableComebackMechanics
        : base.enableComebackMechanics,
    randomTurnOrder: typeof src.randomTurnOrder === 'boolean' ? src.randomTurnOrder : base.randomTurnOrder,
    maxRounds: VALID_MAX_ROUNDS.has(maxRoundsRaw) ? (maxRoundsRaw as 0 | 15 | 20 | 30) : base.maxRounds,
    aiSpeed: VALID_AI_SPEEDS.has(aiSpeedRaw) ? (aiSpeedRaw as 1 | 1.5 | 2 | 3) : base.aiSpeed,
    turnTimeoutSeconds: VALID_TIMEOUTS.has(timeoutRaw)
      ? (timeoutRaw as 0 | 30 | 45 | 60)
      : base.turnTimeoutSeconds,
  };
}

/** 终局按开局玩家人数 (2~8) 动态结算的名次积分表（数组下标 0 对应第 1 名） */
export const RANK_SCORE_BY_PLAYERS: Record<number, number[]> = {
  2: [2],
  3: [4, 1],
  4: [5, 2, 1],
  5: [6, 3, 1],
  6: [8, 4, 2, 1],
  7: [9, 5, 2, 1],
  8: [10, 6, 3, 2, 1],
};

/** 计算某名次与开局人数对应的名次积分 */
export function getRankRewardScore(rank: number, playerCount = 4): number {
  if (rank < 1) return 0;
  const clamped = Math.max(2, Math.min(8, Math.round(playerCount)));
  const arr = RANK_SCORE_BY_PLAYERS[clamped] ?? RANK_SCORE_BY_PLAYERS[8];
  return arr[rank - 1] ?? 0;
}

/** 列出当前开局人数可获积分名次清单 */
export function getRankRewardList(playerCount: number): Array<{ rank: number; score: number }> {
  const clamped = Math.max(2, Math.min(8, Math.round(playerCount)));
  const arr = RANK_SCORE_BY_PLAYERS[clamped] ?? RANK_SCORE_BY_PLAYERS[8];
  return arr.map((score, idx) => ({ rank: idx + 1, score }));
}

/** 固定双人组队模式按活跃队伍数 (2/3/4 队) 结算的团队名次积分表（同队每人同分） */
export const TEAM_RANK_SCORE_BY_TEAMS: Record<number, number[]> = {
  2: [4],
  3: [6, 2],
  4: [8, 4, 1],
};

/** 计算双人组队模式下某队伍名次对应的个人积分（同队共享） */
export function getTeamRankRewardScore(teamRank: number, teamCount = 2): number {
  if (teamRank < 1) return 0;
  const clamped = Math.max(2, Math.min(4, Math.round(teamCount)));
  const arr = TEAM_RANK_SCORE_BY_TEAMS[clamped] ?? TEAM_RANK_SCORE_BY_TEAMS[2];
  return arr[teamRank - 1] ?? 0;
}

/** 列出当前队伍数可获积分名次清单 */
export function getTeamRankRewardList(teamCount: number): Array<{ rank: number; score: number }> {
  const clamped = Math.max(2, Math.min(4, Math.round(teamCount)));
  const arr = TEAM_RANK_SCORE_BY_TEAMS[clamped] ?? TEAM_RANK_SCORE_BY_TEAMS[2];
  return arr.map((score, idx) => ({ rank: idx + 1, score }));
}

/** 根据总人数返回双人组队所需队伍数量（4人->2队，6人->3队，8人->4队） */
export function getRequiredTeamCount(playerCount: number): number {
  if (playerCount <= 4) return 2;
  if (playerCount <= 6) return 3;
  return 4;
}

/** 获取双人组队活跃队伍 ID 列表 */
export function getActiveTeamIds(playerCount: number): TeamId[] {
  return TEAM_IDS.slice(0, getRequiredTeamCount(playerCount));
}

/** 校验双人组队分队是否有效：总人数必须为 4 / 6 / 8 且每队恰好 2 人 */
export function validateTeam2v2Roster(
  slots: Array<{ teamId?: TeamId }>
): { ok: true; teamCount: number } | { ok: false; reason: string } {
  const n = slots.length;
  if (n < 4 || n > 8 || n % 2 !== 0) {
    return {
      ok: false,
      reason: `双人组队需要 4 / 6 / 8 名玩家（当前 ${n} 人，请添加或移除玩家凑成偶数并至少 4 人）`,
    };
  }
  const requiredTeams = getRequiredTeamCount(n);
  const validTeamSet = new Set<TeamId>(TEAM_IDS);
  const counts = new Map<TeamId, number>();

  for (const s of slots) {
    if (!s.teamId || !validTeamSet.has(s.teamId)) {
      return {
        ok: false,
        reason: '存在未分配队伍的玩家，请先完成分队或点击「随机分队」',
      };
    }
    counts.set(s.teamId, (counts.get(s.teamId) ?? 0) + 1);
  }

  if (counts.size !== requiredTeams) {
    return {
      ok: false,
      reason: `当前 ${n} 人需组成 ${requiredTeams} 支队伍（目前有 ${counts.size} 支），请调整分队或点击「随机分队」`,
    };
  }

  for (const [tid, count] of counts.entries()) {
    if (count !== 2) {
      const label = TEAM_META[tid]?.shortName ?? `${tid}队`;
      return {
        ok: false,
        reason: `每支队伍需恰好 2 名玩家（当前${label}有 ${count} 人），请调整分队或点击「随机分队」`,
      };
    }
  }

  return { ok: true, teamCount: requiredTeams };
}

/** 为槽位均衡分配队伍（支持顺序或随机洗牌） */
export function autoAssignBalancedTeams<T extends { teamId?: TeamId }>(
  slots: T[],
  shuffle = false
): void {
  const teamCount = Math.max(2, Math.min(4, Math.ceil(Math.max(4, slots.length) / 2)));
  const activeTeams = TEAM_IDS.slice(0, teamCount);
  const indices = slots.map((_, idx) => idx);
  if (shuffle) {
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
  }
  indices.forEach((slotIdx, order) => {
    slots[slotIdx].teamId = activeTeams[Math.floor(order / 2) % activeTeams.length];
  });
}

export const LEADERBOARD_PERIOD_OPTIONS: Array<{
  value: 'all' | 'today' | 'last7d' | 'thisMonth';
  label: string;
  scoreLabel: string;
}> = [
  { value: 'all', label: '全部时间', scoreLabel: '总积分' },
  { value: 'today', label: '今天', scoreLabel: '今日积分' },
  { value: 'last7d', label: '近七天', scoreLabel: '近7天积分' },
  { value: 'thisMonth', label: '本月', scoreLabel: '本月积分' },
];

export const LEADERBOARD_SORT_OPTIONS: Array<{
  value: 'score' | 'wins' | 'winRate' | 'avgScore' | 'games';
  label: string;
}> = [
  { value: 'score', label: '按积分' },
  { value: 'wins', label: '按冠数' },
  { value: 'winRate', label: '按胜率' },
  { value: 'avgScore', label: '按场均' },
  { value: 'games', label: '按场次' },
];
