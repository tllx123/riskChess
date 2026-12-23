// 秘境危途 · RiskChess 共享核心领域模型与通信协议定义

/** 4 大奇幻危机核心标签 */
export type HazardTag =
  | 'elemental' // 天灾元素（烈焰/极寒/雷暴/洪水）
  | 'toxic'     // 毒瘴诅咒（毒雾/孢子/幻象/幽魂）
  | 'terrain'   // 地形机关（塌方/落石/流沙/冰崖）
  | 'ambush';   // 劫匪伏击（盗贼/路霸/哨卡/伏击）

/** 4 大商店道具品类 */
export type ItemCategory =
  | 'defense'   // 专项防护装
  | 'survival'  // 保命神器
  | 'mobility'  // 竞速推进装
  | 'sabotage'; // 互坑整蛊装

/** 道具所属槽位类型 */
export type ItemSlotKind = 'bag' | 'tactic';

/** 道具稀有度 */
export type ItemRarity = 'common' | 'rare' | 'epic' | 'legendary';

/** 主动道具目标类型 */
export type ActiveItemTargetType = 'none' | 'dice_value' | 'player' | 'tile';

/** 主动道具效果标识 */
export type ActiveItemEffectKind =
  | 'double_dice'      // 疾风双骰靴：本回合掷两颗骰子
  | 'remote_dice'      // 命运遥控骰：自选 1~6 点
  | 'glide_skip'       // 羽翼滑翔伞：跳过前方第 1 个危险格/滑梯直接落到其后一格（或避开当前起点外首格意外）
  | 'wind_scroll'      // 顺风加速卷轴：本回合移动点数 +3
  | 'place_banana'     // 秘境香蕉皮：在指定格埋设滑倒陷阱（踩中退 3 格）
  | 'gust_horn'        // 狂风号角：将指定对手向后吹退 3 格
  | 'web_bola'         // 蛛网束缚球：使指定对手下回合移动步数封顶为 2 步
  | 'thief_fox'        // 盗宝飞狐：随机偷取指定对手背包中 1 件道具
  | 'swap_scroll';     // 空间错位卷轴：与指定对手（默认领先者或自选）互换位置

/** 商店道具静态配置定义 */
export interface ItemDef {
  id: string;
  name: string;
  emoji: string;
  category: ItemCategory;
  /** 道具存放槽位（bag: 防具/保命行囊；tactic: 独立战术秘卡槽） */
  slotKind: ItemSlotKind;
  rarity: ItemRarity;
  price: number;
  /** 最大耐久 / 可使用次数 */
  maxDurability: number;
  /** 克制的危机标签（专项防护） */
  countersTags?: HazardTag[];
  /** 是否可抵挡任意危机（如万能应急包、替身秘偶） */
  countersAnyHazard?: boolean;
  /** 被动保命能力标识 */
  passiveKind?:
    | 'prevent_return_start' // 时空回溯锚：免疫遣返原点，改为后退 2 格
    | 'prevent_slide'        // 飞岩钩爪：免疫滑梯坠落
    | 'insurance_payout'     // 公会冒险保单：被遣返原点或坠落滑梯时获得理赔金币
    | 'block_sabotage';      // 替身秘偶：可被动抵消 1 次对手的整蛊攻击，也可主动挡灾
  /** 主动使用效果（行动前使用） */
  activeEffect?: ActiveItemEffectKind;
  /** 主动使用需要选择的目标类型 */
  targetType?: ActiveItemTargetType;
  /** 理赔金币数（仅保单类使用） */
  payoutAmount?: number;
  /** 商店上架权重 */
  shopWeight: number;
  shortDesc: string;
  description: string;
}

/** 玩家背包中的道具实例 */
export interface OwnedItem {
  instanceId: string;
  itemId: string;
  durability: number;
  maxDurability: number;
  acquiredRound: number;
  /** 当次商店会话中购入时的实付价格；未离店前卖出按原价全额退还，离店后清除转为旧装备 */
  boughtThisShopPrice?: number;
  /** 关联的动态货架条目 ID，原价退货时同步恢复货架库存 */
  offerId?: string;
}

/** 意外事件失败惩罚类型 */
export type HazardFailPenalty =
  | 'return_start' // 直接击飞回原点
  | 'retreat'      // 强制后退若干格（在 return_start 规则下高危仍回原点，分级模式下按配置退格）
  | 'lose_cash'    // 损失金币（并可能退格）
  | 'skip_turn';   // 停赛 1 回合（或回原点）

/** 意外事件静态配置定义 */
export interface HazardEventDef {
  id: string;
  tag: HazardTag;
  title: string;
  emoji: string;
  /** 危险星级 1~3 */
  dangerLevel: 1 | 2 | 3;
  /** 应对成功赏金 */
  successBonusCash: number;
  /** 应对成功额外前进步数 */
  successBonusSteps?: number;
  /** 应对失败时的基础惩罚类别（用于分级惩罚模式） */
  tieredPenalty: HazardFailPenalty;
  /** 分级惩罚下的退格数或扣金 */
  tieredRetreatSteps?: number;
  tieredLoseCash?: number;
  description: string;
}

/** 奇遇事件效果类型 */
export type FateEffectKind =
  | 'gain_cash'
  | 'all_gain_cash'
  | 'progress_cash'
  | 'generous_cash'
  | 'advance_steps'
  | 'retreat_steps'
  | 'swap_with_leader'
  | 'free_random_item'
  | 'repair_all_items'
  | 'free_random_tactic'
  | 'open_mobile_shop'
  | 'tax_richest_to_self'
  | 'steal_cash_leader'
  | 'web_ahead_enemies'
  | 'drop_banana_leader'
  | 'grant_double_dice'
  | 'grant_glide_skip'
  | 'grant_streak_boost'
  | 'free_omni_kit'
  | 'gamble_wheel'
  | 'robin_hood_balance'
  | 'magnet_steal_item'
  | 'random_lightning_push';

/** 随机奇遇事件配置定义 */
export interface FateEventDef {
  id: string;
  title: string;
  emoji: string;
  effectKind: FateEffectKind;
  value: number;
  /** 附带金币奖励（如秘境隐道顺手捡金） */
  bonusCash?: number;
  /** 奇遇稀有度（影响转盘揭晓边框光效） */
  rarity?: ItemRarity;
  /** 加权抽取权重（默认 10，稀有/传说略低） */
  weight?: number;
  description: string;
}

/** 5 大奇幻地貌分区 */
export type BiomeId = 'emerald' | 'abyss' | 'volcano' | 'glacier' | 'astral';

/** 格子类型 */
export type TileType =
  | 'start'       // 起点营地（自带永久商店）
  | 'finish'      // 终点皇冠格
  | 'hazard'      // 意外危机格
  | 'slide_down'  // 坠落滑梯格（向后滑飞）
  | 'shortcut_up' // 正向风洞捷径（向前飞跃）
  | 'shop'        // 沿途补给商店
  | 'treasure'    // 探险宝箱格
  | 'checkpoint'  // 安全营地（复活存档点）
  | 'fate';       // 星象奇遇格

/** 滑梯 / 捷径连线定义 */
export interface BoardSlide {
  id: string;
  kind: 'slide_down' | 'shortcut_up';
  fromIndex: number;
  toIndex: number;
  label: string;
}

/** 地图险道岔路定义 */
export interface BoardBranch {
  id: string;
  name: string;
  /** 主干道分岔入口格索引 */
  entryIndex: number;
  /** 主干道重新汇合格索引 */
  mergeIndex: number;
  /** 险道分支上的节点索引列表（按前进顺序） */
  nodeIndices: number[];
  /** 走险道相比主路省下的步数 */
  savedSteps: number;
}

/** 商店动态刷新货架条目 */
export interface ShopOffer {
  offerId: string;
  itemId: string;
  price: number;
  originalPrice: number;
  discountLabel?: string;
  isBlackMarket?: boolean;
  sold?: boolean;
}

/** 地图单格节点 */
export interface MapNode {
  index: number;
  id: string;
  type: TileType;
  biome: BiomeId;
  name: string;
  /** 逻辑画布坐标（BOARD_WIDTH x BOARD_HEIGHT） */
  x: number;
  y: number;
  /** 拓扑后继主线节点索引（用于岔路与跳跃连接） */
  nextIndex?: number;
  /** 拓扑前驱节点索引（用于后退与被撞退） */
  prevIndex?: number;
  /** 用于进度排序与百分比计算的等效主干进度序号 */
  progressRank: number;
  /** 是否属于高危高回报险道分支 */
  isRiskBranch?: boolean;
  /** 所属岔路 ID */
  branchId?: string;
  /** 若当前节点为岔路入口，对应的岔路 ID */
  branchEntryId?: string;
  /** 若为意外格，对应的预设事件 ID */
  hazardId?: string;
  /** 若为滑梯或捷径，对应的目标格索引 */
  slideTargetIndex?: number;
  slideId?: string;
  /** 若为宝箱格，预设金币基础奖励 */
  treasureCash?: number;
  /** 棋盘是否已经向玩家揭晓该意外格（用于盲盒/半迷雾模式） */
  revealed?: boolean;
  /** 场上玩家埋放的陷阱（如香蕉皮） */
  trap?: {
    itemId: string;
    ownerId: string;
    ownerName: string;
  } | null;
}

/** 商店购物时机模式 */
export type ShopTimingMode =
  | 'pass_or_land' // 默认：开局买一次 + 局内路过或停靠商店格（及回起点）可买
  | 'land_only'    // 仅开局买一次 + 必须精确停靠商店格（或回起点）可买
  | 'anywhere';    // 随时随地：每回合掷骰前都能远程网购（可配置溢价）

/** 应对失败惩罚模式 */
export type PenaltyMode =
  | 'return_start' // 默认：经典直接回原点
  | 'checkpoint'   // 退回已解锁的最近安全营地
  | 'tiered';      // 分级惩罚：1星扣钱退步、2~3星回原点/重伤

/** 意外情报展示模式 */
export type HazardVisibilityMode =
  | 'open'     // 默认：全明牌显示具体图标与事件
  | 'semi_fog' // 半迷雾：仅显示危机大类标签，踩中揭晓具体星级与标题
  | 'blind';   // 全盲盒：踩中前显示问号

/** 终点胜利判定规则 */
export type FinishRule =
  | 'overshoot_win' // 默认：到达或超出终点即刻获胜
  | 'exact_bounce'; // 必须精准掷中终点格，超出点数往回反弹

/** 滑梯密度档位 */
export type SlideDensity = 'low' | 'medium' | 'high';

/** AI 探险性格 */
export type AIPersonality = 'steady' | 'gambler' | 'trickster';

/** 队伍标识（红焰 / 蓝星 / 翠林 / 紫晶） */
export type TeamId = 'red' | 'blue' | 'emerald' | 'violet';

/** 玩法模式：个人混战 / 双人组队 2v2 */
export type TeamMode = 'ffa' | 'team_2v2';

/** 双人组队胜利条件 */
export type TeamWinRule = 'both_finish' | 'first_finish';

/** 双人合体技类型 */
export type TeamUltimateKind = 'team_shield' | 'wind_pull' | 'supply_drop';

/** 队伍羁绊能量与结界状态 */
export interface TeamBondState {
  energy: number;
  shieldCount: number;
  usedCount: number;
}

/** 开局秘境祝福流派标识 */
export type BlessingId = 'gambler_soul' | 'bounty_hunter' | 'road_bully' | 'shadow_merchant';

/** 开局秘境祝福配置定义 */
export interface BlessingDef {
  id: BlessingId;
  name: string;
  emoji: string;
  tagline: string;
  description: string;
  badgeClass: string;
}

/** 房间与对局完整规则配置（全由 config 驱动） */
export interface GameConfig {
  /** 玩法模式：个人混战 / 双人组队 */
  teamMode: TeamMode;
  /** 双人组队胜利条件 */
  teamWinRule: TeamWinRule;
  /** 初始启动资金 */
  startingCash: number;
  /** 被遣返原点时的东山再起补贴金 */
  restartSubsidy: number;
  /** 背包最大格子数（3~8） */
  inventoryLimit: number;
  /** 商店回收旧道具折价率（0.4~0.8） */
  sellRefundRate: number;
  /** 随时随地商店模式下的溢价倍率（例如 1.25 表示贵 25%） */
  anywhereShopMarkup: number;
  /** 棋盘总格数（含起点与终点：40 / 60 / 80） */
  boardLength: 40 | 60 | 80;
  /** 是否动态打乱意外格与滑梯布局 */
  dynamicMap: boolean;
  /** 商店购物时机 */
  shopTiming: ShopTimingMode;
  /** 应对失败惩罚方式 */
  penaltyMode: PenaltyMode;
  /** 意外情报明暗牌模式 */
  hazardVisibility: HazardVisibilityMode;
  /** 终点判定规则 */
  finishRule: FinishRule;
  /** 坠落滑梯密度 */
  slideDensity: SlideDensity;
  /** 是否开启正向风洞捷径飞线 */
  enableShortcuts: boolean;
  /** 飞线落点是否连锁触发目标格事件 */
  chainTrigger: boolean;
  /** 是否启用互坑整蛊道具 */
  enableSabotageItems: boolean;
  /** 是否开启秘境险道岔路（近道高危高回报） */
  enableRiskBranches: boolean;
  /** 是否开启贪心连掷（Push Your Luck）机制 */
  enablePushLuck: boolean;
  /** 是否开启开局三选一秘境祝福（肉鸽流派天赋） */
  enableBlessings: boolean;
  /** 是否开启第一名悬赏、危机连击赏金与回起点复仇疾行 */
  enableComebackMechanics: boolean;
  /** 是否打乱开局行动顺序 */
  randomTurnOrder: boolean;
  /** 限时总轮数（0 为不限轮数直到有人登顶） */
  maxRounds: 0 | 15 | 20 | 30;
  /** AI 行动倍速 */
  aiSpeed: 1 | 1.5 | 2 | 3;
  /** 真人回合操作超时秒数（0 为不限时） */
  turnTimeoutSeconds: 0 | 30 | 45 | 60;
}

/** 一键规则预设 */
export interface GameConfigPreset {
  id: string;
  name: string;
  emoji: string;
  tagline: string;
  badgeColor: string;
  config: Partial<GameConfig>;
}

/** 飞线动画类型 */
export type FlightKind = 'slide_down' | 'shortcut_up' | 'return_start' | 'swap' | 'glide';

/** 飞线动画事件（由 seq 去重驱动前端一次性飞行演出） */
export interface FlightMoveEvent {
  seq: number;
  kind: FlightKind;
  playerId: string;
  fromIndex: number;
  toIndex: number;
  label: string;
  /** 交换位置时的第二名玩家 */
  partnerId?: string;
  partnerFromIndex?: number;
  partnerToIndex?: number;
  durationMs: number;
}

/** 骰子动画事件 */
export interface DiceRollEvent {
  seq: number;
  playerId: string;
  values: number[];
  bonusSteps: number;
  totalSteps: number;
  isRemote?: boolean;
  label?: string;
  /** 搏命硬闯生死骰专属元数据（用于慢放刹停与结果演出） */
  gamble?: {
    targetMin: number;
    success: boolean;
    nearMiss: boolean;
    bonusApplied?: boolean;
  };
}

/** 棋子逐格走步路径事件（用于前端一步步跳格跟拍） */
export interface StepWalkEvent {
  seq: number;
  playerId: string;
  /** 包含出发格在内的完整逐步格号序列 */
  path: number[];
  diceSeq?: number;
}

/** 3D 立体事件结果卡片类别 */
export type EventCardKind =
  | 'hazard_success'
  | 'hazard_fail'
  | 'gamble_win'
  | 'gamble_fail'
  | 'bribe_escape'
  | 'anchor_save'
  | 'hook_save'
  | 'slide_down'
  | 'shortcut_up'
  | 'treasure'
  | 'fate'
  | 'banana_slip'
  | 'sabotage'
  | 'collision_kick'
  | 'collision_steal'
  | 'push_luck'
  | 'ally_assist'
  | 'team_ultimate';

/** 3D 立体事件结果卡片数据 */
export interface EventOutcomeCard {
  seq: number;
  kind: EventCardKind;
  playerId: string;
  playerName: string;
  playerAvatar: string;
  playerAvatarImage?: string | null;
  playerColor: string;
  heroEmoji: string;
  title: string;
  subtitle: string;
  badgeText: string;
  /** 抵御成功/触发时展示的对抗道具 */
  itemEmoji?: string;
  itemName?: string;
  /** 数值变动或结果胶囊 */
  chips: Array<{
    label: string;
    tone: 'good' | 'bad' | 'neutral' | 'gold';
  }>;
  extraNote?: string;
}

/** 奇遇转盘六大类扇区标识 */
export type FateCategory = 'wealth' | 'movement' | 'gear' | 'mischief' | 'blessing' | 'chaos';

/** 全员可见的奇遇转盘抽奖演出事件 */
export interface FateSpinEvent {
  seq: number;
  playerId: string;
  playerName: string;
  playerAvatar: string;
  playerAvatarImage?: string | null;
  playerColor: string;
  nodeIndex: number;
  /** 转盘最终落定的大类区域 */
  category: FateCategory;
  /** 具体抽中的奇遇事件信息 */
  eventId: string;
  eventTitle: string;
  eventEmoji: string;
  eventDescription: string;
  eventRarity?: ItemRarity;
  /** 结算结果摘要胶囊 */
  outcomeSummary: string;
  outcomeTone: 'good' | 'bad' | 'gold' | 'neutral';
}

/** 全服横幅广播事件 */
export interface BroadcastEvent {
  seq: number;
  tone: 'info' | 'success' | 'warning' | 'danger' | 'victory';
  title: string;
  detail: string;
}

/** 游戏阶段 */
export type GamePhase =
  | 'PREP_SHOP'             // 开局全员并发整备商店
  | 'TURN_ACTION'           // 回合行动中（可使用战术卡或选择稳步/狂飙掷骰）
  | 'PASSING_SHOP'          // 路过或停靠商店格，采购后恢复剩余步数或结束结算
  | 'BRANCH_DECISION'       // 途经秘境险道岔路口，选择走近道险路还是安全大道
  | 'COLLISION_DECISION'    // 与对手狭路相逢同格，选择踹飞或顺手劫财
  | 'HAZARD_DECISION'       // 踩到意外格，选择防具/搏命赌骰/买命退格/认栽
  | 'SLIDE_DECISION'        // 踩到坠落滑梯且持有飞岩钩爪，等待选择是否勾住保命
  | 'PUSH_LUCK_DECISION'    // 停在宝箱/营地安全格后，选择见好就收或贪心再掷一次
  | 'FATE_DECISION'         // 踩到星象奇遇格，全员可见奇遇转盘等待当前玩家点击开转
  | 'ALLY_MEET_DECISION'    // 与队友同格相逢，选择合力鼓舞或赠予装备
  | 'PIONEER_ASSIST'        // 双人冲线模式下已登顶玩家回合：先驱守望援助队友
  | 'ITEM_REPLACE_DECISION' // 掠夺或补充获得道具超过格子数/防具上限，选择丢弃旧道具替换或放弃
  | 'GAME_OVER';            // 分出胜负

/** 掠夺或补充道具超格/达上限时的待替换上下文 */
export interface PendingItemReplacement {
  playerId: string;
  incomingItem: OwnedItem;
  slotKind: ItemSlotKind;
  /** 超限原因：行囊格满 / 专项防具达 3 件上限 / 战术卡槽已满 */
  reason: 'bag_full' | 'defense_cap' | 'tactic_full';
  sourceTitle: string;
  sourceEmoji: string;
  sourceDetail: string;
  /** 选择放弃新道具时的折现金币（0 表示仅放弃保留原装备） */
  fallbackCash: number;
}

/** 等待玩家决策的交互上下文 */
export type PendingAction =
  | {
      type: 'PREP_SHOP';
    }
  | {
      type: 'PASSING_SHOP';
      playerId: string;
      shopNodeIndex: number;
      remainingSteps: number;
      reason: 'pass' | 'land' | 'restart' | 'anywhere';
      markupRate: number;
      offers: ShopOffer[];
      refreshesLeft: number;
    }
  | {
      type: 'BRANCH_DECISION';
      playerId: string;
      branchId: string;
      entryIndex: number;
      remainingSteps: number;
    }
  | {
      type: 'COLLISION_DECISION';
      playerId: string;
      nodeIndex: number;
      targetPlayerId: string;
      chainDepth: number;
    }
  | {
      type: 'ALLY_MEET_DECISION';
      playerId: string;
      teammateId: string;
      nodeIndex: number;
      chainDepth: number;
    }
  | {
      type: 'PIONEER_ASSIST';
      playerId: string;
      teammateId: string;
    }
  | {
      type: 'HAZARD_DECISION';
      playerId: string;
      nodeIndex: number;
      hazardId: string;
      /** 是否还能进一步连锁（防无限循环计数） */
      chainDepth: number;
    }
  | {
      type: 'SLIDE_DECISION';
      playerId: string;
      nodeIndex: number;
      targetIndex: number;
      slideLabel: string;
      chainDepth: number;
    }
  | {
      type: 'PUSH_LUCK_DECISION';
      playerId: string;
      nodeIndex: number;
    }
  | {
      type: 'FATE_DECISION';
      playerId: string;
      nodeIndex: number;
      chainDepth: number;
    }
  | (PendingItemReplacement & {
      type: 'ITEM_REPLACE_DECISION';
      afterAction:
        | { kind: 'return_turn_action' }
        | { kind: 'advance_turn' }
        | { kind: 'checkpoint_push_luck'; nodeIndex: number };
      queuedReplacements?: PendingItemReplacement[];
    });

/** 局内战绩统计（用于终局复盘与趣味称号） */
export interface PlayerMatchStats {
  hazardsCountered: number;
  hazardsFailed: number;
  returnedToStartCount: number;
  slidesTaken: number;
  shortcutsTaken: number;
  itemsBought: number;
  sabotagesUsed: number;
  totalStepsMoved: number;
}

/** 局内玩家状态 */
export interface PlayerState {
  id: string;
  name: string;
  avatar: string;
  avatarImage?: string | null;
  color: string;
  isAI: boolean;
  aiPersonality: AIPersonality;
  cash: number;
  position: number;
  /** 最近经过的安全营地索引（用于 checkpoint 模式） */
  checkpointIndex: number;
  /** 防具与保命背包列表 */
  inventory: OwnedItem[];
  /** 独立战术秘卡槽（推进/整蛊卡不占防具位） */
  tacticCards: OwnedItem[];
  /** 开局整备动态货架与剩余换批次数 */
  prepShopOffers: ShopOffer[];
  prepShopRefreshesLeft: number;
  /** 开局整备是否已点击完成 */
  prepReady: boolean;
  /** 本回合是否已经使用过主动战术卡 */
  usedActiveThisTurn: boolean;
  /** 本回合是否正处于贪心连掷加成状态（成功+赏金，失败额外扣金） */
  pushLuckActive?: boolean;
  /** 本回合是否已经触发过一次贪心连掷 */
  usedPushLuckThisTurn?: boolean;
  /** 本回合激活的掷骰增益 */
  activeRollBuffs: {
    doubleDice?: boolean;
    windBonus?: number;
    remoteDiceValue?: number;
    glideSkip?: boolean;
  };
  /** 奇遇赐福预约的下回合自动生效掷骰增益 */
  pendingNextTurnBuffs?: {
    doubleDice?: boolean;
    glideSkip?: boolean;
  };
  /** 身上被施加的负面状态 */
  debuffs: {
    slowCap?: number; // 下回合最多走 N 步（蛛网束缚）
  };
  /** 停赛剩余回合数 */
  skipTurns: number;
  /** 当前连线/在线状态 */
  connected: boolean;
  /** 所属队伍（双人组队模式） */
  teamId?: TeamId;
  /** 是否已抵达终点进入先驱守望 */
  finishedAtFinish?: boolean;
  /** 单次商店内已向队友赠金次数 */
  shopTransferCount?: number;
  /** 开局选择的秘境祝福流派 */
  blessingId?: BlessingId | null;
  /** 开局整备可选的秘境祝福列表（三选一） */
  prepBlessingChoices?: BlessingId[];
  /** 连续成功化解危机的连击层数 */
  hazardStreak?: number;
  /** 惨遭打回起点后获得的复仇疾行剩余回合数 */
  revengeTurns?: number;
  /** 当前进店是否已用过暗影商贩免费刷新 */
  freeRefreshUsedInShop?: boolean;
  stats: PlayerMatchStats;
}

/** 游戏日志条目 */
export interface GameLogEntry {
  id: string;
  round: number;
  tone: 'neutral' | 'good' | 'bad' | 'system' | 'sabotage';
  text: string;
  timestamp: number;
}

/** 权威对局状态 */
export interface GameState {
  config: GameConfig;
  phase: GamePhase;
  round: number;
  /** 终点皇冠格在 nodes 中的索引（含岔路时不再等于 nodes.length - 1） */
  finishIndex: number;
  nodes: MapNode[];
  slides: BoardSlide[];
  branches: BoardBranch[];
  players: PlayerState[];
  currentPlayerIndex: number;
  pendingAction: PendingAction | null;
  /** 飞线、骰子、走步、3D结果卡、广播序列号，确保动画不重播 */
  lastFlight: FlightMoveEvent | null;
  /** 同一次动作中连续产生的多段飞行队列（如滑翔伞接风洞、滑梯连锁），按 seq 升序 */
  lastFlightBatch?: FlightMoveEvent[];
  lastDice: DiceRollEvent | null;
  lastWalk: StepWalkEvent | null;
  lastEventCard: EventOutcomeCard | null;
  lastFateSpin?: FateSpinEvent | null;
  lastBroadcast: BroadcastEvent | null;
  logs: GameLogEntry[];
  winnerId: string | null;
  winnerTeamId?: TeamId | null;
  winReason: string | null;
  /** 双人组队各队羁绊槽与结界状态 */
  teamBonds?: Partial<Record<TeamId, TeamBondState>>;
  /** 终局结算的各玩家名次与积分奖励 */
  scoreRewards?: Record<string, { rank: number; scoreEarned: number }>;
  /** 对局开局时间戳（毫秒） */
  startedAt?: number;
  turnDeadlineAt: number | null;
  seqCounter: number;
}

/** 大厅房间槽位 */
export interface RoomSlot {
  slotId: string;
  name: string;
  avatar: string;
  avatarImage?: string | null;
  color: string;
  isAI: boolean;
  aiPersonality: AIPersonality;
  isHost: boolean;
  connected: boolean;
  /** 双人组队所属队伍 */
  teamId?: TeamId;
}

/** 房间完整状态 */
export interface RoomState {
  roomId: string;
  status: 'lobby' | 'playing' | 'finished';
  config: GameConfig;
  slots: RoomSlot[];
  spectatorCount: number;
  game: GameState | null;
  createdAt: number;
}

/** 公开房间列表摘要 */
export interface PublicRoomSummary {
  roomId: string;
  hostName: string;
  playerCount: number;
  spectatorCount: number;
  status: RoomState['status'];
  boardLength: GameConfig['boardLength'];
  penaltyMode: PenaltyMode;
  teamMode?: TeamMode;
}

/** 客户端发往服务端的游戏操作载荷 */
export type GameActionPayload =
  | { type: 'SHOP_BUY'; itemId: string; offerId?: string }
  | { type: 'SHOP_SELL'; instanceId: string }
  | { type: 'SHOP_REFRESH' }
  | { type: 'SELECT_BLESSING'; blessingId: BlessingId }
  | { type: 'SHOP_DONE' }
  | { type: 'OPEN_ANYWHERE_SHOP' }
  | {
      type: 'USE_ITEM';
      instanceId: string;
      targetPlayerId?: string;
      targetNodeIndex?: number;
      diceValue?: number;
    }
  | { type: 'ROLL_DICE'; mode?: 'steady' | 'sprint' }
  | {
      type: 'RESOLVE_HAZARD';
      useInstanceId: string | null;
      mode?: 'item' | 'ally_assist' | 'gamble' | 'bribe' | 'accept';
    }
  | { type: 'RESOLVE_SLIDE'; useHookInstanceId: string | null }
  | { type: 'RESOLVE_BRANCH'; takeRiskBranch: boolean }
  | { type: 'RESOLVE_COLLISION'; choice: 'kick' | 'steal' }
  | { type: 'RESOLVE_PUSH_LUCK'; push: boolean }
  | { type: 'SPIN_FATE' }
  | { type: 'RESOLVE_ALLY_MEET'; choice: 'inspire' | 'give_item'; instanceId?: string }
  | { type: 'RESOLVE_PIONEER_ASSIST'; choice: 'boost_roll' | 'grant_cash' | 'transfer_item'; instanceId?: string }
  | { type: 'RESOLVE_ITEM_REPLACE'; discardInstanceId: string | null }
  | { type: 'TEAM_TRANSFER_CASH' }
  | { type: 'TEAM_ULTIMATE'; kind: TeamUltimateKind };

/** 排行榜时间筛选范围 */
export type LeaderboardPeriod = 'all' | 'today' | 'last7d' | 'thisMonth';

/** 排行榜排序维度 */
export type LeaderboardSortBy = 'score' | 'wins' | 'winRate' | 'avgScore' | 'games';

/** 排行榜玩法模式筛选 */
export type LeaderboardTeamModeFilter = 'all' | 'ffa' | 'team_2v2';

/** 玩家累计积分与战绩统计 */
export interface PlayerHistoryRecord {
  name: string;
  isAI: boolean;
  totalScore: number;
  gamesPlayed: number;
  firstCount: number;
  secondCount: number;
  thirdCount: number;
  lastScoreGain: number;
  avatarEmoji?: string | null;
  avatarImage?: string | null;
  updatedAt: number;
}

/** 近期对局单条记录 */
export interface RecentMatchItem {
  matchId: number;
  roomId: string;
  roundCount: number;
  playerCount: number;
  teamMode?: TeamMode;
  teamId?: TeamId | null;
  winnerName: string | null;
  rank: number;
  scoreEarned: number;
  position: number;
  cash: number;
  hazardsCountered: number;
  returnedCount: number;
  startedAt?: number | null;
  durationMs?: number | null;
  boardLength?: number | null;
  finishedAt: number;
}

/** 单局详情中的参战玩家结算快照 */
export interface MatchParticipantDetail {
  name: string;
  isAI: boolean;
  teamId?: TeamId | null;
  rank: number;
  scoreEarned: number;
  position: number;
  cash: number;
  hazardsCountered: number;
  returnedCount: number;
  slidesTaken?: number;
  shortcutsTaken?: number;
  itemsBought?: number;
  sabotagesUsed?: number;
  totalStepsMoved?: number;
  avatarEmoji?: string | null;
  avatarImage?: string | null;
  color?: string | null;
}

/** 单局完整战报详情 */
export interface MatchDetailRecord {
  matchId: number;
  roomId: string;
  roundCount: number;
  playerCount: number;
  teamMode?: TeamMode;
  boardLength?: number | null;
  winnerName: string | null;
  startedAt?: number | null;
  durationMs?: number | null;
  finishedAt: number;
  participants: MatchParticipantDetail[];
}

/** 按客户端 IP 记住的玩家个人资料 */
export interface PlayerProfileInfo {
  ip: string;
  nickname: string | null;
  avatarEmoji: string | null;
  avatarImage?: string | null;
  history: PlayerHistoryRecord | null;
}
