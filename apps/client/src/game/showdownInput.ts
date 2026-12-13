import { C2S, type BrawlState } from '@bb/shared';
import { useGame } from '../store/game';
import { audio } from '../audio/AudioManager';

/**
 * Block Brawl / Final Showdown presses. The client only ever sends `{brawl, seq}` — one message per
 * physical press (keydown without auto-repeat, or one pointerdown). It mirrors the server cap so an honest
 * player never sends presses the server would drop; the server still enforces everything on its own
 * (cap per window, rising seq, phase, fighter-of-this-brawl, still in).
 *
 * seq is derived from the SERVER time since the brawl started (5 ms buckets) and always increases, so a
 * client that reloads mid-brawl continues above every seq it sent before (the server rejects duplicates).
 */
let seq = 0;
let brawlId = '';
const recent: number[] = [];

/** Local feedback for the press animation (own character + button). */
export const pressFeedback = { at: 0, count: 0 };

/** The brawl I fight in (still in or already out), or null. */
export function myBrawl(): BrawlState | null {
  const { room, playerId } = useGame.getState();
  if (!room || !playerId) return null;
  return room.brawls.find((b) => b.fighters.some((f) => f.id === playerId)) ?? null;
}

/** True while I can still press in my brawl. */
export function isDuellist(): boolean {
  const { playerId } = useGame.getState();
  const b = myBrawl();
  return !!b && !b.result && !!b.fighters.find((f) => f.id === playerId && !f.out);
}

export function pushOnce(): boolean {
  const { room, transport, clockOffset } = useGame.getState();
  const b = myBrawl();
  if (!room || !transport || room.phase !== 'FINAL_DUEL' || !b || !isDuellist()) return false;
  if (brawlId !== b.id) {
    brawlId = b.id;
    seq = 0;
    recent.length = 0;
  }
  const now = performance.now();
  while (recent.length && now - recent[0] >= 1000) recent.shift();
  if (recent.length >= b.maxPressRate) return false;
  recent.push(now);
  const start = b.startedAt ?? (room.phaseEndsAt ?? 0) - room.phaseDuration;
  const elapsed = Math.max(0, Date.now() + clockOffset - start);
  seq = Math.max(seq + 1, Math.floor(elapsed / 5) + 1);
  transport.send(C2S.push, { brawl: b.id, seq });
  pressFeedback.at = now;
  pressFeedback.count++;
  audio.play('push');
  return true;
}
