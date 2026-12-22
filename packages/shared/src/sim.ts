/**
 * Deterministic simulation helpers (tests, `tools/simulate.ts`, regression fingerprints): a virtual clock that
 * runs the real GameEngine timers instantly and a seeded mulberry32 generator. Bot-only — never player data.
 */
import type { Scheduler, TimerHandle } from './engine/infra';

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
      for (let i = 0; i < this.q.length; i++) if (bi < 0 || this.q[i].at < this.q[bi].at || (this.q[i].at === this.q[bi].at && this.q[i].id < this.q[bi].id)) bi = i;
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
  return h.toString(16).padStart(8, '0');
}
