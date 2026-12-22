/**
 * Deterministic simulation helpers (tests, `tools/simulate.ts`, regression fingerprints): a virtual clock that
 * runs the real GameEngine timers instantly and a seeded mulberry32 generator. Bot-only — never player data.
 */
import type { Scheduler, TimerHandle } from "./engine/infra";

export class VirtualClock implements Scheduler {
  t = 0;
  private q: { at: number; fn: () => void; id: number }[] = [];
  private n = 0;
  now = () => this.t;
  setTimeout = (fn: () => void, ms: number) => {
    const id = ++this.n;
    this.q.push({ at: this.t + ms, fn, id });
    return id as unknown as TimerHandle;
  };
  clearTimeout = (h: TimerHandle) => {
    this.q = this.q.filter((x) => x.id !== (h as unknown as number));
  };
  /** Runs timers in time order (stable for equal times) until `done()` or `maxMs`. */
  runUntil(done: () => boolean, maxMs: number) {
    while (!done() && this.t < maxMs) {
      let bi = -1;
      for (let i = 0; i < this.q.length; i++)
        if (
          bi < 0 ||
          this.q[i].at < this.q[bi].at ||
          (this.q[i].at === this.q[bi].at && this.q[i].id < this.q[bi].id)
        )
          bi = i;
      if (bi < 0) break;
      const next = this.q.splice(bi, 1)[0];
      this.t = next.at;
      next.fn();
    }
  }
  /** Advance by `ms`, running every timer that falls due. */
  advance(ms: number) {
    const until = this.t + ms;
    this.runUntil(() => !this.q.some((x) => x.at <= until), until + 1);
    this.t = Math.max(this.t, until);
  }
}

/** mulberry32 → `rng(max)` (integer in [0, max)). */
export function seededRng(seed: number): (max: number) => number {
  let s = seed >>> 0;
  return (max: number) => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const u = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return max <= 1 ? 0 : Math.floor(u * max);
  };
}

/** FNV-1a over a string (regression fingerprints). */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

import { GameEngine } from "./engine/GameEngine";
import type { PrivateState, PublicRoomState, RoomSettings } from "./types";

export interface BotMatch {
  engine: GameEngine;
  clock: VirtualClock;
  /** Every public state broadcast (structured copies — like the network boundary). */
  pub: PublicRoomState[];
  /** Private states per player id. */
  priv: Map<string, PrivateState[]>;
}

/**
 * A room of bots (optionally a few "human" ids that never send input) on the real engine. `run()` plays until
 * GAME_OVER. Used by mode tests and the mode simulator; bots only ever use public information.
 */
export function botRoom(
  players: number,
  settings: Partial<RoomSettings>,
  seed = 1,
  opts: { humans?: number; capture?: boolean } = {},
) {
  const clock = new VirtualClock();
  const pub: PublicRoomState[] = [];
  const priv = new Map<string, PrivateState[]>();
  const capture = opts.capture ?? false;
  const engine = new GameEngine({
    code: "SIMRM",
    settings,
    scheduler: clock,
    rng: seededRng(seed),
    output: {
      toAll: (s) => capture && pub.push(structuredClone(s)),
      toPlayer: (id, s) => {
        if (!capture) return;
        if (!priv.has(id)) priv.set(id, []);
        priv.get(id)!.push(structuredClone(s));
      },
      toPlayerMove: () => {},
    },
  });
  const humans = opts.humans ?? 0;
  for (let i = 0; i < humans; i++) engine.addMember(`h${i}`, `Human ${i}`);
  for (let i = 0; i < players - humans; i++)
    engine.addMember(`bot-${i}`, `BOT ${i}`, true);
  const m: BotMatch = { engine, clock, pub, priv };
  return {
    ...m,
    start: () => engine.startMatch(null),
    run: (maxMs = 3_600_000) =>
      clock.runUntil(() => engine.phase === "GAME_OVER", clock.t + maxMs),
  };
}
