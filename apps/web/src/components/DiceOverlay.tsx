import { useEffect, useState } from 'react';
import { PlayerAvatar } from './PlayerAvatar';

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
  stage: 'rolling' | 'result';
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

/** 2D 平面高质感骰子（支持 360° 弹跳翻滚与地面阴影联动） */
function FlatDice({
  value,
  rolling,
  sizePx,
  accentColor,
  seedOffset = 0,
  reverse = false,
}: {
  value: number;
  rolling: boolean;
  sizePx: number;
  accentColor?: string;
  seedOffset?: number;
  reverse?: boolean;
}) {
  const [rollPip, setRollPip] = useState<number>(() => ((value + seedOffset) % 6) + 1);

  // 滚动阶段在 1..6 之间快速闪烁切换点数，落定后刹停显示真实点数
  useEffect(() => {
    if (!rolling) return;
    const timer = window.setInterval(() => {
      setRollPip((prev) => {
        const next = Math.floor(Math.random() * 6) + 1;
        return next === prev ? (prev % 6) + 1 : next;
      });
    }, 65);
    return () => window.clearInterval(timer);
  }, [rolling]);

  const displayValue = rolling ? rollPip : value;
  const borderColor = accentColor ?? '#F59E0B';
  const rollAnimClass = reverse ? 'animate-dice-roll-2d-reverse' : 'animate-dice-roll-2d';

  return (
    <div className="flex flex-col items-center">
      <div
        key={rolling ? 'roll' : 'land'}
        className={`relative rounded-2xl border-2 ${rolling ? rollAnimClass : 'animate-dice-pop'}`}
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
          rolling ? 'animate-dice-shadow-bounce w-14' : 'w-16 opacity-80'
        }`}
      />
    </div>
  );
}

/** 居中 2D 平面骰子舞台 */
export function DiceOverlay({ anim }: { anim: DiceAnimPayload | null }) {
  if (!anim) return null;

  const isDouble = anim.values.length >= 2;
  const rolling = anim.stage === 'rolling';
  const sizePx = isDouble ? 72 : 84;

  return (
    <div className="pointer-events-none fixed inset-0 z-45 flex items-center justify-center p-4">
      <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-amber-300/90 bg-stone-950/80 px-8 py-5 text-white shadow-2xl backdrop-blur-md">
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

        <div className="flex items-center gap-6 pt-3 pb-1">
          <FlatDice
            value={anim.values[0] ?? 1}
            rolling={rolling}
            sizePx={sizePx}
            accentColor={anim.playerColor}
          />
          {isDouble && (
            <FlatDice
              value={anim.values[1] ?? 1}
              rolling={rolling}
              sizePx={sizePx}
              accentColor={anim.playerColor}
              seedOffset={2}
              reverse
            />
          )}
        </div>

        <div className="text-sm font-extrabold">
          {rolling ? (
            <span className="animate-pulse text-amber-200">🎲 骰子掷出中…</span>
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
