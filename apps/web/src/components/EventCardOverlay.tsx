import { useEffect, useState } from 'react';
import type { EventCardKind, EventOutcomeCard } from '@risk-chess/shared';
import { ShieldAlert, ShieldCheck, Sparkles, Swords } from 'lucide-react';
import { PlayerAvatar } from './PlayerAvatar';

interface CardTheme {
  border: string;
  gradient: string;
  glow: string;
  badgeBg: string;
  rayColor: string;
  shake?: boolean;
}

const CARD_THEMES: Record<EventCardKind, CardTheme> = {
  hazard_success: {
    border: 'border-emerald-300',
    gradient: 'linear-gradient(160deg, rgba(6,95,70,0.95) 0%, rgba(15,23,42,0.97) 58%, rgba(6,78,59,0.98) 100%)',
    glow: '0 0 60px rgba(16, 185, 129, 0.55)',
    badgeBg: 'bg-emerald-500 text-white',
    rayColor: 'rgba(52, 211, 153, 0.22)',
  },
  hazard_fail: {
    border: 'border-rose-400',
    gradient: 'linear-gradient(160deg, rgba(153,27,27,0.96) 0%, rgba(24,24,27,0.98) 58%, rgba(69,10,10,0.98) 100%)',
    glow: '0 0 60px rgba(244, 63, 94, 0.6)',
    badgeBg: 'bg-rose-600 text-white',
    rayColor: 'rgba(244, 63, 94, 0.24)',
    shake: true,
  },
  anchor_save: {
    border: 'border-sky-300',
    gradient: 'linear-gradient(160deg, rgba(3,105,161,0.95) 0%, rgba(15,23,42,0.97) 60%, rgba(12,74,110,0.98) 100%)',
    glow: '0 0 55px rgba(56, 189, 248, 0.55)',
    badgeBg: 'bg-sky-500 text-white',
    rayColor: 'rgba(56, 189, 248, 0.22)',
  },
  hook_save: {
    border: 'border-teal-300',
    gradient: 'linear-gradient(160deg, rgba(15,118,110,0.95) 0%, rgba(15,23,42,0.97) 60%, rgba(17,94,89,0.98) 100%)',
    glow: '0 0 55px rgba(45, 212, 191, 0.5)',
    badgeBg: 'bg-teal-500 text-white',
    rayColor: 'rgba(45, 212, 191, 0.2)',
  },
  slide_down: {
    border: 'border-orange-400',
    gradient: 'linear-gradient(160deg, rgba(194,65,12,0.95) 0%, rgba(24,24,27,0.98) 60%, rgba(67,20,7,0.98) 100%)',
    glow: '0 0 55px rgba(249, 115, 22, 0.52)',
    badgeBg: 'bg-orange-600 text-white',
    rayColor: 'rgba(251, 146, 60, 0.22)',
    shake: true,
  },
  shortcut_up: {
    border: 'border-emerald-300',
    gradient: 'linear-gradient(160deg, rgba(4,120,87,0.95) 0%, rgba(15,23,42,0.97) 58%, rgba(6,78,59,0.98) 100%)',
    glow: '0 0 55px rgba(52, 211, 153, 0.5)',
    badgeBg: 'bg-emerald-500 text-white',
    rayColor: 'rgba(52, 211, 153, 0.22)',
  },
  treasure: {
    border: 'border-amber-300',
    gradient: 'linear-gradient(160deg, rgba(180,83,9,0.95) 0%, rgba(28,25,23,0.97) 58%, rgba(120,53,15,0.98) 100%)',
    glow: '0 0 60px rgba(251, 191, 36, 0.55)',
    badgeBg: 'bg-amber-500 text-stone-950',
    rayColor: 'rgba(251, 191, 36, 0.25)',
  },
  fate: {
    border: 'border-violet-300',
    gradient: 'linear-gradient(160deg, rgba(109,40,217,0.95) 0%, rgba(15,23,42,0.97) 58%, rgba(59,7,100,0.98) 100%)',
    glow: '0 0 60px rgba(167, 139, 250, 0.55)',
    badgeBg: 'bg-violet-500 text-white',
    rayColor: 'rgba(167, 139, 250, 0.24)',
  },
  banana_slip: {
    border: 'border-yellow-400',
    gradient: 'linear-gradient(160deg, rgba(161,98,7,0.95) 0%, rgba(24,24,27,0.98) 58%, rgba(66,32,6,0.98) 100%)',
    glow: '0 0 52px rgba(234, 179, 8, 0.52)',
    badgeBg: 'bg-yellow-500 text-stone-950',
    rayColor: 'rgba(250, 204, 21, 0.22)',
    shake: true,
  },
  sabotage: {
    border: 'border-fuchsia-400',
    gradient: 'linear-gradient(160deg, rgba(162,28,175,0.95) 0%, rgba(15,23,42,0.97) 58%, rgba(74,4,78,0.98) 100%)',
    glow: '0 0 55px rgba(232, 121, 249, 0.52)',
    badgeBg: 'bg-fuchsia-600 text-white',
    rayColor: 'rgba(232, 121, 249, 0.22)',
  },
  gamble_win: {
    border: 'border-amber-300',
    gradient: 'linear-gradient(160deg, rgba(217,119,6,0.95) 0%, rgba(15,23,42,0.97) 58%, rgba(120,53,15,0.98) 100%)',
    glow: '0 0 65px rgba(251, 191, 36, 0.65)',
    badgeBg: 'bg-amber-400 text-stone-950',
    rayColor: 'rgba(251, 191, 36, 0.28)',
  },
  gamble_fail: {
    border: 'border-rose-400',
    gradient: 'linear-gradient(160deg, rgba(159,18,57,0.96) 0%, rgba(24,24,27,0.98) 58%, rgba(76,5,25,0.98) 100%)',
    glow: '0 0 60px rgba(244, 63, 94, 0.6)',
    badgeBg: 'bg-rose-600 text-white',
    rayColor: 'rgba(244, 63, 94, 0.24)',
    shake: true,
  },
  bribe_escape: {
    border: 'border-yellow-300',
    gradient: 'linear-gradient(160deg, rgba(161,98,7,0.95) 0%, rgba(15,23,42,0.97) 58%, rgba(66,32,6,0.98) 100%)',
    glow: '0 0 55px rgba(234, 179, 8, 0.5)',
    badgeBg: 'bg-yellow-500 text-stone-950',
    rayColor: 'rgba(250, 204, 21, 0.2)',
  },
  collision_kick: {
    border: 'border-orange-400',
    gradient: 'linear-gradient(160deg, rgba(234,88,12,0.96) 0%, rgba(24,24,27,0.98) 58%, rgba(67,20,7,0.98) 100%)',
    glow: '0 0 60px rgba(249, 115, 22, 0.6)',
    badgeBg: 'bg-orange-500 text-white',
    rayColor: 'rgba(251, 146, 60, 0.26)',
    shake: true,
  },
  collision_steal: {
    border: 'border-emerald-300',
    gradient: 'linear-gradient(160deg, rgba(5,150,105,0.95) 0%, rgba(15,23,42,0.97) 58%, rgba(6,78,59,0.98) 100%)',
    glow: '0 0 58px rgba(16, 185, 129, 0.55)',
    badgeBg: 'bg-emerald-500 text-white',
    rayColor: 'rgba(52, 211, 153, 0.24)',
  },
  push_luck: {
    border: 'border-rose-300',
    gradient: 'linear-gradient(160deg, rgba(225,29,72,0.95) 0%, rgba(15,23,42,0.97) 58%, rgba(136,19,55,0.98) 100%)',
    glow: '0 0 62px rgba(251, 113, 133, 0.58)',
    badgeBg: 'bg-rose-500 text-white',
    rayColor: 'rgba(251, 113, 133, 0.25)',
  },
  ally_assist: {
    border: 'border-indigo-300',
    gradient: 'linear-gradient(160deg, rgba(49,46,129,0.96) 0%, rgba(15,23,42,0.97) 58%, rgba(30,58,138,0.98) 100%)',
    glow: '0 0 60px rgba(99, 102, 241, 0.58)',
    badgeBg: 'bg-indigo-500 text-white',
    rayColor: 'rgba(129, 140, 248, 0.26)',
  },
  team_ultimate: {
    border: 'border-amber-300',
    gradient: 'linear-gradient(160deg, rgba(109,40,217,0.96) 0%, rgba(24,24,27,0.98) 54%, rgba(180,83,9,0.96) 100%)',
    glow: '0 0 68px rgba(245, 158, 11, 0.65)',
    badgeBg: 'bg-gradient-to-r from-violet-500 to-amber-500 text-white',
    rayColor: 'rgba(251, 191, 36, 0.28)',
  },
};

/** 3D 多层视差浮雕事件结果卡片舞台（防住 vs 未防住强区分 + 防误触驻留锁） */
export function EventCardOverlay({
  card,
  hasPendingFlight = false,
  onDismiss,
}: {
  card: EventOutcomeCard | null;
  hasPendingFlight?: boolean;
  onDismiss: () => void;
}) {
  const [canDismiss, setCanDismiss] = useState(false);

  useEffect(() => {
    if (!card) {
      setCanDismiss(false);
      return;
    }
    setCanDismiss(false);
    const timer = window.setTimeout(() => setCanDismiss(true), 520);
    return () => window.clearTimeout(timer);
  }, [card?.seq, card]);

  if (!card) return null;

  const theme = CARD_THEMES[card.kind];
  const hasCounterDuels = Boolean(card.itemEmoji && card.itemName);
  const isBlocked =
    card.kind === 'hazard_success' ||
    card.kind === 'anchor_save' ||
    card.kind === 'hook_save' ||
    card.kind === 'gamble_win';
  const isBreached =
    card.kind === 'hazard_fail' ||
    card.kind === 'gamble_fail' ||
    card.kind === 'slide_down' ||
    card.kind === 'banana_slip' ||
    card.kind === 'bribe_escape';

  const handleBackdropClick = () => {
    if (!canDismiss) return;
    onDismiss();
  };

  return (
    <div
      onClick={handleBackdropClick}
      className="fixed inset-0 z-45 flex cursor-pointer items-center justify-center overflow-hidden bg-stone-950/60 p-4 backdrop-blur-[3px]"
      style={{ perspective: '1200px' }}
    >
      {/* 旋转圣光射线背板 */}
      <div
        className="animate-ray-spin pointer-events-none absolute h-[520px] w-[520px] rounded-full opacity-75 blur-xl"
        style={{
          background: `conic-gradient(from 0deg, transparent 0deg 25deg, ${theme.rayColor} 30deg 55deg, transparent 60deg 115deg, ${theme.rayColor} 120deg 145deg, transparent 150deg 205deg, ${theme.rayColor} 210deg 235deg, transparent 240deg 295deg, ${theme.rayColor} 300deg 325deg, transparent 330deg 360deg)`,
        }}
      />

      <div
        className={`animate-card-3d-reveal relative w-full max-w-md ${
          theme.shake ? 'animate-card-shake' : isBreached ? 'animate-breach-drop' : ''
        }`}
        style={{ transformStyle: 'preserve-3d' }}
      >
        <div
          className={`animate-card-3d-float relative overflow-hidden rounded-3xl border-2 ${theme.border} p-5 text-white`}
          style={{
            background: theme.gradient,
            boxShadow: `${theme.glow}, 0 26px 52px rgba(0, 0, 0, 0.6)`,
            transformStyle: 'preserve-3d',
          }}
        >
          {/* 防住/未防住状态印章横幅 */}
          <div className="mb-3 flex items-center justify-center">
            {isBlocked ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/70 bg-emerald-500/25 px-3 py-0.5 text-[11px] font-black tracking-wider text-emerald-100 shadow">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
                已防住 · 危机化解
              </span>
            ) : isBreached ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-300/70 bg-rose-600/35 px-3 py-0.5 text-[11px] font-black tracking-wider text-rose-100 shadow">
                <ShieldAlert className="h-3.5 w-3.5 text-rose-300" />
                {card.kind === 'bribe_escape' ? '破财免灾 · 代价成交' : '未防住 · 遭受冲击'}
              </span>
            ) : null}
          </div>
          {/* 顶层玩家名牌与勋章 */}
          <div
            className="flex items-center justify-between gap-2"
            style={{ transform: 'translateZ(18px)' }}
          >
            <div className="flex items-center gap-2">
              <span
                className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white p-0.5 shadow"
                style={{ backgroundColor: card.playerColor }}
              >
                <PlayerAvatar
                  avatarEmoji={card.playerAvatar}
                  avatarImage={card.playerAvatarImage}
                  alt={card.playerName}
                  className="h-full w-full"
                  emojiClassName="text-lg"
                />
              </span>
              <span className="text-sm font-black tracking-wide">{card.playerName}</span>
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-black shadow ${theme.badgeBg}`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {card.badgeText}
            </span>
          </div>

          {/* 高浮雕 3D 视觉主舞台（Z轴抬升34px） */}
          <div
            className="my-4 flex items-center justify-center gap-4"
            style={{ transform: 'translateZ(34px)' }}
          >
            {hasCounterDuels ? (
              <>
                <div className="flex flex-col items-center rounded-2xl border border-white/30 bg-white/12 px-4 py-3 shadow-2xl">
                  <span className="text-4xl drop-shadow">{card.itemEmoji}</span>
                  <span className="mt-1 max-w-28 truncate text-[11px] font-bold text-amber-200">
                    {card.itemName}
                  </span>
                </div>
                <div className="relative flex h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-white/20 text-amber-300 shadow-lg">
                  {isBlocked && (
                    <span className="animate-shield-pulse pointer-events-none absolute inset-0 rounded-full border-2 border-emerald-300" />
                  )}
                  {card.kind === 'hazard_success' ||
                  card.kind === 'anchor_save' ||
                  card.kind === 'hook_save' ? (
                    <ShieldCheck className="h-6 w-6 text-emerald-300" />
                  ) : (
                    <Swords className="h-5 w-5 text-fuchsia-300" />
                  )}
                </div>
                <div className="flex flex-col items-center rounded-2xl border border-white/30 bg-white/12 px-4 py-3 shadow-2xl">
                  <span className="text-4xl drop-shadow">{card.heroEmoji}</span>
                  <span className="mt-1 text-[11px] font-bold text-stone-200">突发事件</span>
                </div>
              </>
            ) : (
              <div className="flex h-22 w-22 items-center justify-center rounded-3xl border border-white/35 bg-white/14 text-5xl shadow-2xl">
                {card.heroEmoji}
              </div>
            )}
          </div>

          {/* 中层标题（Z轴22px） */}
          <div className="text-center" style={{ transform: 'translateZ(22px)' }}>
            <h3 className="text-xl font-black tracking-tight text-white drop-shadow">
              {card.title}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-stone-200/95">{card.subtitle}</p>
          </div>

          {/* 前景数值胶囊（Z轴28px） */}
          {card.chips.length > 0 && (
            <div
              className="mt-4 flex flex-wrap items-center justify-center gap-2"
              style={{ transform: 'translateZ(28px)' }}
            >
              {card.chips.map((chip, idx) => {
                const cls =
                  chip.tone === 'good'
                    ? 'border-emerald-300/60 bg-emerald-500/25 text-emerald-100'
                    : chip.tone === 'bad'
                    ? 'border-rose-300/60 bg-rose-500/30 text-rose-100'
                    : chip.tone === 'gold'
                    ? 'border-amber-300/70 bg-amber-400/25 text-amber-100'
                    : 'border-white/25 bg-white/15 text-stone-100';
                return (
                  <span
                    key={idx}
                    className={`rounded-full border px-3 py-1 text-xs font-extrabold shadow-lg ${cls}`}
                  >
                    {chip.label}
                  </span>
                );
              })}
            </div>
          )}

          {card.extraNote && (
            <div
              className="mt-3 rounded-xl border border-amber-300/40 bg-amber-400/15 px-3 py-1.5 text-center text-[11px] font-bold text-amber-200"
              style={{ transform: 'translateZ(18px)' }}
            >
              {card.extraNote}
            </div>
          )}

          <div className="mt-3 flex items-center justify-center gap-2 text-[10px] text-white/65">
            <span>
              {!canDismiss
                ? '演出锁定中…'
                : hasPendingFlight
                ? '点击卡片立即触发飞行动画'
                : '点击卡片立即继续'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
