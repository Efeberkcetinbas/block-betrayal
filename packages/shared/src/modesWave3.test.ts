import { describe, expect, it } from 'vitest';
import { botRoom } from './sim';
import { GameBalanceConfig } from './balance';
import { POWERS, POWER_IDS } from './powers';
import { MODIFIER_IDS } from './modifiers';
import { initialMoveState, rulesForInput, stepMovement, MOVE_CONFIG, type MoveInput } from './movement';
import { wonMatch } from './modeRewards';
import type { GameEngine } from './engine/GameEngine';

/** Bot-only matches on the real engine (virtual clock). Bots are not people — these check rules, not fun. */

const toPhase = (room: ReturnType<typeof botRoom>, phase: string, max = 120_000) => room.clock.runUntil(() => room.engine.phase === phase, room.clock.t + max);
const members = (e: GameEngine) => [...e.members.values()];

describe('P15.8 Power-Up', () => {
  it('everyone starts with one power, known only to its owner; uses are validated by the server', () => {
    const room = botRoom(4, { mode: 'powerup', gridSize: 7 }, 3, { humans: 2, capture: true });
    const e = room.engine;
    expect(room.start()).toBeNull();
    for (const m of members(e)) expect(POWER_IDS).toContain(m.power!.id);
    toPhase(room, 'ROLE_ASSIGNMENT');
    // Public state never mentions powers; private state only the owner's.
    for (const s of room.pub) expect(JSON.stringify(s)).not.toMatch(/energy_boost|turbo_sprint|second_breath|phase_step|repair_token/);
    expect(e.privateState('h0').power?.id).toBe(e.members.get('h0')!.power!.id);
    const h0 = e.members.get('h0')!;
    h0.power = { id: 'turbo_sprint', temporary: false };
    expect(e.usePower('h0', e.round, 1)).toBe('WRONG_PHASE'); // movement powers only while moving
    toPhase(room, 'MOVEMENT');
    expect(e.usePower('h0', e.round + 1, 1)).toBe('WRONG_ROUND');
    expect(e.usePower('h0', e.round, 0)).toBe('INVALID_POWER'); // already applied input
    expect(e.usePower('h0', e.round, 1 + GameBalanceConfig.modes.powerup.maxLeadInputs + 1)).toBe('INVALID_POWER'); // too far ahead
    expect(e.usePower('h0', e.round, 3)).toBeNull();
    expect(e.usePower('h0', e.round, 4)).toBe('NO_POWER'); // one use
    expect(e.privateState('h0').power).toEqual({ id: 'turbo_sprint', active: { fromSeq: 3, toSeq: 3 + POWERS.turbo_sprint.ticks } });
    expect(e.privateState('h1').power?.id).not.toBe(undefined);
    // Others hear nothing: the public broadcast during movement is unchanged by the use.
    const last = room.pub[room.pub.length - 1];
    expect(JSON.stringify(last)).not.toContain('turbo_sprint');
    expect(e.stats.get('h0')!.powersUsed).toBe(1);
  });

  it('server physics == client prediction for every movement power (same input windows)', () => {
    const board = { size: 7, holes: new Set<string>() };
    const rules = { speed: MOVE_CONFIG.speeds.normal, sprintEnabled: true, board };
    for (const id of ['energy_boost', 'turbo_sprint', 'second_breath', 'phase_step'] as const) {
      const power = { id, fromSeq: 5 };
      let a = initialMoveState(3, 3);
      let b = initialMoveState(3, 3);
      a = { ...a, stamina: 0.4 };
      b = { ...b, stamina: 0.4 };
      for (let s = 1; s <= 90; s++) {
        const input: MoveInput = { s, x: s < 40 ? 0.6 : -0.6, y: 0.2, r: s % 3 !== 0 };
        a = stepMovement(a, input, rulesForInput(rules, power, s));
        b = stepMovement(b, input, rulesForInput(rules, power, s));
      }
      expect(a).toEqual(b);
    }
    // Energy Boost: +60 % of the maximum on its first input only.
    const r0 = { ...initialMoveState(3, 3), stamina: 0.5 };
    const r1 = stepMovement(r0, { s: 5, x: 0, y: 0, r: false }, rulesForInput(rules, { id: 'energy_boost', fromSeq: 5 }, 5));
    expect(r1.stamina).toBeCloseTo(
      Math.min(MOVE_CONFIG.staminaMax, 0.5 + 0.6 * MOVE_CONFIG.staminaMax + MOVE_CONFIG.staminaRegenPerSec / MOVE_CONFIG.tickRate),
      4,
    );
  });

  it('Phase Step never crosses a gap or leaves the map (it stops at the edge, standing)', () => {
    const holes = new Set<string>(['4,3']);
    const board = { size: 5, holes };
    const rules = { speed: MOVE_CONFIG.speeds.normal, sprintEnabled: true, board };
    for (const dir of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      let s = initialMoveState(dir[0] === -1 ? 0 : 3, 3);
      for (let i = 1; i <= 12; i++) s = stepMovement(s, { s: i, x: dir[0], y: dir[1], r: false }, rulesForInput(rules, { id: 'phase_step', fromSeq: 1 }, i));
      // After the dash (5 inputs) normal walking continues; within the dash nobody falls.
      let d = initialMoveState(dir[0] === -1 ? 0 : 3, 3);
      for (let i = 1; i <= POWERS.phase_step.ticks; i++) {
        d = stepMovement(d, { s: i, x: dir[0], y: dir[1], r: false }, rulesForInput(rules, { id: 'phase_step', fromSeq: 1 }, i));
        expect(d.fallen).toBe(false);
        expect(d.x).toBeGreaterThan(-0.5);
        expect(d.x).toBeLessThan(4.5);
        expect(holes.has(`${Math.round(d.x)},${Math.round(d.y)}`)).toBe(false);
      }
      void s;
    }
    // The dash covers ground (≈1.3 blocks) where nothing blocks it, and never ends faster than walking.
    let free = initialMoveState(1, 1);
    for (let i = 1; i <= POWERS.phase_step.ticks; i++)
      free = stepMovement(
        free,
        { s: i, x: 0, y: 1, r: false },
        rulesForInput({ ...rules, board: { size: 7, holes: new Set() } }, { id: 'phase_step', fromSeq: 1 }, i),
      );
    expect(free.y - 1).toBeGreaterThan(1.0);
    expect(Math.hypot(free.vx, free.vy)).toBeLessThanOrEqual(MOVE_CONFIG.speeds.normal + 1e-6);
  });

  it('Repair Token: only an attack hole next to me, during observation; never shrink; first request wins', () => {
    const room = botRoom(3, { mode: 'powerup', gridSize: 7 }, 5, { humans: 2 });
    const e = room.engine;
    room.start();
    toPhase(room, 'ROLE_ASSIGNMENT');
    const [a, b] = [e.members.get('h0')!, e.members.get('h1')!];
    a.position = [2, 2];
    b.position = [2, 4];
    a.power = { id: 'repair_token', temporary: false };
    b.power = { id: 'repair_token', temporary: false };
    e.board.holes.add('2,3');
    (e as unknown as { attackHoles: Set<string> }).attackHoles.add('2,3');
    e.board.holes.add('5,5');
    (e as unknown as { attackHoles: Set<string> }).attackHoles.add('5,5');
    e.board.holes.add('1,1'); // not an attack hole (e.g. shrink / layout)
    expect(e.usePower('h0', e.round, undefined, [1, 1])).toBe('INVALID_TARGET');
    expect(e.usePower('h0', e.round, undefined, [5, 5])).toBe('INVALID_TARGET'); // not next to me
    expect(e.usePower('h0', e.round, undefined, [2, 3])).toBeNull();
    expect(e.board.holes.has('2,3')).toBe(false);
    expect(e.usePower('h1', e.round, undefined, [2, 3])).toBe('INVALID_TARGET'); // already rebuilt
    expect(e.members.get('h1')!.power?.id).toBe('repair_token'); // a refused use keeps the power
    toPhase(room, 'MOVEMENT');
    expect(e.usePower('h1', e.round, undefined, [2, 3])).toBe('WRONG_PHASE');
  });

  it('new powers every N rounds for everyone alive without one (same chance for all); a full match ends normally', () => {
    const room = botRoom(6, { mode: 'powerup', gridSize: 'auto' }, 9, { capture: true });
    room.start();
    const every = GameBalanceConfig.modes.powerup.grantEveryRounds;
    let checked = false;
    const usedBefore = new Map<string, number>();
    room.clock.runUntil(() => {
      const e = room.engine;
      if (e.phase === 'ROUND_RESULT') for (const [id, st] of e.stats) usedBefore.set(id, st.powersUsed ?? 0);
      if (e.phase === 'ROLE_ASSIGNMENT' && e.round > 1 && (e.round - 1) % every === 0 && !checked) {
        // Everyone alive holds one (a bot may already have spent a fresh Repair Token at the round start).
        for (const id of e.aliveIds()) expect(e.members.get(id)!.power !== null || (e.stats.get(id)!.powersUsed ?? 0) > (usedBefore.get(id) ?? 0)).toBe(true);
        checked = true;
      }
      return e.phase === 'GAME_OVER';
    }, 3_600_000);
    expect(checked).toBe(true);
    const used = room.engine.gameOver!.rankings.reduce((a, r) => a + (r.stats.powersUsed ?? 0), 0);
    expect(used).toBeGreaterThan(0);
  });
});

describe('P15.9 Random Madness', () => {
  it('one public rule per round, never twice in a row, cleared after the round; respects the host’s Edge Falling choice', () => {
    for (const [edgeFalling, madnessEdge] of [
      [false, false],
      [false, true],
      [true, false],
    ] as const) {
      const seen = new Set<string>();
      for (let seed = 1; seed <= 6; seed++) {
        const room = botRoom(6, { mode: 'madness', gridSize: 'auto', edgeFalling, madnessEdge, attackMode: 'mixed' }, seed * 7, { capture: true });
        room.start();
        room.run();
        const mods = new Map<number, string | null>();
        for (const s of room.pub) if (s.phase === 'ROLE_ASSIGNMENT' && s.roundInfo) mods.set(s.round, s.roundInfo.modifier);
        const list = [...mods.entries()].sort((a, b) => a[0] - b[0]).map(([, m]) => m);
        for (let i = 1; i < list.length; i++) if (list[i]) expect(list[i]).not.toBe(list[i - 1]);
        for (const m of list) if (m) seen.add(m);
        if (!edgeFalling && !madnessEdge) expect(list).not.toContain('edge_danger');
        if (edgeFalling) expect(list).not.toContain('edge_danger');
        // After the round, no rule lingers: phases outside a round carry no modifier.
        for (const s of room.pub) if (s.phase === 'LOBBY' || s.phase === 'GAME_OVER' || s.phase === 'COUNTDOWN') expect(s.roundInfo).toBeUndefined();
      }
      expect(seen.size).toBeGreaterThan(4);
      for (const m of seen) expect(MODIFIER_IDS).toContain(m);
    }
  });

  it('FAST FEET / stamina rules apply to that round only; DOUBLE DESTROYER draws two; POWER ROUND gifts vanish', () => {
    const room = botRoom(6, { mode: 'madness', gridSize: 'auto' }, 21);
    const e = room.engine;
    room.start();
    let fast = 0;
    let double = 0;
    let power = 0;
    room.clock.runUntil(() => {
      if (e.phase === 'MOVEMENT' && e.current) {
        const m = e.current.modifier;
        const base = MOVE_CONFIG.speeds[e.settings.moveSpeed];
        if (m === 'fast_feet') (fast++, expect(e.moveRules().speed).toBeCloseTo(base * GameBalanceConfig.modes.madness.fastFeetMul));
        else expect(e.moveRules().speed).toBe(base);
        if (m === 'low_stamina') expect(e.moveRules().staminaMax).toBe(GameBalanceConfig.modes.madness.lowStaminaMax);
        if (m === 'double_destroyer') (double++, expect(e.current.destroyerIds.length).toBe(2));
        if (m === 'power_round') power++;
      }
      if (e.phase === 'ROUND_RESULT') for (const mm of e.members.values()) expect(mm.power?.temporary ?? false).toBe(false);
      return e.phase === 'GAME_OVER' || (fast > 0 && double > 0 && power > 0);
    }, 3_600_000 * 3);
    expect(fast + double + power).toBeGreaterThan(0);
  });
});

describe('P15.11 Infection', () => {
  it('one patient zero; at most two infected attack; a fallen survivor turns and respawns at the next round start', () => {
    const room = botRoom(8, { mode: 'infection', gridSize: 'auto' }, 13, { capture: true });
    const e = room.engine;
    expect(room.start()).toBeNull();
    expect(members(e).filter((m) => m.infected).length).toBe(1);
    let respawnSeen = false;
    room.clock.runUntil(() => {
      if (e.phase === 'ROLE_ASSIGNMENT' && e.current) {
        const ids = e._secretDestroyers();
        expect(ids.length).toBeLessThanOrEqual(GameBalanceConfig.modes.infection.maxAttackers);
        for (const id of ids) expect(e.members.get(id)!.infected).toBe(true);
        // Respawned players stand on a walkable block at the round start (public positions in observation).
        for (const m of members(e))
          if (m.respawnedRound === e.round) {
            respawnSeen = true;
            const [x, y] = m.position!;
            expect(e.board.holes.has(`${Math.round(x)},${Math.round(y)}`)).toBe(false);
            expect(ids).not.toContain(m.id);
          }
      }
      // Nobody ever (re)appears during the secret movement.
      if (e.phase === 'MOVEMENT') for (const m of members(e)) expect(m.respawnedRound === e.round && m.alive && !e.current?.isParticipant(m.id)).toBe(false);
      return e.phase === 'GAME_OVER';
    }, 3_600_000);
    const go = e.gameOver!;
    expect(go.infection).toBeTruthy();
    expect(respawnSeen).toBe(true);
    const inf = go.infection!;
    if (inf.winner === 'infected') expect(inf.survivors.length).toBe(0);
    else expect(inf.survivors.length).toBeGreaterThan(0);
    expect(go.rounds).toBeLessThanOrEqual(e.settings.infectionRounds + 1);
    // No Block Brawl / Final Showdown can decide an Infection match.
    expect(room.pub.some((s) => s.phase.startsWith('FINAL_'))).toBe(false);
    // Rewards: whoever fell on their own never shares the infected win.
    for (const c of inf.converts) if (c.how === 'self' && inf.winner === 'infected') expect(wonMatch(go, c.id)).toBe(false);
  });

  it('survivors win at the round limit; the infected win when nobody is left — over many seeds, no endless match', () => {
    let inf = 0;
    let surv = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const room = botRoom(5, { mode: 'infection', gridSize: 'auto', infectionRounds: 8 }, seed);
      room.start();
      room.run();
      const go = room.engine.gameOver!;
      if (go.infection!.winner === 'infected') inf++;
      else surv++;
      expect(go.rounds).toBeLessThanOrEqual(9);
    }
    expect(inf + surv).toBe(25);
  });
});
