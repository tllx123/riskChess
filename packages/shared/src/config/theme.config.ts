import type { BiomeId, FlightKind, ItemRarity, TeamId } from '../types.js';

/** 双人组队队伍 ID 顺序 */
export const TEAM_IDS: TeamId[] = ['red', 'blue', 'emerald', 'violet'];

/** 双人组队队伍视觉元数据声明 */
export interface TeamMeta {
  id: TeamId;
  name: string;
  shortName: string;
  emoji: string;
  color: string;
  softBg: string;
  borderColor: string;
  badgeClass: string;
  ringColor: string;
}

export const TEAM_META: Record<TeamId, TeamMeta> = {
  red: {
    id: 'red',
    name: '红焰先锋队',
    shortName: '红焰队',
    emoji: '🔥',
    color: '#DC2626',
    softBg: 'bg-rose-50',
    borderColor: '#FCA5A5',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
    ringColor: 'rgba(220, 38, 38, 0.35)',
  },
  blue: {
    id: 'blue',
    name: '蓝星守护队',
    shortName: '蓝星队',
    emoji: '💠',
    color: '#2563EB',
    softBg: 'bg-blue-50',
    borderColor: '#93C5FD',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-300',
    ringColor: 'rgba(37, 99, 235, 0.35)',
  },
  emerald: {
    id: 'emerald',
    name: '翠林游侠队',
    shortName: '翠林队',
    emoji: '🌿',
    color: '#059669',
    softBg: 'bg-emerald-50',
    borderColor: '#6EE7B7',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    ringColor: 'rgba(5, 150, 105, 0.35)',
  },
  violet: {
    id: 'violet',
    name: '紫晶星陨队',
    shortName: '紫晶队',
    emoji: '🔮',
    color: '#7C3AED',
    softBg: 'bg-violet-50',
    borderColor: '#C4B5FD',
    badgeClass: 'bg-violet-100 text-violet-800 border-violet-300',
    ringColor: 'rgba(124, 58, 237, 0.35)',
  },
};

/** 棋盘逻辑画布基准尺寸 */
export const BOARD_WIDTH = 2200;
export const BOARD_HEIGHT = 1320;

/** 玩家可选代表色（严禁在其他文件中硬编码颜色值） */
export interface PlayerColorOption {
  color: string;
  name: string;
  solidTextColor: string;
  ringColor: string;
}

export const PLAYER_COLOR_OPTIONS: PlayerColorOption[] = [
  { color: '#2563EB', name: '蔚蓝徽章', solidTextColor: '#FFFFFF', ringColor: 'rgba(37, 99, 235, 0.35)' },
  { color: '#DC2626', name: '绯红战旗', solidTextColor: '#FFFFFF', ringColor: 'rgba(220, 38, 38, 0.35)' },
  { color: '#D97706', name: '琥珀金辉', solidTextColor: '#FFFFFF', ringColor: 'rgba(217, 119, 6, 0.35)' },
  { color: '#059669', name: '翡翠林语', solidTextColor: '#FFFFFF', ringColor: 'rgba(5, 150, 105, 0.35)' },
  { color: '#7C3AED', name: '星辰秘紫', solidTextColor: '#FFFFFF', ringColor: 'rgba(124, 58, 237, 0.35)' },
  { color: '#DB2777', name: '蔷薇玫瑰', solidTextColor: '#FFFFFF', ringColor: 'rgba(219, 39, 119, 0.35)' },
  { color: '#0891B2', name: '冰川青晶', solidTextColor: '#FFFFFF', ringColor: 'rgba(8, 145, 178, 0.35)' },
  { color: '#EA580C', name: '熔岩赤橙', solidTextColor: '#FFFFFF', ringColor: 'rgba(234, 88, 12, 0.35)' },
  { color: '#4F46E5', name: '深渊靛蓝', solidTextColor: '#FFFFFF', ringColor: 'rgba(79, 70, 229, 0.35)' },
  { color: '#65A30D', name: '苔藓嫩绿', solidTextColor: '#FFFFFF', ringColor: 'rgba(101, 163, 13, 0.35)' },
  { color: '#334155', name: '玄铁暗岩', solidTextColor: '#FFFFFF', ringColor: 'rgba(51, 65, 85, 0.35)' },
  { color: '#92400E', name: '古铜橡木', solidTextColor: '#FFFFFF', ringColor: 'rgba(146, 64, 14, 0.35)' },
];

export const PLAYER_COLORS: string[] = PLAYER_COLOR_OPTIONS.map((item) => item.color);

/** 奇幻探险家预设头像 */
export const PLAYER_AVATARS: string[] = [
  '🧭', '🧙', '🧝', '🦊', '🦁', '🦉', '🐉', '🛡️', '🏹', '🪄',
];

/** 5 大奇幻秘境地貌视觉声明 */
export interface BiomeMeta {
  id: BiomeId;
  name: string;
  emoji: string;
  subtitle: string;
  bgTint: string;
  borderTint: string;
  badgeClass: string;
  accentColor: string;
}

export const BIOME_META: Record<BiomeId, BiomeMeta> = {
  emerald: {
    id: 'emerald',
    name: '翡翠古林',
    emoji: '🌿',
    subtitle: '迷雾低语的起点密林',
    bgTint: 'rgba(16, 185, 129, 0.08)',
    borderTint: 'rgba(16, 185, 129, 0.28)',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    accentColor: '#059669',
  },
  abyss: {
    id: 'abyss',
    name: '沧溟潮沼',
    emoji: '🌊',
    subtitle: '激流与瘴气交织的泽国',
    bgTint: 'rgba(14, 165, 233, 0.08)',
    borderTint: 'rgba(14, 165, 233, 0.28)',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-300',
    accentColor: '#0284C7',
  },
  volcano: {
    id: 'volcano',
    name: '赤焰裂谷',
    emoji: '🌋',
    subtitle: '熔岩翻涌的炽热险境',
    bgTint: 'rgba(249, 115, 22, 0.09)',
    borderTint: 'rgba(249, 115, 22, 0.3)',
    badgeClass: 'bg-orange-100 text-orange-800 border-orange-300',
    accentColor: '#EA580C',
  },
  glacier: {
    id: 'glacier',
    name: '凛冬霜脊',
    emoji: '❄️',
    subtitle: '狂风暴雪封锁的冰峰',
    bgTint: 'rgba(99, 102, 241, 0.08)',
    borderTint: 'rgba(99, 102, 241, 0.28)',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-300',
    accentColor: '#4F46E5',
  },
  astral: {
    id: 'astral',
    name: '星陨神殿',
    emoji: '✨',
    subtitle: '通往荣耀王座的终极天堑',
    bgTint: 'rgba(168, 85, 247, 0.09)',
    borderTint: 'rgba(168, 85, 247, 0.32)',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-300',
    accentColor: '#7C3AED',
  },
};

/** 飞线动画样式与时长声明 */
export interface FlightStyleMeta {
  stroke: string;
  glow: string;
  ringColor: string;
  badgeBg: string;
  durationMs: number;
}

export const FLIGHT_STYLE_CONFIG: Record<FlightKind, FlightStyleMeta> = {
  slide_down: {
    stroke: '#E11D48',
    glow: 'rgba(225, 29, 72, 0.35)',
    ringColor: '#FB7185',
    badgeBg: 'from-rose-600 to-orange-500',
    durationMs: 1150,
  },
  shortcut_up: {
    stroke: '#10B981',
    glow: 'rgba(16, 185, 129, 0.35)',
    ringColor: '#34D399',
    badgeBg: 'from-emerald-600 to-teal-500',
    durationMs: 1050,
  },
  return_start: {
    stroke: '#DC2626',
    glow: 'rgba(220, 38, 38, 0.42)',
    ringColor: '#EF4444',
    badgeBg: 'from-red-700 to-amber-600',
    durationMs: 1350,
  },
  swap: {
    stroke: '#8B5CF6',
    glow: 'rgba(139, 92, 246, 0.38)',
    ringColor: '#A78BFA',
    badgeBg: 'from-violet-600 to-fuchsia-600',
    durationMs: 1100,
  },
  glide: {
    stroke: '#0EA5E9',
    glow: 'rgba(14, 165, 233, 0.38)',
    ringColor: '#38BDF8',
    badgeBg: 'from-sky-500 to-indigo-500',
    durationMs: 850,
  },
};

/** 道具稀有度标签声明 */
export const RARITY_META: Record<
  ItemRarity,
  { label: string; borderClass: string; badgeClass: string }
> = {
  common: {
    label: '常规装备',
    borderClass: 'border-stone-300',
    badgeClass: 'bg-stone-100 text-stone-700',
  },
  rare: {
    label: '精良秘具',
    borderClass: 'border-sky-300',
    badgeClass: 'bg-sky-100 text-sky-800',
  },
  epic: {
    label: '史诗奇物',
    borderClass: 'border-purple-300',
    badgeClass: 'bg-purple-100 text-purple-800',
  },
  legendary: {
    label: '传说圣器',
    borderClass: 'border-amber-400',
    badgeClass: 'bg-amber-100 text-amber-900',
  },
};
