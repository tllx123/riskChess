import { useEffect, useRef, useState } from 'react';
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  FLIGHT_STYLE_CONFIG,
  type FlightKind,
  type MapNode,
  type PlayerState,
} from '@risk-chess/shared';
import { PlayerAvatar } from './PlayerAvatar';

export interface ActiveFlightAnim {
  seq: number;
  kind: FlightKind;
  playerId: string;
  fromIndex: number;
  toIndex: number;
  label: string;
  partnerId?: string;
  partnerFromIndex?: number;
  partnerToIndex?: number;
  durationMs: number;
}

interface FlightEffectsLayerProps {
  flight: ActiveFlightAnim | null;
  nodes: MapNode[];
  players: PlayerState[];
  is3D?: boolean;
  tiltDeg?: number;
  yawDeg?: number;
  onComplete?: (seq: number) => void;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** 计算二次贝塞尔曲线在参数 t 上的位置与控制点 */
export function computeBezierCurve(
  from: { x: number; y: number },
  to: { x: number; y: number },
  arcSign = 1
): { cp: { x: number; y: number }; pathD: string } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist;
  const ny = dx / dist;
  const lift = Math.min(140, Math.max(38, dist * 0.2)) * arcSign;
  const cp = {
    x: (from.x + to.x) / 2 + nx * lift,
    y: (from.y + to.y) / 2 + ny * lift - Math.abs(lift) * 0.18,
  };
  const pathD = `M ${from.x} ${from.y} Q ${cp.x} ${cp.y} ${to.x} ${to.y}`;
  return { cp, pathD };
}

function evalBezier(
  from: { x: number; y: number },
  cp: { x: number; y: number },
  to: { x: number; y: number },
  t: number
) {
  const inv = 1 - t;
  return {
    x: inv * inv * from.x + 2 * inv * t * cp.x + t * t * to.x,
    y: inv * inv * from.y + 2 * inv * t * cp.y + t * t * to.y,
  };
}

/**
 * 贝塞尔弧线飞行动画层：滑梯坠落、风洞飞跃、击飞回原点、空间换位均在此层渲染。
 */
export function FlightEffectsLayer({
  flight,
  nodes,
  players,
  is3D = false,
  tiltDeg = 0,
  yawDeg = 0,
  onComplete,
}: FlightEffectsLayerProps) {
  const [progress, setProgress] = useState(0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const completedSeqRef = useRef<number | null>(null);

  useEffect(() => {
    if (!flight) {
      setProgress(0);
      return;
    }
    setProgress(0);
    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const raw = Math.min(1, (now - start) / Math.max(400, flight.durationMs));
      setProgress(raw);
      if (raw < 1) {
        rafId = requestAnimationFrame(tick);
      } else if (completedSeqRef.current !== flight.seq) {
        completedSeqRef.current = flight.seq;
        onCompleteRef.current?.(flight.seq);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [flight]);

  if (!flight) return null;

  const fromNode = nodes[flight.fromIndex];
  const toNode = nodes[flight.toIndex];
  const player = players.find((p) => p.id === flight.playerId);
  if (!fromNode || !toNode || !player) return null;

  const style = FLIGHT_STYLE_CONFIG[flight.kind];
  const eased = easeInOutCubic(progress);
  const { cp, pathD } = computeBezierCurve(fromNode, toNode, 1);
  const pos = evalBezier(fromNode, cp, toNode, eased);

  // 尾迹光点
  const trailPoints = [0.06, 0.12, 0.18].map((offset) => {
    const tt = Math.max(0, eased - offset);
    return evalBezier(fromNode, cp, toNode, tt);
  });

  // 换位时的第二名玩家错位弧线
  let partnerPos: { x: number; y: number } | null = null;
  let partnerPathD: string | null = null;
  const partner = flight.partnerId ? players.find((p) => p.id === flight.partnerId) : undefined;
  if (
    partner &&
    typeof flight.partnerFromIndex === 'number' &&
    typeof flight.partnerToIndex === 'number'
  ) {
    const pf = nodes[flight.partnerFromIndex];
    const pt = nodes[flight.partnerToIndex];
    if (pf && pt) {
      const pCurve = computeBezierCurve(pf, pt, -1);
      partnerPathD = pCurve.pathD;
      partnerPos = evalBezier(pf, pCurve.cp, pt, eased);
    }
  }

  const arcZ = Math.sin(eased * Math.PI) * 110;
  const tiltPitch =
    flight.kind === 'slide_down' || flight.kind === 'return_start'
      ? Math.sin(eased * Math.PI) * 28
      : -Math.sin(eased * Math.PI) * 16;
  const yawSpin =
    flight.kind === 'swap' ? Math.sin(eased * Math.PI * 2) * 24 : Math.sin(eased * Math.PI) * 16;
  const billboardTransform = is3D
    ? `translate3d(-50%, -50%, ${Math.round(28 + arcZ)}px) rotateZ(${-yawDeg}deg) rotateX(${-tiltDeg + tiltPitch}deg) rotateY(${yawSpin}deg)`
    : `translate(-50%, -50%) rotate(${tiltPitch * 0.45}deg) scale(${1 + Math.sin(eased * Math.PI) * 0.14})`;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30"
      style={{ transformStyle: is3D ? 'preserve-3d' : 'flat' }}
    >
      <svg
        viewBox={`0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}`}
        className="h-full w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        {/* 发光路径外圈 */}
        <path
          d={pathD}
          fill="none"
          stroke={style.glow}
          strokeWidth={14}
          strokeLinecap="round"
        />
        <path
          d={pathD}
          fill="none"
          stroke={style.stroke}
          strokeWidth={4.5}
          strokeDasharray="10 8"
          strokeLinecap="round"
        />
        {partnerPathD && (
          <path
            d={partnerPathD}
            fill="none"
            stroke={style.stroke}
            strokeWidth={4}
            strokeDasharray="8 6"
            strokeLinecap="round"
            opacity={0.75}
          />
        )}

        {/* 落点呼吸光环 */}
        <circle
          cx={toNode.x}
          cy={toNode.y}
          r={20 + progress * 28}
          fill="none"
          stroke={style.ringColor}
          strokeWidth={3.5}
          opacity={1 - progress * 0.7}
        />

        {/* 飞行尾迹粒子 */}
        {trailPoints.map((tp, idx) => (
          <circle
            key={idx}
            cx={tp.x}
            cy={tp.y}
            r={9 - idx * 2.2}
            fill={style.ringColor}
            opacity={0.55 - idx * 0.15}
          />
        ))}
      </svg>

      {/* 主飞行棋子（3D 模式下带抛物线 Z 轴腾空与 Billboard 直立） */}
      <div
        className="absolute flex flex-col items-center"
        style={{
          left: `${pos.x}px`,
          top: `${pos.y}px`,
          transformStyle: is3D ? 'preserve-3d' : 'flat',
          transform: billboardTransform,
        }}
      >
        <div
          className="flex h-13 w-13 items-center justify-center rounded-full border-3 border-white p-0.5 shadow-xl ring-4 ring-white/70"
          style={{ backgroundColor: player.color }}
        >
          <PlayerAvatar
            avatarEmoji={player.avatar}
            avatarImage={player.avatarImage}
            alt={player.name}
            className="h-full w-full"
            emojiClassName="text-2xl"
          />
        </div>
        <div
          className={`mt-1 whitespace-nowrap rounded-full bg-gradient-to-r ${style.badgeBg} px-2.5 py-0.5 text-center text-xs font-bold text-white shadow-md`}
        >
          {flight.label}
        </div>
      </div>

      {/* 换位第二枚飞行棋子 */}
      {partner && partnerPos && (
        <div
          className="absolute flex flex-col items-center"
          style={{
            left: `${partnerPos.x}px`,
            top: `${partnerPos.y}px`,
            transformStyle: is3D ? 'preserve-3d' : 'flat',
            transform: billboardTransform,
          }}
        >
          <div
            className="flex h-11 w-11 items-center justify-center rounded-full border-3 border-white p-0.5 shadow-xl"
            style={{ backgroundColor: partner.color }}
          >
            <PlayerAvatar
              avatarEmoji={partner.avatar}
              avatarImage={partner.avatarImage}
              alt={partner.name}
              className="h-full w-full"
              emojiClassName="text-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
