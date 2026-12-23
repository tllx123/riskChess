import type { FateCategory, FateEventDef, HazardEventDef, HazardTag } from '../types.js';

/** 4 大核心危机标签视觉与语义元数据 */
export interface HazardTagMeta {
  tag: HazardTag;
  name: string;
  emoji: string;
  color: string;
  pillClass: string;
  hint: string;
}

export const HAZARD_TAG_META: Record<HazardTag, HazardTagMeta> = {
  elemental: {
    tag: 'elemental',
    name: '天灾元素',
    emoji: '🔥',
    color: '#EA580C',
    pillClass: 'bg-orange-100 text-orange-800 border-orange-300',
    hint: '涵盖烈焰、洪水与天雷，需元素抗性类防具',
  },
  toxic: {
    tag: 'toxic',
    name: '毒瘴诅咒',
    emoji: '☠️',
    color: '#7C3AED',
    pillClass: 'bg-purple-100 text-purple-800 border-purple-300',
    hint: '涵盖剧毒孢子与虚空怨灵，需圣光净灵类防具',
  },
  terrain: {
    tag: 'terrain',
    name: '地形机关',
    emoji: '🪨',
    color: '#0284C7',
    pillClass: 'bg-sky-100 text-sky-800 border-sky-300',
    hint: '涵盖塌方落石与冰原险崖，需工程硬甲类防具',
  },
  ambush: {
    tag: 'ambush',
    name: '劫匪伏击',
    emoji: '🏴‍☠️',
    color: '#BE123C',
    pillClass: 'bg-rose-100 text-rose-800 border-rose-300',
    hint: '涵盖盗贼团与赏金路霸，需通行凭证类防具',
  },
};

export const ALL_HAZARD_TAGS: HazardTag[] = Object.keys(HAZARD_TAG_META) as HazardTag[];

/** 24 个奇幻探险意外事件清单（4 大系每系 6 个，1★/2★/3★ 各 2 个） */
export const HAZARD_EVENTS: HazardEventDef[] = [
  // 🔥 1. 天灾元素系（6 个）
  {
    id: 'hz_fire_ember',
    tag: 'elemental',
    title: '火绒林余烬',
    emoji: '🔥',
    dangerLevel: 1,
    successBonusCash: 80,
    tieredPenalty: 'retreat',
    tieredRetreatSteps: 3,
    tieredLoseCash: 80,
    description: '炙热的树冠落下火雨，若无抗性斗篷只能狼狈逃窜。',
  },
  {
    id: 'hz_water_tide',
    tag: 'elemental',
    title: '暗礁涨潮',
    emoji: '🌊',
    dangerLevel: 1,
    successBonusCash: 90,
    tieredPenalty: 'retreat',
    tieredRetreatSteps: 3,
    tieredLoseCash: 90,
    description: '海水淹没了浅滩小径，涉水失败会被暗流冲退。',
  },
  {
    id: 'hz_fire_lava',
    tag: 'elemental',
    title: '赤焰裂谷喷发',
    emoji: '🌋',
    dangerLevel: 2,
    successBonusCash: 130,
    tieredPenalty: 'return_start',
    description: '炽热岩浆突然漫过石桥，没有元素抗性斗篷将被热浪掀回起点！',
  },
  {
    id: 'hz_lightning_strike',
    tag: 'elemental',
    title: '天谴落雷阵',
    emoji: '⚡',
    dangerLevel: 2,
    successBonusCash: 140,
    successBonusSteps: 1,
    tieredPenalty: 'return_start',
    description: '紫电劈落古道，用斗篷引雷成功反能激发出额外 1 格冲刺！',
  },
  {
    id: 'hz_fire_dragon',
    tag: 'elemental',
    title: '炎魔吐息祭坛',
    emoji: '🐉',
    dangerLevel: 3,
    successBonusCash: 190,
    successBonusSteps: 1,
    tieredPenalty: 'return_start',
    description: '远古炎灵苏醒喷吐龙息，成功抵御还可借热流前冲 1 格！',
  },
  {
    id: 'hz_lightning_maelstrom',
    tag: 'elemental',
    title: '星陨风暴眼',
    emoji: '🌪️',
    dangerLevel: 3,
    successBonusCash: 210,
    tieredPenalty: 'return_start',
    description: '暴虐的雷暴龙卷席卷山巅，无元素守护者瞬间被吹回原点。',
  },

  // ☠️ 2. 毒瘴诅咒系（6 个）
  {
    id: 'hz_poison_spore',
    tag: 'toxic',
    title: '幽光毒孢子',
    emoji: '🍄',
    dangerLevel: 1,
    successBonusCash: 85,
    tieredPenalty: 'lose_cash',
    tieredRetreatSteps: 2,
    tieredLoseCash: 110,
    description: '林间蘑菇炸开麻痹孢子，吸入者只得退回医疗。',
  },
  {
    id: 'hz_curse_mirage',
    tag: 'toxic',
    title: '迷魂幻境阵',
    emoji: '🌀',
    dangerLevel: 1,
    successBonusCash: 95,
    tieredPenalty: 'retreat',
    tieredRetreatSteps: 3,
    description: '古老石碑放出迷幻低语，令旅人晕头转向往回走。',
  },
  {
    id: 'hz_poison_miasma',
    tag: 'toxic',
    title: '千瘴腐毒沼',
    emoji: '☠️',
    dangerLevel: 2,
    successBonusCash: 140,
    tieredPenalty: 'return_start',
    description: '墨绿毒雾封锁山谷，未戴净灵面罩者会被毒瘴击昏送回起点。',
  },
  {
    id: 'hz_curse_seal',
    tag: 'toxic',
    title: '虚空传送诅咒',
    emoji: '🔮',
    dangerLevel: 2,
    successBonusCash: 150,
    tieredPenalty: 'return_start',
    description: '地面亮起深紫法阵，没有驱魔护具将被直接放逐回起点！',
  },
  {
    id: 'hz_poison_hydra',
    tag: 'toxic',
    title: '九头蛇毒泉',
    emoji: '🐍',
    dangerLevel: 3,
    successBonusCash: 200,
    tieredPenalty: 'return_start',
    description: '剧毒泉水腐蚀靴底，唯有净灵面罩可安然摘取毒腺悬赏。',
  },
  {
    id: 'hz_curse_reaper',
    tag: 'toxic',
    title: '星殿守门怨灵',
    emoji: '👻',
    dangerLevel: 3,
    successBonusCash: 220,
    successBonusSteps: 1,
    tieredPenalty: 'return_start',
    description: '守护神殿的怨灵索命追魂，净灵后不仅暴富还能顺势前跃 1 格！',
  },

  // 🪨 3. 地形机关系（6 个）
  {
    id: 'hz_rock_pebble',
    tag: 'terrain',
    title: '碎石坡滑落',
    emoji: '🪨',
    dangerLevel: 1,
    successBonusCash: 85,
    tieredPenalty: 'retreat',
    tieredRetreatSteps: 3,
    tieredLoseCash: 80,
    description: '松动的岩壁滚落碎石，幸亏不算太致命。',
  },
  {
    id: 'hz_frost_sheet',
    tag: 'terrain',
    title: '镜面冰原滑道',
    emoji: '🧊',
    dangerLevel: 1,
    successBonusCash: 95,
    tieredPenalty: 'retreat',
    tieredRetreatSteps: 4,
    description: '光滑如镜的千年寒冰，没穿工程冰爪只能一路打滑后退。',
  },
  {
    id: 'hz_rock_collapse',
    tag: 'terrain',
    title: '矿道大塌方',
    emoji: '⛏️',
    dangerLevel: 2,
    successBonusCash: 140,
    tieredPenalty: 'return_start',
    description: '巨岩彻底封死前路，若没有工程硬甲只能绕回起点重来！',
  },
  {
    id: 'hz_terrain_quicksand',
    tag: 'terrain',
    title: '古代流沙翻板',
    emoji: '❄️',
    dangerLevel: 2,
    successBonusCash: 145,
    successBonusSteps: 1,
    tieredPenalty: 'return_start',
    description: '冻土与古代机关连环坍塌，稳住脚跟反能踏板前冲 1 格！',
  },
  {
    id: 'hz_rock_quake',
    tag: 'terrain',
    title: '地脉震裂渊',
    emoji: '🕳️',
    dangerLevel: 3,
    successBonusCash: 200,
    tieredPenalty: 'return_start',
    description: '大地骤然开裂，无工程硬甲防护会连人带包跌回出发地。',
  },
  {
    id: 'hz_frost_avalanche',
    tag: 'terrain',
    title: '冰川大雪崩',
    emoji: '🏔️',
    dangerLevel: 3,
    successBonusCash: 215,
    tieredPenalty: 'return_start',
    description: '雪墙轰鸣倾泻而下，唯有矮人工程硬甲能护住周全。',
  },

  // 🏴‍☠️ 4. 劫匪伏击系（6 个）
  {
    id: 'hz_bandit_toll',
    tag: 'ambush',
    title: '密林哨卡勒索',
    emoji: '🏹',
    dangerLevel: 1,
    successBonusCash: 95,
    tieredPenalty: 'lose_cash',
    tieredRetreatSteps: 2,
    tieredLoseCash: 120,
    description: '一群收保护费的地精强盗拦路，亮出通行证反能收编他们的赃款。',
  },
  {
    id: 'hz_ambush_ninja',
    tag: 'ambush',
    title: '暗影斥候伏击',
    emoji: '🥷',
    dangerLevel: 1,
    successBonusCash: 100,
    tieredPenalty: 'retreat',
    tieredRetreatSteps: 3,
    description: '林冠跃下的暗影斥候拦路盘查，没有公会通行证只能绕行撤退。',
  },
  {
    id: 'hz_bandit_ambush',
    tag: 'ambush',
    title: '黑帆盗贼团伏击',
    emoji: '🏴‍☠️',
    dangerLevel: 2,
    successBonusCash: 150,
    tieredPenalty: 'return_start',
    description: '全副武装的劫匪团包围了峡谷，无黄金通行证将被剥光遣返！',
  },
  {
    id: 'hz_ambush_bomb',
    tag: 'ambush',
    title: '哥布林炸药路障',
    emoji: '💣',
    dangerLevel: 2,
    successBonusCash: 145,
    tieredPenalty: 'return_start',
    description: '狡猾的地精工兵引爆绊雷封路，亮出公会金印即可令其收手让道。',
  },
  {
    id: 'hz_bandit_king',
    tag: 'ambush',
    title: '秘境大盗王封路',
    emoji: '🗡️',
    dangerLevel: 3,
    successBonusCash: 220,
    tieredPenalty: 'return_start',
    description: '臭名昭著的大盗王亲自坐镇天堑，凭通行证击退他即可独占巨额赏金！',
  },
  {
    id: 'hz_ambush_hunter',
    tag: 'ambush',
    title: '猩红赏金猎团',
    emoji: '💰',
    dangerLevel: 3,
    successBonusCash: 210,
    successBonusSteps: 1,
    tieredPenalty: 'return_start',
    description: '贪婪的赏金猎团设下十面埋伏，持公会总印压阵还可缴获战马前冲 1 格！',
  },
];

export const HAZARD_EVENT_MAP: Record<string, HazardEventDef> = Object.fromEntries(
  HAZARD_EVENTS.map((ev) => [ev.id, ev])
);

/** 24 个随机星象奇遇事件（归属 6 大类转盘扇区，支持权重分层与稀有度展示） */
export const FATE_EVENTS: FateEventDef[] = [
  // ==================== 1. 💰 天降横财（4 个） ====================
  {
    id: 'fate_gold_meteor',
    title: '黄金流星雨',
    emoji: '🌠',
    effectKind: 'gain_cash',
    value: 240,
    rarity: 'common',
    weight: 12,
    description: '天降古金币雨！你独享 240 金币探险资助。',
  },
  {
    id: 'fate_guild_dividend',
    title: '冒险者公会分红',
    emoji: '🏛️',
    effectKind: 'all_gain_cash',
    value: 120,
    rarity: 'common',
    weight: 10,
    description: '公会发布季末红利，全场每位探险家获得 120 金币。',
  },
  {
    id: 'fate_progress_gold',
    title: '秘境掘金暴击',
    emoji: '💎',
    effectKind: 'progress_cash',
    value: 160,
    rarity: 'rare',
    weight: 9,
    description: '按当前探险进度开采稀世晶矿，越接近终点奖金越丰厚（160 + 进度×3 金）！',
  },
  {
    id: 'fate_generous_patron',
    title: '豪绅撒币',
    emoji: '💸',
    effectKind: 'generous_cash',
    value: 280,
    bonusCash: 100,
    rarity: 'rare',
    weight: 8,
    description: '秘境大豪绅沿途撒金！你独得 280 金币，同时顺手接济最后一名 100 金币。',
  },

  // ==================== 2. 🌀 时空位移（4 个） ====================
  {
    id: 'fate_tailwind',
    title: '风神顺风赐福',
    emoji: '🍃',
    effectKind: 'advance_steps',
    value: 3,
    rarity: 'common',
    weight: 11,
    description: '一阵和煦仙风托起你的披风，安全向前推进 3 格！',
  },
  {
    id: 'fate_scout_ahead',
    title: '秘境隐道开启',
    emoji: '🗝️',
    effectKind: 'advance_steps',
    value: 2,
    bonusCash: 60,
    rarity: 'common',
    weight: 11,
    description: '你识破了石壁上的古老符文，穿过密道前进 2 格并顺手捡到 60 金币。',
  },
  {
    id: 'fate_sand_trap',
    title: '流沙迷途',
    emoji: '⏳',
    effectKind: 'retreat_steps',
    value: 2,
    rarity: 'common',
    weight: 8,
    description: '脚下古道突然塌陷成流沙，你被迫退后 2 格。',
  },
  {
    id: 'fate_astral_swap',
    title: '星辰移位奇迹',
    emoji: '🌌',
    effectKind: 'swap_with_leader',
    value: 1,
    rarity: 'legendary',
    weight: 5,
    description:
      '时空星阵骤然翻转！与非冲刺区的领先对手互换位置；若领先者已进入终点保护区，则借星光顺势前冲追赶！',
  },

  // ==================== 3. 🎒 秘宝补给（4 个） ====================
  {
    id: 'fate_mystery_drop',
    title: '遗落行囊',
    emoji: '🎒',
    effectKind: 'free_random_item',
    value: 1,
    rarity: 'common',
    weight: 11,
    description: '草丛中躺着前人留下的补给包，随机获得 1 件防护道具（包满可选替换旧装备或折现 160 金）。',
  },
  {
    id: 'fate_blacksmith',
    title: '矮人巡游铁匠',
    emoji: '🔨',
    effectKind: 'repair_all_items',
    value: 1,
    rarity: 'common',
    weight: 10,
    description: '热心的矮人铁匠为你免费翻新背包中所有已损装备的耐久（无损则赠 150 金）。',
  },
  {
    id: 'fate_tactic_box',
    title: '神秘战术盲盒',
    emoji: '🃏',
    effectKind: 'free_random_tactic',
    value: 1,
    rarity: 'rare',
    weight: 9,
    description: '拆开秘境情报密匣，随机获赠 1 张竞速或互坑战术卡（槽满可选替换旧卡或折现 180 金）！',
  },
  {
    id: 'fate_mobile_shop',
    title: '游商特卖车',
    emoji: '🏪',
    effectKind: 'open_mobile_shop',
    value: 1,
    rarity: 'rare',
    weight: 7,
    description: '偶遇秘境流动货车！原地开启一次免溢价商栈补给，采购完毕再继续征途。',
  },

  // ==================== 4. 🦊 劫富整蛊（4 个） ====================
  {
    id: 'fate_robin_hood',
    title: '劫富济己密令',
    emoji: '🦊',
    effectKind: 'tax_richest_to_self',
    value: 180,
    rarity: 'rare',
    weight: 9,
    description: '星象偏向弱者：从全场现金最多的对手处征收 180 金币归你所有！',
  },
  {
    id: 'fate_bounty_lead',
    title: '向领先者收过路税',
    emoji: '👑',
    effectKind: 'steal_cash_leader',
    value: 160,
    rarity: 'rare',
    weight: 9,
    description: '公会裁定领跑者须缴纳先锋税 160 金币给你！',
  },
  {
    id: 'fate_web_leaders',
    title: '领跑蛛网阵',
    emoji: '🕸️',
    effectKind: 'web_ahead_enemies',
    value: 2,
    bonusCash: 150,
    rarity: 'epic',
    weight: 6,
    description: '给所有排在你前方的对手挂上「蛛网束缚」（下回合限 2 步）；若你已是第一则获 150 金！',
  },
  {
    id: 'fate_banana_rain',
    title: '天降香蕉雨',
    emoji: '🍌',
    effectKind: 'drop_banana_leader',
    value: 120,
    rarity: 'rare',
    weight: 8,
    description: '在领跑者前方 1~3 格空位自动埋下 1 枚滑溜香蕉皮（无合适空位则改为抢夺 120 金）！',
  },

  // ==================== 5. ⚡ 秘境赐福（4 个） ====================
  {
    id: 'fate_double_dice_blessing',
    title: '疾风附体',
    emoji: '🥾',
    effectKind: 'grant_double_dice',
    value: 1,
    rarity: 'rare',
    weight: 8,
    description: '风神赐予疾行印记！下回合自动激活「双骰冲刺」（2~12 步）！',
  },
  {
    id: 'fate_glide_blessing',
    title: '羽翼护身',
    emoji: '🪂',
    effectKind: 'grant_glide_skip',
    value: 1,
    rarity: 'rare',
    weight: 8,
    description: '星光化作轻盈羽翼！下回合自动激活「羽翼滑翔」，遇危机或滑梯直接越过 1 格！',
  },
  {
    id: 'fate_streak_surge',
    title: '战意沸腾',
    emoji: '🔥',
    effectKind: 'grant_streak_boost',
    value: 2,
    bonusCash: 100,
    rarity: 'rare',
    weight: 8,
    description: '斗志瞬间拉满！危机连击层数直接 +2 并获赠 100 金币！',
  },
  {
    id: 'fate_omni_gift',
    title: '炼金应急赐福',
    emoji: '🧰',
    effectKind: 'free_omni_kit',
    value: 1,
    bonusCash: 240,
    rarity: 'epic',
    weight: 5,
    description: '秘境炼金大师赠予 1 个「万能炼金应急包」（行囊已满可选替换旧装备或折现 240 金）！',
  },

  // ==================== 6. 🎭 混沌天象（4 个） ====================
  {
    id: 'fate_gamble_wheel',
    title: '星象大轮盘',
    emoji: '🎰',
    effectKind: 'gamble_wheel',
    value: 420,
    bonusCash: 120,
    rarity: 'epic',
    weight: 7,
    description: '命运硬币抛向夜空：50% 概率暴富 +420 金，50% 概率破财 -120 金！',
  },
  {
    id: 'fate_balance_scale',
    title: '劫富济贫天平',
    emoji: '⚖️',
    effectKind: 'robin_hood_balance',
    value: 180,
    bonusCash: 100,
    rarity: 'rare',
    weight: 7,
    description: '星辰天平强制再分配：全场首富向现金最少者转交 180 金，你作为见证人抽成 +100 金！',
  },
  {
    id: 'fate_magnet_steal',
    title: '秘境磁铁',
    emoji: '🧲',
    effectKind: 'magnet_steal_item',
    value: 150,
    rarity: 'legendary',
    weight: 5,
    description: '启动强磁吸力，随机顺走一名对手的 1 件装备或战术卡（对手空包则获 150 金）！',
  },
  {
    id: 'fate_random_lightning',
    title: '随机天雷点名',
    emoji: '⚡',
    effectKind: 'random_lightning_push',
    value: 2,
    rarity: 'epic',
    weight: 6,
    description: '九霄落雷随机点名一名对手将其劈退 2 格（替身秘偶可挡下）！',
  },
];

/** 奇遇转盘 6 大类扇区固定顺序（顺时针，每扇区 60°） */
export const FATE_WHEEL_CATEGORIES: FateCategory[] = [
  'wealth',
  'movement',
  'gear',
  'mischief',
  'blessing',
  'chaos',
];

/** 奇遇转盘 6 大类扇区元数据 */
export const FATE_CATEGORY_META: Record<
  FateCategory,
  {
    id: FateCategory;
    name: string;
    emoji: string;
    shortDesc: string;
    sectorColor: string;
    accentColor: string;
    badgeClass: string;
  }
> = {
  wealth: {
    id: 'wealth',
    name: '天降横财',
    emoji: '💰',
    shortDesc: '流星金币 / 分红 / 掘金暴击',
    sectorColor: '#F59E0B',
    accentColor: '#FEF3C7',
    badgeClass: 'border-amber-300 bg-amber-500/25 text-amber-100',
  },
  movement: {
    id: 'movement',
    name: '时空位移',
    emoji: '🌀',
    shortDesc: '顺风前进 / 星辰移位 / 流沙',
    sectorColor: '#0EA5E9',
    accentColor: '#E0F2FE',
    badgeClass: 'border-sky-300 bg-sky-500/25 text-sky-100',
  },
  gear: {
    id: 'gear',
    name: '秘宝补给',
    emoji: '🎒',
    shortDesc: '白嫖防具 / 战术盲盒 / 游商车',
    sectorColor: '#10B981',
    accentColor: '#D1FAE5',
    badgeClass: 'border-emerald-300 bg-emerald-500/25 text-emerald-100',
  },
  mischief: {
    id: 'mischief',
    name: '劫富整蛊',
    emoji: '🦊',
    shortDesc: '征税 / 领跑蛛网 / 香蕉雨',
    sectorColor: '#E11D48',
    accentColor: '#FFE4E6',
    badgeClass: 'border-rose-300 bg-rose-500/25 text-rose-100',
  },
  blessing: {
    id: 'blessing',
    name: '秘境赐福',
    emoji: '⚡',
    shortDesc: '双骰附体 / 羽翼护身 / 万能包',
    sectorColor: '#8B5CF6',
    accentColor: '#EDE9FE',
    badgeClass: 'border-violet-300 bg-violet-500/25 text-violet-100',
  },
  chaos: {
    id: 'chaos',
    name: '混沌天象',
    emoji: '🎭',
    shortDesc: '大轮盘 / 磁铁偷装 / 天雷点名',
    sectorColor: '#EC4899',
    accentColor: '#FCE7F3',
    badgeClass: 'border-pink-300 bg-pink-500/25 text-pink-100',
  },
};

/** 根据奇遇事件效果归属对应的转盘大类 */
export function getFateCategory(effectKind: FateEventDef['effectKind']): FateCategory {
  switch (effectKind) {
    case 'gain_cash':
    case 'all_gain_cash':
    case 'progress_cash':
    case 'generous_cash':
      return 'wealth';
    case 'advance_steps':
    case 'retreat_steps':
    case 'swap_with_leader':
      return 'movement';
    case 'free_random_item':
    case 'repair_all_items':
    case 'free_random_tactic':
    case 'open_mobile_shop':
      return 'gear';
    case 'tax_richest_to_self':
    case 'steal_cash_leader':
    case 'web_ahead_enemies':
    case 'drop_banana_leader':
      return 'mischief';
    case 'grant_double_dice':
    case 'grant_glide_skip':
    case 'grant_streak_boost':
    case 'free_omni_kit':
      return 'blessing';
    case 'gamble_wheel':
    case 'robin_hood_balance':
    case 'magnet_steal_item':
    case 'random_lightning_push':
      return 'chaos';
  }
}

/** 按权重抽取一个随机奇遇事件 */
export function pickWeightedFateEvent(rng: () => number): FateEventDef {
  const totalWeight = FATE_EVENTS.reduce((sum, ev) => sum + (ev.weight ?? 10), 0);
  let roll = rng() * totalWeight;
  for (const ev of FATE_EVENTS) {
    roll -= ev.weight ?? 10;
    if (roll <= 0) return ev;
  }
  return FATE_EVENTS[FATE_EVENTS.length - 1];
}
