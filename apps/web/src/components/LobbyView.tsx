import { useEffect, useRef, useState } from 'react';
import {
  AI_PERSONALITY_META,
  FINISH_RULE_LABELS,
  GAME_CONFIG_PRESETS,
  HAZARD_VISIBILITY_LABELS,
  PENALTY_MODE_LABELS,
  PLAYER_AVATARS,
  PLAYER_COLOR_OPTIONS,
  SHOP_TIMING_LABELS,
  TEAM_META,
  TEAM_MODE_LABELS,
  TEAM_WIN_RULE_LABELS,
  getActiveTeamIds,
  validateTeam2v2Roster,
  type GameConfig,
  type PlayerProfileInfo,
  type PublicRoomSummary,
  type RoomState,
  type TeamId,
} from '@risk-chess/shared';
import {
  BookOpen,
  Bot,
  Camera,
  Compass,
  Copy,
  Crown,
  Eye,
  HelpCircle,
  Play,
  Plus,
  RefreshCw,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  Trophy,
  Users,
  Wifi,
  LogOut,
  X,
} from 'lucide-react';
import { PlayerAvatar } from './PlayerAvatar';
import { LeaderboardModal } from './LeaderboardModal';
import { GameGuideModal, type GameGuideTab } from './GameGuideModal';
import { CustomSelect, type CustomSelectOption } from './CustomSelect';
import { compressStaticAvatarFile } from '../utils/avatarImage';

const STARTING_CASH_OPTIONS: Array<CustomSelectOption<number>> = [
  { value: 600, label: '600 金币', description: '紧张起步，每一枚金币都要精打细算' },
  { value: 700, label: '700 金币', description: '地狱标准预算，考验抉择与 gamble' },
  { value: 800, label: '800 金币', badge: '默认', description: '标准探险预算，攻防与战术均衡取舍' },
  { value: 1000, label: '1000 金币', description: '宽裕补给，可同时备齐多系防护与战术卡' },
  { value: 1600, label: '1600 金币', description: '富豪狂飙开局，高阶神器轻松入手' },
  { value: 2000, label: '2000 金币', description: '豪华武装模式，黑市稀有直接扫货' },
  { value: 3000, label: '3000 金币', description: '神装盛宴模式，开局即可全副武装' },
];

const RESTART_SUBSIDY_OPTIONS: Array<CustomSelectOption<number>> = [
  { value: 0, label: '无补贴（炼狱）', description: '失败回原点不发补贴金，容错率极低' },
  { value: 200, label: '+200 金币', description: '基础低保补贴，勉强添置单件应急装' },
  { value: 350, label: '+350 金币', badge: '默认', description: '标准东山再起补贴，回起点重新配装' },
  { value: 500, label: '+500 金币', description: '丰厚重整资金，逆风翻盘更轻松' },
  { value: 800, label: '+800 金币', description: '高额返航补助，失利后迅速拉满战备' },
];

const SHOP_TIMING_OPTIONS: Array<CustomSelectOption<GameConfig['shopTiming']>> = (
  Object.entries(SHOP_TIMING_LABELS) as Array<
    [GameConfig['shopTiming'], { name: string; desc: string }]
  >
).map(([k, v]) => ({
  value: k,
  label: v.name,
  badge: k === 'pass_or_land' ? '默认' : undefined,
  description: v.desc,
}));

const PENALTY_MODE_OPTIONS: Array<CustomSelectOption<GameConfig['penaltyMode']>> = (
  Object.entries(PENALTY_MODE_LABELS) as Array<
    [GameConfig['penaltyMode'], { name: string; desc: string }]
  >
).map(([k, v]) => ({
  value: k,
  label: v.name,
  badge: k === 'return_start' ? '默认' : undefined,
  description: v.desc,
}));

const HAZARD_VISIBILITY_OPTIONS: Array<CustomSelectOption<GameConfig['hazardVisibility']>> = (
  Object.entries(HAZARD_VISIBILITY_LABELS) as Array<
    [GameConfig['hazardVisibility'], { name: string; desc: string }]
  >
).map(([k, v]) => ({
  value: k,
  label: v.name,
  badge: k === 'open' ? '默认' : undefined,
  description: v.desc,
}));

const FINISH_RULE_OPTIONS: Array<CustomSelectOption<GameConfig['finishRule']>> = (
  Object.entries(FINISH_RULE_LABELS) as Array<
    [GameConfig['finishRule'], { name: string; desc: string }]
  >
).map(([k, v]) => ({
  value: k,
  label: v.name,
  badge: k === 'overshoot_win' ? '默认' : undefined,
  description: v.desc,
}));

const BOARD_LENGTH_OPTIONS: Array<CustomSelectOption<40 | 60 | 80>> = [
  { value: 40, label: '40 格（快局）', description: '短途冲刺，约 5~8 分钟快速分胜负' },
  { value: 60, label: '60 格（标准）', badge: '默认', description: '完整五大地貌体验，节奏张弛有度' },
  { value: 80, label: '80 格（马拉松）', description: '超长秘境远征，多次逛店博弈拉锯' },
];

const INVENTORY_LIMIT_OPTIONS: Array<CustomSelectOption<number>> = [
  { value: 3, label: '背包 3 格', description: '极简携带，至多 3 件专项防具，需频繁取舍淘汰' },
  { value: 4, label: '背包 4 格', badge: '默认', description: '经典容量，至多 3 件专项防具 + 剩余格配保命神器' },
  { value: 5, label: '背包 5 格', description: '扩展行囊，至多 3 件专项防具，余位多备保命神器' },
  { value: 6, label: '背包 6 格', description: '重装探险，至多 3 件专项防具 + 多件保命神器兜底' },
  { value: 8, label: '背包 8 格', description: '豪华行囊，至多 3 件专项防具 + 各类保命神器随心囤' },
];

const SLIDE_DENSITY_OPTIONS: Array<CustomSelectOption<GameConfig['slideDensity']>> = [
  { value: 'low', label: '滑梯：少', description: '少量坠落滑梯，路线推进更加稳健' },
  { value: 'medium', label: '滑梯：中', badge: '默认', description: '适中飞线分布，风险与钩爪收益均衡' },
  { value: 'high', label: '滑梯：多', description: '高密滑梯陷阱，飞岩钩爪含金量飙升' },
];

const AI_SPEED_OPTIONS: Array<CustomSelectOption<1 | 1.5 | 2 | 3>> = [
  { value: 1, label: 'AI 1x 速', badge: '默认', description: '正常演出速度，完整欣赏骰子与跳步动画' },
  { value: 1.5, label: 'AI 1.5x 速', description: '略微加快 AI 决策节奏，紧凑流畅' },
  { value: 2, label: 'AI 2x 速', description: '快速推进 AI 回合，适合快节奏多人混战' },
  { value: 3, label: 'AI 3x 速', description: '极速略过 AI 思考等待，瞬间轮到自己' },
];

const TEAM_WIN_RULE_OPTIONS: Array<CustomSelectOption<GameConfig['teamWinRule']>> = (
  Object.entries(TEAM_WIN_RULE_LABELS) as Array<
    [GameConfig['teamWinRule'], { name: string; desc: string }]
  >
).map(([k, v]) => ({
  value: k,
  label: v.name,
  badge: k === 'both_finish' ? '推荐' : undefined,
  description: v.desc,
}));

const LOCAL_PROFILE_KEY = 'risk_chess_profile_v1';

interface LocalProfileCache {
  name: string;
  avatar: string;
  avatarImage: string | null;
}

function loadLocalProfile(): LocalProfileCache | null {
  try {
    const raw = localStorage.getItem(LOCAL_PROFILE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as LocalProfileCache;
  } catch {
    return null;
  }
}

function saveLocalProfile(cache: LocalProfileCache) {
  try {
    localStorage.setItem(LOCAL_PROFILE_KEY, JSON.stringify(cache));
  } catch {
    // 忽略本地存储限制
  }
}

interface LobbyViewProps {
  connected: boolean;
  room: RoomState | null;
  mySlotId: string | null;
  errorMsg: string | null;
  onCreateRoom: (name: string, avatar: string, avatarImage?: string | null) => void;
  onJoinRoom: (roomId: string, name: string, avatar: string, avatarImage?: string | null) => void;
  onSpectateRoom: (roomId: string) => void;
  onLeaveRoom: () => void;
  onAddAI: () => void;
  onRemoveSlot: (slotId: string) => void;
  onCycleAI: (slotId: string) => void;
  onUpdatePlayer: (patch: {
    targetSlotId?: string;
    color?: string;
    avatar?: string;
    avatarImage?: string | null;
    name?: string;
  }) => void;
  onUpdateConfig: (patch: Partial<GameConfig>) => void;
  onApplyPreset: (presetId: string) => void;
  onSetTeam?: (targetSlotId: string | undefined, teamId: TeamId) => void;
  onRandomizeTeams?: () => void;
  onStartGame: () => void;
}

export function LobbyView({
  connected,
  room,
  mySlotId,
  errorMsg,
  onCreateRoom,
  onJoinRoom,
  onSpectateRoom,
  onLeaveRoom,
  onAddAI,
  onRemoveSlot,
  onCycleAI,
  onUpdatePlayer,
  onUpdateConfig,
  onApplyPreset,
  onSetTeam,
  onRandomizeTeams,
  onStartGame,
}: LobbyViewProps) {
  const cached = loadLocalProfile();
  const [playerName, setPlayerName] = useState(cached?.name || '寻宝旅人');
  const [playerAvatar, setPlayerAvatar] = useState(cached?.avatar || PLAYER_AVATARS[0]);
  const [playerAvatarImage, setPlayerAvatarImage] = useState<string | null>(
    cached?.avatarImage ?? null
  );
  const [profileInfo, setProfileInfo] = useState<PlayerProfileInfo | null>(null);
  const [avatarUploadError, setAvatarUploadError] = useState<string | null>(null);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideTab, setGuideTab] = useState<GameGuideTab>('all');
  const [joinCode, setJoinCode] = useState('');

  const openGuide = (tab: GameGuideTab = 'all') => {
    setGuideTab(tab);
    setGuideOpen(true);
  };
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const roomFileInputRef = useRef<HTMLInputElement | null>(null);

  const syncProfile = async (next: {
    name: string;
    avatar: string;
    avatarImage: string | null;
  }) => {
    saveLocalProfile(next);
    try {
      const res = await fetch('/api/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nickname: next.name,
          avatarEmoji: next.avatar,
          avatarImage: next.avatarImage,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as PlayerProfileInfo;
        setProfileInfo(data);
      }
    } catch {
      // 忽略离线保存失败
    }
  };

  // 初次进入或从对局返回大厅时拉取记住的 IP 档案与最新积分
  useEffect(() => {
    if (room) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/profile');
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as PlayerProfileInfo;
        setProfileInfo(data);
        const local = loadLocalProfile();
        // 仅当本地尚未自定义过或服务端已有记录时回填
        if (!local && data.nickname) setPlayerName(data.nickname);
        if (!local && data.avatarEmoji) setPlayerAvatar(data.avatarEmoji);
        if (!local && data.avatarImage) setPlayerAvatarImage(data.avatarImage);
      } catch {
        // 忽略网络错误
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [room]);

  const handleAvatarFileSelected = async (
    file: File | undefined,
    inRoomMode: boolean
  ) => {
    if (!file) return;
    setAvatarUploadError(null);
    try {
      const dataUrl = await compressStaticAvatarFile(file);
      setPlayerAvatarImage(dataUrl);
      void syncProfile({ name: playerName, avatar: playerAvatar, avatarImage: dataUrl });
      if (inRoomMode && mySlotId) {
        onUpdatePlayer({ targetSlotId: mySlotId, avatarImage: dataUrl });
      }
    } catch (err) {
      setAvatarUploadError(err instanceof Error ? err.message : '头像处理失败');
    }
  };

  const fetchRooms = async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch('/api/rooms');
      if (res.ok) {
        const data = (await res.json()) as { rooms: PublicRoomSummary[] };
        setPublicRooms(data.rooms ?? []);
      }
    } catch {
      // 忽略网络瞬断
    } finally {
      setLoadingRooms(false);
    }
  };

  useEffect(() => {
    if (!room) {
      void fetchRooms();
      const timer = setInterval(() => void fetchRooms(), 5000);
      return () => clearInterval(timer);
    }
  }, [room]);

  const mySlot = room?.slots.find((s) => s.slotId === mySlotId);
  const isHost = mySlot?.isHost ?? false;

  const copyRoomCode = () => {
    if (!room) return;
    void navigator.clipboard?.writeText(room.roomId);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      {/* 顶栏 */}
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-900/20 bg-white/85 px-5 py-4 shadow-sm backdrop-blur">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 text-2xl text-white shadow-md">
            <Compass className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight text-stone-900">
              秘境危途 · RiskChess
            </h1>
            <p className="text-xs text-stone-500">
              资金配装 · 明牌避险 · 飞线滑梯 · 全图竞速冲刺
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <button
            type="button"
            onClick={() => openGuide('all')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-amber-200 bg-white px-3 py-1.5 font-extrabold text-stone-700 shadow-2xs transition hover:border-amber-400 hover:bg-amber-50 hover:text-amber-900"
          >
            <BookOpen className="h-3.5 w-3.5 text-amber-600" />
            玩法介绍
          </button>
          <button
            type="button"
            onClick={() => setShowLeaderboard(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 font-extrabold text-amber-900 shadow-2xs transition hover:bg-amber-100"
          >
            <Trophy className="h-3.5 w-3.5 text-amber-600" />
            积分排行榜
          </button>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${
              connected ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
            }`}
          >
            <Wifi className="h-3.5 w-3.5" />
            {connected ? '联机已就绪' : '正在连接服务器…'}
          </span>
        </div>
      </header>

      {errorMsg && (
        <div className="mb-4 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-800">
          ⚠️ {errorMsg}
        </div>
      )}

      {/* 未进房：个人档案 + 建房/加房 + 公开大厅 */}
      {!room ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-5">
            <div className="rounded-2xl border border-amber-900/15 bg-white/90 p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-stone-900">探险家档案</h2>
                {profileInfo?.history && (
                  <button
                    type="button"
                    onClick={() => setShowLeaderboard(true)}
                    className="cursor-pointer rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold text-amber-900 hover:bg-amber-200"
                  >
                    🏆 {profileInfo.history.totalScore}分 · {profileInfo.history.firstCount}冠/
                    {profileInfo.history.gamesPlayed}场
                  </button>
                )}
              </div>

              <div className="flex items-center gap-3">
                <PlayerAvatar
                  avatarEmoji={playerAvatar}
                  avatarImage={playerAvatarImage}
                  alt={playerName}
                  className="h-14 w-14 border-2 border-amber-400 bg-amber-50 shadow-sm"
                  emojiClassName="text-2xl"
                />
                <div className="min-w-0 flex-1">
                  <label className="block text-xs font-semibold text-stone-600">
                    探险昵称（自动记住）
                  </label>
                  <input
                    type="text"
                    maxLength={16}
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    onBlur={() =>
                      void syncProfile({
                        name: playerName,
                        avatar: playerAvatar,
                        avatarImage: playerAvatarImage,
                      })
                    }
                    placeholder="输入你的探险家称号"
                    className="mt-1 w-full rounded-xl border border-stone-300 bg-amber-50/40 px-3 py-2 text-sm font-medium outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-stone-600">
                  选择图标或上传照片头像
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      void handleAvatarFileSelected(f, false);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-200"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    上传照片
                  </button>
                  {playerAvatarImage && (
                    <button
                      type="button"
                      onClick={() => {
                        setPlayerAvatarImage(null);
                        void syncProfile({
                          name: playerName,
                          avatar: playerAvatar,
                          avatarImage: null,
                        });
                      }}
                      className="inline-flex cursor-pointer items-center gap-0.5 rounded-lg bg-stone-100 px-2 py-1 text-[11px] font-semibold text-stone-600 hover:bg-stone-200"
                    >
                      <X className="h-3 w-3" />
                      清除
                    </button>
                  )}
                </div>
              </div>

              {avatarUploadError && (
                <div className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700">
                  {avatarUploadError}
                </div>
              )}

              <div className="mt-2 flex flex-wrap gap-2">
                {PLAYER_AVATARS.map((av) => (
                  <button
                    key={av}
                    type="button"
                    onClick={() => {
                      setPlayerAvatar(av);
                      setPlayerAvatarImage(null);
                      void syncProfile({ name: playerName, avatar: av, avatarImage: null });
                    }}
                    className={`flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border text-xl transition ${
                      !playerAvatarImage && playerAvatar === av
                        ? 'scale-105 border-amber-500 bg-amber-100 ring-2 ring-amber-400'
                        : 'border-stone-200 bg-white hover:bg-stone-100'
                    }`}
                  >
                    {av}
                  </button>
                ))}
              </div>

              <div className="mt-5 grid grid-cols-1 gap-2.5">
                <button
                  type="button"
                  disabled={!connected}
                  onClick={() => {
                    void syncProfile({
                      name: playerName,
                      avatar: playerAvatar,
                      avatarImage: playerAvatarImage,
                    });
                    onCreateRoom(playerName, playerAvatar, playerAvatarImage);
                  }}
                  className="flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 py-3 text-sm font-extrabold text-white shadow-md transition hover:brightness-105 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  开设新的探险房间
                </button>

                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="输入 6 位房间号"
                    className="flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm font-bold uppercase tracking-wider outline-none focus:border-amber-500"
                  />
                  <button
                    type="button"
                    disabled={!connected || !joinCode.trim()}
                    onClick={() => {
                      void syncProfile({
                        name: playerName,
                        avatar: playerAvatar,
                        avatarImage: playerAvatarImage,
                      });
                      onJoinRoom(joinCode, playerName, playerAvatar, playerAvatarImage);
                    }}
                    className="cursor-pointer rounded-xl bg-stone-900 px-4 py-2 text-sm font-bold text-white hover:bg-stone-700 disabled:opacity-40"
                  >
                    加入
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 右侧公开房间列表 */}
          <div className="rounded-2xl border border-amber-900/15 bg-white/90 p-5 shadow-sm lg:col-span-7">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
                <Users className="h-5 w-5 text-amber-600" />
                冒险公会大厅（公开房间）
              </h2>
              <button
                type="button"
                onClick={() => void fetchRooms()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-200"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                刷新
              </button>
            </div>

            {publicRooms.length === 0 ? (
              <div className="flex h-56 flex-col items-center justify-center rounded-xl border border-dashed border-stone-300 text-center text-sm text-stone-500">
                <p>当前暂无公开房间</p>
                <p className="mt-1 text-xs text-stone-400">
                  点击左侧「开设新的探险房间」，可添加 AI 秒开一局！
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {publicRooms.map((r) => (
                  <div
                    key={r.roomId}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-amber-50/35 p-3.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-stone-900 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
                          {r.roomId}
                        </span>
                        <span className="text-sm font-bold text-stone-900">
                          {r.hostName} 的探险队
                        </span>
                        {r.teamMode === 'team_2v2' && (
                          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-extrabold text-indigo-800">
                            🤝 2v2组队
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            r.status === 'lobby'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-orange-100 text-orange-800'
                          }`}
                        >
                          {r.status === 'lobby' ? '筹备中' : r.status === 'playing' ? '探险中' : '已结算'}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-stone-500">
                        人数 {r.playerCount}/8 · {r.boardLength} 格地图 ·{' '}
                        {PENALTY_MODE_LABELS[r.penaltyMode].name}
                      </div>
                    </div>

                    <div className="flex gap-2">
                      {r.status === 'lobby' ? (
                        <button
                          type="button"
                          onClick={() =>
                            onJoinRoom(r.roomId, playerName, playerAvatar, playerAvatarImage)
                          }
                          className="cursor-pointer rounded-xl bg-amber-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-amber-500"
                        >
                          加入房间
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSpectateRoom(r.roomId)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-stone-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-stone-700"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          观战
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* 已进房：左侧玩家席位 + 右侧自定义规则台 */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* 房间槽位与外观面板 */}
          <div className="space-y-4 rounded-2xl border border-amber-900/15 bg-white/95 p-5 shadow-sm lg:col-span-5">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-stone-900 px-2.5 py-1 font-mono text-sm font-black text-amber-300">
                  {room.roomId}
                </span>
                <button
                  type="button"
                  onClick={copyRoomCode}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-stone-100 px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-200"
                >
                  <Copy className="h-3 w-3" />
                  {copied ? '已复制' : '复制房号'}
                </button>
              </div>
              <button
                type="button"
                onClick={onLeaveRoom}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100"
              >
                <LogOut className="h-3.5 w-3.5" />
                离开
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-stone-800">
                探险小队席位（{room.slots.length}/8）
              </h2>
              <div className="flex flex-wrap items-center gap-1.5">
                {isHost && room.config.teamMode === 'team_2v2' && onRandomizeTeams && (
                  <button
                    type="button"
                    onClick={onRandomizeTeams}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    随机分队
                  </button>
                )}
                {isHost && room.slots.length < 8 && (
                  <button
                    type="button"
                    onClick={onAddAI}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-500"
                  >
                    <Bot className="h-3.5 w-3.5" />+ 添加 AI
                  </button>
                )}
              </div>
            </div>

            {(() => {
              const isTeamMode = room.config.teamMode === 'team_2v2';
              const activeTeams = isTeamMode ? getActiveTeamIds(Math.max(4, room.slots.length)) : [];
              const rosterCheck = isTeamMode ? validateTeam2v2Roster(room.slots) : { ok: true as const, teamCount: 0 };

              return (
                <>
                  {isTeamMode && (
                    <div
                      className={`rounded-xl border px-3 py-2 text-[11px] font-semibold ${
                        rosterCheck.ok
                          ? 'border-indigo-200 bg-indigo-50/75 text-indigo-800'
                          : 'border-amber-300 bg-amber-50 text-amber-900'
                      }`}
                    >
                      {rosterCheck.ok
                        ? `🤝 双人组队已就绪：共 ${rosterCheck.teamCount} 支队伍，每队 2 人！`
                        : `⚠️ ${rosterCheck.reason}`}
                    </div>
                  )}

                  <div className="space-y-2.5">
                    {room.slots.map((slot) => {
                      const isMe = slot.slotId === mySlotId;
                      const canEdit = isMe || isHost;
                      const usedColors = new Set(
                        room.slots.filter((s) => s.slotId !== slot.slotId).map((s) => s.color)
                      );
                      const slotTeamMeta = slot.teamId ? TEAM_META[slot.teamId] : null;
                      return (
                        <div
                          key={slot.slotId}
                          className={`rounded-xl border p-3 ${
                            isMe ? 'border-amber-400 bg-amber-50/55' : 'border-stone-200 bg-stone-50/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <span
                                className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-white p-0.5 shadow"
                                style={{ backgroundColor: slot.color }}
                              >
                                <PlayerAvatar
                                  avatarEmoji={slot.avatar}
                                  avatarImage={slot.avatarImage}
                                  alt={slot.name}
                                  className="h-full w-full"
                                  emojiClassName="text-lg"
                                />
                              </span>
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-stone-900">
                                  <span>{slot.name}</span>
                                  {slot.isHost && <Crown className="h-3.5 w-3.5 text-amber-500" />}
                                  {isMe && (
                                    <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] text-amber-900">
                                      我
                                    </span>
                                  )}
                                  {isTeamMode && slotTeamMeta && (
                                    <span
                                      className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${slotTeamMeta.badgeClass}`}
                                    >
                                      {slotTeamMeta.emoji} {slotTeamMeta.shortName}
                                    </span>
                                  )}
                                </div>
                                {slot.isAI ? (
                                  <button
                                    type="button"
                                    disabled={!isHost}
                                    onClick={() => onCycleAI(slot.slotId)}
                                    title={isHost ? '点击切换 AI 性格' : undefined}
                                    className={`mt-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                      AI_PERSONALITY_META[slot.aiPersonality].badgeClass
                                    } ${isHost ? 'cursor-pointer hover:opacity-80' : ''}`}
                                  >
                                    {AI_PERSONALITY_META[slot.aiPersonality].emoji}{' '}
                                    {AI_PERSONALITY_META[slot.aiPersonality].label}
                                    {isHost ? ' (点击切换)' : ''}
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-stone-500">
                                    {slot.connected ? '在线探险家' : '离线重连中'}
                                  </span>
                                )}
                              </div>
                            </div>

                            {isHost && !slot.isHost && (
                              <button
                                type="button"
                                onClick={() => onRemoveSlot(slot.slotId)}
                                className="cursor-pointer rounded-lg p-1.5 text-stone-400 hover:bg-rose-100 hover:text-rose-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>

                          {/* 组队切换队伍徽章 */}
                          {isTeamMode && canEdit && onSetTeam && (
                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                              <span className="mr-0.5 text-[10px] font-semibold text-stone-500">
                                队伍:
                              </span>
                              {activeTeams.map((tid) => {
                                const meta = TEAM_META[tid];
                                const active = slot.teamId === tid;
                                return (
                                  <button
                                    key={tid}
                                    type="button"
                                    onClick={() => onSetTeam(isHost ? slot.slotId : undefined, tid)}
                                    className={`cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-bold transition ${
                                      active
                                        ? `${meta.badgeClass} ring-2 ring-amber-400/70`
                                        : 'border-stone-200 bg-white text-stone-500 hover:border-stone-400'
                                    }`}
                                  >
                                    {meta.emoji} {meta.shortName}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* 棋子代表色 + 我的房间内换头像 */}
                          {canEdit && (
                            <div className="mt-2.5 space-y-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="mr-1 text-[10px] font-semibold text-stone-500">
                                  棋色:
                                </span>
                                {PLAYER_COLOR_OPTIONS.map((opt) => {
                                  const selected = slot.color === opt.color;
                                  const taken = usedColors.has(opt.color);
                                  return (
                                    <button
                                      key={opt.color}
                                      type="button"
                                      disabled={taken}
                                      title={taken ? `${opt.name}已被选用` : opt.name}
                                      onClick={() =>
                                        onUpdatePlayer({ targetSlotId: slot.slotId, color: opt.color })
                                      }
                                      className={`h-5 w-5 rounded-full border transition ${
                                        selected
                                          ? 'scale-115 border-stone-900 ring-2 ring-amber-400'
                                          : taken
                                          ? 'cursor-not-allowed border-stone-200 opacity-25'
                                          : 'cursor-pointer border-white hover:scale-110'
                                      }`}
                                      style={{ backgroundColor: opt.color }}
                                    />
                                  );
                                })}
                              </div>

                              {isMe && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[10px] font-semibold text-stone-500">
                                    换头像:
                                  </span>
                                  <input
                                    ref={roomFileInputRef}
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp"
                                    className="hidden"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      e.target.value = '';
                                      void handleAvatarFileSelected(f, true);
                                    }}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => roomFileInputRef.current?.click()}
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-200"
                                  >
                                    <Camera className="h-3 w-3" />
                                    上传照片
                                  </button>
                                  {PLAYER_AVATARS.slice(0, 6).map((av) => (
                                    <button
                                      key={av}
                                      type="button"
                                      onClick={() => {
                                        setPlayerAvatar(av);
                                        setPlayerAvatarImage(null);
                                        void syncProfile({
                                          name: playerName,
                                          avatar: av,
                                          avatarImage: null,
                                        });
                                        onUpdatePlayer({
                                          targetSlotId: slot.slotId,
                                          avatar: av,
                                          avatarImage: null,
                                        });
                                      }}
                                      className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border text-xs ${
                                        !slot.avatarImage && slot.avatar === av
                                          ? 'border-amber-500 bg-amber-100'
                                          : 'border-stone-200 bg-white hover:bg-stone-100'
                                      }`}
                                    >
                                      {av}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {isHost ? (
                    <button
                      type="button"
                      disabled={
                        isTeamMode ? !rosterCheck.ok : room.slots.length < 2
                      }
                      onClick={onStartGame}
                      className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-3.5 text-sm font-black text-white shadow-lg transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      {isTeamMode
                        ? !rosterCheck.ok
                          ? '请先凑足 4/6/8 人并每队 2 人'
                          : '立即发车！开启双人秘境协战'
                        : room.slots.length < 2
                        ? '至少需要 2 名玩家（可加 AI）'
                        : '立即发车！开启秘境冒险'}
                    </button>
                  ) : (
                    <div className="rounded-xl bg-stone-100 py-3 text-center text-xs font-semibold text-stone-600">
                      等待房主配置规则并开始游戏…
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          {/* 右侧玩法预设与全面自定义设定 */}
          <div className="space-y-5 rounded-2xl border border-amber-900/15 bg-white/95 p-5 shadow-sm lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
                  <SlidersHorizontal className="h-5 w-5 text-amber-600" />
                  探险规则自定义台 {!isHost && <span className="text-xs font-normal text-stone-400">(仅房主可调)</span>}
                </h2>
                <button
                  type="button"
                  onClick={() => openGuide('all')}
                  title="查看双人/混战玩法与全部规则选项说明"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 transition hover:border-amber-400 hover:bg-amber-100"
                >
                  <HelpCircle className="h-3.5 w-3.5 text-amber-600" />
                  <span>选项说明</span>
                </button>
              </div>
            </div>

            {/* 玩法模式选择（个人混战 / 双人组队 2v2） */}
            <div className="rounded-2xl border border-amber-900/15 bg-amber-50/55 p-3">
              <div className="mb-2 flex items-center justify-between text-xs font-bold text-stone-700">
                <span>玩法模式</span>
                <span className="text-[11px] font-medium text-stone-500">
                  {TEAM_MODE_LABELS[room.config.teamMode].desc}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['ffa', 'team_2v2'] as const).map((mode) => {
                  const active = room.config.teamMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateConfig({ teamMode: mode })}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-extrabold transition ${
                        active
                          ? mode === 'team_2v2'
                            ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs'
                            : 'border-amber-600 bg-amber-600 text-white shadow-xs'
                          : 'border-stone-200 bg-white text-stone-700 hover:border-amber-400'
                      } ${isHost ? 'cursor-pointer' : 'cursor-default opacity-80'}`}
                    >
                      <span>{mode === 'team_2v2' ? '🤝' : '⚔️'}</span>
                      <span>{TEAM_MODE_LABELS[mode].name}</span>
                    </button>
                  );
                })}
              </div>

              {room.config.teamMode === 'team_2v2' && (
                <div className="mt-2.5 text-xs">
                  <label className="mb-1 block font-bold text-indigo-900">双人胜利条件</label>
                  <CustomSelect
                    title="双人胜利条件"
                    disabled={!isHost}
                    value={room.config.teamWinRule}
                    options={TEAM_WIN_RULE_OPTIONS}
                    onChange={(v) => onUpdateConfig({ teamWinRule: v })}
                  />
                </div>
              )}
            </div>

            {/* 一键预设方案 */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {GAME_CONFIG_PRESETS.map((preset) => {
                const isActivePreset = Object.entries(preset.config).every(
                  ([key, val]) => room.config[key as keyof GameConfig] === val
                );
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onApplyPreset(preset.id)}
                    className={`rounded-xl border p-3 text-left transition ${
                      isActivePreset
                        ? 'border-amber-500 bg-amber-50/85 ring-1 ring-amber-400/60 shadow-2xs'
                        : 'border-stone-200 bg-stone-50/60'
                    } ${
                      isHost
                        ? 'cursor-pointer hover:border-amber-500 hover:bg-amber-50/50'
                        : 'opacity-80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-sm font-bold text-stone-900">
                      <span className="flex items-center gap-1.5">
                        <span>{preset.emoji}</span>
                        <span>{preset.name}</span>
                      </span>
                      {isActivePreset && (
                        <span className="shrink-0 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
                          当前
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-stone-600">{preset.tagline}</p>
                  </button>
                );
              })}
            </div>

            {/* 细分参数配置表 */}
            <div className="grid grid-cols-1 gap-3.5 text-xs sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-bold text-stone-700">初始资金（金币）</label>
                <CustomSelect
                  disabled={!isHost}
                  title="初始资金（金币）"
                  value={room.config.startingCash}
                  options={STARTING_CASH_OPTIONS}
                  onChange={(startingCash) => onUpdateConfig({ startingCash })}
                />
              </div>

              <div>
                <label className="mb-1 block font-bold text-stone-700">回原点补贴金</label>
                <CustomSelect
                  disabled={!isHost}
                  title="回原点补贴金"
                  value={room.config.restartSubsidy}
                  options={RESTART_SUBSIDY_OPTIONS}
                  onChange={(restartSubsidy) => onUpdateConfig({ restartSubsidy })}
                />
              </div>

              <div>
                <label className="mb-1 block font-bold text-stone-700">商店购物时机</label>
                <CustomSelect
                  disabled={!isHost}
                  title="商店购物时机"
                  value={room.config.shopTiming}
                  options={SHOP_TIMING_OPTIONS}
                  onChange={(shopTiming) => onUpdateConfig({ shopTiming })}
                />
              </div>

              <div>
                <label className="mb-1 block font-bold text-stone-700">应对失败惩罚</label>
                <CustomSelect
                  disabled={!isHost}
                  title="应对失败惩罚"
                  value={room.config.penaltyMode}
                  options={PENALTY_MODE_OPTIONS}
                  onChange={(penaltyMode) => onUpdateConfig({ penaltyMode })}
                />
              </div>

              <div>
                <label className="mb-1 block font-bold text-stone-700">意外格情报展示</label>
                <CustomSelect
                  disabled={!isHost}
                  title="意外格情报展示"
                  value={room.config.hazardVisibility}
                  options={HAZARD_VISIBILITY_OPTIONS}
                  onChange={(hazardVisibility) => onUpdateConfig({ hazardVisibility })}
                />
              </div>

              <div>
                <label className="mb-1 block font-bold text-stone-700">终点胜利规则</label>
                <CustomSelect
                  disabled={!isHost}
                  title="终点胜利规则"
                  value={room.config.finishRule}
                  options={FINISH_RULE_OPTIONS}
                  onChange={(finishRule) => onUpdateConfig({ finishRule })}
                />
              </div>

              <div>
                <label className="mb-1 block font-bold text-stone-700">棋盘长度 & 背包容量</label>
                <div className="grid grid-cols-2 gap-2">
                  <CustomSelect
                    disabled={!isHost}
                    title="棋盘长度"
                    value={room.config.boardLength}
                    options={BOARD_LENGTH_OPTIONS}
                    onChange={(boardLength) => onUpdateConfig({ boardLength })}
                  />
                  <CustomSelect
                    disabled={!isHost}
                    title="背包容量"
                    value={room.config.inventoryLimit}
                    options={INVENTORY_LIMIT_OPTIONS}
                    onChange={(inventoryLimit) => onUpdateConfig({ inventoryLimit })}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-bold text-stone-700">滑梯密度 & AI 倍速</label>
                <div className="grid grid-cols-2 gap-2">
                  <CustomSelect
                    disabled={!isHost}
                    title="滑梯密度"
                    value={room.config.slideDensity}
                    options={SLIDE_DENSITY_OPTIONS}
                    onChange={(slideDensity) => onUpdateConfig({ slideDensity })}
                  />
                  <CustomSelect
                    disabled={!isHost}
                    title="AI 行动倍速"
                    value={room.config.aiSpeed}
                    options={AI_SPEED_OPTIONS}
                    onChange={(aiSpeed) => onUpdateConfig({ aiSpeed })}
                  />
                </div>
              </div>
            </div>

            {/* 开关类细项 */}
            <div className="grid grid-cols-1 gap-2.5 pt-1 text-xs sm:grid-cols-3">
              {(
                [
                  ['enableRiskBranches', '🔀 秘境险道岔路'],
                  ['enablePushLuck', '🔥 贪心连掷冲刺'],
                  ['enableBlessings', '✨ 开局肉鸽祝福'],
                  ['enableComebackMechanics', '👑 悬赏连击与复仇'],
                  ['enableShortcuts', '🚀 正向风洞捷径'],
                  ['enableSabotageItems', '😈 互坑战术卡'],
                  ['chainTrigger', '🔗 飞落点连锁触发'],
                  ['dynamicMap', '🗺️ 每局随机地图'],
                  ['randomTurnOrder', '🎲 随机先手顺序'],
                ] as const
              ).map(([field, label]) => {
                const checked = Boolean(room.config[field]);
                return (
                  <label
                    key={field}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 font-semibold transition ${
                      checked
                        ? 'border-amber-400/70 bg-amber-50/75 text-stone-800'
                        : 'border-stone-200 bg-stone-50/70 text-stone-600'
                    } ${isHost ? 'cursor-pointer hover:border-amber-500/70' : 'cursor-default opacity-80'}`}
                  >
                    <span className="truncate">{label}</span>
                    <input
                      type="checkbox"
                      disabled={!isHost}
                      checked={checked}
                      onChange={(e) => onUpdateConfig({ [field]: e.target.checked })}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
                        checked ? 'bg-amber-500' : 'bg-stone-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform duration-200 ${
                          checked ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {showLeaderboard && (
        <LeaderboardModal myName={playerName} onClose={() => setShowLeaderboard(false)} />
      )}
      {guideOpen && (
        <GameGuideModal
          config={room?.config ?? null}
          initialTab={guideTab}
          onClose={() => setGuideOpen(false)}
        />
      )}
    </div>
  );
}
