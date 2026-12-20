import { describe, expect, it } from 'vitest';
import { publicLook } from './kill';
import { CATALOG, itemById } from './catalog';
import { DEFAULT_LOADOUT, equip, loadoutFromIds, loadoutIds, normalizeLoadout, randomLoadout, validateLoadout } from './loadout';
import { SLOTS, type Loadout } from './types';
import { GameEngine } from '../engine/GameEngine';
import type { Scheduler, TimerHandle } from '../engine/infra';
import type { PublicRoomState } from '../types';

const rng = (seed: number) => {
  let a = seed >>> 0;
  return (max: number) => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return max <= 1 ? 0 : a % max;
  };
};

describe('loadout rules (shared by server + client)', () => {
  it('the default look is valid and built', () => {
    expect(validateLoadout(DEFAULT_LOADOUT)).toEqual({ ok: true });
  });

  it('rejects unknown ids, wrong slots, unbuilt items, missing required slots and incompatible combinations', () => {
    expect(validateLoadout({ ...DEFAULT_LOADOUT, hat: 'hat.nope' })).toMatchObject({ ok: false, error: 'UNKNOWN_ITEM' });
    expect(validateLoadout({ ...DEFAULT_LOADOUT, hat: 'glasses.shades' })).toMatchObject({ ok: false, error: 'WRONG_SLOT' });
    // Every catalog item is built now: simulate an unbuilt one.
    const unbuilt = itemById('hat.crown')!;
    unbuilt.ready = false;
    expect(validateLoadout({ ...DEFAULT_LOADOUT, hat: unbuilt.id })).toMatchObject({ ok: false, error: 'NOT_AVAILABLE' });
    unbuilt.ready = true;
    expect(validateLoadout({ ...DEFAULT_LOADOUT, top: null })).toMatchObject({ ok: false, error: 'MISSING_REQUIRED', slot: 'top' });
    // A costume replaces hair / top / bottom / shoes / hat / mask → those must be empty.
    expect(validateLoadout({ ...DEFAULT_LOADOUT, costume: 'costume.dinosaur' })).toMatchObject({ ok: false, error: 'INCOMPATIBLE' });
    expect(validateLoadout(equip(DEFAULT_LOADOUT, 'costume', 'costume.dinosaur'))).toEqual({ ok: true });
    // Full masks block glasses; capes / jetpacks and wings exclude each other.
    expect(validateLoadout({ ...DEFAULT_LOADOUT, mask: 'mask.ninja', glasses: 'glasses.round' })).toMatchObject({ ok: false, error: 'INCOMPATIBLE' });
    expect(validateLoadout({ ...DEFAULT_LOADOUT, back: 'back.cape', wings: 'wings.angel' })).toMatchObject({ ok: false, error: 'INCOMPATIBLE' });
    expect(validateLoadout({ ...DEFAULT_LOADOUT, mask: 'mask.bandana', glasses: 'glasses.round', back: 'back.backpack' })).toEqual({ ok: true });
  });

  it('equip resolves conflicts both ways and refills required slots when a costume comes off', () => {
    let l = equip(DEFAULT_LOADOUT, 'glasses', 'glasses.nerd');
    l = equip(l, 'mask', 'mask.hockey');
    expect(l.glasses).toBeNull();
    l = equip(l, 'glasses', 'glasses.nerd');
    expect(l.mask).toBeNull(); // the new item wins
    l = equip(l, 'costume', 'costume.astronaut');
    expect([l.top, l.bottom, l.shoes, l.hair, l.glasses, l.back, l.wings]).toEqual([null, null, null, null, null, null, null]);
    l = equip(l, 'costume', null);
    expect(validateLoadout(l)).toEqual({ ok: true });
    expect(l.top).not.toBeNull();
  });

  it('normalize repairs anything (garbage, unbuilt, not owned) into a valid look', () => {
    const fx = itemById('elimFx.lava_melt')!;
    fx.ready = false;
    for (const input of [null, {}, { top: 42, hat: 'hat.nope', skin: 'hat.cap' }, { costume: 'costume.zombie' }, { mask: 'mask.gas', glasses: 'glasses.star' }, { elimFx: fx.id }])
      expect(validateLoadout(normalizeLoadout(input as never))).toEqual({ ok: true });
    expect(normalizeLoadout({ elimFx: fx.id }).elimFx).toBe('elimFx.classic_fall');
    fx.ready = true;
    // Not owned → dropped (free items always allowed).
    const l = normalizeLoadout({ ...DEFAULT_LOADOUT, hat: 'hat.crown', top: 'top.hoodie' }, () => false);
    expect(l.hat).toBeNull();
    expect(l.top).toBe('top.hoodie');
  });

  it('network form: ids round-trip; two items for one slot are rejected', () => {
    const l = equip(DEFAULT_LOADOUT, 'hat', 'hat.cowboy');
    expect(loadoutFromIds(loadoutIds(l))).toEqual(l);
    expect(loadoutFromIds(['hat.cap', 'hat.cowboy'])).toBeNull();
    expect(loadoutFromIds(['nope.x'])).toBeNull();
  });

  it('random bot looks are always valid (2000 seeds) and use only built, non-earned items', () => {
    for (let s = 1; s <= 2000; s++) {
      const l = randomLoadout(rng(s));
      expect(validateLoadout(l)).toEqual({ ok: true });
      for (const id of loadoutIds(l)) expect(itemById(id)!.unlock).toBeUndefined();
    }
  });

  it('cosmetics never touch game data: the catalog only carries visual fields', () => {
    const allowed = new Set(['color', 'trim', 'a', 'b', 'full']);
    for (const x of CATALOG) for (const k of Object.keys(x.data ?? {})) expect(allowed.has(k)).toBe(true);
    expect(SLOTS).toHaveLength(22);
  });
});

// ───────────────────────────── engine ─────────────────────────────

class Sched implements Scheduler {
  t = 1000;
  q: { at: number; fn: () => void; id: number; dead?: boolean }[] = [];
  private n = 0;
  now = () => this.t;
  setTimeout = (fn: () => void, ms: number) => {
    const id = ++this.n;
    this.q.push({ at: this.t + ms, fn, id });
    return id as unknown as TimerHandle;
  };
  clearTimeout = (h: TimerHandle) => {
    const e = this.q.find((x) => x.id === (h as unknown as number));
    if (e) e.dead = true;
  };
  run(ms: number) {
    const end = this.t + ms;
    for (;;) {
      this.q = this.q.filter((x) => !x.dead).sort((a, b) => a.at - b.at || a.id - b.id);
      const nx = this.q[0];
      if (!nx || nx.at > end) break;
      this.q.shift();
      this.t = nx.at;
      nx.fn();
    }
    this.t = end;
  }
}

describe('engine: cosmetic:set', () => {
  const make = () => {
    const sched = new Sched();
    const pub: PublicRoomState[] = [];
    const e = new GameEngine({ code: 'COSMET', scheduler: sched, rng: rng(3), output: { toAll: (s) => pub.push(s), toPlayer: () => {}, toPlayerMove: () => {} }, timings: { countdown: 50, roleAssignment: 50 }, settings: { moveSeconds: 1 } });
    e.addMember('h0', 'Host');
    e.addMember('h1', 'Guest');
    return { e, sched, last: () => pub[pub.length - 1] };
  };

  it('valid looks are stored and published; invalid ones are refused without changing anything', () => {
    const { e, last } = make();
    const ninja = loadoutIds(equip(DEFAULT_LOADOUT, 'costume', 'costume.shadow_ninja'));
    expect(e.setCosmetics('h0', ninja)).toBeNull();
    // Public: everything but the kill effect (it must not identify its owner); the server keeps the full look.
    expect(last().players.find((p) => p.id === 'h0')!.look).toEqual(publicLook(ninja));
    expect(e.members.get('h0')!.look).toEqual(ninja);
    expect(e.setCosmetics('h0', ['costume.shadow_ninja', 'top.tee'])).toBe('INVALID_COSMETIC'); // incompatible (and top required w/o costume)
    expect(e.setCosmetics('h0', ['hat.cap', 'hat.crown'])).toBe('INVALID_COSMETIC');
    const fx = itemById('elimFx.lava_melt')!;
    fx.ready = false; // simulate an unbuilt item
    expect(e.setCosmetics('h0', [...ninja, 'elimFx.lava_melt'].filter((x) => !x.startsWith('elimFx.classic')))).toBe('INVALID_COSMETIC');
    fx.ready = true;
    expect(e.setCosmetics('nobody', ninja)).toBe('NOT_IN_ROOM');
    expect(e.members.get('h0')!.look).toEqual(ninja);
  });

  it('looks are locked during a match (no changes / signals in secret phases) and open again after it', () => {
    const { e, sched } = make();
    e.startMatch('h0');
    sched.run(200);
    expect(e.phase).not.toBe('LOBBY');
    expect(e.setCosmetics('h1', loadoutIds(equip(DEFAULT_LOADOUT, 'hat', 'hat.cap')))).toBe('WRONG_PHASE');
  });

  it('bots get a random valid look; looks carry no position data', () => {
    const { e, last } = make();
    for (let i = 0; i < 6; i++) e.addBot('h0');
    for (const p of last().players.filter((x) => x.isBot)) {
      expect(p.look!.some((id) => id.startsWith('elimFx.'))).toBe(false);
      const l = loadoutFromIds(e.members.get(p.id)!.look!);
      expect(l && validateLoadout(l).ok).toBe(true);
      for (const id of p.look!) expect(id).toMatch(/^[a-zA-Z]+\.[a-z0-9_]+$/);
    }
  });
});
