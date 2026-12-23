import { useEffect, useRef, useState } from 'react';
import {
  FATE_CATEGORY_META,
  FATE_WHEEL_CATEGORIES,
  RARITY_META,
  type FateSpinEvent,
  type PlayerState,
} from '@risk-chess/shared';
import { Sparkles } from 'lucide-react';
import { PlayerAvatar } from './PlayerAvatar';
import { sound } from '../services/sound';

interface FateWheelModalProps {
  /** 待开转阶段的目标玩家（全员可见；仅当无 activeSpin 时进入待开转态） */
  pendingPlayer: PlayerState | null;
  pendingNodeIndex: number | null;
  /** 当前本地玩家是否为待开转目标（决定是否显示可点击的开转按钮） */
  isMyFateTurn: boolean;
  /** 已触发的奇遇转盘抽奖结果（全员同步旋转并揭晓） */
  activeSpin: FateSpinEvent | null;
  /** AI/全局演出倍速，用于按比例调节旋转与揭晓驻留节奏 */
  speed?: number;
  hasPendingFlight?: boolean;
  onSpin: () => void;
  onComplete: (seq: number) => void;
}

const SECTOR_COUNT = FATE_WHEEL_CATEGORIES.length; // 6 个大类扇区
const SECTOR_DEG = 360 / SECTOR_COUNT; // 每扇区 60°

/** 生成极坐标 SVG 扇形路径（0° 位于 12 点钟正上方，顺时针递增） */
function buildSectorPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const x1 = cx + r * Math.cos(toRad(startDeg));
  const y1 = cy + r * Math.sin(toRad(startDeg));
  const x2 = cx + r * Math.cos(toRad(endDeg));
  const y2 = cy + r * Math.sin(toRad(endDeg));
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

/** 计算扇区内部标签坐标 */
function polarPoint(cx: number, cy: number, r: number, deg: number): { x: number; y: number } {
  const rad = ((deg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

/**
 * 全员可见的星象奇遇 6 大类抽奖转盘舞台：
 * 1. 待开转态：本人点击「开启命运转盘」，他人/观战视角显示「某某 的星象奇遇」并等待开转；
 * 2. 旋转态：全员同步看到 6 大类转盘高速旋转 -> 慢放刹停指向目标大类；
 * 3. 揭晓态：大类落定停顿后弹出该大类下的具体奇遇事件与结算结果。
 */
export function FateWheelModal({
  pendingPlayer,
  pendingNodeIndex,
  isMyFateTurn,
  activeSpin,
  speed = 1,
  hasPendingFlight = false,
  onSpin,
  onComplete,
}: FateWheelModalProps) {
  const [stage, setStage] = useState<'idle' | 'spinning' | 'landed' | 'revealed'>('idle');
  const [wheelDeg, setWheelDeg] = useState(0);
  const [spinTransitionMs, setSpinTransitionMs] = useState(0);
  const [canDismiss, setCanDismiss] = useState(false);
  const [clickedSpin, setClickedSpin] = useState(false);

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  };

  // 进入待开转态时重置按钮防连点状态
  useEffect(() => {
    if (!activeSpin && pendingPlayer) {
      setStage('idle');
      setClickedSpin(false);
      setCanDismiss(false);
      setSpinTransitionMs(0);
    }
  }, [activeSpin, pendingPlayer?.id, pendingNodeIndex]);

  // 收到新的转盘抽奖事件时，全员同步执行：旋转 -> 大类落定 -> 揭晓具体奇遇 -> 自动收起
  useEffect(() => {
    clearTimers();
    if (!activeSpin) {
      setCanDismiss(false);
      return;
    }

    const effSpeed = Math.min(2, Math.max(1, speed));
    const spinMs = Math.max(1250, Math.round(1950 / effSpeed));
    const landHoldMs = Math.max(420, Math.round(620 / effSpeed));
    const revealHoldMs = Math.max(1650, Math.round(2550 / effSpeed));

    const targetIdx = Math.max(0, FATE_WHEEL_CATEGORIES.indexOf(activeSpin.category));
    const sectorCenterDeg = targetIdx * SECTOR_DEG + SECTOR_DEG / 2;
    // 用 seq 生成稳定微偏移（-14°~+14°），确保全员落点一致且不显得死板
    const microOffset = ((activeSpin.seq * 17) % 29) - 14;
    const finalAngleMod = (360 - (sectorCenterDeg + microOffset) + 360) % 360;
    const totalRotation = 360 * 5 + finalAngleMod;

    setStage('spinning');
    setCanDismiss(false);
    setSpinTransitionMs(0);
    setWheelDeg(0);

    // 下一帧开启 CSS 缓动旋转，确保浏览器识别起始 0deg -> totalRotation 过渡
    const rafId = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setSpinTransitionMs(spinMs);
        setWheelDeg(totalRotation);
      });
    });

    // 旋转期间模拟转盘拨片由快到慢的滴答音效
    const tickSchedule = [0.08, 0.16, 0.24, 0.33, 0.43, 0.54, 0.66, 0.78, 0.89];
    tickSchedule.forEach((ratio, idx) => {
      timersRef.current.push(
        window.setTimeout(() => {
          sound.playWheelTick(idx);
        }, Math.round(spinMs * ratio))
      );
    });

    // 1. 大类扇区刹停落定
    timersRef.current.push(
      window.setTimeout(() => {
        setStage('landed');
        sound.playCardFlip();
      }, spinMs)
    );

    // 2. 弹出该大类下的具体奇遇事件结果卡
    timersRef.current.push(
      window.setTimeout(() => {
        setStage('revealed');
        sound.playFateReveal(activeSpin.outcomeTone === 'bad');
      }, spinMs + landHoldMs)
    );

    // 3. 揭晓后 480ms 解除防误触锁，允许点击提前继续
    timersRef.current.push(
      window.setTimeout(() => {
        setCanDismiss(true);
      }, spinMs + landHoldMs + 480)
    );

    // 4. 驻留结束自动收起并衔接飞行/商店
    timersRef.current.push(
      window.setTimeout(() => {
        onCompleteRef.current(activeSpin.seq);
      }, spinMs + landHoldMs + revealHoldMs)
    );

    return () => {
      window.cancelAnimationFrame(rafId);
      clearTimers();
    };
  }, [activeSpin?.seq]);

  if (!activeSpin && !pendingPlayer) return null;

  const actorName = activeSpin ? activeSpin.playerName : pendingPlayer!.name;
  const actorAvatar = activeSpin ? activeSpin.playerAvatar : pendingPlayer!.avatar;
  const actorAvatarImage = activeSpin
    ? activeSpin.playerAvatarImage
    : pendingPlayer!.avatarImage ?? null;
  const actorColor = activeSpin ? activeSpin.playerColor : pendingPlayer!.color;
  const actorIsAI = !activeSpin && Boolean(pendingPlayer?.isAI);
  const nodeIndex = activeSpin ? activeSpin.nodeIndex : pendingNodeIndex ?? 0;

  const activeCategoryMeta = activeSpin ? FATE_CATEGORY_META[activeSpin.category] : null;
  const rarityMeta = activeSpin?.eventRarity ? RARITY_META[activeSpin.eventRarity] : null;

  const handleBackdropClick = () => {
    if (activeSpin && stage === 'revealed' && canDismiss) {
      clearTimers();
      onComplete(activeSpin.seq);
    }
  };

  const rarityBorderClass =
    activeSpin?.eventRarity === 'legendary'
      ? 'border-yellow-300 shadow-[0_0_50px_rgba(250,204,21,0.6)]'
      : activeSpin?.eventRarity === 'epic'
      ? 'border-fuchsia-300 shadow-[0_0_45px_rgba(217,70,239,0.52)]'
      : activeSpin?.eventRarity === 'rare'
      ? 'border-sky-300 shadow-[0_0_40px_rgba(56,189,248,0.45)]'
      : 'border-violet-300/80 shadow-[0_0_38px_rgba(167,139,250,0.42)]';

  const chipToneClass =
    activeSpin?.outcomeTone === 'good'
      ? 'border-emerald-300/70 bg-emerald-500/25 text-emerald-100'
      : activeSpin?.outcomeTone === 'bad'
      ? 'border-rose-300/70 bg-rose-600/35 text-rose-100'
      : activeSpin?.outcomeTone === 'gold'
      ? 'border-amber-300/80 bg-amber-400/25 text-amber-100'
      : 'border-white/30 bg-white/15 text-stone-100';

  return (
    <div
      onClick={handleBackdropClick}
      className={`fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-stone-950/70 p-3 backdrop-blur-xs sm:p-4 ${
        activeSpin && stage === 'revealed' && canDismiss ? 'cursor-pointer' : ''
      }`}
    >
      {/* 背景星象旋转光束 */}
      <div
        className="animate-ray-spin pointer-events-none absolute h-[560px] w-[560px] rounded-full opacity-70 blur-xl"
        style={{
          background:
            'conic-gradient(from 0deg, transparent 0deg 20deg, rgba(167, 139, 250, 0.28) 28deg 52deg, transparent 60deg 110deg, rgba(251, 191, 36, 0.25) 118deg 142deg, transparent 150deg 200deg, rgba(56, 189, 248, 0.26) 208deg 232deg, transparent 240deg 290deg, rgba(244, 63, 94, 0.24) 298deg 322deg, transparent 330deg 360deg)',
        }}
      />

      <div
        onClick={(e) => {
          if (!(activeSpin && stage === 'revealed' && canDismiss)) {
            e.stopPropagation();
          }
        }}
        className="relative flex w-full max-w-md flex-col items-center rounded-3xl border-2 border-violet-300/80 bg-gradient-to-b from-indigo-950/96 via-slate-950/96 to-violet-950/96 px-5 py-5 text-white shadow-2xl"
      >
        {/* 顶栏：触发者身份 + 全员视角标牌 */}
        <div className="flex w-full items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-white p-0.5 shadow"
              style={{ backgroundColor: actorColor }}
            >
              <PlayerAvatar
                avatarEmoji={actorAvatar}
                avatarImage={actorAvatarImage}
                alt={actorName}
                className="h-full w-full"
                emojiClassName="text-lg"
              />
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-black tracking-wide text-white">
                {isMyFateTurn && !activeSpin ? '你的星象奇遇' : `${actorName} 的星象奇遇`}
              </div>
              <div className="text-[11px] font-semibold text-violet-200/90">
                第 {nodeIndex} 格 · 命运六大星区转盘
              </div>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-violet-300/60 bg-violet-500/30 px-2.5 py-1 text-[11px] font-extrabold text-violet-100">
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
            全场同看
          </span>
        </div>

        {/* 6 大类奇遇转盘主体 */}
        <div className="relative my-4 flex items-center justify-center">
          {/* 顶部固定金色指针 */}
          <div className="pointer-events-none absolute -top-2.5 left-1/2 z-20 -translate-x-1/2 drop-shadow-[0_4px_8px_rgba(0,0,0,0.65)]">
            <div className="h-0 w-0 border-x-[12px] border-t-[22px] border-x-transparent border-t-amber-300" />
          </div>

          {/* 旋转转盘本体 */}
          <div
            className="relative h-64 w-64 rounded-full border-4 border-amber-300/90 bg-slate-900 shadow-[0_0_40px_rgba(139,92,246,0.5)] sm:h-72 sm:w-72"
            style={{
              transform: `rotate(${wheelDeg}deg)`,
              transition:
                spinTransitionMs > 0
                  ? `transform ${spinTransitionMs}ms cubic-bezier(0.14, 0.85, 0.22, 1)`
                  : 'none',
            }}
          >
            <svg viewBox="0 0 300 300" className="h-full w-full">
              {FATE_WHEEL_CATEGORIES.map((catId, idx) => {
                const meta = FATE_CATEGORY_META[catId];
                const startDeg = idx * SECTOR_DEG;
                const endDeg = startDeg + SECTOR_DEG;
                const midDeg = startDeg + SECTOR_DEG / 2;
                const emojiPt = polarPoint(150, 150, 96, midDeg);
                const labelPt = polarPoint(150, 150, 62, midDeg);
                const isWinnerSector =
                  activeSpin &&
                  (stage === 'landed' || stage === 'revealed') &&
                  activeSpin.category === catId;

                return (
                  <g key={catId}>
                    <path
                      d={buildSectorPath(150, 150, 146, startDeg, endDeg)}
                      fill={meta.sectorColor}
                      fillOpacity={isWinnerSector ? 1 : 0.88}
                      stroke="#FFFBEB"
                      strokeWidth={isWinnerSector ? 4 : 2}
                    />
                    <text
                      x={emojiPt.x}
                      y={emojiPt.y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="26"
                      transform={`rotate(${midDeg} ${emojiPt.x} ${emojiPt.y})`}
                    >
                      {meta.emoji}
                    </text>
                    <text
                      x={labelPt.x}
                      y={labelPt.y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#FFFFFF"
                      fontSize="12.5"
                      fontWeight="900"
                      style={{ textShadow: '0 1px 3px rgba(0,0,0,0.6)' }}
                      transform={`rotate(${midDeg} ${labelPt.x} ${labelPt.y})`}
                    >
                      {meta.name}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* 中心轮毂（本人待开转时也可直接点击中心开转） */}
          <button
            type="button"
            disabled={!isMyFateTurn || Boolean(activeSpin) || clickedSpin}
            onClick={() => {
              if (!isMyFateTurn || activeSpin || clickedSpin) return;
              setClickedSpin(true);
              sound.playDice();
              onSpin();
            }}
            className={`absolute top-1/2 left-1/2 z-10 flex h-18 w-18 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full border-3 border-amber-200 text-center shadow-2xl transition ${
              isMyFateTurn && !activeSpin && !clickedSpin
                ? 'cursor-pointer bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 text-white hover:scale-108 active:scale-95'
                : 'cursor-default bg-slate-900/95 text-amber-200'
            }`}
          >
            <span className="text-lg leading-none">
              {stage === 'spinning'
                ? '✨'
                : activeCategoryMeta
                ? activeCategoryMeta.emoji
                : '🎰'}
            </span>
            <span className="mt-0.5 text-[10px] font-black leading-tight">
              {isMyFateTurn && !activeSpin
                ? clickedSpin
                  ? '启动中'
                  : '开转'
                : stage === 'spinning'
                ? '旋转中'
                : activeCategoryMeta
                ? activeCategoryMeta.name.slice(0, 2)
                : '奇遇'}
            </span>
          </button>
        </div>

        {/* 底部交互/状态区：待开转按钮 / 旋转状态 / 大类落定提示 */}
        {!activeSpin ? (
          <div className="flex w-full flex-col items-center gap-2">
            {isMyFateTurn ? (
              <button
                type="button"
                disabled={clickedSpin}
                onClick={() => {
                  if (clickedSpin) return;
                  setClickedSpin(true);
                  sound.playDice();
                  onSpin();
                }}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 px-5 py-3 text-sm font-black text-white shadow-lg transition hover:brightness-105 active:scale-98 disabled:cursor-wait disabled:opacity-75"
              >
                <Sparkles className="h-4 w-4" />
                <span>{clickedSpin ? '命运转盘启动中…' : '点击开启命运转盘'}</span>
              </button>
            ) : (
              <div className="w-full rounded-2xl border border-violet-400/35 bg-white/8 px-4 py-2.5 text-center text-xs font-bold text-violet-100">
                {actorIsAI
                  ? `🤖 ${actorName} 正在开启命运转盘，请稍候…`
                  : `⏳ 等待 ${actorName} 点击开启命运转盘…`}
              </div>
            )}
            <div className="text-center text-[11px] text-violet-200/75">
              先在 6 大星区旋转落定，再揭晓该区域内的具体奇遇事件
            </div>
          </div>
        ) : stage === 'spinning' ? (
          <div className="w-full rounded-2xl border border-amber-300/40 bg-amber-500/15 px-4 py-2.5 text-center text-xs font-extrabold text-amber-200">
            ✨ {actorName} 的命运转盘飞速旋转中…
          </div>
        ) : stage === 'landed' && activeCategoryMeta ? (
          <div className="w-full rounded-2xl border border-amber-300/70 bg-amber-400/20 px-4 py-2.5 text-center">
            <div className="text-sm font-black text-amber-200">
              🎯 落定大类：【{activeCategoryMeta.emoji} {activeCategoryMeta.name}】
            </div>
            <div className="mt-0.5 text-[11px] font-semibold text-amber-100/90">
              正在揭晓具体奇遇事件…
            </div>
          </div>
        ) : null}

        {/* 第二阶段浮层：大类落定后弹出具体奇遇事件结果卡 */}
        {activeSpin && stage === 'revealed' && activeCategoryMeta && (
          <div className="absolute inset-0 z-30 flex items-center justify-center rounded-3xl bg-slate-950/88 p-4 backdrop-blur-xs">
            <div
              className={`animate-card-3d-reveal flex w-full flex-col items-center rounded-2xl border-2 bg-gradient-to-b from-violet-950 via-slate-900 to-indigo-950 p-5 text-center text-white ${rarityBorderClass}`}
            >
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-black ${activeCategoryMeta.badgeClass}`}
                >
                  {activeCategoryMeta.emoji} {activeCategoryMeta.name}
                </span>
                {rarityMeta && activeSpin.eventRarity !== 'common' && (
                  <span className="rounded-full bg-amber-400/90 px-2 py-0.5 text-[10.5px] font-black text-stone-950">
                    {rarityMeta.label}奇遇
                  </span>
                )}
              </div>

              <div className="my-3.5 flex h-20 w-20 items-center justify-center rounded-3xl border border-white/30 bg-white/12 text-5xl shadow-xl">
                {activeSpin.eventEmoji}
              </div>

              <h3 className="text-xl font-black tracking-tight text-white">
                {activeSpin.eventTitle}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-violet-100/90">
                {activeSpin.eventDescription}
              </p>

              <div className="mt-3.5 flex items-center justify-center">
                <span
                  className={`rounded-full border px-3.5 py-1 text-xs font-black shadow ${chipToneClass}`}
                >
                  {activeSpin.outcomeSummary}
                </span>
              </div>

              <div className="mt-3 text-[10.5px] text-white/60">
                {!canDismiss
                  ? `${actorName} 的奇遇揭晓中…`
                  : hasPendingFlight
                  ? '点击卡片立即触发飞行动画'
                  : '点击卡片立即继续'}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
