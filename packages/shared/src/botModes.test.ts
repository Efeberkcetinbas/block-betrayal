import { describe, expect, it } from 'vitest';
import { botRoom } from './sim';
import { botViewFromPublic } from './engine/BotManager';
import type { PublicRoomState } from './types';

/**
 * P15.12 bots per mode: a bot sees only public room state (the same broadcast every player gets), the mode only
 * changes how it weighs public facts (infected players, the announced rule, the public destroyer count), and the
 * difficulty never changes the rules of the match.
 */
const lastPublic = (pub: PublicRoomState[], pred: (s: PublicRoomState) => boolean) => [...pub].reverse().find(pred);

describe('P15 bots per mode', () => {
  it('Chaos: the bot view carries the public destroyer count, never who the destroyers are', () => {
    const r = botRoom(10, { mode: 'chaos' }, 3, { capture: true });
    r.start();
    r.clock.runUntil(() => r.engine.phase === 'MOVEMENT', r.clock.t + 60_000);
    const s = lastPublic(r.pub, (x) => x.phase === 'MOVEMENT')!;
    expect(s.roundInfo?.destroyers).toBe(3);
    const v = botViewFromPublic(s, s.players[0].id, 'runner')!;
    expect(v.destroyers).toBe(3);
    // Nothing in the public state the view is built from names a destroyer.
    const json = JSON.stringify(s);
    expect(json).not.toMatch(/"role"|isDestroyer|destroyerIds|"target"/);
  });

  it('Infection: survivors keep further away from the (public) infected; infected bots see no difference', () => {
    const r = botRoom(6, { mode: 'infection' }, 5, { capture: true });
    r.start();
    r.clock.runUntil(() => r.engine.phase === 'MOVEMENT', r.clock.t + 60_000);
    const s = lastPublic(r.pub, (x) => x.phase === 'MOVEMENT')!;
    const infected = s.players.filter((p) => p.infected);
    const survivor = s.players.find((p) => p.infected === false && p.alive)!;
    expect(infected.length).toBeGreaterThan(0);
    const v = botViewFromPublic(s, survivor.id, 'runner')!;
    for (const o of v.others) expect(o.avoid ?? 1).toBe(infected.some((p) => p.id === o.id) ? 1.6 : 1);
    const vi = botViewFromPublic(s, infected[0].id, 'runner');
    if (vi) for (const o of vi.others) expect(o.avoid).toBeUndefined();
  });

  it('Random Madness: a bot moves at the announced round speed', () => {
    let fast: PublicRoomState | undefined;
    let plain: PublicRoomState | undefined;
    for (let seed = 1; seed < 40 && !(fast && plain); seed++) {
      const r = botRoom(4, { mode: 'madness' }, seed, { capture: true });
      r.start();
      r.run();
      expect(r.engine.phase).toBe('GAME_OVER');
      fast ??= r.pub.find((x) => x.phase === 'MOVEMENT' && x.roundInfo?.modifier === 'fast_feet');
      plain ??= r.pub.find((x) => x.phase === 'MOVEMENT' && x.roundInfo?.modifier === 'long_timer');
    }
    expect(fast && plain, 'both rules drawn in some seeded match').toBeTruthy();
    const a = botViewFromPublic(fast!, fast!.players.find((p) => p.alive && p.position)!.id, 'runner')!;
    const b = botViewFromPublic(plain!, plain!.players.find((p) => p.alive && p.position)!.id, 'runner')!;
    expect(a.speed).toBeGreaterThan(b.speed);
  });

  it('difficulty does not change the rules: same destroyer counts and attack caps per round for easy and hard bots', () => {
    const plan = (botDifficulty: 'easy' | 'hard') => {
      const r = botRoom(8, { mode: 'chaos', botDifficulty }, 21, { capture: true });
      r.start();
      r.clock.runUntil(() => r.engine.phase === 'MOVEMENT', r.clock.t + 60_000);
      const s = lastPublic(r.pub, (x) => x.phase === 'MOVEMENT')!;
      return { destroyers: s.roundInfo?.destroyers, rules: r.engine.rules.id, endsIn: (s.phaseEndsAt ?? 0) - s.serverNow };
    };
    expect(plan('easy')).toEqual(plan('hard'));
  });
});
