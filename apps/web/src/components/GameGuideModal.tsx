import { useEffect, useState } from 'react';
import {
  BRIBE_COST_BY_DANGER,
  BRIBE_PROGRESS_TIERS,
  BRIBE_RETREAT_STEPS,
  COLLISION_KICK_STEPS,
  COLLISION_STEAL_CASH,
  DEFAULT_GAME_CONFIG,
  FINISH_RULE_LABELS,
  GAMBLE_SUCCESS_MIN_ROLL,
  HAZARD_STREAK_BONUS_PER_STACK,
  HAZARD_STREAK_MAX_STACK,
  HAZARD_VISIBILITY_LABELS,
  LEADER_BOUNTY_MIN_LEAD,
  LEADER_BOUNTY_REWARD_CASH,
  MAX_CHAIN_DEPTH,
  MAX_DEFENSE_EQUIPPED,
  PENALTY_MODE_LABELS,
  PUSH_LUCK_BONUS_CASH,
  PUSH_LUCK_FAIL_PENALTY_CASH,
  RANK_SCORE_BY_PLAYERS,
  REVENGE_BONUS_STEPS,
  REVENGE_TURNS_GRANTED,
  RISK_BRANCH_BONUS_MULTIPLIER,
  RISK_BRANCH_DURABILITY_COST,
  SHOP_TIMING_LABELS,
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
  TEAM_MODE_LABELS,
  TEAM_PIONEER_CASH_GRANT,
  TEAM_PIONEER_ROLL_MAX,
  TEAM_PIONEER_ROLL_MIN,
  TEAM_RANK_SCORE_BY_TEAMS,
  TEAM_SHOP_MAX_TRANSFERS,
  TEAM_SHOP_TRANSFER_CASH,
  TEAM_ULTIMATE_PULL_BEHIND_STEPS,
  TEAM_ULTIMATE_SUPPLY_CASH,
  TEAM_WIN_RULE_LABELS,
  type GameConfig,
} from '@risk-chess/shared';
import { BookOpen, SlidersHorizontal, X } from 'lucide-react';

export type GameGuideTab = 'all' | 'ffa' | 'team' | 'base' | 'modules';

interface GameGuideModalProps {
  /** 当前房间或对局规则配置；未进房传 null/undefined 时按默认配置展示 */
  config?: GameConfig | null;
  initialTab?: GameGuideTab;
  onClose: () => void;
}

const SLIDE_DENSITY_TEXT: Record<GameConfig['slideDensity'], string> = {
  low: '滑梯：少',
  medium: '滑梯：中',
  high: '滑梯：多',
};

/** 玩法介绍（个人混战 / 双人组队 2v2）与全部规则选项详细说明弹窗 */
export function GameGuideModal({
  config,
  initialTab = 'all',
  onClose,
}: GameGuideModalProps) {
  const [activeTab, setActiveTab] = useState<GameGuideTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const hasLiveConfig = Boolean(config);
  const cfg = config ?? DEFAULT_GAME_CONFIG;
  const isTeam = cfg.teamMode === 'team_2v2';

  const guideSections: Array<{
    key: Exclude<GameGuideTab, 'all'>;
    heading: string;
    items: Array<{
      title: string;
      status: string;
      active: boolean;
      desc: string;
    }>;
  }> = [
    {
      key: 'ffa',
      heading: '⚔️ 个人混战玩法全解（2~8 人各自为战）',
      items: [
        {
          title: '🎲 核心流程与双模式掷骰',
          status: !isTeam ? '当前赛制' : '2~8人混战',
          active: !isTeam,
          desc: '开局全员先在黑市商栈使用启动资金配装，随后轮流行动。回合前可先用 1 张主动战术卡，再二选一掷骰：①「稳步 1-3」精准停靠或避开雷区；②「狂飙 1-6」全速冲刺。率先到达终点的探险家获胜！',
        },
        {
          title: '⚠️ 四大危机系与四选一风险博弈',
          status: '4大危机系',
          active: true,
          desc: `秘境危机分为天灾元素、毒瘴诅咒、地形机关、劫匪伏击四系。踩中意外格后四选一：① 使用克制防具或万能包化解并领赏金；② 搏命生死骰（1★需≥${GAMBLE_SUCCESS_MIN_ROLL[1]} / 2★需≥${GAMBLE_SUCCESS_MIN_ROLL[2]} / 3★需≥${GAMBLE_SUCCESS_MIN_ROLL[3]} 点），胜出拿双倍赏金+前冲1格；③ 破财买命（基础 ${BRIBE_COST_BY_DANGER[1]}/${BRIBE_COST_BY_DANGER[2]}/${BRIBE_COST_BY_DANGER[3]} 金，${BRIBE_PROGRESS_TIERS[1].label}+${BRIBE_PROGRESS_TIERS[1].extraCash}金且必弃1装，${BRIBE_PROGRESS_TIERS[2].label}+${BRIBE_PROGRESS_TIERS[2].extraCash}金且必弃1装，保位退 ${BRIBE_RETREAT_STEPS} 格）；④ 认栽承受失败惩罚（含回原点补贴、防回溯锚、保单理赔）。`,
        },
        {
          title: '💥 同格狭路碰撞（踹退 vs 劫财）',
          status: `退${COLLISION_KICK_STEPS}格 / 劫${COLLISION_STEAL_CASH}金`,
          active: true,
          desc: `停靠在非起点、非终点、非营地、非商店的格子且格上有对手时，触发狭路相逢二选一：将其猛撞踹退 ${COLLISION_KICK_STEPS} 格，或趁乱顺走至多 ${COLLISION_STEAL_CASH} 金币（若目标持有【替身稻草秘偶】会自动碎裂挡下此次暗算）。`,
        },
        {
          title: '🎒 动态肉鸽商栈 & 独立战术秘卡槽',
          status: `背包${cfg.inventoryLimit}格(防具≤${MAX_DEFENSE_EQUIPPED}) + 战术${TACTIC_SLOT_LIMIT}槽`,
          active: true,
          desc: `防具与保命神器共用行囊位（${cfg.inventoryLimit} 格），但专项防护装至多同时携带 ${MAX_DEFENSE_EQUIPPED} 件，其余行囊格位只能配备保命神器；竞速与互坑战术卡存入独立 ${TACTIC_SLOT_LIMIT} 格战术槽互不挤占！商店每次生成含随机特卖的动态货架，当次买错未离店前卖出可按原价 100% 退还，离店后再卖按 ${Math.round(cfg.sellRefundRate * 100)}% 折现。逛店时支持点击「看地图」暂收商店查看前方格子后再回来购买。`,
        },
        {
          title: '🏆 混战终局积分排名规则',
          status: '按人数缩放',
          active: !isTeam,
          desc: `终局按名次颁发公会积分：2人局[${RANK_SCORE_BY_PLAYERS[2].join('/')}]、3人局[${RANK_SCORE_BY_PLAYERS[3].join('/')}]、4人局[${RANK_SCORE_BY_PLAYERS[4].join('/')}]、6人局[${RANK_SCORE_BY_PLAYERS[6].join('/')}]、8人局[${RANK_SCORE_BY_PLAYERS[8].join('/')}]（第1名率先登顶，其余按地图进度与余钱排序）。`,
        },
      ],
    },
    {
      key: 'team',
      heading: '🤝 双人组队玩法全解（固定 2v2 · 4/6/8 人）',
      items: [
        {
          title: '🚩 编队人数与双人胜利条件',
          status: isTeam
            ? cfg.teamWinRule === 'first_finish'
              ? '任意1人登顶'
              : '双人全员冲线'
            : '4/6/8 人偶数局',
          active: isTeam,
          desc: `支持 4 人（2 队）、6 人（3 队）、8 人（4 队），每队固定 2 人，大厅支持自选队色或房主一键随机分队。① 默认「双人全员冲线」：第 1 名队友抵达终点后不立刻结束，转为【先驱守望】每回合选 1 项远程援护（掷 ${TEAM_PIONEER_ROLL_MIN}~${TEAM_PIONEER_ROLL_MAX} 步助推骰 / 空投 ${TEAM_PIONEER_CASH_GRANT} 金 / 传送 1 件装备），同队 2 人全部登顶即宣布全队胜利；② 可选「任意一人登顶即胜」：适合 1 人掩护喂装、1 人极限冲刺的快节奏打法。`,
        },
        {
          title: '🛡️ 友伤免疫 & 队友战术换位',
          status: '核心内置机制',
          active: isTeam,
          desc: '队友踩过你埋下的香蕉皮陷阱时完全免疫（不会触发滑退，陷阱继续保留坑敌方）；狂风号角、蛛网束缚球、盗宝飞狐禁止指定队友为目标；但【空间错位卷轴】允许选择未登顶队友发动「🤝 队友战术换位」（不会消耗队友的替身稻草秘偶），方便调换前后站位去趟高危暗雷或抢捷径。',
        },
        {
          title: '🤝 同格「双人集结」会师协作',
          status: `各+${TEAM_ALLY_MEET_INSPIRE_CASH}金 / 赠装 · 羁绊+${TEAM_BOND_GAIN_ALLY_MEET}`,
          active: isTeam,
          desc: `停靠普通格时若格上有未登顶队友，不触发敌对撞击，而是进入「同格双人集结」二选一：① 合力鼓舞：你与队友各立刻获得 +${TEAM_ALLY_MEET_INSPIRE_CASH} 金币；② 装备补给：将自己身上的 1 件防具或战术卡免费赠送给队友（前提是队友对应栏位未满），同时队伍羁绊 +${TEAM_BOND_GAIN_ALLY_MEET}。`,
        },
        {
          title: '🆘 6 格内近距危机联防借装',
          status: `≤${TEAM_ASSIST_MAX_DISTANCE}格借装 · 队友+${TEAM_ASSIST_REWARD_CASH}金`,
          active: isTeam,
          desc: `踩中意外危机但自己背包缺乏克制装备时，只要场上未登顶队友与你的进度差在 ${TEAM_ASSIST_MAX_DISTANCE} 格以内且持有对应防具（或万能包），危机弹窗会自动出现「呼叫队友近距借装援护」选项！消耗队友防具耐久帮你过关并拿全额赏金，同时队友获 +${TEAM_ASSIST_REWARD_CASH} 金援护赏金、队伍羁绊 +${TEAM_BOND_GAIN_ASSIST}（秘境险道同样扣 2 点耐久）。`,
        },
        {
          title: '🛒 商店队友雷达切换 & 队内赠金',
          status: `单次${TEAM_SHOP_TRANSFER_CASH}金 · 限${TEAM_SHOP_MAX_TRANSFERS}次`,
          active: isTeam,
          desc: `组队模式下商店「前方 15 步危机雷达」支持一键切换【看自己 / 看队友】，方便提前帮队友补齐短板装备；同时商店内可点击「赠队友 ${TEAM_SHOP_TRANSFER_CASH} 金」直接转出军费支援（每次进店限转 ${TEAM_SHOP_MAX_TRANSFERS} 次，每转 1 次队伍羁绊 +${TEAM_BOND_GAIN_SHOP_TRANSFER}）。`,
        },
        {
          title: '✨ 双人羁绊能量槽 & 三选一合体技',
          status: `满${TEAM_BOND_MAX}点释放`,
          active: isTeam,
          desc: `队伍共享羁绊槽（0~${TEAM_BOND_MAX}）：化解危机 +${TEAM_BOND_GAIN_HAZARD_COUNTER}、踩风洞捷径 +${TEAM_BOND_GAIN_SHORTCUT}、商店赠金 +${TEAM_BOND_GAIN_SHOP_TRANSFER}、先驱援护 +${TEAM_BOND_GAIN_PIONEER}、同格集结 +${TEAM_BOND_GAIN_ALLY_MEET}、率先登顶 +${TEAM_BOND_GAIN_FINISH_FIRST}、近距借装 +${TEAM_BOND_GAIN_ASSIST}。攒满 ${TEAM_BOND_MAX} 后在自己回合掷骰前可免费发动 3 选 1（不占掷骰）：① 🛡️ 秘境双人结界（全队 +2 层护盾，自动抵挡 1~2★ 危机或滑梯）；② 🚀 疾风牵引（进度差 >${TEAM_ULTIMATE_PULL_BEHIND_STEPS} 格且均未登顶时，将落后队友拉至领先者身后 ${TEAM_ULTIMATE_PULL_BEHIND_STEPS} 格）；③ 💰 公会补给空投（全队每人 +${TEAM_ULTIMATE_SUPPLY_CASH} 金并各获 1 张战术卡）。`,
        },
        {
          title: '🏅 双人组队共享积分规则',
          status: '同队共享全额分',
          active: isTeam,
          desc: `组队局按最终队伍名次结算，同队 2 名成员获得同等全额积分：2 队局[第1队 +${TEAM_RANK_SCORE_BY_TEAMS[2][0]}]、3 队局[第1队 +${TEAM_RANK_SCORE_BY_TEAMS[3][0]} / 第2队 +${TEAM_RANK_SCORE_BY_TEAMS[3][1]}]、4 队局[第1队 +${TEAM_RANK_SCORE_BY_TEAMS[4][0]} / 第2队 +${TEAM_RANK_SCORE_BY_TEAMS[4][1]} / 第3队 +${TEAM_RANK_SCORE_BY_TEAMS[4][2]}]，可在积分排行榜按「混战 / 组队」分别筛选战绩。`,
        },
      ],
    },
    {
      key: 'base',
      heading: '⚙️ 基础参数选项全解（对应规则台所有下拉项）',
      items: [
        {
          title: '⚔️ / 🤝 玩法模式',
          status: TEAM_MODE_LABELS[cfg.teamMode].name,
          active: true,
          desc: `「${TEAM_MODE_LABELS.ffa.name}」：${TEAM_MODE_LABELS.ffa.desc}。「${TEAM_MODE_LABELS.team_2v2.name}」：${TEAM_MODE_LABELS.team_2v2.desc}。`,
        },
        {
          title: '👑 双人胜利条件（双人组队专属）',
          status: isTeam ? TEAM_WIN_RULE_LABELS[cfg.teamWinRule].name : '仅双人组队生效',
          active: isTeam,
          desc: `①「${TEAM_WIN_RULE_LABELS.both_finish.name}」：${TEAM_WIN_RULE_LABELS.both_finish.desc}。②「${TEAM_WIN_RULE_LABELS.first_finish.name}」：${TEAM_WIN_RULE_LABELS.first_finish.desc}。`,
        },
        {
          title: '💰 初始资金（金币）',
          status: `${cfg.startingCash} 金币`,
          active: true,
          desc: '开局阶段每位探险家发放的初始军费（600~3000 金）。预算越低越考验初期取舍与赌骰勇猛，预算越高则能多件防护与战术卡齐飞。',
        },
        {
          title: '🛟 回原点补贴金',
          status: `+${cfg.restartSubsidy} 金币`,
          active: true,
          desc: '遭遇危机应对失败被弹飞回 #0 起点营地时，公会发放的东山再起补助金（0~800 金），同时会免费开启一次起点商栈方便重整出发。',
        },
        {
          title: '🛒 商店购物时机',
          status: SHOP_TIMING_LABELS[cfg.shopTiming].name,
          active: true,
          desc: `①「${SHOP_TIMING_LABELS.pass_or_land.name}」：${SHOP_TIMING_LABELS.pass_or_land.desc}；②「${SHOP_TIMING_LABELS.land_only.name}」：${SHOP_TIMING_LABELS.land_only.desc}；③「${SHOP_TIMING_LABELS.anywhere.name}」：${SHOP_TIMING_LABELS.anywhere.desc}（当前溢价倍率 ${cfg.anywhereShopMarkup}x）。`,
        },
        {
          title: '💥 应对失败惩罚',
          status: PENALTY_MODE_LABELS[cfg.penaltyMode].name,
          active: true,
          desc: `①「${PENALTY_MODE_LABELS.return_start.name}」：${PENALTY_MODE_LABELS.return_start.desc}；②「${PENALTY_MODE_LABELS.checkpoint.name}」：${PENALTY_MODE_LABELS.checkpoint.desc}；③「${PENALTY_MODE_LABELS.tiered.name}」：${PENALTY_MODE_LABELS.tiered.desc}。`,
        },
        {
          title: '👁️ 意外格情报展示',
          status: HAZARD_VISIBILITY_LABELS[cfg.hazardVisibility].name,
          active: true,
          desc: `①「${HAZARD_VISIBILITY_LABELS.open.name}」：${HAZARD_VISIBILITY_LABELS.open.desc}；②「${HAZARD_VISIBILITY_LABELS.semi_fog.name}」：${HAZARD_VISIBILITY_LABELS.semi_fog.desc}；③「${HAZARD_VISIBILITY_LABELS.blind.name}」：${HAZARD_VISIBILITY_LABELS.blind.desc}。（注：秘境险道内的暗雷在任何模式下开局均保持隐藏，踩中后揭晓）。`,
        },
        {
          title: '🏁 终点胜利规则',
          status: FINISH_RULE_LABELS[cfg.finishRule].name,
          active: true,
          desc: `①「${FINISH_RULE_LABELS.overshoot_win.name}」：${FINISH_RULE_LABELS.overshoot_win.desc}；②「${FINISH_RULE_LABELS.exact_bounce.name}」：${FINISH_RULE_LABELS.exact_bounce.desc}。`,
        },
        {
          title: '🗺️ 棋盘长度 & 🎒 背包容量',
          status: `${cfg.boardLength} 格 · 背包 ${cfg.inventoryLimit} 格`,
          active: true,
          desc: `棋盘长度支持 40 格（快局约 5~8 分钟）、60 格（标准五大地貌全体验）、80 格（长途拉锯马拉松）。背包容量控制防具/保命行囊格数（3~8 格，其中专项防具固定至多 ${MAX_DEFENSE_EQUIPPED} 件，剩余格位仅限配备保命神器），独立战术秘卡槽固定为 ${TACTIC_SLOT_LIMIT} 格不占防具位。`,
        },
        {
          title: '🛝 滑梯密度 & ⚡ AI 行动倍速',
          status: `${SLIDE_DENSITY_TEXT[cfg.slideDensity]} · AI ${cfg.aiSpeed}x`,
          active: true,
          desc: '滑梯密度控制地图中向下飞落陷阱的数量，密度越高【飞岩钩爪】和【双人结界】价值越大；AI 倍速（1x / 1.5x / 2x / 3x）控制 AI 思考与演出等待时间，对局中房主也可在右上角随时点击切换。',
        },
      ],
    },
    {
      key: 'modules',
      heading: '✨ 开关类玩法选项全解（对应规则台 9 个玩法开关）',
      items: [
        {
          title: '🔀 秘境险道岔路',
          status: cfg.enableRiskBranches ? '已开启' : '未开启',
          active: cfg.enableRiskBranches,
          desc: `途经地图岔路口时可选择闯入近道险途（大幅省步直通且藏有高额宝箱，化解危机享 ${RISK_BRANCH_BONUS_MULTIPLIER}x 赏金）；但险道内含 2 处未揭示的 3★ 暗雷，防具破甲一次消耗 ${RISK_BRANCH_DURABILITY_COST} 点耐久，且绝境禁止破财买命！`,
        },
        {
          title: '🔥 贪心连掷冲刺',
          status: cfg.enablePushLuck ? '已开启' : '未开启',
          active: cfg.enablePushLuck,
          desc: `安全停在宝箱格或营地格后，弹窗询问见好就收或贪心再掷一次狂飙骰（每回合限 1 次）：若后续化解危机成功额外奖 +${PUSH_LUCK_BONUS_CASH} 金，若应对失败则额外惩罚 -${PUSH_LUCK_FAIL_PENALTY_CASH} 金！`,
        },
        {
          title: '✨ 开局肉鸽祝福',
          status: cfg.enableBlessings ? '已开启' : '未开启',
          active: cfg.enableBlessings,
          desc: '开局整备商店提供三选一流派被动祝福（赌徒之魂：生死骰+1点且胜出加金；赏金猎人：危机连击赏金翻倍；暴躁路霸：同格碰撞双效触发；暗影商贩：进店首刷免费且买命享7折），出发前可自由切换，未选出发时自动锁定首项。',
        },
        {
          title: '👑 悬赏连击与复仇',
          status: cfg.enableComebackMechanics ? '已开启' : '未开启',
          active: cfg.enableComebackMechanics,
          desc: `连续化解危机可叠加连击赏金（每层 +${HAZARD_STREAK_BONUS_PER_STACK} 金，上限 ${HAZARD_STREAK_MAX_STACK} 层）；领先第二名 ≥${LEADER_BOUNTY_MIN_LEAD} 格的领跑者将被挂上悬赏（重创或整蛊命中奖 +${LEADER_BOUNTY_REWARD_CASH} 金）；中后段惨遭击飞回起点将激活「复仇疾行」，接下来 ${REVENGE_TURNS_GRANTED} 回合掷骰自动 +${REVENGE_BONUS_STEPS} 步！`,
        },
        {
          title: '🚀 正向风洞捷径',
          status: cfg.enableShortcuts ? '已开启' : '未开启',
          active: cfg.enableShortcuts,
          desc: `地图上分布数条绿色上升风洞索道，踩中后直接乘气流弧线飞跃超车数格（双人组队模式下顺带为队伍增加 +${TEAM_BOND_GAIN_SHORTCUT} 羁绊能量）。`,
        },
        {
          title: '😈 互坑战术卡',
          status: cfg.enableSabotageItems ? '已开启' : '未开启',
          active: cfg.enableSabotageItems,
          desc: '控制商店是否刷出及允许使用整蛊类战术卡（香蕉皮、狂风号角、蛛网束缚球、盗宝飞狐、空间错位卷轴；空间错位卷轴带 12 格射程、终点 8 格冲刺区免疫与耗回合保护）。关闭后进入纯粹配装竞速环境（仅靠路线、买命与稳步/狂飙骰决胜）。',
        },
        {
          title: '🔗 飞落点连锁触发',
          status: cfg.chainTrigger ? '已开启' : '未开启',
          active: cfg.chainTrigger,
          desc: `开启后，顺着滑梯坠落或乘风洞捷径飞到目标格时，还会继续结算落点格原本的事件（最多连锁 ${MAX_CHAIN_DEPTH} 层防无限死循环），大幅提升戏剧性与“高血压”连环惊喜。`,
        },
        {
          title: '🗺️ 每局随机地图',
          status: cfg.dynamicMap ? '已开启' : '未开启',
          active: cfg.dynamicMap,
          desc: '开启后每次开局随机打乱各路段的危机类型与飞线连接坐标，局局都是全新路线；关闭后按固定种子生成标准对照地图，适合练习背板或竞速挑战。',
        },
        {
          title: '🎲 随机先手顺序',
          status: cfg.randomTurnOrder ? '已开启' : '未开启',
          active: cfg.randomTurnOrder,
          desc: '开启后开局行动顺序会随机洗牌打乱；关闭后严格按照房间内的席位从上到下顺序出手。',
        },
      ],
    },
  ];

  const visibleSections =
    activeTab === 'all'
      ? guideSections
      : guideSections.filter((s) => s.key === activeTab);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-2.5 backdrop-blur-xs sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border-2 border-amber-400/60 bg-[#FAF6ED] shadow-2xl"
      >
        {/* 顶栏 */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-900/15 bg-gradient-to-r from-[#7C2D12] via-[#9A3412] to-[#B45309] px-4 py-3 text-white sm:px-5 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-200/30 bg-amber-400/20">
              {hasLiveConfig ? (
                <SlidersHorizontal className="h-5 w-5 text-amber-200" />
              ) : (
                <BookOpen className="h-5 w-5 text-amber-200" />
              )}
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-base font-black sm:text-lg">
                玩法介绍与全选项说明
              </h3>
              <p className="truncate text-[11px] font-medium text-amber-100/90">
                {hasLiveConfig
                  ? '右侧标签实时反映当前房间启用状态与数值'
                  : '涵盖个人混战、双人组队 2v2 与全部可配规则选项'}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="关闭玩法介绍"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-white/10 text-white transition hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 5 等宽分段导航条 */}
        <div className="shrink-0 border-b border-amber-900/10 bg-amber-50/80 px-3 py-2 sm:px-5">
          <div className="grid grid-cols-5 gap-1 rounded-2xl border border-amber-200/80 bg-white/85 p-1">
            {(
              [
                { id: 'all', label: '全部说明' },
                { id: 'ffa', label: '⚔️ 混战' },
                { id: 'team', label: '🤝 双人2v2' },
                { id: 'base', label: '⚙️ 参数' },
                { id: 'modules', label: '✨ 开关' },
              ] as const
            ).map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`cursor-pointer rounded-xl py-1.5 text-[10.5px] font-black transition sm:text-xs ${
                    selected
                      ? tab.id === 'team'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-amber-600 text-white shadow-xs'
                      : 'text-stone-600 hover:bg-amber-50 hover:text-stone-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 详情列表 */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
          {visibleSections.map((sec) => (
            <div key={sec.key} className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-black text-stone-800 sm:text-sm">{sec.heading}</h4>
                {sec.key === 'team' && !isTeam && (
                  <span className="shrink-0 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                    切至「双人组队 (2v2)」模式生效
                  </span>
                )}
              </div>

              <div className="space-y-2">
                {sec.items.map((item) => (
                  <div
                    key={item.title}
                    className={`rounded-2xl border bg-white p-3 shadow-2xs transition ${
                      item.active
                        ? sec.key === 'team'
                          ? 'border-indigo-300/90'
                          : 'border-amber-300/90'
                        : 'border-stone-200/90 opacity-85'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-black text-stone-900 sm:text-[13px]">
                        {item.title}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${
                          item.active
                            ? sec.key === 'team'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-emerald-100 text-emerald-800'
                            : 'bg-stone-100 text-stone-500'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-stone-600">
                      {item.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* 底栏 */}
        <div className="shrink-0 border-t border-amber-900/10 bg-white px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={onClose}
            className="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-amber-600 to-orange-600 py-2.5 text-sm font-black text-white shadow-sm transition hover:brightness-105"
          >
            我知道了
          </button>
        </div>
      </div>
    </div>
  );
}
