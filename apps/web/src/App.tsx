import { useEffect, useState } from 'react';
import type { GameActionPayload, GameConfig, RoomState, TeamId } from '@risk-chess/shared';
import { getSocket, loadRoomSession, saveRoomSession } from './services/socket';
import { LobbyView } from './components/LobbyView';
import { GameView } from './components/GameView';

interface AckResp {
  ok: boolean;
  error?: string;
  room?: RoomState;
  slotId?: string;
  token?: string;
}

export default function App() {
  const [connected, setConnected] = useState(false);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [mySlotId, setMySlotId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const socket = getSocket();

    const handleConnect = () => {
      setConnected(true);
      const saved = loadRoomSession();
      if (saved) {
        socket.emit(
          'room:join',
          {
            roomId: saved.roomId,
            name: saved.name,
            avatar: saved.avatar,
            reconnectToken: saved.token,
          },
          (resp: AckResp) => {
            if (resp.ok && resp.room) {
              setRoom(resp.room);
              setMySlotId(resp.slotId ?? null);
            } else {
              saveRoomSession(null);
            }
          }
        );
      }
    };

    const handleDisconnect = () => setConnected(false);
    const handleState = (nextRoom: RoomState) => setRoom(nextRoom);

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('room:state', handleState);

    if (socket.connected) handleConnect();

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('room:state', handleState);
    };
  }, []);

  const showError = (msg?: string) => {
    if (!msg) return;
    setErrorMsg(msg);
    setTimeout(() => setErrorMsg((cur) => (cur === msg ? null : cur)), 3200);
  };

  const emitWithAck = (event: string, payload?: unknown, onSuccess?: (res: AckResp) => void) => {
    const socket = getSocket();
    const cb = (res: AckResp) => {
      if (!res?.ok) {
        showError(res?.error ?? '操作失败');
        return;
      }
      setErrorMsg(null);
      onSuccess?.(res);
    };
    if (payload !== undefined) socket.emit(event, payload, cb);
    else socket.emit(event, cb);
  };

  const handleCreateRoom = (name: string, avatar: string, avatarImage?: string | null) => {
    emitWithAck('room:create', { name, avatar, avatarImage }, (res) => {
      if (res.room && res.slotId && res.token) {
        setRoom(res.room);
        setMySlotId(res.slotId);
        saveRoomSession({
          roomId: res.room.roomId,
          slotId: res.slotId,
          token: res.token,
          name,
          avatar,
        });
      }
    });
  };

  const handleJoinRoom = (
    roomId: string,
    name: string,
    avatar: string,
    avatarImage?: string | null
  ) => {
    emitWithAck('room:join', { roomId, name, avatar, avatarImage }, (res) => {
      if (res.room && res.slotId && res.token) {
        setRoom(res.room);
        setMySlotId(res.slotId);
        saveRoomSession({
          roomId: res.room.roomId,
          slotId: res.slotId,
          token: res.token,
          name,
          avatar,
        });
      }
    });
  };

  const handleSpectate = (roomId: string) => {
    emitWithAck('room:spectate', { roomId }, (res) => {
      if (res.room) {
        setRoom(res.room);
        setMySlotId(null);
        saveRoomSession(null);
      }
    });
  };

  const handleLeave = () => {
    emitWithAck('room:leave', undefined, () => {
      setRoom(null);
      setMySlotId(null);
      saveRoomSession(null);
    });
  };

  if (room && room.game && room.status !== 'lobby') {
    return (
      <GameView
        room={room}
        mySlotId={mySlotId}
        errorMsg={errorMsg}
        onAction={(action: GameActionPayload) => emitWithAck('game:action', action)}
        onChangeAISpeed={(aiSpeed) => emitWithAck('room:update_config', { aiSpeed })}
        onRestart={() => emitWithAck('room:restart')}
        onLeave={handleLeave}
      />
    );
  }

  return (
    <LobbyView
      connected={connected}
      room={room}
      mySlotId={mySlotId}
      errorMsg={errorMsg}
      onCreateRoom={handleCreateRoom}
      onJoinRoom={handleJoinRoom}
      onSpectateRoom={handleSpectate}
      onLeaveRoom={handleLeave}
      onAddAI={() => emitWithAck('room:add_ai')}
      onRemoveSlot={(slotId) => emitWithAck('room:remove_slot', { slotId })}
      onCycleAI={(slotId) => emitWithAck('room:cycle_ai', { slotId })}
      onUpdatePlayer={(patch) => emitWithAck('room:update_player', patch)}
      onUpdateConfig={(patch: Partial<GameConfig>) => emitWithAck('room:update_config', patch)}
      onApplyPreset={(presetId) => emitWithAck('room:apply_preset', { presetId })}
      onSetTeam={(targetSlotId: string | undefined, teamId: TeamId) =>
        emitWithAck('room:set_team', { targetSlotId, teamId })
      }
      onRandomizeTeams={() => emitWithAck('room:randomize_teams')}
      onStartGame={() => emitWithAck('room:start')}
    />
  );
}
