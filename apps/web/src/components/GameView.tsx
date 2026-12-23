import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BLESSING_MAP,
  HAZARD_EVENT_MAP,
  LEADER_BOUNTY_MIN_LEAD,
  LEADER_BOUNTY_REWARD_CASH,
  MAX_DEFENSE_EQUIPPED,
  REVENGE_BONUS_STEPS,
  SHOP_ITEM_MAP,
  SWAP_FINISH_SAFE_ZONE,
  SWAP_SCROLL_MAX_DISTANCE,
  TACTIC_SLOT_LIMIT,
  TEAM_BOND_MAX,
  TEAM_META,
  TEAM_ULTIMATE_PULL_BEHIND_STEPS,
  TEAM_ULTIMATE_SUPPLY_CASH,
  type BroadcastEvent,
  type EventOutcomeCard,
  type FateSpinEvent,
  type GameActionPayload,
  type GameState,
  type OwnedItem,
  type RoomState,
  type TeamId,
} from '@risk-chess/shared';
import {
  Backpack,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  Dices,
  FastForward,
  HelpCircle,
  History,
  LogOut,
  Map as MapIcon,
  ShoppingBag,
  Sparkles,
  Target,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { BoardCanvas, type FloatingTextItem, type LandingPreviewItem } from './BoardCanvas';
import { type ActiveFlightAnim } from './FlightEffectsLayer';
import { ShopModal } from './ShopModal';
import { HazardModal } from './HazardModal';
import { BroadcastOverlay, CodexModal, VictoryModal } from './GameOverlays';
import { GameGuideModal } from './GameGuideModal';
import { DiceOverlay, type DiceAnimPayload } from './DiceOverlay';
import { EventCardOverlay } from './EventCardOverlay';
import { FateWheelModal } from './FateWheelModal';
import { PlayerAvatar } from './PlayerAvatar';
import { getDefenseCornerIcon, ItemDefenseBadges } from './ItemDefenseBadges';
import { sound } from '../services/sound';

const AI_SPEED_CYCLE: Array<1 | 1.5 | 2 | 3> = [1, 1.5, 2, 3];

/** 收集当前尚未被前端消费的位移飞行队列（优先读取同批次 lastFlightBatch，按 seq 升序） */
function collectUnconsumedFlights(game: GameState, lastSeq: number): ActiveFlightAnim[] {
  const batch = game.lastFlightBatch;
  if (batch && batch.length > 0) {
    const newer = batch.filter((f) => f.seq > lastSeq).sort((a, b) => a.seq - b.seq);
    if (newer.length > 0) return newer;
  }
  if (game.lastFlight && game.lastFlight.seq > lastSeq) {
    return [game.lastFlight];
  }
  return [];
}

interface GameViewProps {
  room: RoomState;
  mySlotId: string | null;
  errorMsg: string | null;
  onAction: (action: GameActionPayload) => void;
  onChangeAISpeed?: (aiSpeed: 1 | 1.5 | 2 | 3) => void;
  onRestart: () => void;
  onLeave: () => void;
}

export function GameView({
  room,
  mySlotId,
  errorMsg,
  onAction,
  onChangeAISpeed,
  onRestart,
  onLeave,
}: GameViewProps) {
  const game = room.game!;
  const me = game.players.find((p) => p.id === mySlotId) ?? null;
  const isHost = room.slots.find((s) => s.slotId === mySlotId)?.isHost ?? false;
  const currentPlayer = game.players[game.currentPlayerIndex];
  const isMyTurn = me !== null && currentPlayer?.id === me.id;

  const [muted, setMuted] = useState(sound.muted);
  const [showCodex, setShowCodex] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [showUltimateModal, setShowUltimateModal] = useState(false);
  const [shopMinimized, setShopMinimized] = useState(false);
  const [pendingActiveItem, setPendingActiveItem] = useState<OwnedItem | null>(null);
  const [hoveredRollMode, setHoveredRollMode] = useState<'steady' | 'sprint' | null>(null);

  // 演出编排状态：3D骰子 -> 逐格走步+跟拍 -> 飞线/3D事件结果卡 -> 弹窗交互
  const [diceAnim, setDiceAnim] = useState<DiceAnimPayload | null>(null);
  const [visualPositions, setVisualPositions] = useState<Record<string, number>>({});
  const [walkingPlayerId, setWalkingPlayerId] = useState<string | null>(null);
  const [stepProgress, setStepProgress] = useState<{ current: number; total: number } | null>(null);
  const [walkTrail, setWalkTrail] = useState<number[]>([]);
  const [activeStepIndex, setActiveStepIndex] = useState<number | null>(null);
  const [stepDurationMs, setStepDurationMs] = useState<number>(380);
  const [activeFlight, setActiveFlight] = useState<ActiveFlightAnim | null>(null);
  const [waitingFlights, setWaitingFlights] = useState<ActiveFlightAnim[]>([]);
  const [flightFocusIndex, setFlightFocusIndex] = useState<number | null>(null);
  const [activeEventCard, setActiveEventCard] = useState<EventOutcomeCard | null>(null);
  const [activeFateSpin, setActiveFateSpin] = useState<FateSpinEvent | null>(null);
  const [activeBroadcast, setActiveBroadcast] = useState<BroadcastEvent | null>(null);
  const [isStepBlocking, setIsStepBlocking] = useState(false);
  const [floatingTexts, setFloatingTexts] = useState<FloatingTextItem[]>([]);

  const [rightTab, setRightTab] = useState<'players' | 'bag' | 'logs'>('players');
  const [mobilePanelMode, setMobilePanelMode] = useState<'collapsed' | 'compact' | 'expanded'>(
    'collapsed'
  );

  const isStepBlockingRef = useRef<boolean>(false);
  const latestServerFlightSeq =
    game.lastFlightBatch?.at(-1)?.seq ?? game.lastFlight?.seq ?? 0;
  const lastDiceSeqRef = useRef<number>(game.lastDice?.seq ?? 0);
  const lastWalkSeqRef = useRef<number>(game.lastWalk?.seq ?? 0);
  const lastFlightSeqRef = useRef<number>(latestServerFlightSeq);
  const lastCardSeqRef = useRef<number>(game.lastEventCard?.seq ?? 0);
  const lastFateSpinSeqRef = useRef<number>(game.lastFateSpin?.seq ?? 0);
  const lastBroadcastSeqRef = useRef<number>(game.lastBroadcast?.seq ?? 0);
  const walkTimersRef = useRef<number[]>([]);
  const cardTimerRef = useRef<number | null>(null);
  const flightTimerRef = useRef<number | null>(null);
  const queuedCardRef = useRef<EventOutcomeCard | null>(null);
  const queuedFateSpinRef = useRef<FateSpinEvent | null>(null);
  const queuedBroadcastRef = useRef<BroadcastEvent | null>(null);
  const waitingFlightsRef = useRef<ActiveFlightAnim[]>([]);
  const activeFlightRef = useRef<ActiveFlightAnim | null>(null);
  const activeEventCardRef = useRef<EventOutcomeCard | null>(null);
  const activeFateSpinRef = useRef<FateSpinEvent | null>(null);
  const floatingSeqRef = useRef<number>(0);
  const floatingTimersRef = useRef<number[]>([]);
  const prevPlayerSnapshotRef = useRef<
    Record<string, { cash: number; streak: number; revenge: number }>
  >({});

  // 向指定棋子头顶推送一条自动淡出的即时飘字
  const pushFloatingText = (
    playerId: string,
    text: string,
    tone: FloatingTextItem['tone'],
    delayMs = 0
  ) => {
    const id = `ft_${++floatingSeqRef.current}`;
    setFloatingTexts((prev) => [...prev.slice(-15), { id, playerId, text, tone, delayMs }]);
    const timer = window.setTimeout(() => {
      setFloatingTexts((prev) => prev.filter((item) => item.id !== id));
      floatingTimersRef.current = floatingTimersRef.current.filter((t) => t !== timer);
    }, 1650 + delayMs);
    floatingTimersRef.current.push(timer);
  };

  useEffect(() => {
    return () => {
      for (const timer of floatingTimersRef.current) {
        window.clearTimeout(timer);
      }
      floatingTimersRef.current = [];
    };
  }, []);

  // 监听玩家金币、危机连击与复仇疾行变化并触发棋子头顶飘字
  useEffect(() => {
    const prevMap = prevPlayerSnapshotRef.current;
    const isFirstSnapshot = Object.keys(prevMap).length === 0;
    const nextMap: Record<string, { cash: number; streak: number; revenge: number }> = {};

    for (const p of game.players) {
      const streak = p.hazardStreak ?? 0;
      const revenge = p.revengeTurns ?? 0;
      nextMap[p.id] = { cash: p.cash, streak, revenge };

      if (isFirstSnapshot || game.phase === 'PREP_SHOP') continue;
      const prev = prevMap[p.id];
      if (!prev) continue;

      let delay = 0;
      const cashDelta = p.cash - prev.cash;
      if (cashDelta > 0) {
        pushFloatingText(p.id, `+${cashDelta}金`, 'gold', delay);
        delay += 200;
      } else if (cashDelta < 0) {
        pushFloatingText(p.id, `${cashDelta}金`, 'danger', delay);
        delay += 200;
      }

      if (streak > prev.streak && streak >= 2) {
        pushFloatingText(p.id, `连击 ×${streak}`, 'combo', delay);
        delay += 200;
      }

      if (revenge > 0 && prev.revenge === 0) {
        pushFloatingText(p.id, '复仇疾行!', 'combo', delay);
      }
    }

    prevPlayerSnapshotRef.current = nextMap;
  }, [game.players, game.phase]);

  const syncWaitingFlights = (next: ActiveFlightAnim[]) => {
    waitingFlightsRef.current = next;
    setWaitingFlights(next);
  };

  const clearWalkTimers = () => {
    for (const id of walkTimersRef.current) {
      window.clearTimeout(id);
    }
    walkTimersRef.current = [];
  };

  // 启动飞行动画并播放对应音效（附带兜底定时器，防止后台标签页 rAF 节流卡死）
  const startFlight = (flight: ActiveFlightAnim) => {
    if (flightTimerRef.current) {
      window.clearTimeout(flightTimerRef.current);
      flightTimerRef.current = null;
    }
    activeFlightRef.current = flight;
    setActiveFlight(flight);
    setFlightFocusIndex(flight.toIndex);
    if (flight.kind === 'slide_down' || flight.kind === 'return_start') {
      sound.playSlideOrFail();
    } else {
      sound.playSuccess();
    }
    // 飞行起飞时补充位移飘字反馈
    if (flight.kind === 'return_start') {
      pushFloatingText(flight.playerId, '击飞回起点!', 'danger', 80);
    } else if (flight.kind === 'swap') {
      pushFloatingText(flight.playerId, '空间换位!', 'info', 80);
      if (flight.partnerId) {
        pushFloatingText(flight.partnerId, '空间换位!', 'info', 80);
      }
    } else if (flight.kind === 'glide') {
      pushFloatingText(flight.playerId, '滑翔越过!', 'good', 80);
    } else if (flight.kind === 'slide_down') {
      const dropSteps = Math.abs(flight.fromIndex - flight.toIndex);
      if (dropSteps > 0) {
        pushFloatingText(
          flight.playerId,
          flight.label.includes('退') || flight.label.includes('踹') || flight.label.includes('吹')
            ? `击退 ${dropSteps}格`
            : `坠落 -${dropSteps}格`,
          'danger',
          80
        );
      }
    } else if (flight.kind === 'shortcut_up') {
      const jumpSteps = Math.abs(flight.toIndex - flight.fromIndex);
      if (jumpSteps > 0) {
        pushFloatingText(flight.playerId, `飞跃 +${jumpSteps}格`, 'good', 80);
      }
    }
    flightTimerRef.current = window.setTimeout(() => {
      finishFlight(flight.seq);
    }, flight.durationMs + 280);
  };

  // 从待飞队列取出下一段飞行并起飞
  const launchNextFlight = () => {
    const queue = waitingFlightsRef.current;
    if (queue.length === 0) {
      activeFlightRef.current = null;
      setActiveFlight(null);
      setFlightFocusIndex(null);
      return;
    }
    const [next, ...rest] = queue;
    syncWaitingFlights(rest);
    startFlight(next);
  };

  // 单段飞行完成回调：若后续还有连续飞行则无缝接续，否则彻底结束飞行阶段
  const finishFlight = (seq: number) => {
    if (activeFlightRef.current?.seq !== seq) return;
    if (flightTimerRef.current) {
      window.clearTimeout(flightTimerRef.current);
      flightTimerRef.current = null;
    }
    if (
      waitingFlightsRef.current.length > 0 &&
      !isStepBlockingRef.current &&
      activeEventCardRef.current === null &&
      activeFateSpinRef.current === null
    ) {
      launchNextFlight();
      return;
    }
    activeFlightRef.current = null;
    setActiveFlight(null);
    setFlightFocusIndex(null);
  };

  // 关闭奇遇转盘演出并在同批次衔接待播放的飞行队列或事件卡
  const dismissFateSpin = (expectedSeq?: number) => {
    const cur = activeFateSpinRef.current;
    if (!cur) return;
    if (expectedSeq !== undefined && cur.seq !== expectedSeq) return;
    activeFateSpinRef.current = null;
    setActiveFateSpin(null);

    pushFloatingText(
      cur.playerId,
      `${cur.eventEmoji} ${cur.outcomeSummary}`,
      cur.outcomeTone === 'bad' ? 'danger' : cur.outcomeTone === 'good' ? 'good' : 'gold',
      40
    );

    if (queuedCardRef.current) {
      triggerQueuedEffects();
      return;
    }
    if (activeFlightRef.current === null && waitingFlightsRef.current.length > 0) {
      launchNextFlight();
    }
  };

  // 关闭事件卡片并在同批次原子衔接待播放的飞行队列
  const dismissEventCard = (expectedSeq?: number) => {
    if (expectedSeq !== undefined && activeEventCardRef.current?.seq !== expectedSeq) {
      return;
    }
    if (cardTimerRef.current) {
      window.clearTimeout(cardTimerRef.current);
      cardTimerRef.current = null;
    }
    activeEventCardRef.current = null;
    setActiveEventCard(null);

    if (activeFlightRef.current === null && waitingFlightsRef.current.length > 0) {
      launchNextFlight();
    }
  };

  // 触发走步结束后的效果演出：有奇遇转盘/事件卡时先展示（待飞队列继续锁住起飞格），收起后再起飞
  const triggerQueuedEffects = (speedOverride?: number) => {
    const qFate = queuedFateSpinRef.current;
    queuedFateSpinRef.current = null;
    const qCard = queuedCardRef.current;
    const qBroadcast = queuedBroadcastRef.current;
    queuedBroadcastRef.current = null;

    if (qBroadcast) {
      setActiveBroadcast(qBroadcast);
    }

    if (qFate) {
      activeFateSpinRef.current = qFate;
      setActiveFateSpin(qFate);
      return;
    }

    queuedCardRef.current = null;
    if (qCard) {
      activeEventCardRef.current = qCard;
      setActiveEventCard(qCard);
      if (
        qCard.kind === 'hazard_success' ||
        qCard.kind === 'anchor_save' ||
        qCard.kind === 'hook_save' ||
        qCard.kind === 'gamble_win'
      ) {
        sound.playGuardBlock();
      } else if (
        qCard.kind === 'hazard_fail' ||
        qCard.kind === 'gamble_fail' ||
        qCard.kind === 'bribe_escape'
      ) {
        sound.playGuardBreak();
      } else {
        sound.playCardFlip();
      }

      // 事件卡结算时同步给对应棋子头顶弹出状态飘字
      const cardFloatMap: Partial<
        Record<EventOutcomeCard['kind'], { text: string; tone: FloatingTextItem['tone'] }>
      > = {
        hazard_success: { text: '格挡化解!', tone: 'good' },
        anchor_save: { text: '时空锚定!', tone: 'info' },
        hook_save: { text: '钩爪保命!', tone: 'good' },
        gamble_win: { text: '搏命暴击!', tone: 'combo' },
        hazard_fail: { text: '未防住!', tone: 'danger' },
        gamble_fail: { text: '搏命失败!', tone: 'danger' },
        bribe_escape: { text: '破财免灾', tone: 'gold' },
        collision_kick: { text: '猛撞踹飞!', tone: 'danger' },
        collision_steal: { text: '顺手劫财!', tone: 'gold' },
        banana_slip: { text: '踩蕉滑退!', tone: 'danger' },
        shortcut_up: { text: '捷径飞跃!', tone: 'good' },
      };
      const floatMeta = cardFloatMap[qCard.kind];
      if (floatMeta) {
        pushFloatingText(qCard.playerId, floatMeta.text, floatMeta.tone, 100);
      }

      const speed = speedOverride ?? (game.config.aiSpeed || 1);
      const cardDurationMs = Math.max(1500, Math.round(2500 / Math.min(2, speed)));
      if (cardTimerRef.current) window.clearTimeout(cardTimerRef.current);
      cardTimerRef.current = window.setTimeout(() => {
        dismissEventCard(qCard.seq);
      }, cardDurationMs);
      return;
    }

    if (
      activeEventCardRef.current === null &&
      activeFateSpinRef.current === null &&
      activeFlightRef.current === null &&
      waitingFlightsRef.current.length > 0
    ) {
      launchNextFlight();
    }
  };

  // 单一有序演出编排：3D 骰子 -> 棋子逐格跳步与落稳 -> 奇遇转盘 / 3D 事件结果卡 / 广播 -> 逐段飞线 -> 交互弹窗
  useEffect(() => {
    const ld = game.lastDice;
    const lw = game.lastWalk;
    const newFlights = collectUnconsumedFlights(game, lastFlightSeqRef.current);
    const lc = game.lastEventCard;
    const lf = game.lastFateSpin;
    const lb = game.lastBroadcast;

    const hasNewDice = Boolean(ld && ld.seq !== lastDiceSeqRef.current);
    const hasWalkSeq = Boolean(lw && lw.seq !== lastWalkSeqRef.current);
    const hasNewWalk = Boolean(hasWalkSeq && lw && lw.path.length >= 2);
    const hasNewFlight = newFlights.length > 0;
    const hasNewCard = Boolean(lc && lc.seq !== lastCardSeqRef.current);
    const hasNewFateSpin = Boolean(lf && lf.seq !== lastFateSpinSeqRef.current);
    const hasNewBroadcast = Boolean(lb && lb.seq !== lastBroadcastSeqRef.current);

    if (
      !hasNewDice &&
      !hasWalkSeq &&
      !hasNewFlight &&
      !hasNewCard &&
      !hasNewFateSpin &&
      !hasNewBroadcast
    ) {
      return;
    }

    if (hasNewDice && ld) lastDiceSeqRef.current = ld.seq;
    if (hasWalkSeq && lw) lastWalkSeqRef.current = lw.seq;
    if (hasNewFlight) {
      lastFlightSeqRef.current = newFlights[newFlights.length - 1].seq;
    }
    if (hasNewCard && lc) {
      lastCardSeqRef.current = lc.seq;
      queuedCardRef.current = lc;
    }
    if (hasNewFateSpin && lf) {
      lastFateSpinSeqRef.current = lf.seq;
      queuedFateSpinRef.current = lf;
    }
    if (hasNewBroadcast && lb) {
      lastBroadcastSeqRef.current = lb.seq;
      queuedBroadcastRef.current = lb;
    }

    const speed = game.config.aiSpeed || 1;
    const stepMs = Math.max(210, Math.round(380 / speed));
    const isGambleDice = Boolean(hasNewDice && ld?.gamble);
    const gambleSpeed = Math.min(2, speed);
    const gambleRollMs = Math.max(420, Math.round(760 / gambleSpeed));
    const gambleBrakeMs = Math.max(580, Math.round(920 / gambleSpeed));
    const gambleResultMs = Math.max(760, Math.round(1150 / gambleSpeed));
    const diceWaitMs = hasNewDice
      ? isGambleDice
        ? gambleRollMs + gambleBrakeMs + gambleResultMs
        : Math.max(560, Math.round(1080 / speed))
      : 0;

    if (hasNewWalk || hasNewDice) {
      clearWalkTimers();
      if (cardTimerRef.current) {
        window.clearTimeout(cardTimerRef.current);
        cardTimerRef.current = null;
      }
      if (flightTimerRef.current) {
        window.clearTimeout(flightTimerRef.current);
        flightTimerRef.current = null;
      }
      activeEventCardRef.current = null;
      setActiveEventCard(null);
      activeFateSpinRef.current = null;
      setActiveFateSpin(null);
      activeFlightRef.current = null;
      setActiveFlight(null);
      setFlightFocusIndex(null);
      // 走步或投骰阶段就把本批次位移存入 state，避免期间棋子瞬移到目标落点
      syncWaitingFlights(newFlights);
      isStepBlockingRef.current = true;
      setIsStepBlocking(true);
      setStepDurationMs(stepMs);

      if (hasNewDice && ld) {
        const dp = game.players.find((p) => p.id === ld.playerId);
        if (dp) {
          sound.playDice();
          setDiceAnim({
            seq: ld.seq,
            playerId: dp.id,
            playerName: dp.name,
            playerAvatar: dp.avatar,
            playerAvatarImage: dp.avatarImage ?? null,
            playerColor: dp.color,
            values: ld.values,
            bonusSteps: ld.bonusSteps,
            totalSteps: ld.totalSteps,
            isRemote: ld.isRemote,
            label: ld.label,
            gamble: ld.gamble,
            stage: 'rolling',
          });

          if (ld.gamble) {
            const gambleMeta = ld.gamble;
            walkTimersRef.current.push(
              window.setTimeout(() => {
                setDiceAnim((cur) => (cur?.seq === ld.seq ? { ...cur, stage: 'braking' } : cur));
              }, gambleRollMs)
            );
            walkTimersRef.current.push(
              window.setTimeout(() => {
                setDiceAnim((cur) => (cur?.seq === ld.seq ? { ...cur, stage: 'result' } : cur));
                if (gambleMeta.success) {
                  sound.playGambleJackpot();
                } else if (gambleMeta.nearMiss) {
                  sound.playGambleNearMiss();
                } else {
                  sound.playGuardBreak();
                }
              }, gambleRollMs + gambleBrakeMs)
            );
            walkTimersRef.current.push(
              window.setTimeout(() => {
                setDiceAnim((cur) => (cur?.seq === ld.seq ? null : cur));
              }, gambleRollMs + gambleBrakeMs + gambleResultMs)
            );
          } else {
            const rollPhaseMs = Math.max(320, Math.round(620 / speed));
            const resultHoldMs = Math.max(240, Math.round(460 / speed));

            walkTimersRef.current.push(
              window.setTimeout(() => {
                setDiceAnim((cur) => (cur?.seq === ld.seq ? { ...cur, stage: 'result' } : cur));
              }, rollPhaseMs)
            );
            walkTimersRef.current.push(
              window.setTimeout(() => {
                setDiceAnim((cur) => (cur?.seq === ld.seq ? null : cur));
              }, rollPhaseMs + resultHoldMs)
            );
          }
        }
      }

      if (hasNewWalk && lw) {
        const totalSteps = lw.path.length - 1;
        setWalkingPlayerId(lw.playerId);
        setStepProgress({ current: 0, total: totalSteps });
        setWalkTrail([lw.path[0]]);
        // 走步开始前先锁定起点视觉格，防止因为后端已 advanceTurn 而直接瞬移
        setVisualPositions((prev) => ({ ...prev, [lw.playerId]: lw.path[0] }));
        setActiveStepIndex(lw.path[0]);

        lw.path.slice(1).forEach((nodeIdx, i) => {
          const tid = window.setTimeout(() => {
            setVisualPositions((prev) => ({ ...prev, [lw.playerId]: nodeIdx }));
            setActiveStepIndex(nodeIdx);
            setStepProgress({ current: i + 1, total: totalSteps });
            setWalkTrail((prev) => [...prev, nodeIdx]);
            sound.playStep(i);
          }, diceWaitMs + i * stepMs);
          walkTimersRef.current.push(tid);
        });

        // 为最后一步留足落格跳动与稳定停顿时间，确认走稳后再弹卡片/飞线/事件弹窗
        const finishWait = diceWaitMs + (totalSteps - 1) * stepMs + Math.max(340, stepMs) + 220;
        const doneTid = window.setTimeout(() => {
          setVisualPositions((prev) => {
            const next = { ...prev };
            delete next[lw.playerId];
            return next;
          });
          setWalkingPlayerId(null);
          setStepProgress(null);
          setWalkTrail([]);
          setActiveStepIndex(null);
          isStepBlockingRef.current = false;
          setIsStepBlocking(false);
          triggerQueuedEffects(speed);
        }, finishWait);
        walkTimersRef.current.push(doneTid);
      } else {
        walkTimersRef.current.push(
          window.setTimeout(() => {
            isStepBlockingRef.current = false;
            setIsStepBlocking(false);
            triggerQueuedEffects(speed);
          }, diceWaitMs)
        );
      }
      return;
    }

    if (hasNewFlight) {
      const existingSeqs = new Set(waitingFlightsRef.current.map((f) => f.seq));
      const merged = [
        ...waitingFlightsRef.current,
        ...newFlights.filter((f) => !existingSeqs.has(f.seq) && activeFlightRef.current?.seq !== f.seq),
      ];
      syncWaitingFlights(merged);
    }

    // 仅新产生飞线 / 事件卡 / 广播时：未在走步则立即播放，正在走步则继续在队列等走完释放
    if (!isStepBlockingRef.current) {
      triggerQueuedEffects(speed);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    game.lastDice?.seq,
    game.lastWalk?.seq,
    latestServerFlightSeq,
    game.lastEventCard?.seq,
    game.lastFateSpin?.seq,
    game.lastBroadcast?.seq,
  ]);

  useEffect(() => {
    return () => {
      isStepBlockingRef.current = false;
      activeEventCardRef.current = null;
      activeFateSpinRef.current = null;
      activeFlightRef.current = null;
      waitingFlightsRef.current = [];
      clearWalkTimers();
      if (cardTimerRef.current) window.clearTimeout(cardTimerRef.current);
      if (flightTimerRef.current) window.clearTimeout(flightTimerRef.current);
    };
  }, []);

  const toggleMute = () => {
    sound.muted = !muted;
    setMuted(sound.muted);
  };

  // 在渲染期同步检测未消费的事件 seq，避免 React 首帧先渲染出弹窗或棋子瞬移再被 useEffect 压住
  const hasUnconsumedDice = Boolean(game.lastDice && game.lastDice.seq !== lastDiceSeqRef.current);
  const hasUnconsumedWalk = Boolean(
    game.lastWalk && game.lastWalk.seq !== lastWalkSeqRef.current && game.lastWalk.path.length >= 2
  );
  const unconsumedFlights = collectUnconsumedFlights(game, lastFlightSeqRef.current);
  const hasUnconsumedFlight = unconsumedFlights.length > 0;
  const hasUnconsumedCard = Boolean(
    game.lastEventCard && game.lastEventCard.seq !== lastCardSeqRef.current
  );
  const hasUnconsumedFateSpin = Boolean(
    game.lastFateSpin && game.lastFateSpin.seq !== lastFateSpinSeqRef.current
  );
  const stepBlockingNow = isStepBlocking || hasUnconsumedDice || hasUnconsumedWalk;

  // 在走步或 3D 结果卡片/奇遇转盘/待飞/飞行还没播完前，延后展示下一交互弹窗（避免提前盖住演出）
  const modalBlocked =
    stepBlockingNow ||
    activeEventCard !== null ||
    activeFateSpin !== null ||
    waitingFlights.length > 0 ||
    activeFlight !== null ||
    hasUnconsumedFlight ||
    hasUnconsumedCard ||
    hasUnconsumedFateSpin;

  // 全员可见的奇遇转盘待开转状态（仅在走步落稳且无其他结果演出时弹出）
  const pendingFateAction =
    !modalBlocked &&
    game.phase === 'FATE_DECISION' &&
    game.pendingAction?.type === 'FATE_DECISION'
      ? game.pendingAction
      : null;
  const pendingFatePlayer = pendingFateAction
    ? game.players.find((p) => p.id === pendingFateAction.playerId) ?? null
    : null;

  // 全生命周期死锁起飞位置：走步期锁起点；卡片/等待/未消费期间按飞行顺序把涉事棋子全部锁在起飞格
  const effectiveVisualPositions: Record<string, number> = { ...visualPositions };
  if (hasUnconsumedWalk && game.lastWalk) {
    effectiveVisualPositions[game.lastWalk.playerId] = game.lastWalk.path[0];
  }
  const allQueuedFlights = [...waitingFlights, ...unconsumedFlights];
  for (const f of allQueuedFlights) {
    if (effectiveVisualPositions[f.playerId] === undefined) {
      effectiveVisualPositions[f.playerId] = f.fromIndex;
    }
    if (
      f.partnerId &&
      typeof f.partnerFromIndex === 'number' &&
      effectiveVisualPositions[f.partnerId] === undefined
    ) {
      effectiveVisualPositions[f.partnerId] = f.partnerFromIndex;
    }
  }

  useEffect(() => {
    if (game.phase === 'GAME_OVER' && !modalBlocked) {
      sound.playVictory();
    }
  }, [game.phase, modalBlocked]);

  const showPrepShop = game.phase === 'PREP_SHOP' && me && !me.prepReady;
  const showPassingShop =
    !modalBlocked &&
    game.phase === 'PASSING_SHOP' &&
    game.pendingAction?.type === 'PASSING_SHOP' &&
    me &&
    game.pendingAction.playerId === me.id;
  const shopActive = Boolean(showPrepShop || showPassingShop);

  // 退出商店阶段时重置收起状态，确保下次进店自动打开
  useEffect(() => {
    if (!shopActive) {
      setShopMinimized(false);
    }
  }, [shopActive]);

  const shopMarkup =
    showPassingShop && game.pendingAction?.type === 'PASSING_SHOP'
      ? game.pendingAction.markupRate
      : 1;

  const shopReason = showPrepShop
    ? '开局整备：观察前方明牌危机，采买你的第一批防护与竞速装备！'
    : game.pendingAction?.type === 'PASSING_SHOP'
    ? game.pendingAction.reason === 'pass'
      ? `路过补给商栈（还剩 ${game.pendingAction.remainingSteps} 步未走，采购后自动走完）`
      : game.pendingAction.reason === 'restart'
      ? '东山再起整备：重新配齐装备，下回合再出发！'
      : game.pendingAction.reason === 'anywhere'
      ? `随身秘境商城（远程加急溢价 ${Math.round((shopMarkup - 1) * 100)}%）`
      : '停靠补给商栈：尽情采购所需装备'
    : '';

  const finishIdx = game.finishIndex;
  const myRankPos = me
    ? Math.round(game.nodes[me.position]?.progressRank ?? me.position)
    : 0;
  const activeBagCount = me
    ? me.inventory.filter((it) => Boolean(SHOP_ITEM_MAP[it.itemId]?.activeEffect)).length
    : 0;

  const handleUseOwnedItem = (owned: OwnedItem) => {
    const def = SHOP_ITEM_MAP[owned.itemId];
    if (!def?.activeEffect) return;
    if (def.targetType === 'none') {
      onAction({ type: 'USE_ITEM', instanceId: owned.instanceId });
      return;
    }
    if (def.targetType === 'tile') {
      setMobilePanelMode('collapsed');
    }
    setPendingActiveItem(owned);
  };

  const pendingActiveDef = pendingActiveItem ? SHOP_ITEM_MAP[pendingActiveItem.itemId] : null;
  const selectingBananaTile =
    pendingActiveItem !== null && pendingActiveDef?.targetType === 'tile';

  // 回合切换或进入演出时自动清空骰子悬停落点预判
  const canRollNow = Boolean(
    me && isMyTurn && !modalBlocked && game.phase === 'TURN_ACTION' && !me.finishedAtFinish
  );
  useEffect(() => {
    if (!canRollNow && hoveredRollMode !== null) {
      setHoveredRollMode(null);
    }
  }, [canRollNow, hoveredRollMode]);

  // 悬停稳步/狂飙骰子时推演潜在落点与风险标签
  const landingPreviews = useMemo<LandingPreviewItem[]>(() => {
    if (!canRollNow || !me || !hoveredRollMode) return [];

    const buffs = me.activeRollBuffs;
    const windBonus = buffs.windBonus ?? 0;
    const revengeBonus = (me.revengeTurns ?? 0) > 0 ? REVENGE_BONUS_STEPS : 0;
    const totalBonus = windBonus + revengeBonus;
    const slowCap = me.debuffs.slowCap;

    let baseMin = 1;
    let baseMax = hoveredRollMode === 'steady' ? 3 : 6;
    if (typeof buffs.remoteDiceValue === 'number' && buffs.remoteDiceValue >= 1) {
      baseMin = buffs.remoteDiceValue;
      baseMax = buffs.remoteDiceValue;
    } else if (buffs.doubleDice) {
      baseMin = 2;
      baseMax = 12;
    }

    const isEnemyBananaTrap = (nodeIndex: number): boolean => {
      const trap = game.nodes[nodeIndex]?.trap;
      if (!trap || trap.itemId !== 'item_banana_trap') return false;
      if (trap.ownerId === me.id) return false;
      if (game.config.teamMode === 'team_2v2' && me.teamId) {
        const owner = game.players.find((p) => p.id === trap.ownerId);
        if (owner?.teamId === me.teamId) return false;
      }
      return true;
    };

    // 推演单次指定步数的最终落点索引（含沿途敌方香蕉皮提前截停）
    const simulateTargetIndex = (steps: number): { targetIdx: number; interceptedByTrap: boolean } => {
      let cur = me.position;
      let dir: 1 | -1 = 1;
      for (let s = 0; s < steps; s++) {
        if (dir === 1) {
          if (cur === game.finishIndex) {
            if (game.config.finishRule === 'exact_bounce') {
              dir = -1;
              const prev = game.nodes[cur]?.prevIndex ?? Math.max(0, cur - 1);
              cur = prev;
            } else {
              return { targetIdx: game.finishIndex, interceptedByTrap: false };
            }
          } else {
            const node = game.nodes[cur];
            const next = node?.nextIndex ?? Math.min(game.finishIndex, cur + 1);
            cur = next;
          }
        } else {
          const prev = game.nodes[cur]?.prevIndex ?? Math.max(0, cur - 1);
          cur = prev;
        }
        if (cur === game.finishIndex && (game.config.finishRule === 'overshoot_win' || s === steps - 1)) {
          return { targetIdx: game.finishIndex, interceptedByTrap: false };
        }
        if (isEnemyBananaTrap(cur)) {
          return { targetIdx: cur, interceptedByTrap: s < steps - 1 };
        }
      }
      return { targetIdx: cur, interceptedByTrap: false };
    };

    const groupedSteps = new Map<number, { steps: number[]; intercepted: boolean }>();
    for (let raw = baseMin; raw <= baseMax; raw++) {
      let total = raw + totalBonus;
      if (typeof slowCap === 'number' && slowCap > 0) {
        total = Math.min(total, slowCap);
      }
      total = Math.max(1, total);
      const { targetIdx, interceptedByTrap } = simulateTargetIndex(total);
      const entry = groupedSteps.get(targetIdx) ?? { steps: [], intercepted: false };
      if (!entry.steps.includes(total)) entry.steps.push(total);
      if (interceptedByTrap) entry.intercepted = true;
      groupedSteps.set(targetIdx, entry);
    }

    const hasOmni = me.inventory.some((it) => SHOP_ITEM_MAP[it.itemId]?.countersAnyHazard);
    const hasHook = me.inventory.some(
      (it) => SHOP_ITEM_MAP[it.itemId]?.passiveKind === 'prevent_slide'
    );
    const coveredTags = new Set<string>();
    for (const it of me.inventory) {
      const def = SHOP_ITEM_MAP[it.itemId];
      if (def?.countersTags) {
        for (const t of def.countersTags) coveredTags.add(t);
      }
    }

    const result: LandingPreviewItem[] = [];
    for (const [nodeIndex, { steps, intercepted }] of groupedSteps.entries()) {
      const node = game.nodes[nodeIndex];
      if (!node) continue;
      steps.sort((a, b) => a - b);
      const stepsLabel =
        steps.length === 1
          ? `${steps[0]}步`
          : steps[steps.length - 1] - steps[0] === steps.length - 1
          ? `${steps[0]}~${steps[steps.length - 1]}步`
          : `${steps.join('/')}步`;

      const hasOpponent = game.players.some(
        (p) =>
          p.id !== me.id &&
          !p.finishedAtFinish &&
          p.position === nodeIndex &&
          (!me.teamId || p.teamId !== me.teamId)
      );

      let tone: LandingPreviewItem['tone'] = 'safe';
      let badge = '安全';

      if (node.type === 'finish') {
        tone = 'finish';
        badge = '冲线夺冠';
      } else if (isEnemyBananaTrap(nodeIndex)) {
        tone = 'danger';
        badge = intercepted ? '途经香蕉皮' : '香蕉皮';
      } else if (node.type === 'slide_down') {
        if (buffs.glideSkip) {
          tone = 'safe';
          badge = '滑翔越过';
        } else if (hasHook) {
          tone = 'warn';
          badge = '钩爪可防';
        } else {
          tone = 'danger';
          badge = '坠落滑梯';
        }
      } else if (node.type === 'hazard') {
        const hz = node.hazardId ? HAZARD_EVENT_MAP[node.hazardId] : undefined;
        const hiddenHazard =
          (node.isRiskBranch && !node.revealed) ||
          (game.config.hazardVisibility !== 'open' && !node.revealed);
        if (buffs.glideSkip) {
          tone = 'safe';
          badge = '滑翔越过';
        } else if (hiddenHazard || !hz) {
          tone = 'warn';
          badge = '未知暗雷';
        } else if (hasOmni || coveredTags.has(hz.tag)) {
          tone = 'safe';
          badge = '可防住';
        } else {
          tone = 'danger';
          badge = `${'★'.repeat(hz.dangerLevel)}无防具`;
        }
      } else if (node.type === 'shortcut_up') {
        tone = 'good';
        badge = '捷径飞跃';
      } else if (node.type === 'treasure') {
        tone = 'good';
        badge = '宝箱';
      } else if (node.type === 'shop') {
        tone = 'good';
        badge = '商栈';
      } else if (node.type === 'checkpoint') {
        tone = 'safe';
        badge = hasOpponent ? '营地·撞人' : '营地';
      } else if (node.type === 'fate') {
        tone = 'warn';
        badge = '奇遇';
      } else if (hasOpponent) {
        tone = 'good';
        badge = '撞人/劫财';
      }

      result.push({ nodeIndex, stepsLabel, tone, badge });
    }
    return result;
  }, [canRollNow, me, hoveredRollMode, game]);

  const isTeamMode = game.config.teamMode === 'team_2v2';
  // 计算当前触发“第一名悬赏”的领跑玩家 ID（需开启悬赏连击与复仇且领先第二名达到阈值）
  const leaderBountyPlayerId = useMemo(() => {
    if (!game.config.enableComebackMechanics) return null;
    const active = game.players.filter((p) => !p.finishedAtFinish);
    if (active.length < 2) return null;
    const ranked = active
      .map((p) => ({
        id: p.id,
        rank: game.nodes[p.position]?.progressRank ?? p.position,
      }))
      .sort((a, b) => b.rank - a.rank);
    return ranked[0].rank - ranked[1].rank >= LEADER_BOUNTY_MIN_LEAD ? ranked[0].id : null;
  }, [game.config.enableComebackMechanics, game.players, game.nodes]);
  const myTeamMeta = isTeamMode && me?.teamId ? TEAM_META[me.teamId] : null;
  const myTeammate =
    isTeamMode && me?.teamId
      ? game.players.find((p) => p.id !== me.id && p.teamId === me.teamId) ?? null
      : null;
  const myBond = isTeamMode && me?.teamId ? game.teamBonds?.[me.teamId] : undefined;
  const canCastUltimate = Boolean(
    isTeamMode &&
      me &&
      !me.finishedAtFinish &&
      isMyTurn &&
      !modalBlocked &&
      game.phase === 'TURN_ACTION' &&
      myBond &&
      myBond.energy >= TEAM_BOND_MAX
  );
  const allyRankPos = myTeammate
    ? Math.round(game.nodes[myTeammate.position]?.progressRank ?? myTeammate.position)
    : 0;
  const windPullDiff = myTeammate ? Math.abs(myRankPos - allyRankPos) : 0;
  const canWindPull = Boolean(
    myTeammate && !myTeammate.finishedAtFinish && windPullDiff > TEAM_ULTIMATE_PULL_BEHIND_STEPS
  );

  return (
    <div className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#F6EFE2]">
      {/* 超紧凑单行顶栏 */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-900/15 bg-white/90 px-2.5 py-1.5 shadow-2xs sm:px-4 sm:py-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden sm:gap-2.5">
          <span className="shrink-0 rounded-md bg-stone-900 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-300 sm:text-xs">
            {room.roomId}
          </span>
          <span className="shrink-0 text-xs font-black text-stone-900 sm:text-sm">
            R{game.round}
            {game.config.maxRounds > 0 ? `/${game.config.maxRounds}` : ''}
          </span>
          <span className="min-w-0 truncate rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 sm:text-xs">
            {game.phase === 'PREP_SHOP'
              ? '⏳ 开局整备中'
              : game.phase === 'GAME_OVER'
              ? '🏆 本局已结束'
              : `${currentPlayer?.avatar ?? ''} ${currentPlayer?.name ?? ''}`}
          </span>
          {!me && (
            <span className="shrink-0 rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-bold text-stone-700">
              👁️ 观战
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {game.players.some((p) => p.isAI) &&
            (() => {
              const curSpeed = game.config.aiSpeed || 1;
              const nextIdx = (AI_SPEED_CYCLE.indexOf(curSpeed) + 1) % AI_SPEED_CYCLE.length;
              const nextSpeed = AI_SPEED_CYCLE[nextIdx];
              const isFast = curSpeed >= 2;
              return isHost && onChangeAISpeed ? (
                <button
                  type="button"
                  onClick={() => onChangeAISpeed(nextSpeed)}
                  title={`当前 AI ${curSpeed}x 速，点击切换为 ${nextSpeed}x 速`}
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-extrabold transition sm:px-2.5 sm:text-xs ${
                    isFast
                      ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-2xs hover:brightness-105'
                      : 'bg-sky-100 text-sky-900 hover:bg-sky-200'
                  }`}
                >
                  <FastForward className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">AI </span>
                  <span>{curSpeed}x</span>
                </button>
              ) : (
                <span
                  title="仅房主可调节 AI 倍速"
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-stone-100 px-2 py-1 text-[11px] font-bold text-stone-600 sm:px-2.5 sm:text-xs"
                >
                  <FastForward className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">AI </span>
                  <span>{curSpeed}x</span>
                </span>
              );
            })()}
          <button
            type="button"
            onClick={() => setShowGuide(true)}
            title="查看混战 / 双人组队玩法与本局选项说明"
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-200 bg-white px-2 py-1 text-[11px] font-bold text-stone-700 hover:bg-amber-50 sm:px-2.5 sm:text-xs"
          >
            <HelpCircle className="h-3.5 w-3.5 text-amber-600" />
            <span className="hidden sm:inline">玩法说明</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCodex(true)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-200 sm:px-2.5 sm:text-xs"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">道具图鉴</span>
          </button>
          <button
            type="button"
            onClick={toggleMute}
            className="cursor-pointer rounded-lg bg-stone-100 p-1.5 text-stone-700 hover:bg-stone-200"
            title={muted ? '开启音效' : '静音'}
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 sm:px-2.5 sm:text-xs"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">退出</span>
          </button>
        </div>
      </header>

      {errorMsg && (
        <div className="mx-2 mt-1.5 shrink-0 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-800">
          ⚠️ {errorMsg}
        </div>
      )}

      {shopActive && shopMinimized && me && (
        <div className="mx-2 mt-1.5 flex shrink-0 items-center justify-between gap-2 rounded-xl border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-950 shadow-2xs sm:mx-3">
          <div className="flex min-w-0 items-center gap-1.5">
            <MapIcon className="h-4 w-4 shrink-0 text-amber-700" />
            <span className="truncate">
              正在查看棋盘路线（可缩放拖动或点击格子看详情），商店已暂时收起
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShopMinimized(false)}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-amber-600 px-3 py-1 text-xs font-extrabold text-white shadow-xs transition hover:bg-amber-500"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            <span>返回商店</span>
          </button>
        </div>
      )}

      {/* 主容器：桌面左右分栏 / 手机上下分栏 */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden p-2 lg:flex-row lg:gap-3 lg:p-3">
        {/* 左/上：3D 棋盘视口 + 单行快捷操作栏 */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
          <div className="relative min-h-[220px] min-w-0 flex-1 overflow-hidden">
            <BoardCanvas
              game={game}
              activeFlight={activeFlight}
              visualPositions={effectiveVisualPositions}
              focusPlayerId={
                activeFlight?.playerId ??
                waitingFlights[0]?.playerId ??
                walkingPlayerId ??
                (hasUnconsumedWalk ? game.lastWalk?.playerId : null) ??
                unconsumedFlights[0]?.playerId ??
                diceAnim?.playerId ??
                currentPlayer?.id ??
                null
              }
              walkingPlayerId={walkingPlayerId}
              stepProgress={stepProgress}
              walkTrail={walkTrail}
              activeStepIndex={activeStepIndex}
              stepDurationMs={stepDurationMs}
              flightFocusIndex={flightFocusIndex}
              selectingTileMode={selectingBananaTile}
              landingPreviews={landingPreviews}
              floatingTexts={floatingTexts}
              leaderBountyPlayerId={leaderBountyPlayerId}
              onFlightComplete={finishFlight}
              onSelectTile={(nodeIdx) => {
                if (pendingActiveItem) {
                  onAction({
                    type: 'USE_ITEM',
                    instanceId: pendingActiveItem.instanceId,
                    targetNodeIndex: nodeIdx,
                  });
                  setPendingActiveItem(null);
                }
              }}
            />
          </div>

          {isTeamMode && me && myTeamMeta && myBond && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/90 via-white to-amber-50/80 px-3 py-1.5 text-xs shadow-2xs">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${myTeamMeta.badgeClass}`}
                >
                  {myTeamMeta.emoji} {myTeamMeta.shortName}
                </span>

                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-indigo-900">
                    羁绊 {myBond.energy}/{TEAM_BOND_MAX}
                  </span>
                  <div className="h-2 w-16 overflow-hidden rounded-full bg-indigo-100 sm:w-20">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-amber-500 transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.round((myBond.energy / TEAM_BOND_MAX) * 100))}%`,
                      }}
                    />
                  </div>
                </div>

                {myBond.shieldCount > 0 && (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-800">
                    🛡️ 结界×{myBond.shieldCount}
                  </span>
                )}

                {myTeammate && (
                  <span className="truncate text-[11px] font-semibold text-stone-600">
                    队友 {myTeammate.name} · 📍{allyRankPos}/{finishIdx} · 💰{myTeammate.cash} · 🛡️
                    {myTeammate.inventory.length}
                    {myTeammate.finishedAtFinish ? ' 👑已登顶' : ''}
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={!canCastUltimate}
                onClick={() => setShowUltimateModal(true)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-black transition ${
                  canCastUltimate
                    ? 'animate-pulse cursor-pointer bg-gradient-to-r from-violet-600 to-amber-500 text-white shadow-sm hover:brightness-105'
                    : 'cursor-default bg-stone-100 text-stone-400'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{myBond.energy >= TEAM_BOND_MAX ? '释放合体技' : '合体技蓄能'}</span>
              </button>
            </div>
          )}

          {me && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-900/20 bg-white/95 px-3 py-2 shadow-sm">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-white p-0.5 shadow-2xs sm:h-9 sm:w-9"
                  style={{ backgroundColor: me.color }}
                >
                  <PlayerAvatar
                    avatarEmoji={me.avatar}
                    avatarImage={me.avatarImage}
                    alt={me.name}
                    className="h-full w-full"
                    emojiClassName="text-base"
                  />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-black text-stone-900 sm:text-sm">
                    {me.name}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-stone-600">
                    <span className="whitespace-nowrap text-amber-700">
                      <Coins className="mr-0.5 inline h-3 w-3" />
                      {me.cash}金
                    </span>
                    <span className="whitespace-nowrap">
                      📍 {myRankPos}/{finishIdx}
                    </span>
                  </div>
                </div>
              </div>

              {/* 底部常驻 2 槽快捷战术手牌栏 */}
              <div className="flex min-w-0 flex-1 items-center justify-start gap-1.5 sm:justify-center">
                {Array.from({ length: TACTIC_SLOT_LIMIT }, (_, slotIdx) => {
                  const owned = me.tacticCards?.[slotIdx];
                  const def = owned ? SHOP_ITEM_MAP[owned.itemId] : undefined;
                  const canCastCard = Boolean(
                    owned &&
                      def?.activeEffect &&
                      canRollNow &&
                      !me.usedActiveThisTurn
                  );
                  const isPickingThis =
                    owned !== undefined && pendingActiveItem?.instanceId === owned.instanceId;

                  if (!owned || !def) {
                    return (
                      <div
                        key={`empty_tactic_${slotIdx}`}
                        title="独立战术卡槽：可在商店或安全营地获取竞速/互坑卡"
                        className="flex h-10 min-w-[84px] max-w-[148px] flex-1 items-center justify-center rounded-xl border border-dashed border-stone-300/90 bg-stone-50/70 px-2 text-[10.5px] font-semibold text-stone-400"
                      >
                        战术槽 {slotIdx + 1} · 空
                      </div>
                    );
                  }

                  const isSabotage = def.category === 'sabotage';
                  return (
                    <button
                      key={owned.instanceId}
                      type="button"
                      disabled={!canCastCard}
                      title={`${def.name}：${def.description}`}
                      onClick={() => {
                        setHoveredRollMode(null);
                        handleUseOwnedItem(owned);
                      }}
                      className={`group flex h-10 min-w-[96px] max-w-[172px] flex-1 items-center gap-1.5 rounded-xl border px-2 text-left transition ${
                        isPickingThis
                          ? 'cursor-pointer border-amber-500 bg-amber-100 text-amber-950 ring-2 ring-amber-400'
                          : canCastCard
                          ? isSabotage
                            ? 'cursor-pointer border-rose-300 bg-gradient-to-r from-rose-50 to-fuchsia-50 text-rose-950 shadow-2xs hover:-translate-y-0.5 hover:border-rose-400 hover:shadow'
                            : 'cursor-pointer border-sky-300 bg-gradient-to-r from-sky-50 to-cyan-50 text-sky-950 shadow-2xs hover:-translate-y-0.5 hover:border-sky-400 hover:shadow'
                          : 'cursor-not-allowed border-stone-200 bg-stone-100/80 text-stone-400 opacity-75'
                      }`}
                    >
                      <span className="shrink-0 text-base leading-none">{def.emoji}</span>
                      <div className="min-w-0 flex-1 leading-tight">
                        <div className="truncate text-[11px] font-extrabold">{def.name}</div>
                        <div className="truncate text-[9.5px] opacity-80">
                          {isPickingThis
                            ? '点击棋盘选格…'
                            : me.usedActiveThisTurn && isMyTurn
                            ? '本回合已用卡'
                            : canCastCard
                            ? '点击立即使用'
                            : def.shortDesc.replace(/^战术卡：/, '')}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                {selectingBananaTile && (
                  <button
                    type="button"
                    onClick={() => setPendingActiveItem(null)}
                    className="cursor-pointer whitespace-nowrap rounded-xl bg-stone-200 px-2.5 py-2 text-xs font-bold text-stone-700"
                  >
                    取消埋雷
                  </button>
                )}

                {isMyTurn &&
                  !modalBlocked &&
                  game.phase === 'TURN_ACTION' &&
                  !me.usedActiveThisTurn &&
                  activeBagCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setRightTab('bag');
                        setMobilePanelMode((m) => (m === 'collapsed' ? 'compact' : m));
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl border border-sky-300 bg-sky-50 px-2.5 py-2 text-xs font-bold text-sky-800 hover:bg-sky-100"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      <span>主动({activeBagCount})</span>
                    </button>
                  )}

                {isMyTurn &&
                  !modalBlocked &&
                  game.phase === 'TURN_ACTION' &&
                  game.config.shopTiming === 'anywhere' && (
                    <button
                      type="button"
                      onClick={() => onAction({ type: 'OPEN_ANYWHERE_SHOP' })}
                      className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl border border-amber-400 bg-amber-50 px-2.5 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">随身商店</span>
                      <span className="sm:hidden">商店</span>
                    </button>
                  )}

                {shopActive && shopMinimized ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShopMinimized(false)}
                      className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-3.5 py-2 text-xs font-black text-white shadow-md transition hover:brightness-105 sm:px-4"
                    >
                      <ShoppingBag className="h-4 w-4" />
                      <span>返回商店</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShopMinimized(false);
                        onAction({ type: 'SHOP_DONE' });
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl bg-emerald-500 px-3 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-emerald-400"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{game.phase === 'PREP_SHOP' ? '整备完毕' : '离开商店'}</span>
                    </button>
                  </div>
                ) : isMyTurn && !modalBlocked && game.phase === 'TURN_ACTION' && !me.finishedAtFinish ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onMouseEnter={() => setHoveredRollMode('steady')}
                      onMouseLeave={() =>
                        setHoveredRollMode((prev) => (prev === 'steady' ? null : prev))
                      }
                      onFocus={() => setHoveredRollMode('steady')}
                      onBlur={() =>
                        setHoveredRollMode((prev) => (prev === 'steady' ? null : prev))
                      }
                      onClick={() => {
                        setHoveredRollMode(null);
                        onAction({ type: 'ROLL_DICE', mode: 'steady' });
                      }}
                      title="稳步精准骰：固定掷出 1~3 点，悬停可预览棋盘落点与风险"
                      className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl border border-sky-300 bg-sky-50 px-2.5 py-2 text-xs font-extrabold text-sky-900 shadow-2xs transition hover:bg-sky-100 sm:px-3"
                    >
                      <Target className="h-3.5 w-3.5 text-sky-600" />
                      <span>稳步 1-3</span>
                    </button>
                    <button
                      type="button"
                      onMouseEnter={() => setHoveredRollMode('sprint')}
                      onMouseLeave={() =>
                        setHoveredRollMode((prev) => (prev === 'sprint' ? null : prev))
                      }
                      onFocus={() => setHoveredRollMode('sprint')}
                      onBlur={() =>
                        setHoveredRollMode((prev) => (prev === 'sprint' ? null : prev))
                      }
                      onClick={() => {
                        setHoveredRollMode(null);
                        onAction({ type: 'ROLL_DICE', mode: 'sprint' });
                      }}
                      title="狂飙探险骰：掷出 1~6 点全速冲刺，悬停可预览棋盘落点与风险"
                      className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-3.5 py-2 text-xs font-black text-white shadow-md transition hover:brightness-105 sm:px-4 sm:py-2.5 sm:text-sm"
                    >
                      <Dices className="h-4 w-4 sm:h-5 sm:w-5" />
                      <span>狂飙 1-6</span>
                    </button>
                  </div>
                ) : game.phase === 'PREP_SHOP' && me.prepReady ? (
                  <span className="whitespace-nowrap rounded-xl bg-emerald-100 px-3 py-1.5 text-[11px] font-bold text-emerald-800">
                    ✓ 等待他人整备
                  </span>
                ) : game.phase !== 'GAME_OVER' ? (
                  <span className="whitespace-nowrap rounded-xl bg-stone-100 px-3 py-2 text-[11px] font-semibold text-stone-500">
                    {modalBlocked ? '✨ 演出进行中…' : `等待 ${currentPlayer?.name}…`}
                  </span>
                ) : null}
              </div>
            </div>
          )}
        </div>

        {/* 右侧 / 移动端底部可折叠三合一面板 */}
        <aside
          className={`flex w-full shrink-0 flex-col overflow-hidden rounded-2xl border border-amber-900/15 bg-white shadow-sm transition-all lg:h-auto lg:w-96 ${
            mobilePanelMode === 'collapsed'
              ? 'h-11'
              : mobilePanelMode === 'expanded'
              ? 'h-72'
              : 'h-44'
          }`}
        >
          <div className="flex shrink-0 items-center border-b border-stone-100 bg-amber-50/60 p-1">
            <div className="grid flex-1 grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => {
                  setRightTab('players');
                  if (mobilePanelMode === 'collapsed') setMobilePanelMode('compact');
                }}
                className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-extrabold transition sm:text-xs ${
                  rightTab === 'players' ? 'bg-white text-amber-800 shadow-2xs' : 'text-stone-500'
                }`}
              >
                <Users className="h-3.5 w-3.5" /> 战况({game.players.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setRightTab('bag');
                  if (mobilePanelMode === 'collapsed') setMobilePanelMode('compact');
                }}
                className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-extrabold transition sm:text-xs ${
                  rightTab === 'bag' ? 'bg-white text-amber-800 shadow-2xs' : 'text-stone-500'
                }`}
              >
                <Backpack className="h-3.5 w-3.5" /> 装备
                {me ? `(${me.inventory.length}+${me.tacticCards?.length ?? 0})` : ''}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRightTab('logs');
                  if (mobilePanelMode === 'collapsed') setMobilePanelMode('compact');
                }}
                className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-extrabold transition sm:text-xs ${
                  rightTab === 'logs' ? 'bg-white text-amber-800 shadow-2xs' : 'text-stone-500'
                }`}
              >
                <History className="h-3.5 w-3.5" /> 战报
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                setMobilePanelMode((m) =>
                  m === 'collapsed' ? 'compact' : m === 'compact' ? 'expanded' : 'collapsed'
                )
              }
              title="展开或收起面板"
              className="ml-1 inline-flex cursor-pointer items-center justify-center rounded-xl bg-amber-100 px-2 py-1.5 text-amber-900 lg:hidden"
            >
              {mobilePanelMode === 'expanded' ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronUp className="h-4 w-4" />
              )}
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {rightTab === 'players' && (
              <div className="space-y-2">
                {isTeamMode && (() => {
                  const teamSummary = new Map<TeamId, { total: number; finished: number }>();
                  for (const pl of game.players) {
                    if (!pl.teamId) continue;
                    const cur = teamSummary.get(pl.teamId) ?? { total: 0, finished: 0 };
                    cur.total += Math.round(game.nodes[pl.position]?.progressRank ?? pl.position);
                    if (pl.finishedAtFinish) cur.finished += 1;
                    teamSummary.set(pl.teamId, cur);
                  }
                  return (
                    <div className="grid grid-cols-2 gap-1.5 pb-1">
                      {[...teamSummary.entries()].map(([tid, info]) => {
                        const meta = TEAM_META[tid];
                        const bondEnergy = game.teamBonds?.[tid]?.energy ?? 0;
                        return (
                          <div
                            key={tid}
                            className={`rounded-xl border px-2.5 py-1.5 text-[11px] ${meta.badgeClass}`}
                          >
                            <div className="flex items-center justify-between font-extrabold">
                              <span>
                                {meta.emoji} {meta.shortName}
                              </span>
                              <span>{info.total}格</span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between text-[10px] opacity-85">
                              <span>羁绊 {bondEnergy}%</span>
                              {info.finished > 0 && <span>👑 {info.finished}/2登顶</span>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
                {game.players.map((p, idx) => {
                  const isTurn =
                    game.phase !== 'PREP_SHOP' &&
                    game.phase !== 'GAME_OVER' &&
                    idx === game.currentPlayerIndex;
                  const pNode = game.nodes[p.position];
                  const rankPos = Math.round(pNode?.progressRank ?? p.position);
                  const pct = Math.round((rankPos / Math.max(1, finishIdx)) * 100);
                  const pTeamMeta = isTeamMode && p.teamId ? TEAM_META[p.teamId] : null;
                  return (
                    <div
                      key={p.id}
                      className={`rounded-xl border p-2.5 transition ${
                        isTurn
                          ? 'border-amber-400 bg-amber-50/75 shadow-2xs'
                          : 'border-stone-200 bg-stone-50/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="flex h-7 w-7 items-center justify-center rounded-full border border-white p-0.5 text-white shadow-2xs"
                            style={{ backgroundColor: p.color }}
                          >
                            <PlayerAvatar
                              avatarEmoji={p.avatar}
                              avatarImage={p.avatarImage}
                              alt={p.name}
                              className="h-full w-full"
                              emojiClassName="text-sm"
                            />
                          </span>
                          <div>
                            <div className="flex flex-wrap items-center gap-1 text-xs font-bold text-stone-900">
                              <span>{p.name}</span>
                              {pTeamMeta && (
                                <span
                                  className={`rounded-full border px-1.5 py-0.2 text-[9.5px] font-extrabold ${pTeamMeta.badgeClass}`}
                                >
                                  {pTeamMeta.emoji}
                                </span>
                              )}
                              {p.finishedAtFinish && (
                                <span className="rounded bg-amber-200 px-1 py-0.2 text-[9.5px] font-extrabold text-amber-900">
                                  👑先驱
                                </span>
                              )}
                              {leaderBountyPlayerId === p.id && !p.finishedAtFinish && (
                                <span
                                  title={`重创或整蛊领跑者可斩获悬赏 +${LEADER_BOUNTY_REWARD_CASH} 金`}
                                  className="rounded bg-rose-100 px-1 py-0.2 text-[9.5px] font-extrabold text-rose-700"
                                >
                                  🎯悬赏
                                </span>
                              )}
                              {p.blessingId && BLESSING_MAP[p.blessingId] && (
                                <span
                                  title={`${BLESSING_MAP[p.blessingId].name}：${BLESSING_MAP[p.blessingId].description}`}
                                  className={`rounded border px-1 py-0.2 text-[9.5px] font-bold ${BLESSING_MAP[p.blessingId].badgeClass}`}
                                >
                                  {BLESSING_MAP[p.blessingId].emoji}
                                  {BLESSING_MAP[p.blessingId].name}
                                </span>
                              )}
                              {(p.hazardStreak ?? 0) >= 2 && (
                                <span className="rounded bg-orange-100 px-1 py-0.2 text-[9.5px] font-extrabold text-orange-700">
                                  🔥{p.hazardStreak}连击
                                </span>
                              )}
                              {(p.revengeTurns ?? 0) > 0 && (
                                <span className="rounded bg-sky-100 px-1 py-0.2 text-[9.5px] font-extrabold text-sky-700">
                                  ⚡复仇×{p.revengeTurns}
                                </span>
                              )}
                              {game.phase === 'PREP_SHOP' && (
                                <span className="text-[10px] text-emerald-700">
                                  {p.prepReady ? '✓就绪' : '选装中'}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-stone-500">
                              💰 {p.cash} · 🛡️ {p.inventory.length}/{game.config.inventoryLimit} · ⚡{' '}
                              {p.tacticCards?.length ?? 0}/{TACTIC_SLOT_LIMIT}
                            </div>
                          </div>
                        </div>
                        <span className="text-xs font-black text-amber-800">
                          {pNode?.isRiskBranch ? `险(${rankPos})` : rankPos}/{finishIdx}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: `${pct}%`, backgroundColor: p.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {rightTab === 'bag' && (
              <div className="space-y-3">
                {!me ? (
                  <div className="py-8 text-center text-xs text-stone-400">观战模式无行囊</div>
                ) : (
                  <>
                    {/* 独立战术秘卡槽（优先展示，可直接点击使用） */}
                    <div>
                      <div className="mb-1.5 flex items-center gap-1 text-[11px] font-extrabold text-sky-900">
                        <Zap className="h-3.5 w-3.5 text-sky-600" />
                        战术秘卡 ({me.tacticCards?.length ?? 0}/{TACTIC_SLOT_LIMIT})
                      </div>
                      {!me.tacticCards || me.tacticCards.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-sky-200 bg-sky-50/40 py-2.5 text-center text-[11px] text-stone-400">
                          暂无战术卡（停靠安全营地或商店可获得）
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {me.tacticCards.map((owned) => {
                            const def = SHOP_ITEM_MAP[owned.itemId];
                            if (!def) return null;
                            const canUseNow =
                              canRollNow &&
                              !me.usedActiveThisTurn &&
                              Boolean(def.activeEffect);
                            return (
                              <div
                                key={owned.instanceId}
                                className="flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/60 p-2"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 text-xs font-bold text-stone-900">
                                    <span>{def.emoji}</span>
                                    <span className="truncate">{def.name}</span>
                                  </div>
                                  <p className="mt-0.5 text-[11px] text-stone-600">{def.shortDesc}</p>
                                </div>
                                {canUseNow && (
                                  <button
                                    type="button"
                                    onClick={() => handleUseOwnedItem(owned)}
                                    className="shrink-0 cursor-pointer rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-500"
                                  >
                                    使用
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* 防具与保命行囊 */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-1 text-[11px] font-extrabold text-emerald-900">
                        <span className="inline-flex items-center gap-1">
                          <Backpack className="h-3.5 w-3.5 text-emerald-600" />
                          防具与保命行囊 ({me.inventory.length}/{game.config.inventoryLimit})
                        </span>
                        <span className="rounded-full bg-emerald-50 px-1.5 py-0.2 text-[10px] font-bold text-emerald-700">
                          专项{' '}
                          {
                            me.inventory.filter(
                              (it) => SHOP_ITEM_MAP[it.itemId]?.category === 'defense'
                            ).length
                          }
                          /{MAX_DEFENSE_EQUIPPED}
                        </span>
                      </div>
                      {me.inventory.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-stone-200 py-3 text-center text-[11px] text-stone-400">
                          行囊空空如也，去商店补充防具吧～
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {me.inventory.map((owned) => {
                            const def = SHOP_ITEM_MAP[owned.itemId];
                            if (!def) return null;
                            const canUseNow =
                              canRollNow &&
                              !me.usedActiveThisTurn &&
                              Boolean(def.activeEffect);
                            const corner = getDefenseCornerIcon(def);
                            return (
                              <div
                                key={owned.instanceId}
                                className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50 p-2"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 text-xs font-bold text-stone-900">
                                    <span className="relative inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-sm">
                                      <span>{def.emoji}</span>
                                      {corner && (
                                        <span
                                          title={corner.title}
                                          className="pointer-events-none absolute -right-1 -bottom-1 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-white bg-stone-900/90 text-[8px] leading-none"
                                        >
                                          {corner.emoji}
                                        </span>
                                      )}
                                    </span>
                                    <span className="truncate">{def.name}</span>
                                    <span className="shrink-0 text-[10px] text-stone-500">
                                      ({owned.durability}/{owned.maxDurability})
                                    </span>
                                  </div>
                                  <ItemDefenseBadges item={def} variant="compact" className="mt-1" />
                                  <p className="mt-0.5 text-[11px] text-stone-600">{def.shortDesc}</p>
                                </div>
                                {canUseNow && (
                                  <button
                                    type="button"
                                    onClick={() => handleUseOwnedItem(owned)}
                                    className="shrink-0 cursor-pointer rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-500"
                                  >
                                    使用
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {rightTab === 'logs' && (
              <div className="space-y-1.5 text-xs">
                {[...game.logs].reverse().map((log) => {
                  const colorClass =
                    log.tone === 'good'
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                      : log.tone === 'bad'
                      ? 'border-rose-200 bg-rose-50/70 text-rose-900'
                      : log.tone === 'sabotage'
                      ? 'border-purple-200 bg-purple-50/70 text-purple-900'
                      : log.tone === 'system'
                      ? 'border-amber-300 bg-amber-50 text-amber-950 font-semibold'
                      : 'border-stone-200 bg-stone-50 text-stone-700';
                  return (
                    <div key={log.id} className={`rounded-lg border px-2.5 py-1.5 ${colorClass}`}>
                      <span className="mr-1 text-[10px] opacity-60">[R{log.round}]</span>
                      {log.text}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* 主动道具目标选择弹窗 */}
      {pendingActiveItem && pendingActiveDef && pendingActiveDef.targetType !== 'tile' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border-2 border-amber-400 bg-white p-5 shadow-2xl">
            <h3 className="text-base font-extrabold text-stone-900">
              {pendingActiveDef.emoji} 使用【{pendingActiveDef.name}】
            </h3>
            <p className="mt-1 text-xs text-stone-600">{pendingActiveDef.description}</p>

            {pendingActiveDef.targetType === 'dice_value' && (
              <div className="mt-4 grid grid-cols-3 gap-2">
                {[1, 2, 3, 4, 5, 6].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      onAction({
                        type: 'USE_ITEM',
                        instanceId: pendingActiveItem.instanceId,
                        diceValue: val,
                      });
                      setPendingActiveItem(null);
                    }}
                    className="cursor-pointer rounded-xl border border-amber-300 bg-amber-50 py-3 text-lg font-black text-amber-900 hover:bg-amber-500 hover:text-white"
                  >
                    🎲 {val}
                  </button>
                ))}
              </div>
            )}

            {pendingActiveDef.targetType === 'player' && (() => {
              const isSwap = pendingActiveDef.activeEffect === 'swap_scroll';
              const candidates = game.players.filter((p) => {
                if (p.id === me?.id || p.finishedAtFinish || p.position === finishIdx) return false;
                if (
                  isTeamMode &&
                  me?.teamId &&
                  p.teamId === me.teamId &&
                  pendingActiveDef.activeEffect !== 'swap_scroll'
                ) {
                  return false;
                }
                return true;
              });
              return (
                <div className="mt-4 space-y-2">
                  {isSwap && (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 px-3 py-2 text-[11px] font-semibold text-indigo-900">
                      🛡️ 射程 ≤ {SWAP_SCROLL_MAX_DISTANCE} 格 · 距终点 ≤ {SWAP_FINISH_SAFE_ZONE} 格保护区免疫 · 换位后直接结束本回合
                    </div>
                  )}
                  {candidates.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-stone-200 py-4 text-center text-xs text-stone-400">
                      当前场上暂无可指定的目标玩家
                    </div>
                  ) : (
                    candidates.map((opp) => {
                      const isAlly = isTeamMode && me?.teamId && opp.teamId === me.teamId;
                      const oppRank = Math.round(game.nodes[opp.position]?.progressRank ?? opp.position);
                      const dist = Math.abs(myRankPos - oppRank);
                      const distToFinish = finishIdx - oppRank;
                      const inFinishSafeZone = isSwap && distToFinish <= SWAP_FINISH_SAFE_ZONE;
                      const outOfRange = isSwap && dist > SWAP_SCROLL_MAX_DISTANCE;
                      const swapDisabled = inFinishSafeZone || outOfRange;
                      return (
                        <button
                          key={opp.id}
                          type="button"
                          disabled={swapDisabled}
                          onClick={() => {
                            onAction({
                              type: 'USE_ITEM',
                              instanceId: pendingActiveItem.instanceId,
                              targetPlayerId: opp.id,
                            });
                            setPendingActiveItem(null);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold transition ${
                            swapDisabled
                              ? 'cursor-not-allowed border-stone-200 bg-stone-100/80 text-stone-400 opacity-70'
                              : isAlly
                              ? 'cursor-pointer border-indigo-300 bg-indigo-50/70 hover:bg-indigo-100'
                              : 'cursor-pointer border-stone-200 bg-stone-50 hover:border-rose-400 hover:bg-rose-50'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white"
                              style={{ backgroundColor: opp.color }}
                            >
                              {opp.avatar}
                            </span>
                            <span className="truncate">{opp.name}</span>
                            {isAlly && (
                              <span className="shrink-0 rounded bg-indigo-200 px-1.5 py-0.2 text-[10px] font-extrabold text-indigo-900">
                                🤝 队友战术换位
                              </span>
                            )}
                            {inFinishSafeZone && (
                              <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.2 text-[10px] font-extrabold text-amber-800">
                                🛡️ 终点{SWAP_FINISH_SAFE_ZONE}格保护
                              </span>
                            )}
                            {!inFinishSafeZone && outOfRange && (
                              <span className="shrink-0 rounded bg-stone-200 px-1.5 py-0.2 text-[10px] font-extrabold text-stone-600">
                                📏 超出{SWAP_SCROLL_MAX_DISTANCE}格射程(距{dist}格)
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 whitespace-nowrap text-stone-500">
                            {isSwap ? `距 ${dist} 格 · ` : ''}进度 {oppRank} · 装{' '}
                            {opp.inventory.length}+{opp.tacticCards?.length ?? 0}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              );
            })()}

            <button
              type="button"
              onClick={() => setPendingActiveItem(null)}
              className="mt-4 w-full cursor-pointer rounded-xl bg-stone-100 py-2 text-xs font-bold text-stone-600 hover:bg-stone-200"
            >
              取消使用
            </button>
          </div>
        </div>
      )}

      {/* 商店弹窗 */}
      {shopActive && !shopMinimized && me && (
        <ShopModal
          game={game}
          me={me}
          reasonText={shopReason}
          onBuy={(itemId, offerId) => {
            sound.playBuy();
            onAction({ type: 'SHOP_BUY', itemId, offerId });
          }}
          onSell={(instanceId) => {
            sound.playBuy();
            onAction({ type: 'SHOP_SELL', instanceId });
          }}
          onRefresh={() => {
            sound.playBuy();
            onAction({ type: 'SHOP_REFRESH' });
          }}
          onSelectBlessing={(blessingId) => {
            sound.playSuccess();
            onAction({ type: 'SELECT_BLESSING', blessingId });
          }}
          onTeamTransferCash={() => {
            sound.playBuy();
            onAction({ type: 'TEAM_TRANSFER_CASH' });
          }}
          onMinimize={() => setShopMinimized(true)}
          onDone={() => {
            setShopMinimized(false);
            onAction({ type: 'SHOP_DONE' });
          }}
        />
      )}

      {/* 双人合体技 3 选 1 面板 */}
      {showUltimateModal && canCastUltimate && myTeamMeta && (
        <div
          onClick={() => setShowUltimateModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-2xl border-2 border-amber-400 bg-[#FFFDF8] shadow-2xl"
          >
            <div className="bg-gradient-to-r from-violet-700 via-indigo-700 to-amber-600 px-5 py-4 text-white">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
                <Sparkles className="h-4 w-4" />
                {myTeamMeta.emoji} {myTeamMeta.name} · 羁绊已满 100
              </div>
              <h3 className="mt-1 text-lg font-black">发动双人合体技（3 选 1）</h3>
              <p className="text-xs text-indigo-100">
                释放后消耗 100 点羁绊能量，且不占用本回合掷骰行动！
              </p>
            </div>

            <div className="space-y-2.5 p-4 sm:p-5">
              <button
                type="button"
                onClick={() => {
                  sound.playSuccess();
                  onAction({ type: 'TEAM_ULTIMATE', kind: 'team_shield' });
                  setShowUltimateModal(false);
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border-2 border-emerald-400 bg-emerald-50 p-3 text-left transition hover:bg-emerald-100"
              >
                <div>
                  <div className="text-sm font-black text-emerald-950">🛡️ 秘境双人结界</div>
                  <div className="text-[11px] text-emerald-800">
                    全队立刻获得 2 层自动护盾，抵挡 1~2★ 危机或滑梯坠落
                  </div>
                </div>
                <span className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white">
                  激活
                </span>
              </button>

              <button
                type="button"
                disabled={!canWindPull}
                onClick={() => {
                  sound.playSuccess();
                  onAction({ type: 'TEAM_ULTIMATE', kind: 'wind_pull' });
                  setShowUltimateModal(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border-2 p-3 text-left transition ${
                  canWindPull
                    ? 'cursor-pointer border-sky-400 bg-sky-50 hover:bg-sky-100'
                    : 'cursor-not-allowed border-stone-200 bg-stone-50 opacity-55'
                }`}
              >
                <div>
                  <div className="text-sm font-black text-sky-950">🚀 疾风牵引</div>
                  <div className="text-[11px] text-sky-800">
                    {canWindPull
                      ? `将落后队友飞拉至领先者身后 ${TEAM_ULTIMATE_PULL_BEHIND_STEPS} 格（当前距 ${windPullDiff} 格）`
                      : `需要双方未登顶且进度差 > ${TEAM_ULTIMATE_PULL_BEHIND_STEPS} 格才可发动`}
                  </div>
                </div>
                <span className="shrink-0 rounded-lg bg-sky-600 px-2.5 py-1 text-xs font-bold text-white">
                  牵引
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  sound.playSuccess();
                  onAction({ type: 'TEAM_ULTIMATE', kind: 'supply_drop' });
                  setShowUltimateModal(false);
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-left transition hover:bg-amber-100"
              >
                <div>
                  <div className="text-sm font-black text-amber-950">💰 公会补给空投</div>
                  <div className="text-[11px] text-amber-800">
                    全队每人立刻 +{TEAM_ULTIMATE_SUPPLY_CASH} 金币，并各随机获得 1 张战术秘卡
                  </div>
                </div>
                <span className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-bold text-white">
                  空投
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowUltimateModal(false)}
                className="w-full cursor-pointer rounded-xl bg-stone-100 py-2 text-xs font-bold text-stone-600 hover:bg-stone-200"
              >
                暂不释放
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 危机、岔路、同格碰撞、同格集结、先驱守望、贪心连掷、滑梯钩爪全交互决策中心 */}
      {me && !modalBlocked && (
        <HazardModal
          game={game}
          me={me}
          onResolveHazard={(payload) =>
            onAction({
              type: 'RESOLVE_HAZARD',
              useInstanceId: payload.useInstanceId,
              mode: payload.mode,
            })
          }
          onResolveSlide={(useHookInstanceId) =>
            onAction({ type: 'RESOLVE_SLIDE', useHookInstanceId })
          }
          onResolveBranch={(takeRiskBranch) =>
            onAction({ type: 'RESOLVE_BRANCH', takeRiskBranch })
          }
          onResolveCollision={(choice) =>
            onAction({ type: 'RESOLVE_COLLISION', choice })
          }
          onResolvePushLuck={(push) =>
            onAction({ type: 'RESOLVE_PUSH_LUCK', push })
          }
          onResolveAllyMeet={(payload) =>
            onAction({
              type: 'RESOLVE_ALLY_MEET',
              choice: payload.choice,
              instanceId: payload.instanceId,
            })
          }
          onResolvePioneerAssist={(payload) =>
            onAction({
              type: 'RESOLVE_PIONEER_ASSIST',
              choice: payload.choice,
              instanceId: payload.instanceId,
            })
          }
          onResolveItemReplace={(discardInstanceId) =>
            onAction({ type: 'RESOLVE_ITEM_REPLACE', discardInstanceId })
          }
        />
      )}

      {/* 居中 3D 翻滚骰子舞台 */}
      <DiceOverlay anim={diceAnim} />

      {/* 全事件 3D 立体结果卡片舞台 */}
      <EventCardOverlay
        card={activeEventCard}
        hasPendingFlight={waitingFlights.length > 0}
        onDismiss={() => dismissEventCard()}
      />

      {/* 全员可见的星象奇遇 6 大类抽奖转盘（待开转 + 旋转揭晓） */}
      <FateWheelModal
        pendingPlayer={pendingFatePlayer}
        pendingNodeIndex={pendingFateAction?.nodeIndex ?? null}
        isMyFateTurn={Boolean(me && pendingFateAction && pendingFateAction.playerId === me.id)}
        activeSpin={activeFateSpin}
        speed={game.config.aiSpeed || 1}
        hasPendingFlight={waitingFlights.length > 0}
        onSpin={() => onAction({ type: 'SPIN_FATE' })}
        onComplete={(seq) => dismissFateSpin(seq)}
      />

      <BroadcastOverlay broadcast={activeBroadcast} />

      {showCodex && <CodexModal onClose={() => setShowCodex(false)} />}
      {showGuide && (
        <GameGuideModal
          config={game.config}
          initialTab="all"
          onClose={() => setShowGuide(false)}
        />
      )}

      {!modalBlocked && (
        <VictoryModal game={game} isHost={isHost} onRestart={onRestart} onLeave={onLeave} />
      )}
    </div>
  );
}
