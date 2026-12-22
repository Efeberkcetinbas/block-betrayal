/**
 * Network event contract shared by server, online client and offline practice transport.
 * Client -> server events always carry an ack callback returning AckResult.
 */
import type { AckResult, JoinResult, MoveSnapshot, PrivateState, PublicRoomState, RoomSummary } from './types';
import type { CosmeticPayload, MoveBatchPayload, PushPayload, SettingsPatch, TargetPayload } from './schemas';
import type { RoomPatch } from './roomPatch';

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
  moveInput: 'move:input',
  setTargets: 'target:set',
  push: 'final:push',
  setCosmetics: 'cosmetic:set',
  emote: 'player:emote',
  playAgain: 'match:playAgain',
  toLobby: 'match:toLobby',
  ping: 'time:ping',
  // P15
  setTeam: 'team:set',
  autoTeams: 'team:auto',
  usePower: 'power:use',
} as const;

export const S2C = {
  roomState: 'room:state',
  /** P15.19: changed fields of the room state during a running brawl (protocol ≥ 2, see roomPatch.ts). */
  roomPatch: 'room:patch',
  privateState: 'player:private',
  moveState: 'player:move',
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
  /** Fire-and-forget (no ack needed): fixed-tick inputs for client-side prediction. */
  [C2S.moveInput]: (p: MoveBatchPayload, ack?: Ack) => void;
  [C2S.setTargets]: (p: TargetPayload, ack: Ack) => void;
  /** Fire-and-forget: one Final Showdown press (no holding / auto-repeat on the client). */
  [C2S.push]: (p: PushPayload, ack?: Ack) => void;
  /** Equipped cosmetics (lobby / game over only). */
  [C2S.setCosmetics]: (p: CosmeticPayload, ack: Ack) => void;
  /** Play my equipped emote (lobby / game over). */
  [C2S.emote]: (p: Record<string, never> | undefined, ack: Ack) => void;
  [C2S.playAgain]: (p: Record<string, never> | undefined, ack: Ack) => void;
  [C2S.toLobby]: (p: Record<string, never> | undefined, ack: Ack) => void;
  [C2S.ping]: (p: Record<string, never> | undefined, ack: Ack<{ serverNow: number }>) => void;
  [C2S.setTeam]: (p: { team: 'red' | 'blue' }, ack: Ack) => void;
  [C2S.autoTeams]: (p: { random: boolean }, ack: Ack) => void;
  [C2S.usePower]: (p: { round: number; seq?: number; cell?: [number, number] }, ack: Ack) => void;
}

export interface ServerToClientEvents {
  [S2C.roomState]: (s: PublicRoomState) => void;
  [S2C.roomPatch]: (p: RoomPatch) => void;
  [S2C.privateState]: (s: PrivateState) => void;
  [S2C.moveState]: (s: MoveSnapshot) => void;
  [S2C.kicked]: (p: { reason: string }) => void;
}
