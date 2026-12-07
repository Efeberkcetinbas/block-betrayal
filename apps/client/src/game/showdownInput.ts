import { C2S } from '@bb/shared';
import { useGame } from '../store/game';
import { audio } from '../audio/AudioManager';

/**
 * Final Showdown presses. The client only ever sends `{duel, seq}` — one message per physical press
 * (keydown without auto-repeat, or one pointerdown). It mirrors the server cap so an honest player never
 * sends presses the server would drop; the server still enforces everything on its own.
 *
 * seq is derived from the SERVER time since the duel started (5 ms buckets) and always increases, so a
 * client that reloads mid-duel continues above every seq it sent before (the server rejects duplicates).
 */
let seq = 0;
let duelId = -1;
const recent: number[] = [];

/** Local feedback for the press animation (own character + button). */
export const pressFeedback = { at: 0, count: 0 };

export function isDuellist(): boolean {
  const { room, playerId } = useGame.getState();
  return !!room?.showdown && !!playerId && (room.showdown.a === playerId || room.showdown.b === playerId);
}

export function pushOnce(): boolean {
  const { room, transport, clockOffset } = useGame.getState();
  if (!room || !transport || room.phase !== 'FINAL_DUEL' || !room.showdown || !isDuellist()) return false;
  if (room.showdown.result) return false;
  if (duelId !== room.matchId) {
    duelId = room.matchId;
    seq = 0;
    recent.length = 0;
  }
  const now = performance.now();
  while (recent.length && now - recent[0] >= 1000) recent.shift();
  if (recent.length >= room.showdown.maxPressRate) return false;
  recent.push(now);
  const phaseStart = (room.phaseEndsAt ?? 0) - room.phaseDuration;
  const elapsed = Math.max(0, Date.now() + clockOffset - phaseStart);
  seq = Math.max(seq + 1, Math.floor(elapsed / 5) + 1);
  transport.send(C2S.push, { duel: room.matchId, seq });
  pressFeedback.at = now;
  pressFeedback.count++;
  audio.play('push');
  return true;
}
