import { create } from 'zustand';
import { CEREMONY, type PublicRoomState } from '@bb/shared';
import { useGame } from '../store/game';

/**
 * Victory Ceremony (client presentation). The result is final when GAME_OVER arrives; this only decides
 * WHEN the results screen opens on THIS client: after the winner's ceremony (length from the server's
 * game-over data, so every client agrees) or when this client presses Skip. Nothing here is sent anywhere.
 * A draw has no ceremony. Late joiners / reconnects start at the right point (phase start is server-timed).
 */
interface CeremonyStore {
  /** matchKey of a ceremony skipped on this client. */
  skipped: string | null;
  /** Bumped when a ceremony ends (re-render trigger for the HUD). */
  tick: number;
}
export const useCeremony = create<CeremonyStore>(() => ({ skipped: null, tick: 0 }));

export interface CeremonyInfo {
  key: string;
  winnerId: string;
  victory: string;
  /** Total length (ms). */
  ms: number;
  /** ms since GAME_OVER began (local clock, server-aligned). */
  t: number;
  /** ms since the victory clip started (negative before). */
  clipT: number;
  skipped: boolean;
  /** Presentation still running on this client. */
  active: boolean;
}

export function ceremonyInfo(room: PublicRoomState | null, phaseStartLocal: number, now = Date.now()): CeremonyInfo | null {
  const go = room?.phase === 'GAME_OVER' ? room.gameOver : null;
  if (!go || !go.ceremony) return null;
  // A stage ceremony (team win, tournament podium) has a cast even when this match itself had no single winner.
  const cast = go.ceremony.cast;
  if (!cast?.length && (go.draw || !go.winnerId)) return null;
  const key = go.matchKey ?? `${room!.code}-${room!.matchId}`;
  const t = now - phaseStartLocal;
  const skipped = useCeremony.getState().skipped === key;
  const winnerId = go.ceremony.kind === 'podium' && cast?.length ? cast[0].id : go.winnerId ?? cast![0].id;
  return { key, winnerId, victory: go.ceremony.victory, ms: go.ceremony.ms, t, clipT: t - CEREMONY.clipStartMs, skipped, active: !skipped && t < go.ceremony.ms };
}

/** Current ceremony from the game store. */
export const currentCeremony = (now = Date.now()) => {
  const g = useGame.getState();
  return ceremonyInfo(g.room, g.phaseStartLocal, now);
};

/** Skips the presentation on this client only (other players keep watching; the server is not involved). */
export function skipCeremony() {
  const c = currentCeremony();
  if (c) useCeremony.setState((s) => ({ skipped: c.key, tick: s.tick + 1 }));
}
