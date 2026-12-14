import { create } from 'zustand';
import { ECONOMY, type PublicRoomState } from '@bb/shared';
import { onPurchaseRewards, rewards } from '../data';
import type { RewardSummary } from '../data/rewards';

/** A celebration shown over any screen (level up, unlock, achievement, collection, quest). */
export interface Celebration {
  id: number;
  kind: 'level' | 'item' | 'achievement' | 'collection' | 'quest' | 'first';
  title: string;
  detail?: string;
  coins?: number;
  item?: string;
}

interface RewardState {
  /** Rewards of the last finished match (shown on the game-over screen). */
  last: RewardSummary | null;
  lastKey: string | null;
  queue: Celebration[];
  push(c: Omit<Celebration, 'id'>[]): void;
  pop(id: number): void;
}

let seq = 0;
export const useRewards = create<RewardState>((set) => ({
  last: null,
  lastKey: null,
  queue: [],
  push: (cs) => set((s) => ({ queue: [...s.queue, ...cs.map((c) => ({ ...c, id: ++seq }))].slice(-12) })),
  pop: (id) => set((s) => ({ queue: s.queue.filter((c) => c.id !== id) })),
}));

/** Celebrations for a summary (match, quest claim or purchase). */
export function celebrate(s: Pick<RewardSummary, 'levelUps' | 'achievements' | 'newItems' | 'collections'> & { firstMatch?: boolean; firstWin?: boolean }) {
  const out: Omit<Celebration, 'id'>[] = [];
  if (s.firstMatch) out.push({ kind: 'first', title: 'firstMatch', coins: ECONOMY.rewards.firstMatch });
  if (s.firstWin) out.push({ kind: 'first', title: 'firstWin', coins: ECONOMY.rewards.firstWin });
  for (const l of s.levelUps) out.push({ kind: 'level', title: String(l.level), coins: l.coins, item: l.item });
  for (const a of s.achievements) out.push({ kind: 'achievement', title: a.name, detail: String(a.tier), coins: a.coins, item: a.item });
  for (const c of s.collections) out.push({ kind: 'collection', title: c, coins: 500 });
  const announced = new Set(out.map((c) => c.item).filter(Boolean));
  for (const id of s.newItems) if (!announced.has(id)) out.push({ kind: 'item', title: id, item: id });
  if (out.length) useRewards.getState().push(out);
}

let busy = '';
/**
 * Applies the rewards of a finished match once (dedupe by the server's matchKey, also in the save).
 * Called from the game store whenever a state with a game over arrives.
 */
export function processGameOver(room: PublicRoomState, meId: string | null, practice: boolean) {
  const go = room.gameOver;
  if (room.phase !== 'GAME_OVER' || !go || !meId) return;
  const key = go.matchKey ?? `${room.code}-${room.matchId}-${go.durationMs}`;
  if (useRewards.getState().lastKey === key || busy === key) return;
  busy = key;
  const humans = go.rankings.filter((r) => !r.isBot).length;
  void rewards
    .processMatch({ gameOver: { ...go, matchKey: key }, meId, practice, humans, mapId: room.mapId, serverNow: room.serverNow })
    .then((s) => {
      busy = '';
      // A duplicate (reload on the game-over screen) keeps showing nothing new — never pays twice.
      useRewards.setState({ last: s.processed ? s : null, lastKey: key });
      if (s.processed) celebrate(s);
    })
    .catch(() => {
      busy = '';
    });
}

onPurchaseRewards((r) => celebrate({ levelUps: r.levelUps, achievements: r.achievements, newItems: r.items, collections: r.collections }));
