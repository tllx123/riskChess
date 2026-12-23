import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_HAZARD_TAGS,
  BIOME_META,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  FLIGHT_STYLE_CONFIG,
  HAZARD_EVENT_MAP,
  HAZARD_TAG_META,
  LEADER_BOUNTY_REWARD_CASH,
  TEAM_META,
  type BiomeId,
  type BoardSlide,
  type GameState,
  type HazardTag,
  type MapNode,
} from '@risk-chess/shared';
import {
  Crosshair,
  Eye,
  EyeOff,
  Lock,
  Map as MapIcon,
  RotateCcw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PlayerAvatar } from './PlayerAvatar';
import { getCounterItemsForTag } from './ItemDefenseBadges';
import {
  FlightEffectsLayer,
  computeBezierCurve,
  type ActiveFlightAnim,
} from './FlightEffectsLayer';

/** 棋子头顶即时飘字反馈数据 */
export interface FloatingTextItem {
  id: string;
  playerId: string;
  text: string;
  tone: 'gold' | 'good' | 'danger' | 'combo' | 'info';
  delayMs?: number;
}

/** 掷骰悬停预判的单格落点与风险标签 */
export interface LandingPreviewItem {
  nodeIndex: number;
  stepsLabel: string;
  tone: 'safe' | 'good' | 'warn' | 'danger' | 'finish';
  badge: string;
}

interface BoardCanvasProps {
  game: GameState;
  activeFlight: ActiveFlightAnim | null;
  visualPositions?: Record<string, number>;
  /** 当前真正需要镜头锁定的玩家 ID（走步/飞线期间不受 advanceTurn 影响） */
  focusPlayerId?: string | null;
  /** 当前正在逐格跳走的棋子 ID */
  walkingPlayerId?: string | null;
  /** 当前走步进度气泡（例如 2 / 5） */
  stepProgress?: { current: number; total: number } | null;
  /** 本次走步经过的格号轨迹 */
  walkTrail?: number[];
  activeStepIndex?: number | null;
  stepDurationMs?: number;
  flightFocusIndex?: number | null;
  selectingTileMode?: boolean;
  /** 悬停掷骰模式时展示的潜在落点与风险预判 */
  landingPreviews?: LandingPreviewItem[];
  /** 棋子头顶即时飘字反馈队列 */
  floatingTexts?: FloatingTextItem[];
  /** 当前触发领跑悬赏的第一名玩家 ID */
  leaderBountyPlayerId?: string | null;
  onSelectTile?: (nodeIndex: number) => void;
  onFlightComplete?: (seq: number) => void;
}

/** 单个棋盘格的 3D 地貌视觉描述 */
interface NodeVisualMeta {
  emoji: string;
  bg: string;
  rim: string;
  sub: string;
  /** 3D 模式下相对棋盘地面的抬升高度（px） */
  elevationZ: number;
  /** 3D 实体厚边厚度（px） */
  rimHeight: number;
  /** 地貌专属动态/纹理样式类 */
  surfaceClass: string;
  /** 是否为凹陷坑洞型地貌（熔岩/毒沼/机关坑） */
  recessed?: boolean;
  /** 3D 模式下的环境微光色 */
  accentGlow?: string;
  /** 可见危机大类标签（用于显示防具对应色标角标） */
  hazardTag?: HazardTag;
}

/** 按危机大类统一生成专属配色与材质（与商店防具标签色系 100% 对齐） */
function getHazardTagVisual(
  tag: HazardTag,
  isHigh: boolean,
  isRiskBranch?: boolean
): Pick<
  NodeVisualMeta,
  'bg' | 'rim' | 'surfaceClass' | 'elevationZ' | 'rimHeight' | 'recessed' | 'accentGlow' | 'hazardTag'
> {
  const elevationZ = isRiskBranch ? 10 : isHigh ? 1 : 2;
  const rimHeight = isRiskBranch ? 8 : 3;
  const recessed = !isRiskBranch;

  switch (tag) {
    case 'elemental':
      // 天灾元素：炽橙色系（对应元素抗性防具）
      return {
        bg: isHigh
          ? 'text-orange-50 border-orange-400'
          : 'text-orange-950 border-orange-500',
        rim: isHigh ? '#7C2D12' : '#EA580C',
        surfaceClass: isHigh ? 'tile-surface-lava' : 'tile-surface-elemental',
        elevationZ,
        rimHeight,
        recessed,
        accentGlow: isHigh ? 'rgba(234, 88, 12, 0.5)' : 'rgba(249, 115, 22, 0.28)',
        hazardTag: 'elemental',
      };
    case 'toxic':
      // 毒瘴诅咒：紫罗兰色系（对应圣光净灵防具）
      return {
        bg: isHigh
          ? 'text-purple-50 border-purple-400'
          : 'text-purple-950 border-purple-500',
        rim: isHigh ? '#3B0764' : '#7C3AED',
        surfaceClass: isHigh ? 'tile-surface-toxic' : 'tile-surface-toxic-soft',
        elevationZ,
        rimHeight,
        recessed,
        accentGlow: isHigh ? 'rgba(147, 51, 234, 0.48)' : 'rgba(124, 58, 237, 0.28)',
        hazardTag: 'toxic',
      };
    case 'terrain':
      // 地形机关：天蓝色系（对应工程硬甲防具）
      return {
        bg: isHigh
          ? 'text-sky-50 border-sky-300'
          : 'text-sky-950 border-sky-500',
        rim: isHigh ? '#0C4A6E' : '#0284C7',
        surfaceClass: isHigh ? 'tile-surface-terrain-high' : 'tile-surface-terrain',
        elevationZ,
        rimHeight,
        recessed,
        accentGlow: isHigh ? 'rgba(2, 132, 199, 0.45)' : 'rgba(14, 165, 233, 0.25)',
        hazardTag: 'terrain',
      };
    case 'ambush':
      // 劫匪伏击：玫红色系（对应通行凭证防具）
      return {
        bg: isHigh
          ? 'text-rose-50 border-rose-300'
          : 'text-rose-950 border-rose-500',
        rim: isHigh ? '#881337' : '#BE123C',
        surfaceClass: isHigh ? 'tile-surface-ambush-high' : 'tile-surface-ambush',
        elevationZ,
        rimHeight,
        recessed,
        accentGlow: isHigh ? 'rgba(225, 29, 72, 0.45)' : 'rgba(244, 63, 94, 0.25)',
        hazardTag: 'ambush',
      };
  }
}

/** 随焦点玩家所在地貌平滑过渡的 3D 舞台环境光背景 */
const BIOME_STAGE_BG_3D: Record<BiomeId, string> = {
  emerald: 'radial-gradient(ellipse at 50% 35%, #F6F4E1 0%, #DFDFC2 62%, #B8C4A3 100%)',
  abyss: 'radial-gradient(ellipse at 50% 35%, #EEF6F9 0%, #D3E4EC 62%, #A5C3D4 100%)',
  volcano: 'radial-gradient(ellipse at 50% 35%, #FBF0E4 0%, #EBD0B8 62%, #CFA382 100%)',
  glacier: 'radial-gradient(ellipse at 50% 35%, #F1F4FB 0%, #D8E0F0 62%, #B2C0DC 100%)',
  astral: 'radial-gradient(ellipse at 50% 35%, #F5EFFB 0%, #DFD1EE 62%, #BDA8D8 100%)',
};

/** 渲染单个棋盘格的图标、配色、3D 高度与地貌质感 */
function getNodeVisual(node: MapNode, game: GameState): NodeVisualMeta {
  const vis = game.config.hazardVisibility;
  switch (node.type) {
    case 'start':
      return {
        emoji: '⛺',
        bg: 'text-white border-emerald-200',
        rim: '#064E3B',
        sub: '起点',
        elevationZ: 10,
        rimHeight: 10,
        surfaceClass: 'tile-surface-start',
        accentGlow: 'rgba(16, 185, 129, 0.32)',
      };
    case 'finish':
      return {
        emoji: '👑',
        bg: 'text-white border-yellow-100',
        rim: '#92400E',
        sub: '终点',
        elevationZ: 15,
        rimHeight: 13,
        surfaceClass: 'tile-surface-finish',
        accentGlow: 'rgba(245, 158, 11, 0.55)',
      };
    case 'shop':
      return {
        emoji: '🏪',
        bg: 'text-amber-950 border-amber-500',
        rim: '#B45309',
        sub: '商店',
        elevationZ: 8,
        rimHeight: 8,
        surfaceClass: 'tile-surface-shop',
        accentGlow: 'rgba(245, 158, 11, 0.25)',
      };
    case 'treasure':
      return {
        emoji: '💰',
        bg: 'text-amber-950 border-yellow-400',
        rim: '#A16207',
        sub: `+${node.treasureCash ?? 200}`,
        elevationZ: 8,
        rimHeight: 8,
        surfaceClass: 'tile-surface-treasure',
        accentGlow: 'rgba(234, 179, 8, 0.35)',
      };
    case 'checkpoint':
      return {
        emoji: '🏛️',
        bg: 'text-teal-950 border-teal-400',
        rim: '#115E59',
        sub: '营地',
        elevationZ: 10,
        rimHeight: 10,
        surfaceClass: 'tile-surface-temple',
        accentGlow: 'rgba(20, 184, 166, 0.34)',
      };
    case 'fate':
      return {
        emoji: '✨',
        bg: 'text-indigo-950 border-indigo-400',
        rim: '#4338CA',
        sub: '奇遇',
        elevationZ: 7,
        rimHeight: 7,
        surfaceClass: 'tile-surface-fate',
        accentGlow: 'rgba(99, 102, 241, 0.3)',
      };
    case 'slide_down':
      return {
        emoji: '🛝',
        bg: 'text-rose-950 border-rose-500',
        rim: '#9F1239',
        sub: `→${node.slideTargetIndex}`,
        elevationZ: 4,
        rimHeight: 5,
        surfaceClass: 'tile-surface-slide',
        accentGlow: 'rgba(244, 63, 94, 0.28)',
      };
    case 'shortcut_up':
      return {
        emoji: '🚀',
        bg: 'text-emerald-950 border-emerald-500',
        rim: '#047857',
        sub: `→${node.slideTargetIndex}`,
        elevationZ: 7,
        rimHeight: 7,
        surfaceClass: 'tile-surface-shortcut',
        accentGlow: 'rgba(16, 185, 129, 0.32)',
      };
    case 'hazard': {
      const hz = node.hazardId ? HAZARD_EVENT_MAP[node.hazardId] : undefined;
      if (node.isRiskBranch && !node.revealed) {
        return {
          emoji: '❓',
          bg: 'text-purple-100 border-purple-400',
          rim: '#3B0764',
          sub: '暗雷★★★',
          elevationZ: 11,
          rimHeight: 9,
          surfaceClass: 'tile-surface-branch',
          accentGlow: 'rgba(168, 85, 247, 0.45)',
        };
      }
      if (vis === 'blind' && !node.revealed) {
        return {
          emoji: '❓',
          bg: 'bg-stone-200 text-stone-700 border-stone-400',
          rim: '#78716C',
          sub: '盲盒',
          elevationZ: 2,
          rimHeight: 4,
          surfaceClass: 'tile-surface-blind',
          recessed: true,
        };
      }
      if (vis === 'semi_fog' && !node.revealed && hz) {
        const tagMeta = HAZARD_TAG_META[hz.tag];
        return {
          emoji: tagMeta.emoji,
          sub: tagMeta.name.slice(0, 2),
          ...getHazardTagVisual(hz.tag, false, node.isRiskBranch),
        };
      }
      if (hz) {
        const stars = '★'.repeat(hz.dangerLevel);
        const isHigh = hz.dangerLevel === 3;
        return {
          emoji: hz.emoji,
          sub: stars,
          ...getHazardTagVisual(hz.tag, isHigh, node.isRiskBranch),
        };
      }
      return {
        emoji: '⚠️',
        bg: 'bg-white text-stone-800 border-stone-300',
        rim: '#A8A29E',
        sub: '危机',
        elevationZ: 2,
        rimHeight: 4,
        surfaceClass: 'tile-surface-blind',
        recessed: true,
      };
    }
  }
}

/** 相机自适应与跟拍缩放集中配置 */
const CAMERA_CONFIG = {
  minScaleFloor: 0.14,
  maxScale: 1.45,
  /** 移动端竖屏跟拍时，按地图总格数声明横向期望覆盖的逻辑画布宽度（约 5~6 个格子） */
  mobileLogicalSpanW: {
    40: 960,
    60: 920,
    80: 840,
  } as Record<40 | 60 | 80, number>,
  /** 桌面端跟拍时，按地图总格数声明横向期望覆盖的逻辑画布宽度 */
  desktopLogicalSpanW: {
    40: 1520,
    60: 1460,
    80: 1380,
  } as Record<40 | 60 | 80, number>,
  mobileFollowMin: 0.34,
  mobileFollowMax: 0.62,
  desktopFollowMin: 0.54,
  desktopFollowMax: 0.92,
  fitAllMax: 0.95,
  perspFactor3D: 0.84,
  follow3DScaleFactor: 0.94,
  perspectivePx: 1900,
  safeMarginXRatio: 0.17,
  safeMarginTopRatio: 0.18,
  safeMarginBottomRatio: 0.16,
} as const;

/** 将棋盘节点坐标正向投影到当前视口屏幕像素坐标（精确匹配 CSS 2D/3D 变换顺序） */
function projectNodeToViewport(
  node: { x: number; y: number },
  offset: { x: number; y: number },
  scale: number,
  cw: number,
  ch: number,
  active3D: boolean,
  tiltDeg: number,
  yawDeg: number
): { x: number; y: number } {
  const px = offset.x + node.x * scale;
  const py = offset.y + node.y * scale;
  if (!active3D) {
    return { x: px, y: py };
  }

  const dx = px - cw / 2;
  const dy = py - ch / 2;
  const yawRad = (yawDeg * Math.PI) / 180;
  const tiltRad = (tiltDeg * Math.PI) / 180;

  // CSS rotateX(tilt) rotateZ(yaw) 从右向左依次变换
  const x1 = dx * Math.cos(yawRad) - dy * Math.sin(yawRad);
  const y1 = dx * Math.sin(yawRad) + dy * Math.cos(yawRad);
  const y2 = y1 * Math.cos(tiltRad);
  const z2 = y1 * Math.sin(tiltRad);

  const p = CAMERA_CONFIG.perspectivePx;
  const perspScale = p / Math.max(120, p - z2);
  return {
    x: cw / 2 + x1 * perspScale,
    y: ch / 2 + y2 * perspScale,
  };
}

/** 判断目标节点是否仍在当前视口的安全可视区（Deadzone）内，避免棋子移动时棋盘频繁晃动 */
function isNodeInSafeViewport(
  node: { x: number; y: number },
  offset: { x: number; y: number },
  scale: number,
  cw: number,
  ch: number,
  active3D: boolean,
  tiltDeg: number,
  yawDeg: number
): boolean {
  const { x, y } = projectNodeToViewport(node, offset, scale, cw, ch, active3D, tiltDeg, yawDeg);
  const marginX = Math.min(cw * 0.28, Math.max(52, Math.min(110, cw * CAMERA_CONFIG.safeMarginXRatio)));
  const marginTop = Math.min(
    ch * 0.28,
    Math.max(66, Math.min(115, ch * CAMERA_CONFIG.safeMarginTopRatio))
  );
  const marginBottom = Math.min(
    ch * 0.26,
    Math.max(58, Math.min(105, ch * CAMERA_CONFIG.safeMarginBottomRatio))
  );
  return x >= marginX && x <= cw - marginX && y >= marginTop && y <= ch - marginBottom;
}

function computeSafeMinScale(cw: number, ch: number): number {
  const fitBase = Math.min(cw / BOARD_WIDTH, ch / BOARD_HEIGHT);
  return Math.max(CAMERA_CONFIG.minScaleFloor, Math.min(0.45, fitBase * 0.78));
}

/** 根据当前视口尺寸、2D/3D模式与地图长度计算最佳跟拍缩放比例 */
function computeAdaptiveFollowScale(
  cw: number,
  ch: number,
  active3D: boolean,
  boardLength: number
): number {
  const isMobile = cw < 640;
  const availW = Math.max(120, cw - (isMobile ? 20 : 48));
  const availH = Math.max(120, ch - (isMobile ? 32 : 56));
  const fitBase = Math.min(availW / BOARD_WIDTH, availH / BOARD_HEIGHT);
  const lenKey: 40 | 60 | 80 = boardLength <= 40 ? 40 : boardLength <= 60 ? 60 : 80;

  if (isMobile) {
    const targetSpanW = CAMERA_CONFIG.mobileLogicalSpanW[lenKey];
    const byWidth = cw / targetSpanW;
    const byHeight = (ch * (active3D ? 0.92 : 0.86)) / (BOARD_HEIGHT * 0.74);
    const raw = Math.min(byWidth, byHeight) * (active3D ? CAMERA_CONFIG.follow3DScaleFactor : 1);
    return Math.max(
      CAMERA_CONFIG.mobileFollowMin,
      Math.min(CAMERA_CONFIG.mobileFollowMax, Math.max(fitBase * 1.15, raw))
    );
  }

  const byWidth = availW / CAMERA_CONFIG.desktopLogicalSpanW[lenKey];
  const raw = byWidth * (active3D ? 0.96 : 1);
  return Math.max(
    CAMERA_CONFIG.desktopFollowMin,
    Math.min(CAMERA_CONFIG.desktopFollowMax, raw)
  );
}

export function BoardCanvas({
  game,
  activeFlight,
  visualPositions,
  focusPlayerId = null,
  walkingPlayerId = null,
  stepProgress = null,
  walkTrail = [],
  activeStepIndex = null,
  stepDurationMs = 380,
  flightFocusIndex = null,
  selectingTileMode = false,
  landingPreviews = [],
  floatingTexts = [],
  leaderBountyPlayerId = null,
  onSelectTile,
  onFlightComplete,
}: BoardCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const boardLayerRef = useRef<HTMLDivElement | null>(null);

  const previewMap = useMemo(() => {
    const map = new Map<number, LandingPreviewItem>();
    for (const item of landingPreviews) {
      map.set(item.nodeIndex, item);
    }
    return map;
  }, [landingPreviews]);

  const floatingByPlayer = useMemo(() => {
    const map = new Map<string, FloatingTextItem[]>();
    for (const item of floatingTexts) {
      const list = map.get(item.playerId) ?? [];
      list.push(item);
      map.set(item.playerId, list);
    }
    return map;
  }, [floatingTexts]);

  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [tiltDeg, setTiltDeg] = useState(38);
  const [yawDeg, setYawDeg] = useState(-4);

  const [scale, setScale] = useState(0.55);
  const [offset, setOffset] = useState({ x: 20, y: 20 });
  const [followCurrent, setFollowCurrent] = useState(true);
  const [camTransitionMs, setCamTransitionMs] = useState(0);
  const [camLinear, setCamLinear] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [selectedNode, setSelectedNode] = useState<MapNode | null>(null);
  const [highlightedSlideId, setHighlightedSlideId] = useState<string | null>(null);
  const [showSlideLines, setShowSlideLines] = useState(true);

  const liveTransformRef = useRef({ scale: 0.55, x: 20, y: 20 });
  const gestureRafRef = useRef<number | null>(null);
  const dragStartRef = useRef({ x: 0, y: 0, origX: 0, origY: 0 });
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{
    dist: number;
    scale: number;
    midX: number;
    midY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const movedRef = useRef(false);
  const isOverviewRef = useRef(false);
  const hasMountedCamRef = useRef(false);
  const justLayoutMountedRef = useRef(false);
  const prevFocusIdRef = useRef<string | null>(null);
  /** 跟拍锁定模式下由玩家通过缩放微调的自定义比例；为 null 时始终采用视口自适应比例 */
  const userCustomScaleRef = useRef<number | null>(null);

  const is3D = viewMode === '3d';
  const nodes = game.nodes;
  const currentPlayer = game.players[game.currentPlayerIndex];
  const focusPlayer =
    (focusPlayerId ? game.players.find((p) => p.id === focusPlayerId) : null) ?? currentPlayer;

  const currentFocusPos =
    flightFocusIndex ??
    activeStepIndex ??
    (focusPlayer ? visualPositions?.[focusPlayer.id] ?? focusPlayer.position : undefined);

  if (!dragging) {
    liveTransformRef.current = { scale, x: offset.x, y: offset.y };
  }

  const getSafeMinScale = useCallback(() => {
    const cw = containerRef.current?.clientWidth ?? 800;
    const ch = containerRef.current?.clientHeight ?? 600;
    return computeSafeMinScale(cw, ch);
  }, []);

  const clampCameraOffset = useCallback((x: number, y: number, s: number) => {
    const cw = containerRef.current?.clientWidth ?? 800;
    const ch = containerRef.current?.clientHeight ?? 600;
    const minX = -BOARD_WIDTH * s + Math.min(180, cw * 0.3);
    const maxX = cw - Math.min(180, cw * 0.3);
    const minY = -BOARD_HEIGHT * s + Math.min(160, ch * 0.3);
    const maxY = ch - Math.min(160, ch * 0.3);
    return {
      x: Number.isFinite(x) ? Math.max(minX, Math.min(maxX, x)) : 0,
      y: Number.isFinite(y) ? Math.max(minY, Math.min(maxY, y)) : 0,
    };
  }, []);

  const scheduleDomTransform = useCallback(
    (x: number, y: number, s: number) => {
      const clamped = clampCameraOffset(x, y, s);
      liveTransformRef.current = { x: clamped.x, y: clamped.y, scale: s };
      if (gestureRafRef.current !== null) return;
      gestureRafRef.current = window.requestAnimationFrame(() => {
        gestureRafRef.current = null;
        const el = boardLayerRef.current;
        if (!el) return;
        const t = liveTransformRef.current;
        el.style.transform = `translate3d(${t.x}px, ${t.y}px, 0) scale3d(${t.scale}, ${t.scale}, ${t.scale})`;
      });
    },
    [clampCameraOffset]
  );

  const commitLiveTransform = useCallback(() => {
    if (gestureRafRef.current !== null) {
      window.cancelAnimationFrame(gestureRafRef.current);
      gestureRafRef.current = null;
    }
    const t = liveTransformRef.current;
    setScale(t.scale);
    setOffset({ x: t.x, y: t.y });
  }, []);

  const centerOnNode = useCallback(
    (
      nodeIndex: number,
      targetScale?: number,
      options?: { transitionMs?: number; linear?: boolean; modeOverride?: '2d' | '3d' }
    ) => {
      isOverviewRef.current = false;
      const container = containerRef.current;
      const node = nodes[nodeIndex];
      if (!container || !node) return;
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (cw <= 0 || ch <= 0) return;

      const active3D = (options?.modeOverride ?? viewMode) === '3d';
      const adaptiveScale = computeAdaptiveFollowScale(
        cw,
        ch,
        active3D,
        game.config.boardLength
      );
      const nextScale = Math.min(
        CAMERA_CONFIG.maxScale,
        Math.max(
          computeSafeMinScale(cw, ch),
          targetScale ?? userCustomScaleRef.current ?? adaptiveScale
        )
      );
      const dur = hasMountedCamRef.current ? options?.transitionMs ?? 400 : 0;
      hasMountedCamRef.current = true;
      setCamLinear(Boolean(options?.linear));
      setCamTransitionMs(dur);
      setScale(nextScale);

      // 计算柔和边距钳位：棋盘比视口小则直接居中，大则允许边缘留少量呼吸余白且不露出大片空白
      const boardW = BOARD_WIDTH * nextScale;
      const boardH = BOARD_HEIGHT * nextScale;
      const edgePadX = Math.min(cw * 0.22, 110);
      const edgePadY = Math.min(ch * 0.22, 95);

      const finalX =
        boardW <= cw
          ? (cw - boardW) / 2
          : Math.max(cw - boardW - edgePadX, Math.min(edgePadX, cw / 2 - node.x * nextScale));

      const finalY =
        boardH <= ch
          ? (ch - boardH) / 2
          : Math.max(ch - boardH - edgePadY, Math.min(edgePadY, ch * 0.52 - node.y * nextScale));

      liveTransformRef.current = { scale: nextScale, x: finalX, y: finalY };
      setOffset({ x: finalX, y: finalY });
    },
    [game.config.boardLength, nodes, viewMode]
  );

  const fitAll = useCallback(
    (modeOverride?: '2d' | '3d', transitionMs = 460) => {
      isOverviewRef.current = true;
      const container = containerRef.current;
      if (!container) return;
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (cw <= 0 || ch <= 0) return;

      const active3D = (modeOverride ?? viewMode) === '3d';
      const padX = cw < 640 ? 14 : 36;
      const padY = cw < 640 ? 36 : 48;
      const availW = Math.max(120, cw - padX * 2);
      const availH = Math.max(120, ch - padY * 2);
      const cosTilt = active3D ? Math.cos((tiltDeg * Math.PI) / 180) : 1;
      const perspFactor = active3D ? CAMERA_CONFIG.perspFactor3D : 1;

      const nextScale = Math.max(
        computeSafeMinScale(cw, ch),
        Math.min(
          CAMERA_CONFIG.fitAllMax,
          Math.min(availW / BOARD_WIDTH, availH / (BOARD_HEIGHT * Math.max(0.72, cosTilt))) *
            perspFactor
        )
      );

      setCamLinear(false);
      setCamTransitionMs(hasMountedCamRef.current ? transitionMs : 0);
      hasMountedCamRef.current = true;
      setScale(nextScale);
      const nextOffset = {
        x: (cw - BOARD_WIDTH * nextScale) / 2,
        y: (ch - BOARD_HEIGHT * nextScale) / 2,
      };
      liveTransformRef.current = { scale: nextScale, x: nextOffset.x, y: nextOffset.y };
      setOffset(nextOffset);
    },
    [tiltDeg, viewMode]
  );

  const switchViewMode = (mode: '2d' | '3d') => {
    setViewMode(mode);
    if (mode === '3d') {
      setTiltDeg(38);
      setYawDeg(-4);
    }
    if (isOverviewRef.current) {
      window.setTimeout(() => fitAll(mode, 380), 20);
    } else if (followCurrent && currentFocusPos !== undefined) {
      userCustomScaleRef.current = null;
      window.setTimeout(() => {
        centerOnNode(currentFocusPos, undefined, { transitionMs: 380, modeOverride: mode });
      }, 20);
    }
  };

  // 首帧挂载立即按真实容器尺寸无动画居中聚焦到当前行动玩家，避免初入地图过大或闪跳
  useLayoutEffect(() => {
    if (hasMountedCamRef.current) return;
    const container = containerRef.current;
    if (!container || container.clientWidth <= 0 || container.clientHeight <= 0) return;

    if (followCurrent && currentFocusPos !== undefined) {
      centerOnNode(currentFocusPos, undefined, { transitionMs: 0 });
    } else {
      fitAll(undefined, 0);
    }
    justLayoutMountedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 自动跟拍策略：只要目标格还在屏幕安全视野区内，地图保持静止；仅当即将走出视野区时平滑跟移
  useEffect(() => {
    if (justLayoutMountedRef.current) {
      justLayoutMountedRef.current = false;
      prevFocusIdRef.current = focusPlayer?.id ?? null;
      return;
    }

    const container = containerRef.current;
    if (!container) return;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw <= 0 || ch <= 0) return;

    const actorId = focusPlayer?.id ?? null;
    const isActorSwitch =
      prevFocusIdRef.current !== null && actorId !== null && prevFocusIdRef.current !== actorId;
    prevFocusIdRef.current = actorId;

    if (!followCurrent) {
      if (!hasMountedCamRef.current) fitAll(undefined, 0);
      return;
    }

    const targetIndex = flightFocusIndex ?? currentFocusPos;
    if (targetIndex === undefined) return;

    const isWalking = walkingPlayerId !== null && activeStepIndex !== null && flightFocusIndex === null;
    const followScale =
      userCustomScaleRef.current ??
      computeAdaptiveFollowScale(cw, ch, is3D, game.config.boardLength);

    if (hasMountedCamRef.current) {
      const curCam = liveTransformRef.current;
      const targetNode = nodes[targetIndex];
      const inSafeView = targetNode
        ? isNodeInSafeViewport(
            targetNode,
            { x: curCam.x, y: curCam.y },
            curCam.scale,
            cw,
            ch,
            is3D,
            tiltDeg,
            yawDeg
          )
        : false;
      // 目标格仍在安全可视区内时，保持地图静止不动，避免每走一步画面跟着乱晃
      if (inSafeView) {
        return;
      }
    }

    const targetScale =
      userCustomScaleRef.current ??
      (hasMountedCamRef.current ? liveTransformRef.current.scale : followScale);

    if (flightFocusIndex !== null && activeFlight) {
      const flightScale = Math.min(
        targetScale,
        Math.max(computeSafeMinScale(cw, ch), followScale * 0.92)
      );
      centerOnNode(flightFocusIndex, flightScale, {
        transitionMs: Math.max(650, Math.round(activeFlight.durationMs * 0.75)),
        linear: false,
      });
      return;
    }

    if (isWalking) {
      centerOnNode(targetIndex, targetScale, {
        transitionMs: Math.max(360, stepDurationMs + 80),
        linear: false,
      });
      return;
    }

    centerOnNode(targetIndex, targetScale, {
      transitionMs: isActorSwitch ? 560 : 400,
      linear: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    focusPlayer?.id,
    walkingPlayerId,
    currentFocusPos,
    activeStepIndex,
    flightFocusIndex,
    followCurrent,
  ]);

  const resizeStateRef = useRef({
    fitAll,
    centerOnNode,
    followCurrent,
    currentFocusPos,
  });
  resizeStateRef.current = {
    fitAll,
    centerOnNode,
    followCurrent,
    currentFocusPos,
  };

  // 仅当容器真实尺寸改变（如旋转屏幕、折叠手机底栏、拉伸窗口）时自适应重算比例
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let lastW = el.clientWidth;
    let lastH = el.clientHeight;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w <= 0 || h <= 0) return;
      if (w === lastW && h === lastH && hasMountedCamRef.current) return;
      lastW = w;
      lastH = h;
      const latest = resizeStateRef.current;
      if (!hasMountedCamRef.current) {
        if (latest.followCurrent && latest.currentFocusPos !== undefined) {
          latest.centerOnNode(latest.currentFocusPos, undefined, { transitionMs: 0 });
        } else {
          latest.fitAll(undefined, 0);
        }
        return;
      }
      if (isOverviewRef.current) {
        latest.fitAll(undefined, 180);
      } else if (latest.followCurrent && latest.currentFocusPos !== undefined) {
        userCustomScaleRef.current = null;
        latest.centerOnNode(latest.currentFocusPos, undefined, { transitionMs: 180 });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const zoomBy = (factor: number, anchorClientX?: number, anchorClientY?: number) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const minS = getSafeMinScale();
    const nextScale = Math.min(CAMERA_CONFIG.maxScale, Math.max(minS, scale * factor));

    if (followCurrent && currentFocusPos !== undefined) {
      userCustomScaleRef.current = nextScale;
      centerOnNode(currentFocusPos, nextScale, { transitionMs: 160 });
      return;
    }

    const cx = anchorClientX !== undefined ? anchorClientX - rect.left : rect.width / 2;
    const cy = anchorClientY !== undefined ? anchorClientY - rect.top : rect.height / 2;
    const ratio = nextScale / Math.max(0.05, scale);
    const nextOffset = clampCameraOffset(
      cx - (cx - offset.x) * ratio,
      cy - (cy - offset.y) * ratio,
      nextScale
    );
    isOverviewRef.current = false;
    setCamLinear(false);
    setCamTransitionMs(160);
    setScale(nextScale);
    setOffset(nextOffset);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    (e.currentTarget as HTMLDivElement).setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setCamTransitionMs(0);
    movedRef.current = false;

    if (pointersRef.current.size === 1) {
      setDragging(true);
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        origX: liveTransformRef.current.x,
        origY: liveTransformRef.current.y,
      };
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const rect = e.currentTarget.getBoundingClientRect();
      pinchStartRef.current = {
        dist,
        scale: liveTransformRef.current.scale,
        midX: (pts[0].x + pts[1].x) / 2 - rect.left,
        midY: (pts[0].y + pts[1].y) / 2 - rect.top,
        origX: liveTransformRef.current.x,
        origY: liveTransformRef.current.y,
      };
      setDragging(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      movedRef.current = true;
      isOverviewRef.current = false;
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const pinch = pinchStartRef.current;
      const minS = getSafeMinScale();
      const nextScale = Math.min(
        CAMERA_CONFIG.maxScale,
        Math.max(minS, pinch.scale * (dist / pinch.dist))
      );
      if (followCurrent) {
        userCustomScaleRef.current = nextScale;
      }
      const ratio = nextScale / pinch.scale;
      const rect = e.currentTarget.getBoundingClientRect();
      const curMidX = (pts[0].x + pts[1].x) / 2 - rect.left;
      const curMidY = (pts[0].y + pts[1].y) / 2 - rect.top;
      const nextX = curMidX - (pinch.midX - pinch.origX) * ratio;
      const nextY = curMidY - (pinch.midY - pinch.origY) * ratio;
      scheduleDomTransform(nextX, nextY, nextScale);
      return;
    }

    if (pointersRef.current.size === 1 && dragging) {
      let dx = e.clientX - dragStartRef.current.x;
      let dy = e.clientY - dragStartRef.current.y;
      if (Math.hypot(dx, dy) > 6) {
        movedRef.current = true;
        isOverviewRef.current = false;
        setFollowCurrent(false);
      }
      if (is3D) {
        const cosTilt = Math.max(0.45, Math.cos((tiltDeg * Math.PI) / 180));
        const rad = (-yawDeg * Math.PI) / 180;
        const planeDy = dy / cosTilt;
        const rotDx = dx * Math.cos(rad) - planeDy * Math.sin(rad);
        const rotDy = dx * Math.sin(rad) + planeDy * Math.cos(rad);
        dx = rotDx;
        dy = rotDy;
      }
      scheduleDomTransform(
        dragStartRef.current.origX + dx,
        dragStartRef.current.origY + dy,
        liveTransformRef.current.scale
      );
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      setDragging(false);
      commitLiveTransform();
    } else if (pointersRef.current.size === 1) {
      const [remaining] = Array.from(pointersRef.current.values());
      dragStartRef.current = {
        x: remaining.x,
        y: remaining.y,
        origX: liveTransformRef.current.x,
        origY: liveTransformRef.current.y,
      };
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    zoomBy(factor, e.clientX, e.clientY);
  };

  const roadPathD = useMemo(() => {
    const mainNodes = nodes.slice(0, game.finishIndex + 1);
    if (mainNodes.length === 0) return '';
    return mainNodes.map((n, idx) => `${idx === 0 ? 'M' : 'L'} ${n.x} ${n.y}`).join(' ');
  }, [game.finishIndex, nodes]);

  const branchPaths = useMemo(() => {
    return (game.branches ?? [])
      .map((branch) => {
        const pts = [
          nodes[branch.entryIndex],
          ...branch.nodeIndices.map((idx) => nodes[idx]),
          nodes[branch.mergeIndex],
        ].filter((n): n is MapNode => Boolean(n));
        if (pts.length < 2) return null;
        return {
          id: branch.id,
          name: branch.name,
          d: pts.map((n, idx) => `${idx === 0 ? 'M' : 'L'} ${n.x} ${n.y}`).join(' '),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [game.branches, nodes]);

  const slideCurves = useMemo(() => {
    return game.slides
      .map((slide: BoardSlide) => {
        const from = nodes[slide.fromIndex];
        const to = nodes[slide.toIndex];
        if (!from || !to) return null;
        const sign = slide.kind === 'slide_down' ? 1 : -1;
        const { pathD, cp } = computeBezierCurve(from, to, sign);
        return { slide, from, to, pathD, cp };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [game.slides, nodes]);

  // 计算五大奇幻地貌分区的包围区域与浮雕中心（用于底层地形分区渲染）
  const biomeZones = useMemo(() => {
    const groups = new Map<
      BiomeId,
      { minX: number; maxX: number; minY: number; maxY: number; count: number }
    >();
    for (const n of nodes) {
      const prev = groups.get(n.biome);
      if (!prev) {
        groups.set(n.biome, { minX: n.x, maxX: n.x, minY: n.y, maxY: n.y, count: 1 });
      } else {
        prev.minX = Math.min(prev.minX, n.x);
        prev.maxX = Math.max(prev.maxX, n.x);
        prev.minY = Math.min(prev.minY, n.y);
        prev.maxY = Math.max(prev.maxY, n.y);
        prev.count += 1;
      }
    }
    return Array.from(groups.entries()).map(([biome, box]) => {
      const padX = 96;
      const padY = 82;
      const x = Math.max(36, box.minX - padX);
      const y = Math.max(36, box.minY - padY);
      const width = Math.min(BOARD_WIDTH - 72 - x, box.maxX - box.minX + padX * 2);
      const height = Math.min(BOARD_HEIGHT - 72 - y, box.maxY - box.minY + padY * 2);
      return {
        biome,
        meta: BIOME_META[biome],
        x,
        y,
        width: Math.max(180, width),
        height: Math.max(140, height),
      };
    });
  }, [nodes]);

  // 预计算每个节点的 3D 视觉配置（同时供格子渲染与棋子 Z 轴贴地高度复用）
  const nodeVisualMap = useMemo(() => {
    const map = new Map<number, NodeVisualMeta>();
    for (const n of nodes) {
      map.set(n.index, getNodeVisual(n, game));
    }
    return map;
  }, [nodes, game]);

  const activeBiome: BiomeId =
    (currentFocusPos !== undefined ? nodes[currentFocusPos]?.biome : undefined) ?? 'emerald';

  // 为每名玩家计算稳定坐标偏移（保持 DOM key 与顺序稳定，绝不因分组重排闪烁）
  const playerCoords = useMemo(() => {
    const groups = new Map<number, string[]>();
    for (const p of game.players) {
      const pos = visualPositions?.[p.id] ?? p.position;
      const arr = groups.get(pos) ?? [];
      arr.push(p.id);
      groups.set(pos, arr);
    }

    const result: Record<string, { pos: number; x: number; y: number }> = {};
    for (const p of game.players) {
      const pos = visualPositions?.[p.id] ?? p.position;
      const node = nodes[pos];
      if (!node) continue;
      const grp = groups.get(pos) ?? [p.id];
      const idx = grp.indexOf(p.id);
      const angle = (idx / Math.max(1, grp.length)) * Math.PI * 2;
      const offsetR = grp.length > 1 ? 22 : 0;
      result[p.id] = {
        pos,
        x: node.x + Math.cos(angle) * offsetR,
        y: node.y + Math.sin(angle) * offsetR + 2,
      };
    }
    return result;
  }, [game.players, nodes, visualPositions]);

  const trailSet = useMemo(() => new Set(walkTrail), [walkTrail]);
  const nodePx = game.config.boardLength >= 80 ? 74 : game.config.boardLength >= 60 ? 80 : 86;

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onWheel={handleWheel}
      style={{
        perspective: is3D ? `${CAMERA_CONFIG.perspectivePx}px` : 'none',
        background: is3D ? BIOME_STAGE_BG_3D[activeBiome] : '#F7EFE0',
        transition: 'background 700ms ease',
      }}
      className="relative h-full w-full touch-none select-none overflow-hidden rounded-2xl border-2 border-amber-900/25 shadow-xl"
    >
      {/* 左上角图例与常驻飞线显隐开关 */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto absolute top-2.5 left-2.5 z-20 flex flex-wrap items-center gap-1.5"
      >
        <button
          type="button"
          onClick={() => setShowSlideLines((v) => !v)}
          title="点击切换显示/隐藏常驻飞线；悬停或点击滑梯格时仍会自动高亮"
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold shadow-xs backdrop-blur transition ${
            showSlideLines
              ? 'border-amber-900/15 bg-white/88 text-stone-700 hover:bg-white'
              : 'border-stone-300 bg-stone-800/80 text-stone-100 hover:bg-stone-800'
          }`}
        >
          <span className="inline-block h-2 w-3 rounded-full bg-rose-500" />
          滑梯
          {game.config.enableShortcuts && (
            <>
              <span className="mx-0.5 text-stone-300">|</span>
              <span className="inline-block h-2 w-3 rounded-full bg-emerald-500" />
              捷径
            </>
          )}
          <span className="mx-0.5 text-stone-300">|</span>
          {showSlideLines ? <Eye className="h-3.5 w-3.5 text-amber-700" /> : <EyeOff className="h-3.5 w-3.5 text-stone-300" />}
          <span>{showSlideLines ? '飞线' : '已隐线'}</span>
        </button>

        {/* 4 类防具对应陷阱色彩图例 */}
        <div
          title="棋盘陷阱颜色与商店防具标签完全对应"
          className="hidden items-center gap-1.5 rounded-full border border-amber-900/15 bg-white/88 px-2.5 py-1 text-[11px] font-bold text-stone-700 shadow-xs backdrop-blur md:inline-flex"
        >
          {ALL_HAZARD_TAGS.map((tag) => {
            const tm = HAZARD_TAG_META[tag];
            return (
              <span
                key={tag}
                title={`${tm.name}：${tm.hint}`}
                className="inline-flex items-center gap-1"
              >
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full border border-white shadow-2xs"
                  style={{ backgroundColor: tm.color }}
                />
                <span>
                  {tm.emoji}
                  {tm.name.slice(0, 2)}
                </span>
              </span>
            );
          })}
        </div>

        {selectingTileMode && (
          <span className="animate-pulse rounded-full bg-amber-500 px-3 py-1 text-xs font-extrabold text-white shadow-md">
            🍌 请点击棋盘格子埋放香蕉皮
          </span>
        )}
      </div>

      {/* 右上角 3D/2D 切换 + 视角旋转 + 缩放/跟拍 HUD */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute top-2.5 right-2.5 z-20 flex flex-wrap items-center justify-end gap-1 rounded-xl border border-amber-900/15 bg-white/90 p-1 shadow-md backdrop-blur"
      >
        <div className="flex items-center rounded-lg bg-stone-100 p-0.5">
          <button
            type="button"
            onClick={() => switchViewMode('3d')}
            className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-extrabold transition ${
              is3D ? 'bg-amber-600 text-white shadow-2xs' : 'text-stone-600'
            }`}
          >
            3D
          </button>
          <button
            type="button"
            onClick={() => switchViewMode('2d')}
            className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-extrabold transition ${
              !is3D ? 'bg-amber-600 text-white shadow-2xs' : 'text-stone-600'
            }`}
          >
            2D
          </button>
        </div>

        {is3D && (
          <div className="hidden items-center gap-0.5 sm:flex">
            <button
              type="button"
              onClick={() => setYawDeg((y) => Math.max(-30, y - 8))}
              title="左旋视角"
              className="cursor-pointer rounded-lg p-1 text-stone-600 hover:bg-amber-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setYawDeg((y) => Math.min(30, y + 8))}
              title="右旋视角"
              className="cursor-pointer rounded-lg p-1 text-stone-600 hover:bg-amber-100"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => zoomBy(1.2)}
          title="放大"
          className="cursor-pointer rounded-lg p-1.5 text-stone-700 hover:bg-amber-100"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => zoomBy(0.82)}
          title="缩小"
          className="cursor-pointer rounded-lg p-1.5 text-stone-700 hover:bg-amber-100"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            userCustomScaleRef.current = null;
            setFollowCurrent(false);
            fitAll(undefined, 360);
          }}
          title="全局总览"
          className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-stone-700 hover:bg-amber-100"
        >
          <MapIcon className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">全图</span>
        </button>
        <button
          type="button"
          onClick={() => {
            userCustomScaleRef.current = null;
            setFollowCurrent(true);
            const targetIdx = currentFocusPos ?? focusPlayer?.position;
            if (targetIdx !== undefined) {
              centerOnNode(targetIdx, undefined, { transitionMs: 360 });
            }
          }}
          title={followCurrent ? '跟拍镜头已锁定当前玩家（点击重置最佳视角）' : '点击锁定跟拍当前行动玩家'}
          className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition ${
            followCurrent
              ? 'bg-amber-600 text-white shadow-2xs'
              : 'text-stone-700 hover:bg-amber-100'
          }`}
        >
          {followCurrent ? (
            <Lock className="h-3.5 w-3.5" />
          ) : (
            <Crosshair className="h-3.5 w-3.5" />
          )}
          <span className="sm:hidden">跟拍</span>
          <span className="hidden sm:inline">{followCurrent ? '已锁定' : '跟拍'}</span>
        </button>
      </div>

      {/* 外层 3D 相机倾角舞台 */}
      <div
        className="absolute inset-0"
        style={{
          transformStyle: is3D ? 'preserve-3d' : 'flat',
          transformOrigin: '50% 50%',
          transform: is3D ? `rotateX(${tiltDeg}deg) rotateZ(${yawDeg}deg)` : 'none',
          transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {/* 内层固定 2200×1320 棋盘画布 */}
        <div
          ref={boardLayerRef}
          style={{
            width: `${BOARD_WIDTH}px`,
            height: `${BOARD_HEIGHT}px`,
            transformOrigin: '0 0',
            transformStyle: is3D ? 'preserve-3d' : 'flat',
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale3d(${scale}, ${scale}, ${scale})`,
            transition:
              dragging || camTransitionMs <= 0
                ? 'none'
                : `transform ${camTransitionMs}ms ${
                    camLinear ? 'linear' : 'cubic-bezier(0.22, 1, 0.36, 1)'
                  }`,
            willChange: 'transform',
          }}
          className="relative"
        >
          {/* 3D 实体桌游木框厚底板 */}
          <div
            className="parchment-board absolute inset-3 rounded-[48px] border-[10px]"
            style={{
              borderColor: '#C9A875',
              boxShadow: is3D
                ? '0 24px 0 #9D7A4B, 0 38px 65px rgba(30, 20, 10, 0.35), inset 0 0 70px rgba(180, 140, 80, 0.16)'
                : '0 12px 32px rgba(30, 20, 10, 0.14)',
            }}
          />

          {/* 底层 SVG：主道路 + 常驻滑梯/捷径贝塞尔弧线 */}
          <svg
            width={BOARD_WIDTH}
            height={BOARD_HEIGHT}
            viewBox={`0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}`}
            className="pointer-events-none absolute inset-0"
          >
            <defs>
              <marker
                id="arrow-slide-down"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={FLIGHT_STYLE_CONFIG.slide_down.stroke} />
              </marker>
              <marker
                id="arrow-shortcut-up"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={FLIGHT_STYLE_CONFIG.shortcut_up.stroke} />
              </marker>
            </defs>

            {/* 五大奇幻地貌分区地形浮雕与疆界水印 */}
            {biomeZones.map((zone) => (
              <g key={zone.biome}>
                <rect
                  x={zone.x}
                  y={zone.y}
                  width={zone.width}
                  height={zone.height}
                  rx={42}
                  ry={42}
                  fill={zone.meta.bgTint}
                  stroke={zone.meta.borderTint}
                  strokeWidth={2.5}
                  strokeDasharray="10 8"
                />
                <text
                  x={zone.x + 26}
                  y={zone.y + 34}
                  fill={zone.meta.accentColor}
                  fontSize={18}
                  fontWeight={900}
                  opacity={0.55}
                  letterSpacing={2}
                >
                  {zone.meta.emoji} {zone.meta.name}
                </text>
              </g>
            ))}

            {/* 立体石板主干道：底投影 + 暗石边 + 暖石面 + 石砖接缝 */}
            <path
              d={roadPathD}
              fill="none"
              stroke="rgba(68, 44, 18, 0.22)"
              strokeWidth={30}
              strokeLinecap="round"
              strokeLinejoin="round"
              transform="translate(0, 7)"
            />
            <path
              d={roadPathD}
              fill="none"
              stroke="#B89563"
              strokeWidth={26}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={roadPathD}
              fill="none"
              stroke="#EFE0C2"
              strokeWidth={17}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={roadPathD}
              fill="none"
              stroke="rgba(146, 108, 60, 0.28)"
              strokeWidth={13}
              strokeDasharray="2 16"
              strokeLinecap="butt"
              strokeLinejoin="round"
            />

            {/* 秘境险道岔路：深渊投影 + 紫金护栏 + 立体横木栈道 */}
            {branchPaths.map((bp) => (
              <g key={bp.id}>
                <path
                  d={bp.d}
                  fill="none"
                  stroke="rgba(30, 10, 56, 0.28)"
                  strokeWidth={26}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  transform="translate(0, 12)"
                />
                <path
                  d={bp.d}
                  fill="none"
                  stroke="#581C87"
                  strokeWidth={22}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.85}
                />
                <path
                  d={bp.d}
                  fill="none"
                  stroke="#C084FC"
                  strokeWidth={16}
                  strokeDasharray="5 9"
                  strokeLinecap="butt"
                  strokeLinejoin="round"
                  opacity={0.85}
                />
                <path
                  d={bp.d}
                  fill="none"
                  stroke="#F3E8FF"
                  strokeWidth={2.5}
                  strokeDasharray="10 10"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.75}
                />
              </g>
            ))}

            {slideCurves.map(({ slide, pathD }) => {
              const isDown = slide.kind === 'slide_down';
              const isActiveFlightSlide = Boolean(
                activeFlight &&
                  activeFlight.fromIndex === slide.fromIndex &&
                  activeFlight.toIndex === slide.toIndex
              );
              const hasAnyFocused = Boolean(
                highlightedSlideId ||
                  (activeFlight &&
                    slideCurves.some(
                      (item) =>
                        item.slide.fromIndex === activeFlight.fromIndex &&
                        item.slide.toIndex === activeFlight.toIndex
                    ))
              );
              const isFocused = highlightedSlideId === slide.id || isActiveFlightSlide;
              if (!showSlideLines && !isFocused) return null;

              const style = FLIGHT_STYLE_CONFIG[slide.kind];
              const groupOpacity = isFocused ? 0.96 : hasAnyFocused ? 0.07 : 0.26;
              return (
                <g key={slide.id} opacity={groupOpacity}>
                  {isFocused && (
                    <path
                      d={pathD}
                      fill="none"
                      stroke={style.glow}
                      strokeWidth={11}
                      strokeLinecap="round"
                    />
                  )}
                  <path
                    d={pathD}
                    fill="none"
                    stroke={style.stroke}
                    strokeWidth={isFocused ? 4 : 2.4}
                    strokeDasharray={isFocused ? '8 6' : '10 10'}
                    strokeLinecap="round"
                    markerEnd={isDown ? 'url(#arrow-slide-down)' : 'url(#arrow-shortcut-up)'}
                    className={
                      isFocused ? (isDown ? 'slide-flow-line' : 'shortcut-flow-line') : undefined
                    }
                  />
                </g>
              );
            })}
          </svg>

          {/* 3D 实体厚边格子节点层 */}
          {nodes.map((node) => {
            const vis = nodeVisualMap.get(node.index) ?? getNodeVisual(node, game);
            const isValidTrapTarget =
              selectingTileMode && node.type !== 'start' && node.type !== 'finish' && !node.trap;
            const isSelected = selectedNode?.index === node.index;
            const isActiveStep = activeStepIndex === node.index;
            const isInTrail = trailSet.has(node.index);
            const preview = previewMap.get(node.index);
            const previewRingClass =
              preview?.tone === 'danger'
                ? 'z-25 scale-108 ring-4 ring-rose-500'
                : preview?.tone === 'warn'
                ? 'z-25 scale-108 ring-4 ring-amber-400'
                : preview?.tone === 'finish'
                ? 'z-25 scale-110 ring-4 ring-yellow-300'
                : preview?.tone === 'good'
                ? 'z-25 scale-108 ring-4 ring-emerald-400'
                : preview
                ? 'z-25 scale-106 ring-4 ring-sky-400'
                : '';
            const previewBadgeClass =
              preview?.tone === 'danger'
                ? 'border-rose-300 bg-rose-600 text-white'
                : preview?.tone === 'warn'
                ? 'border-amber-200 bg-amber-500 text-stone-950'
                : preview?.tone === 'finish'
                ? 'border-yellow-200 bg-gradient-to-r from-amber-400 to-yellow-500 text-stone-950'
                : preview?.tone === 'good'
                ? 'border-emerald-200 bg-emerald-600 text-white'
                : 'border-sky-200 bg-sky-600 text-white';

            const rimH = is3D ? vis.rimHeight : Math.max(2, Math.round(vis.rimHeight * 0.45));
            const recessedInset = vis.recessed
              ? ', inset 0 6px 12px rgba(15, 10, 8, 0.36), inset 0 -2px 4px rgba(255, 255, 255, 0.22)'
              : ', inset 0 2px 3px rgba(255, 255, 255, 0.55)';
            const glowShadow = is3D && vis.accentGlow ? `, 0 0 18px ${vis.accentGlow}` : '';
            const baseBoxShadow = is3D
              ? `0 ${rimH}px 0 ${vis.rim}, 0 ${rimH + 7}px ${14 + Math.round(vis.elevationZ * 0.6)}px rgba(20, 14, 8, ${
                  node.isRiskBranch ? 0.36 : 0.22
                })${glowShadow}${recessedInset}`
              : `0 ${rimH}px 0 ${vis.rim}, 0 4px 8px rgba(0, 0, 0, 0.12)${recessedInset}`;

            return (
              <button
                key={node.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (movedRef.current) return;
                  if (isValidTrapTarget && onSelectTile) {
                    onSelectTile(node.index);
                    return;
                  }
                  setSelectedNode((prev) => (prev?.index === node.index ? null : node));
                  setHighlightedSlideId(node.slideId ?? null);
                }}
                onMouseEnter={() => {
                  if (node.slideId) setHighlightedSlideId(node.slideId);
                }}
                onMouseLeave={() => {
                  if (!selectedNode?.slideId) setHighlightedSlideId(null);
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 transition-transform duration-150 ${vis.surfaceClass} ${vis.bg} ${
                  isValidTrapTarget
                    ? 'z-20 cursor-pointer ring-4 ring-amber-400 hover:scale-115'
                    : isActiveStep
                    ? 'animate-tile-impact z-20 scale-95 ring-4 ring-amber-400'
                    : preview
                    ? previewRingClass
                    : isSelected
                    ? 'z-20 scale-110 ring-4 ring-sky-400'
                    : isInTrail
                    ? 'z-15 ring-2 ring-amber-300/90'
                    : node.isRiskBranch
                    ? 'z-10 cursor-pointer ring-2 ring-purple-400/80 hover:z-20 hover:scale-110'
                    : 'z-10 cursor-pointer hover:z-20 hover:scale-110'
                }`}
                style={{
                  left: `${node.x}px`,
                  top: `${node.y}px`,
                  width: `${nodePx}px`,
                  height: `${nodePx}px`,
                  transformStyle: is3D ? 'preserve-3d' : 'flat',
                  transform: is3D
                    ? `translateZ(${isSelected ? vis.elevationZ + 5 : vis.elevationZ}px)`
                    : undefined,
                  boxShadow: isActiveStep
                    ? `0 2px 0 ${vis.rim}, 0 0 22px rgba(245, 158, 11, 0.7)${recessedInset}`
                    : preview
                    ? `0 ${rimH}px 0 ${vis.rim}, 0 0 24px ${
                        preview.tone === 'danger'
                          ? 'rgba(244, 63, 94, 0.75)'
                          : preview.tone === 'good'
                          ? 'rgba(16, 185, 129, 0.72)'
                          : preview.tone === 'finish'
                          ? 'rgba(250, 204, 21, 0.85)'
                          : 'rgba(56, 189, 248, 0.7)'
                      }${recessedInset}`
                    : baseBoxShadow,
                }}
              >
                {/* 终点神坛专属旋转圣光底座 */}
                {node.type === 'finish' && (
                  <span className="animate-ray-spin pointer-events-none absolute -inset-2.5 rounded-3xl border-2 border-dashed border-amber-300/80 opacity-85" />
                )}

                {/* 安全营地神庙微光基座边框 */}
                {node.type === 'checkpoint' && (
                  <span className="pointer-events-none absolute inset-1 rounded-xl border border-white/70" />
                )}
                {/* 悬停骰子时的潜在落点步数与风险角标 */}
                {preview && (
                  <span
                    className={`pointer-events-none absolute -top-7 left-1/2 z-30 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-black shadow-lg ${
                      is3D ? '' : '-translate-x-1/2'
                    } ${previewBadgeClass}`}
                    style={
                      is3D
                        ? {
                            transform: `translate3d(-50%, 0, 20px) rotateZ(${-yawDeg}deg) rotateX(${-tiltDeg}deg)`,
                          }
                        : undefined
                    }
                  >
                    {preview.stepsLabel} · {preview.badge}
                  </span>
                )}
                {/* 踩踏瞬间金色冲击波 */}
                {isActiveStep && (
                  <span
                    key={`ripple_${node.index}`}
                    className="animate-tile-ripple pointer-events-none absolute -inset-2 rounded-2xl border-3 border-amber-400"
                  />
                )}

                {/* 终点格 3D 悬浮王冠 */}
                {node.type === 'finish' && (
                  <span
                    className={`pointer-events-none absolute top-0 left-1/2 text-2xl drop-shadow-[0_6px_10px_rgba(245,158,11,0.65)] ${
                      is3D ? 'animate-crown-float-3d' : '-translate-x-1/2 -translate-y-9 animate-bounce'
                    }`}
                  >
                    👑
                  </span>
                )}

                <span className="absolute -top-2 -left-1.5 rounded-md bg-stone-800/90 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">
                  {node.isRiskBranch ? '险' : node.index}
                </span>

                {node.branchEntryId && !node.trap && (
                  <span
                    title="秘境险道岔路口"
                    className="absolute -top-2.5 -right-2 rounded-full bg-purple-600 px-1 text-[10px] font-black text-white shadow"
                  >
                    🔀
                  </span>
                )}

                {node.trap && (
                  <span
                    title={`${node.trap.ownerName} 埋设的香蕉皮`}
                    className="absolute -top-2.5 -right-2 animate-bounce text-base drop-shadow"
                  >
                    🍌
                  </span>
                )}

                {/* 防具对应陷阱大类色标角标（一眼识别需携带哪类防具） */}
                {vis.hazardTag && (
                  <span
                    title={`${HAZARD_TAG_META[vis.hazardTag].name}（${HAZARD_TAG_META[vis.hazardTag].hint}）`}
                    style={{ backgroundColor: HAZARD_TAG_META[vis.hazardTag].color }}
                    className={`pointer-events-none absolute flex h-5 w-5 items-center justify-center rounded-full border-2 border-white text-[10px] leading-none text-white shadow ${
                      node.trap || node.branchEntryId ? '-right-1.5 -bottom-1.5' : '-top-2 -right-1.5'
                    }`}
                  >
                    {HAZARD_TAG_META[vis.hazardTag].emoji}
                  </span>
                )}

                <div className="flex h-full flex-col items-center justify-center leading-none">
                  <span className="text-2xl">{vis.emoji}</span>
                  <span className="mt-1 text-[11px] font-extrabold tracking-tight opacity-90">
                    {vis.sub}
                  </span>
                </div>
              </button>
            );
          })}

          {/* 3D 贴地底座 + 直立立牌棋子层（稳定按玩家顺序渲染，消除漂浮与闪烁） */}
          {game.players.map((player) => {
            if (
              activeFlight &&
              (activeFlight.playerId === player.id || activeFlight.partnerId === player.id)
            ) {
              return null;
            }
            const coord = playerCoords[player.id];
            if (!coord) return null;
            const isWalkingThis = walkingPlayerId === player.id;
            const isFocus = focusPlayer?.id === player.id;
            const slideMs = isWalkingThis ? Math.max(180, Math.round(stepDurationMs * 0.72)) : 360;
            const teamMeta =
              game.config.teamMode === 'team_2v2' && player.teamId
                ? TEAM_META[player.teamId]
                : null;

            const pieceElevationZ = nodeVisualMap.get(coord.pos)?.elevationZ ?? 4;

            return (
              <div
                key={`piece_${player.id}`}
                className="pointer-events-none absolute z-30"
                style={{
                  left: `${coord.x}px`,
                  top: `${coord.y}px`,
                  width: 0,
                  height: 0,
                  transformStyle: is3D ? 'preserve-3d' : 'flat',
                  transform: is3D ? `translateZ(${pieceElevationZ}px)` : undefined,
                  transition: `left ${slideMs}ms cubic-bezier(0.32, 0.94, 0.45, 1), top ${slideMs}ms cubic-bezier(0.32, 0.94, 0.45, 1), transform ${slideMs}ms cubic-bezier(0.32, 0.94, 0.45, 1)`,
                }}
              >
                {/* 紧贴格面的实体投影底座（起跳缩影、落脚实影） */}
                <div
                  key={isWalkingThis ? `shadow_${coord.pos}` : 'shadow_idle'}
                  className={`absolute rounded-full bg-black/40 blur-[1.5px] ${
                    isWalkingThis ? 'animate-piece-shadow-pulse' : '-translate-x-1/2 -translate-y-1/2'
                  }`}
                  style={{
                    width: 38,
                    height: 17,
                    transform: isWalkingThis ? undefined : 'translate(-50%, -50%)',
                  }}
                />
                {/* 彩色底座托盘 */}
                <div
                  className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
                  style={{
                    width: 30,
                    height: 14,
                    backgroundColor: player.color,
                    transform: is3D ? 'translate3d(-50%, -50%, 3px)' : 'translate(-50%, -50%)',
                  }}
                />

                {/* 立牌底脚直接立于底座托盘上（Z=4px 起立，杜绝悬空漂浮） */}
                <div
                  className="absolute bottom-0 left-0 flex flex-col items-center"
                  style={{
                    transformStyle: is3D ? 'preserve-3d' : 'flat',
                    transform: is3D
                      ? `translate3d(-50%, 0, 4px) rotateZ(${-yawDeg}deg) rotateX(${-tiltDeg}deg)`
                      : 'translate(-50%, 0px)',
                    transformOrigin: 'bottom center',
                  }}
                >
                  {/* 棋子头顶即时飘字反馈层 */}
                  {(floatingByPlayer.get(player.id)?.length ?? 0) > 0 && (
                    <div className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-1.5 flex -translate-x-1/2 flex-col-reverse items-center gap-1">
                      {floatingByPlayer.get(player.id)!.map((ft) => {
                        const toneClass =
                          ft.tone === 'gold'
                            ? 'border-amber-200 bg-gradient-to-r from-amber-500 to-yellow-400 text-stone-950'
                            : ft.tone === 'good'
                            ? 'border-emerald-200 bg-gradient-to-r from-emerald-600 to-teal-500 text-white'
                            : ft.tone === 'danger'
                            ? 'border-rose-200 bg-gradient-to-r from-rose-600 to-red-600 text-white'
                            : ft.tone === 'combo'
                            ? 'border-orange-200 bg-gradient-to-r from-orange-500 via-amber-500 to-rose-500 text-white'
                            : 'border-sky-200 bg-gradient-to-r from-sky-600 to-indigo-600 text-white';
                        return (
                          <span
                            key={ft.id}
                            className={`animate-floating-text whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-black shadow-lg ${toneClass}`}
                            style={
                              ft.delayMs ? { animationDelay: `${ft.delayMs}ms` } : undefined
                            }
                          >
                            {ft.text}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* 领跑第一名悬赏通缉标签 */}
                  {leaderBountyPlayerId === player.id && !player.finishedAtFinish && (
                    <div
                      title={`重创或整蛊领跑者可斩获悬赏奖金 +${LEADER_BOUNTY_REWARD_CASH} 金`}
                      className="mb-1 whitespace-nowrap rounded-full border border-rose-300 bg-gradient-to-r from-rose-600 to-orange-500 px-2 py-0.5 text-[9.5px] font-black text-white shadow-md"
                    >
                      🎯 悬赏 +{LEADER_BOUNTY_REWARD_CASH}金
                    </div>
                  )}

                  {/* 走步实时步数气泡 */}
                  {isWalkingThis && stepProgress && (
                    <div className="mb-1 whitespace-nowrap rounded-full border border-amber-300 bg-amber-500 px-2 py-0.5 text-[10px] font-black text-white shadow-md">
                      第 {stepProgress.current}/{stepProgress.total} 步
                    </div>
                  )}

                  {/* 棋子头像立牌（每走一格执行实体抛物线起跳+压缩回弹） */}
                  <div
                    key={isWalkingThis ? `jump_${coord.pos}` : 'stand'}
                    className={`relative flex h-13 w-13 items-center justify-center rounded-full border-3 border-white p-0.5 shadow-xl ${
                      isFocus ? 'ring-4 ring-amber-400/95' : ''
                    } ${isWalkingThis ? 'animate-piece-step-jump' : ''}`}
                    style={{
                      backgroundColor: player.color,
                      boxShadow: teamMeta ? `0 0 0 3px ${teamMeta.color}, 0 10px 20px rgba(0,0,0,0.35)` : undefined,
                    }}
                  >
                    <PlayerAvatar
                      avatarEmoji={player.avatar}
                      avatarImage={player.avatarImage}
                      alt={player.name}
                      className="h-full w-full"
                      emojiClassName="text-2xl"
                    />
                    {teamMeta && (
                      <span
                        title={teamMeta.name}
                        className="absolute -bottom-1 -left-1 flex h-5 w-5 items-center justify-center rounded-full border border-white text-[11px] leading-none shadow"
                        style={{ backgroundColor: teamMeta.color }}
                      >
                        {teamMeta.emoji}
                      </span>
                    )}
                    {player.finishedAtFinish && (
                      <span
                        title="已登顶先驱守望"
                        className="absolute -top-1.5 -left-1.5 text-sm drop-shadow"
                      >
                        👑
                      </span>
                    )}
                    {player.debuffs.slowCap && (
                      <span className="absolute -right-1.5 -top-1.5 text-sm">🕸️</span>
                    )}
                    {(player.hazardStreak ?? 0) >= 2 && (
                      <span
                        title={`危机化解 ${player.hazardStreak} 连击`}
                        className="absolute -right-2 -bottom-1 rounded-full border border-amber-200 bg-gradient-to-r from-orange-500 to-rose-500 px-1 text-[9px] leading-tight font-black text-white shadow"
                      >
                        🔥{player.hazardStreak}
                      </span>
                    )}
                    {(player.revengeTurns ?? 0) > 0 && (
                      <span
                        title={`复仇疾行剩余 ${player.revengeTurns} 回合`}
                        className="absolute -top-1.5 -left-2 rounded-full border border-sky-200 bg-sky-600 px-1 text-[9px] leading-tight font-black text-white shadow"
                      >
                        ⚡
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 max-w-26 truncate rounded bg-stone-900/90 px-1.5 py-0.5 text-center text-[11px] font-bold text-white shadow">
                    {teamMeta ? `${teamMeta.emoji} ` : ''}
                    {player.name}
                  </div>
                </div>
              </div>
            );
          })}

          {/* 3D 弧线飞行动画层 */}
          {activeFlight && (
            <FlightEffectsLayer
              key={activeFlight.seq}
              flight={activeFlight}
              nodes={nodes}
              players={game.players}
              is3D={is3D}
              tiltDeg={tiltDeg}
              yawDeg={yawDeg}
              onComplete={onFlightComplete}
            />
          )}
        </div>
      </div>

      {/* 点击格子弹出详情卡 */}
      {selectedNode && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute right-2.5 bottom-2.5 left-2.5 z-35 mx-auto max-w-md rounded-2xl border border-amber-400/40 bg-stone-900/92 p-3 text-xs text-stone-100 shadow-2xl backdrop-blur"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-extrabold text-amber-300">
                {selectedNode.isRiskBranch ? '险道' : `#${selectedNode.index}`} ·{' '}
                {selectedNode.isRiskBranch && selectedNode.type === 'hazard' && !selectedNode.revealed
                  ? '未知秘境暗雷'
                  : selectedNode.name}
              </span>
              {selectedNode.isRiskBranch && (
                <span className="rounded bg-purple-500/40 px-1.5 py-0.5 text-[10px] font-bold text-purple-200">
                  🔀 秘境险道近道
                </span>
              )}
              {selectedNode.branchEntryId && (
                <span className="rounded bg-purple-500/40 px-1.5 py-0.5 text-[10px] font-bold text-purple-200">
                  🔀 岔路入口
                </span>
              )}
              <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px]">
                {BIOME_META[selectedNode.biome].emoji} {BIOME_META[selectedNode.biome].name}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedNode(null);
                setHighlightedSlideId(null);
              }}
              className="cursor-pointer rounded-lg p-1 text-stone-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {selectedNode.type === 'hazard' && (
            <div className="mt-1.5 text-stone-200">
              {selectedNode.isRiskBranch && !selectedNode.revealed ? (
                <div className="space-y-1">
                  <div className="font-bold text-purple-200">
                    🔀 秘境险道未知 ★★★ 暗雷：踩中瞬间才揭晓系别！
                  </div>
                  <div className="text-stone-300">
                    防具化解需消耗 2 点耐久（赏金×1.5），且险道绝境禁止破财买命。
                  </div>
                </div>
              ) : game.config.hazardVisibility === 'blind' && !selectedNode.revealed ? (
                '未知盲盒危机，踩中后才会揭晓详情。'
              ) : selectedNode.hazardId && HAZARD_EVENT_MAP[selectedNode.hazardId] ? (
                (() => {
                  const hz = HAZARD_EVENT_MAP[selectedNode.hazardId!];
                  const tm = HAZARD_TAG_META[hz.tag];
                  const counters = getCounterItemsForTag(hz.tag);
                  if (game.config.hazardVisibility === 'semi_fog' && !selectedNode.revealed) {
                    return (
                      <div className="space-y-1">
                        <div>
                          危机大类：{tm.emoji} {tm.name}（{tm.hint}）
                        </div>
                        {counters.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 text-[11px] text-emerald-300">
                            <span>🛡️ 克制防具：</span>
                            {counters.map((c) => (
                              <span
                                key={c.id}
                                className="inline-flex items-center gap-1 rounded bg-emerald-900/60 px-1.5 py-0.5 font-bold text-emerald-100"
                              >
                                {c.emoji} {c.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  }
                  return (
                    <>
                      <div>
                        类别：{tm.emoji} {tm.name} · 危险{'★'.repeat(hz.dangerLevel)} · 成功赏金{' '}
                        <span className="text-amber-300">+{hz.successBonusCash}金</span>
                      </div>
                      <div className="mt-0.5 text-stone-300">{hz.description}</div>
                      {counters.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] text-emerald-300">
                          <span>🛡️ 克制防具：</span>
                          {counters.map((c) => (
                            <span
                              key={c.id}
                              className="inline-flex items-center gap-1 rounded bg-emerald-900/60 px-1.5 py-0.5 font-bold text-emerald-100"
                            >
                              {c.emoji} {c.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()
              ) : null}
            </div>
          )}
          {selectedNode.type === 'slide_down' && (
            <div className="mt-1 text-rose-300">
              踩中将滑飞回第 {selectedNode.slideTargetIndex} 格（持有 🪝【飞岩钩爪】可免疫）。
            </div>
          )}
          {selectedNode.type === 'shortcut_up' && (
            <div className="mt-1 text-emerald-300">
              乘风洞索道飞跃前进至第 {selectedNode.slideTargetIndex} 格！
            </div>
          )}
          {selectedNode.type === 'shop' && (
            <div className="mt-1 text-amber-200">
              补给商栈：可购买克制装备、保命神器或回收旧装备。
            </div>
          )}
          {selectedNode.type === 'checkpoint' && (
            <div className="mt-1 text-teal-200">安全营地：路过自动刷新复活点，停靠 +80 金。</div>
          )}
          {selectedNode.type === 'treasure' && (
            <div className="mt-1 text-yellow-200">
              远古宝箱：停靠可获得 {selectedNode.treasureCash ?? 200} 金币奖励。
            </div>
          )}
          {selectedNode.trap && (
            <div className="mt-1 font-semibold text-yellow-300">
              ⚠️ 发现 {selectedNode.trap.ownerName} 埋放的香蕉皮陷阱！
            </div>
          )}
        </div>
      )}
    </div>
  );
}
