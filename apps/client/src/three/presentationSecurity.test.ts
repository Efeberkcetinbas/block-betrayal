import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { KillEvent } from '@bb/shared';
import { auraFlareFor, brawlRingVisual } from './Characters';
import { VictoryRig } from './victoryRig';
import { COSTUMES } from '../cosmetics/costumes';

/**
 * P14.15: the new P14 presentation (hand-aura flares, crowded-brawl layout, victory props, costume extras) may only
 * use information the client is allowed to have. Server-side secrecy is covered by tests/integration/security.
 */
const attack = (fx = 'elimFx.emerald_spirit'): KillEvent => ({ victimId: 'v', reason: 'attack', fx, seed: 1 });

describe('P14.15 presentation never reveals the secret destroyer', () => {
  it('an attack kill flares nobody\'s hands on runners / spectators / victims — even for a signature effect', () => {
    for (const priv of [null, { role: 'runner', killFx: null }, { role: null, killFx: null }, { role: 'runner', killFx: 'elimFx.emerald_spirit' }])
      expect(auraFlareFor(attack(), priv, 'me')).toBeNull();
  });
  it('the destroyer flares only their OWN hands, and only for their own equipped effect', () => {
    expect(auraFlareFor(attack(), { role: 'destroyer', killFx: 'elimFx.emerald_spirit' }, 'me')).toBe('me');
    expect(auraFlareFor(attack('elimFx.black_hole'), { role: 'destroyer', killFx: 'elimFx.emerald_spirit' }, 'me')).toBeNull();
    expect(auraFlareFor(attack(), { role: 'destroyer', killFx: 'elimFx.emerald_spirit' }, null)).toBeNull();
  });
  it('public killers (brawl / Final Showdown winner) flare for everyone; shrink and standard kills for nobody', () => {
    const brawl: KillEvent = { victimId: 'v', reason: 'brawl', fx: 'elimFx.emerald_spirit', seed: 1, killerId: 'winner' };
    expect(auraFlareFor(brawl, null, 'someone')).toBe('winner');
    expect(auraFlareFor({ victimId: 'v', reason: 'shrink', fx: 'elimFx.standard', seed: 1 }, { role: 'runner' }, 'me')).toBeNull();
    expect(auraFlareFor({ victimId: 'v', reason: 'brawl', fx: 'elimFx.standard', seed: 1 }, { role: 'runner' }, 'me')).toBeNull();
    // A self-hit is standard for every victim of that attack: not even the destroyer's own client flares.
    expect(auraFlareFor({ victimId: 'me', reason: 'attack', fx: 'elimFx.standard', seed: 1 }, { role: 'destroyer', killFx: 'elimFx.emerald_spirit' }, 'me')).toBeNull();
  });
});

describe('P14.15 P14 presentation inputs are public state only', () => {
  it('the crowded-brawl layout is a pure function of public brawl data (cell, angle, progress, fighter count)', () => {
    // Same inputs → same output on every client; no player id, role or hidden position involved.
    const a = brawlRingVisual([3, 3], 0.7, 0.4, 8, 0, 0);
    const b = brawlRingVisual([3, 3], 0.7, 0.4, 8, 99, 99);
    expect(a).toEqual(b);
  });
  it('victory props exist only while a victory clip plays (never during rounds)', () => {
    const rig = new VictoryRig();
    const body = new THREE.Group();
    rig.group.add(body);
    const r = { torso: null, legL: null, legR: null, armL: new THREE.Group(), armR: new THREE.Group() };
    rig.update(null, 1, r, body, { reduced: false, flash: 1 });
    rig.update('victory.golden_crown', -0.2, r, body, { reduced: false, flash: 1 }); // before the clip starts
    let visible = 0;
    rig.group.traverse((o) => void ((o as THREE.Mesh).isMesh && o.visible && visible++));
    expect(visible).toBe(0);
  });
  it('costume extras are visual only: no costume defines anything that could carry game state', () => {
    for (const [k, c] of Object.entries(COSTUMES)) {
      expect(typeof c.torso, k).toBe('function');
      expect(Object.keys(c).every((f) => !/role|target|destroyer|position|secret/i.test(f)), k).toBe(true);
    }
  });
});
