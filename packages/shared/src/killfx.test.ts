import { describe, expect, it } from 'vitest';
import { Brawl } from './showdown';
import { GameEngine } from './engine/GameEngine';
import type { Scheduler, TimerHandle } from './engine/infra';
import { DEFAULT_LOADOUT, equip, loadoutIds } from './cosmetics/loadout';
import { CATALOG } from './cosmetics/catalog';
import { DEFAULT_KILL_FX, killFxOfLook, publicLook } from './cosmetics/kill';
import { CEREMONY, CEREMONY_MAX_MS, VICTORY_CLIP_MS, ceremonyMs, victoryClipMs } from './ceremony';
import type { PublicRoomState } from './types';

/** Kill Effects (the killer's effect on the victim) + Victory Ceremony timing — shared rules. */

const seeded = (seed = 1) => {
  let a = seed >>> 0;
  return (max: number) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return max <= 1 ? 0 : Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * max);
  };
};
function play(b: Brawl, rate: (id: string, t: number) => number, until = 60_000) {
  const seq = new Map<string, number>();
  const acc = new Map<string, number>();
  b.start(0);
  for (let t = 0; t <= until && !b.result; t += 50) {
    for (const f of b.active()) {
      const a = (acc.get(f.id) ?? 0) + rate(f.id, t) * 0.05;
      const n = Math.floor(a);
      acc.set(f.id, a - n);
      for (let i = 0; i < n; i++) {
        const s = (seq.get(f.id) ?? 0) + 1;
        seq.set(f.id, s);
        b.press(f.id, s, t);
      }
    }
    b.tick(t);
  }
}
class Sched implements Scheduler {
  t = 1000;
  q: { at: number; fn: () => void; id: number }[] = [];
  n = 0;
  now = () => this.t;
  setTimeout(fn: () => void, ms: number): TimerHandle {
    const id = ++this.n;
    this.q.push({ at: this.t + ms, fn, id });
    return id as unknown as TimerHandle;
  }
  clearTimeout(h: TimerHandle) {
    this.q = this.q.filter((x) => x.id !== (h as unknown as number));
  }
  run(ms: number) {
    const end = this.t + ms;
    for (;;) {
      this.q.sort((a, b) => a.at - b.at);
      const next = this.q[0];
      if (!next || next.at > end) break;
      this.q.shift();
      this.t = next.at;
      next.fn();
    }
    this.t = end;
  }
}
const lookWith = (fx: string) => loadoutIds(equip({ ...DEFAULT_LOADOUT }, 'elimFx', fx));

describe('kill effect helpers', () => {
  it('a look\'s kill effect: valid built effect, else the standard fall; public looks never carry it', () => {
    expect(killFxOfLook(lookWith('elimFx.alien_abduction'))).toBe('elimFx.alien_abduction');
    expect(killFxOfLook(null)).toBe(DEFAULT_KILL_FX);
    expect(killFxOfLook(['elimFx.not_a_thing'])).toBe(DEFAULT_KILL_FX);
    expect(publicLook(lookWith('elimFx.black_hole')).some((x) => x.startsWith('elimFx.'))).toBe(false);
    expect(DEFAULT_KILL_FX).toBe('elimFx.classic_fall');
  });

  it('all 82 kill effect descriptions (standard + 80 + Emerald Druid signature) describe the RIVALS you eliminate (EN + TR)', () => {
    const fx = CATALOG.filter((x) => x.slot === 'elimFx');
    expect(fx).toHaveLength(82);
    for (const it of fx) {
      expect(it.desc?.en, it.id).toMatch(/rivals you eliminate/i);
      expect(it.desc?.tr, it.id).toMatch(/elediğin rakip/i);
    }
    expect(CATALOG.find((x) => x.id === 'elimFx.black_hole')!.desc!.tr).toBe('Elediğin rakipler kara deliğe çekilir.');
  });
});

describe('Block Brawl attribution (who knocked whom off)', () => {
  it('two-player duel: a push-off or a points win belongs to the winner', () => {
    const push = new Brawl('d', [2, 2], ['a', 'b'], { final: true, rng: seeded() });
    play(push, (id) => (id === 'a' ? 12 : 2));
    expect(push.result?.winnerId).toBe('a');
    expect(push.eliminations).toEqual([expect.objectContaining({ id: 'b', reason: 'push', by: 'a' })]);
    const time = new Brawl('t', [2, 2], ['a', 'b'], { final: true, rng: seeded() });
    play(time, (id) => (id === 'a' ? 9 : 8.6));
    expect(time.eliminations[0]).toMatchObject({ id: 'b', by: 'a' });
  });

  it('ring stage outs (group pressure, weakest, tie-break), server draws and forfeits belong to nobody', () => {
    const ring = new Brawl('r', [2, 2], ['p0', 'p1', 'p2', 'p3', 'p4'], { final: true, rng: seeded() });
    play(ring, (id) => ({ p0: 9, p1: 10, p2: 11, p3: 12, p4: 13 })[id]!, ring.intervalMs! + 300);
    expect(ring.eliminations[0]).toMatchObject({ id: 'p0', reason: 'weakest' });
    expect(ring.eliminations[0].by).toBeUndefined();
    // Local exact tie in the duel stage → tie-break → announced server draw: nobody is credited.
    const draw = new Brawl('x', [2, 2], ['a', 'b'], { final: false, rng: seeded(5) });
    play(draw, () => 8);
    const out = draw.eliminations.find((e) => e.reason === 'random');
    if (out) expect(out.by).toBeUndefined();
    const ff = new Brawl('f', [2, 2], ['a', 'b', 'c'], { final: true, rng: seeded() });
    ff.start(0);
    ff.forfeit('c', 10);
    expect(ff.eliminations[0]).toMatchObject({ id: 'c', reason: 'forfeit' });
    expect(ff.eliminations[0].by).toBeUndefined();
  });

  it('engine: the brawl\'s public kill events carry the WINNER\'s kill effect (never the loser\'s own)', () => {
    const e = new GameEngine({ code: 'KILLFX', scheduler: new Sched(), rng: seeded(2), output: { toAll: () => {}, toPlayer: () => {}, toPlayerMove: () => {} } });
    e.addMember('a', 'A');
    e.addMember('b', 'B');
    e.setCosmetics('a', lookWith('elimFx.alien_abduction'));
    e.setCosmetics('b', lookWith('elimFx.thunder_body'));
    const b = new Brawl('d', [2, 2], ['a', 'b'], { final: true, rng: seeded() });
    play(b, (id) => (id === 'a' ? 12 : 2));
    const st = e.publicBrawl(b);
    expect(st.kills).toEqual([expect.objectContaining({ victimId: 'b', killerId: 'a', reason: 'brawl', fx: 'elimFx.alien_abduction' })]);
    // Scenario 3 mirrored: B wins → A gets B's effect, not A's own.
    const c = new Brawl('e', [2, 2], ['a', 'b'], { final: true, rng: seeded() });
    play(c, (id) => (id === 'b' ? 12 : 2));
    expect(e.publicBrawl(c).kills![0]).toMatchObject({ victimId: 'a', killerId: 'b', fx: 'elimFx.thunder_body' });
    // A ring-stage out nobody decided → the standard fall, no killer.
    const r = new Brawl('r', [2, 2], ['a', 'b', 'x'], { final: true, rng: seeded() });
    play(r, (id) => (id === 'x' ? 1 : 10), r.intervalMs! + 300);
    const k = e.publicBrawl(r).kills!.find((x) => x.victimId === 'x')!;
    expect(k.fx).toBe(DEFAULT_KILL_FX);
    expect(k.killerId).toBeUndefined();
  });
});

describe('victory ceremony timing', () => {
  it('every one of the 12 victory animations has a full clip inside the min/max window; total = 1 s intro + clip + 0.5 s', () => {
    const victories = CATALOG.filter((x) => x.slot === 'victory').map((x) => x.id);
    expect(victories).toHaveLength(12);
    for (const v of victories) {
      expect(VICTORY_CLIP_MS[v], v).toBeDefined();
      expect(victoryClipMs(v)).toBe(VICTORY_CLIP_MS[v]);
      expect(ceremonyMs(v)).toBe(CEREMONY.clipStartMs + VICTORY_CLIP_MS[v] + CEREMONY.outroMs);
      expect(ceremonyMs(v)).toBeLessThanOrEqual(CEREMONY_MAX_MS);
      expect(ceremonyMs(v)).toBeGreaterThanOrEqual(4300);
    }
    expect(ceremonyMs('victory.cheer', true)).toBe(0); // draw: no ceremony
  });

  it('engine: rematch, emotes and back-to-lobby wait for the ceremony (server time, not clients); a draw has none', () => {
    const sched = new Sched();
    const pub: PublicRoomState[] = [];
    const e = new GameEngine({ code: 'CEREMO', settings: { gridSize: 6 }, scheduler: sched, rng: seeded(3), output: { toAll: (s) => pub.push(s), toPlayer: () => {}, toPlayerMove: () => {} } });
    e.addMember('h', 'Host');
    e.addBot('h');
    e.addBot('h');
    e.setCosmetics('h', loadoutIds(equip({ ...DEFAULT_LOADOUT }, 'victory', 'victory.backflip')));
    e.startMatch('h');
    for (let i = 0; i < 6000 && e.phase !== 'GAME_OVER'; i++) sched.run(100);
    expect(e.phase).toBe('GAME_OVER');
    const go = e.gameOver!;
    if (go.draw) {
      expect(go.ceremony).toBeUndefined();
      expect(e.playAgain('h')).toBeNull();
      return;
    }
    const winner = e.members.get(go.winnerId!)!;
    expect(go.ceremony!.victory).toBe(winner.look!.find((x) => x.startsWith('victory.')));
    expect(go.ceremony!.ms).toBe(ceremonyMs(go.ceremony!.victory));
    // Every kill of the match is attributed on the server and public only now.
    expect(go.kills!.length).toBe(e.members.size - 1);
    expect(pub.filter((s) => s.phase !== 'GAME_OVER').every((s) => s.gameOver === null)).toBe(true);
    expect(e.playAgain('h')).toBe('CEREMONY_RUNNING');
    expect(e.toLobby('h')).toBe('CEREMONY_RUNNING');
    expect(e.emote('h')).toBe('CEREMONY_RUNNING');
    sched.run(go.ceremony!.ms - 50);
    expect(e.playAgain('h')).toBe('CEREMONY_RUNNING');
    sched.run(60);
    expect(e.playAgain('h')).toBeNull();
  });
});
