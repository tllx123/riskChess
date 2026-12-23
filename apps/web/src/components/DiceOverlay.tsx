import { useEffect, useState } from 'react';
import type { DiceRollEvent } from '@risk-chess/shared';
import { PlayerAvatar } from './PlayerAvatar';
import { sound } from '../services/sound';

export interface DiceAnimPayload {
  seq: number;
  playerId: string;
  playerName: string;
  playerAvatar: string;
  playerAvatarImage?: string | null;
  playerColor: string;
  values: number[];
  bonusSteps: number;
  totalSteps: number;
  isRemote?: boolean;
  label?: string;
  gamble?: DiceRollEvent['gamble'];
  stage: 'rolling' | 'braking' | 'result';
}

// 真实骰子 1-6 点阵坐标（3×3 宫格索引 0..8）
const PIP_LAYOUT: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

function DiceFacePips({ value, sizePx }: { value: number; sizePx: number }) {
  const pips = PIP_LAYOUT[value] ?? PIP_LAYOUT[1];
  const isSmall = sizePx < 80;
  return (
    <div className="relative grid h-full w-full grid-cols-3 grid-rows-3 p-2.5">
      {value === 1 ? (
        <span className="absolute inset-0 flex items-center justify-center">
          <span
            className={`rounded-full bg-rose-600 shadow-inner ${
              isSmall ? 'h-5 w-5' : 'h-7 w-7'
            }`}
          />
        </span>
      ) : (
        Array.from({ length: 9 }, (_, idx) => (
          <div key={idx} className="flex items-center justify-center">
            {pips.includes(idx) && (
              <span
                className={`rounded-full shadow-inner ${
                  isSmall ? 'h-2.5 w-2.5' : 'h-3 w-3'
                } ${value === 4 ? 'bg-rose-600' : 'bg-stone-800'}`}
              />
            )}
          </div>
        ))
      )}
    </div>
  );
}

/** 2D 平面高质感骰子（支持 360° 弹跳翻滚、生死骰慢放刹停与地面阴影联动） */
function FlatDice({
  value,
  stage,
  sizePx,
  accentColor,
  seedOffset = 0,
  reverse = false,
  gambleTargetMin,
  gambleNearMiss = false,
}: {
  value: number;
  stage: 'rolling' | 'braking' | 'result';
  sizePx: number;
  accentColor?: string;
  seedOffset?: number;
  reverse?: boolean;
  gambleTargetMin?: number;
  gambleNearMiss?: boolean;
}) {
  const [rollPip, setRollPip] = useState<number>(() => ((value + seedOffset) % 6) + 1);
  const rolling = stage === 'rolling';
  const braking = stage === 'braking';

  // 滚动阶段快速闪烁切换；慢放刹停阶段降速并在目标点数附近心跳跳动
  useEffect(() => {
    if (stage === 'result') return;
    let tickCount = 0;
    const intervalMs = braking ? 185 : 65;
    const candidatePool =
      braking && gambleTargetMin
        ? Array.from(
            new Set([
              Math.max(1, gambleTargetMin - 1),
              gambleTargetMin,
              Math.min(6, gambleTargetMin + 1),
              value,
            ])
          )
        : [1, 2, 3, 4, 5, 6];

    const timer = window.setInterval(() => {
      tickCount += 1;
      if (braking) {
        sound.playGambleSlowTick(tickCount);
      }
      setRollPip((prev) => {
        const nextCandidates = candidatePool.filter((v) => v !== prev);
        const pool = nextCandidates.length > 0 ? nextCandidates : candidatePool;
        return pool[Math.floor(Math.random() * pool.length)];
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [stage, braking, gambleTargetMin, value]);

  const displayValue = stage === 'result' ? value : rollPip;
  const borderColor = accentColor ?? '#F59E0B';
  const rollAnimClass = braking
    ? 'animate-dice-brake-slow'
    : reverse
    ? 'animate-dice-roll-2d-reverse'
    : 'animate-dice-roll-2d';
  const landAnimClass = gambleNearMiss ? 'animate-near-miss-wobble' : 'animate-dice-pop';

  return (
    <div className="flex flex-col items-center">
      <div
        key={stage}
        className={`relative rounded-2xl border-2 ${stage === 'result' ? landAnimClass : rollAnimClass}`}
        style={{
          width: `${sizePx}px`,
          height: `${sizePx}px`,
          borderColor,
          background: 'linear-gradient(155deg, #ffffff 0%, #fffbeb 62%, #fef3c7 100%)',
          boxShadow: `inset 0 2px 6px rgba(255, 255, 255, 0.9), inset 0 -3px 8px rgba(217, 119, 6, 0.16), 0 5px 0 ${borderColor}, 0 12px 22px rgba(0, 0, 0, 0.35)`,
        }}
      >
        <DiceFacePips value={displayValue} sizePx={sizePx} />
      </div>
      {/* 与翻滚同步弹跳缩放的平面地面阴影 */}
      <div
        className={`mt-3 h-2.5 rounded-full bg-black/45 blur-[2.5px] transition-all duration-200 ${
          rolling ? 'animate-dice-shadow-bounce w-14' : braking ? 'w-15 opacity-65' : 'w-16 opacity-80'
        }`}
      />
    </div>
  );
}

/** 居中 2D 平面骰子舞台（支持搏命生死骰慢放刹停、成功爆金光与差 1 点吐槽） */
export function DiceOverlay({ anim }: { anim: DiceAnimPayload | null }) {
  if (!anim) return null;

  const isDouble = anim.values.length >= 2;
  const rolling = anim.stage === 'rolling';
  const braking = anim.stage === 'braking';
  const isResult = anim.stage === 'result';
  const gamble = anim.gamble;
  const isGamble = Boolean(gamble);
  const gambleWin = Boolean(isResult && gamble?.success);
  const gambleNearMiss = Boolean(isResult && gamble?.nearMiss);
  const gambleFail = Boolean(isResult && gamble && !gamble.success);
  const sizePx = isDouble ? 72 : isGamble ? 92 : 84;

  const panelClass = gambleWin
    ? 'border-yellow-300 bg-gradient-to-b from-amber-950/92 via-stone-950/92 to-amber-950/92 shadow-[0_0_65px_rgba(250,204,21,0.65)]'
    : gambleFail
    ? 'border-rose-400 bg-gradient-to-b from-rose-950/92 via-stone-950/92 to-rose-950/92 shadow-[0_0_55px_rgba(244,63,94,0.55)]'
    : isGamble
    ? 'border-amber-400 bg-stone-950/88 shadow-[0_0_45px_rgba(245,158,11,0.4)]'
    : 'border-amber-300/90 bg-stone-950/80';

  return (
    <div className="pointer-events-none fixed inset-0 z-45 flex items-center justify-center p-4">
      {/* 生死骰大胜全屏旋转金光 */}
      {gambleWin && (
        <div
          className="animate-ray-spin pointer-events-none absolute h-[540px] w-[540px] rounded-full opacity-85 blur-xl"
          style={{
            background:
              'conic-gradient(from 0deg, transparent 0deg 22deg, rgba(250, 204, 21, 0.36) 28deg 52deg, transparent 58deg 112deg, rgba(251, 191, 36, 0.34) 118deg 142deg, transparent 148deg 202deg, rgba(250, 204, 21, 0.36) 208deg 232deg, transparent 238deg 292deg, rgba(251, 191, 36, 0.34) 298deg 322deg, transparent 328deg 360deg)',
          }}
        />
      )}

      <div
        className={`relative flex flex-col items-center gap-3 rounded-3xl border-2 px-8 py-5 text-white shadow-2xl backdrop-blur-md transition-all duration-200 ${panelClass} ${
          gambleNearMiss ? 'animate-card-shake' : ''
        }`}
      >
        {isGamble && (
          <div
            className={`rounded-full px-3 py-0.5 text-[11px] font-black tracking-wider ${
              gambleWin
                ? 'bg-gradient-to-r from-yellow-300 to-amber-400 text-stone-950 shadow'
                : gambleFail
                ? 'bg-rose-600 text-white'
                : braking
                ? 'animate-pulse bg-amber-500 text-stone-950'
                : 'bg-amber-500/25 text-amber-200'
            }`}
          >
            {gambleWin
              ? '奇迹生还 · 生死骰大胜！'
              : gambleNearMiss
              ? '差之毫厘 · 只差 1 点！'
              : gambleFail
              ? '搏命失手 · 点数不足'
              : braking
              ? `慢放刹停中… 目标 ≥${gamble?.targetMin} 点`
              : `搏命生死骰 · 目标 ≥${gamble?.targetMin} 点`}
          </div>
        )}

        <div className="flex items-center gap-2.5">
          <span
            className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white p-0.5 shadow"
            style={{ backgroundColor: anim.playerColor }}
          >
            <PlayerAvatar
              avatarEmoji={anim.playerAvatar}
              avatarImage={anim.playerAvatarImage}
              alt={anim.playerName}
              className="h-full w-full"
              emojiClassName="text-lg"
            />
          </span>
          <div className="text-left">
            <div className="text-sm font-black">{anim.playerName}</div>
            <div className="text-[11px] font-semibold text-amber-300">
              {anim.label ?? (isDouble ? '疾风双骰冲刺' : '秘境行进掷骰')}
            </div>
          </div>
        </div>

        <div className="relative flex items-center gap-6 pt-3 pb-1">
          {gambleWin && (
            <span className="animate-gamble-gold-burst pointer-events-none absolute top-1/2 left-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-yellow-300" />
          )}
          <FlatDice
            value={anim.values[0] ?? 1}
            stage={anim.stage}
            sizePx={sizePx}
            accentColor={gambleWin ? '#FACC15' : gambleFail ? '#F43F5E' : anim.playerColor}
            gambleTargetMin={gamble?.targetMin}
            gambleNearMiss={gambleNearMiss}
          />
          {isDouble && (
            <FlatDice
              value={anim.values[1] ?? 1}
              stage={anim.stage}
              sizePx={sizePx}
              accentColor={anim.playerColor}
              seedOffset={2}
              reverse
            />
          )}
        </div>

        <div className="text-sm font-extrabold">
          {rolling ? (
            <span className="animate-pulse text-amber-200">
              {isGamble ? '🎲 生死一搏，骰子狂转中…' : '🎲 骰子掷出中…'}
            </span>
          ) : braking ? (
            <span className="animate-pulse text-yellow-300">
              屏住呼吸！正在刹停定格…
            </span>
          ) : isGamble && gamble ? (
            (() => {
              const gambleRollText =
                anim.bonusSteps > 0
                  ? `${anim.values[0] ?? 1}+赌徒${anim.bonusSteps}=${anim.totalSteps}`
                  : `${anim.totalSteps}`;
              return gamble.success ? (
                <span className="rounded-full bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 px-4 py-1 text-stone-950 shadow-lg">
                  掷出 {gambleRollText} 点（≥{gamble.targetMin}）· 爆金硬闯成功！
                </span>
              ) : gamble.nearMiss ? (
                <span className="rounded-full bg-gradient-to-r from-rose-600 to-orange-600 px-4 py-1 text-white shadow-lg">
                  掷出 {gambleRollText} 点（需≥{gamble.targetMin}）· 就差 1 点太痛了！
                </span>
              ) : (
                <span className="rounded-full bg-rose-700 px-4 py-1 text-white shadow-lg">
                  掷出 {gambleRollText} 点（需≥{gamble.targetMin}）· 硬闯失败！
                </span>
              );
            })()
          ) : (
            <span className="rounded-full bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-1 text-white shadow-lg">
              {anim.values.join(' + ')}
              {anim.bonusSteps > 0 ? ` + 顺风${anim.bonusSteps}` : ''} = 前进 {anim.totalSteps} 格！
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
