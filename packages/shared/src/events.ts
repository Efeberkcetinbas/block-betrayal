/**
 * Network event contract shared by server, online client and offline practice transport.
 * Client -> server events always carry an ack callback returning AckResult.
 */
import type { AckResult, JoinResult, PrivateState, PublicRoomState, RoomSummary } from './types';
import type { PlanPayload, SettingsPatch } from './schemas';

export const C2S = {
  createRoom: 'room:create',
  joinRoom: 'room:join',
  quickPlay: 'room:quickPlay',
  listRooms: 'room:list',
  leaveRoom: 'room:leave',
  resume: 'session:resume',
  setReady: 'lobby:ready',
  updateSettings: 'lobby:settings',
  addBot: 'lobby:addBot',
  removeBot: 'lobby:removeBot',
  startMatch: 'match:start',
  setPlan: 'plan:set',
  lockPlan: 'plan:lock',
  playAgain: 'match:playAgain',
  toLobby: 'match:toLobby',
  ping: 'time:ping',
} as const;

export const S2C = {
  roomState: 'room:state',
  privateState: 'player:private',
  kicked: 'room:kicked',
} as const;

type Ack<T = null> = (res: AckResult<T>) => void;

export interface ClientToServerEvents {
  [C2S.createRoom]: (p: { name: string; settings?: SettingsPatch }, ack: Ack<JoinResult>) => void;
  [C2S.joinRoom]: (p: { code: string; name: string }, ack: Ack<JoinResult>) => void;
  [C2S.quickPlay]: (p: { name: string }, ack: Ack<JoinResult>) => void;
  [C2S.listRooms]: (p: Record<string, never> | undefined, ack: Ack<RoomSummary[]>) => void;
  [C2S.leaveRoom]: (p: Record<string, never> | undefined, ack: Ack) => void;
  [C2S.resume]: (p: { token: string }, ack: Ack<JoinResult>) => void;
  [C2S.setReady]: (p: { ready: boolean }, ack: Ack) => void;
  [C2S.updateSettings]: (p: { settings: SettingsPatch }, ack: Ack) => void;
  [C2S.addBot]: (p: Record<string, never> | undefined, ack: Ack) => void;
  [C2S.removeBot]: (p: { playerId: string }, ack: Ack) => void;
  [C2S.startMatch]: (p: Record<string, never> | undefined, ack: Ack) => void;
  [C2S.setPlan]: (p: PlanPayload, ack: Ack) => void;
  [C2S.lockPlan]: (p: PlanPayload, ack: Ack) => void;
  [C2S.playAgain]: (p: Record<string, never> | undefined, ack: Ack) => void;
  [C2S.toLobby]: (p: Record<string, never> | undefined, ack: Ack) => void;
  [C2S.ping]: (p: Record<string, never> | undefined, ack: Ack<{ serverNow: number }>) => void;
}

export interface ServerToClientEvents {
  [S2C.roomState]: (s: PublicRoomState) => void;
  [S2C.privateState]: (s: PrivateState) => void;
  [S2C.kicked]: (p: { reason: string }) => void;
}
