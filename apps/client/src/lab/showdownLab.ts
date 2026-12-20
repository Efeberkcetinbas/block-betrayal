import { Brawl, C2S, SHOWDOWN, type AckResult, type MapId, type PublicRoomState } from '@bb/shared';
import { useGame } from '../store/game';
import type { Transport } from '../net/transport';
import { labBrawlKills } from './royaleLab';

/**
 * Polish Lab — Block Brawl / Final Showdown preview on the REAL shared model (`Brawl`, 2–10 fighters), locally:
 * the intro, 3-2-1-FIGHT, manual PUSH (SPACE / button, through the same `pushOnce()` path as a match), dummy
 * rivals pressing at chosen rates, the clock, interval eliminations, tie-breaks, the switch to the duel,
 * push-off / time-out / draw and the result. Dev only: the "transport" below only accepts `final:push` and
 * talks to this local brawl.
 */
let timers: ReturnType<typeof setTimeout>[] = [];
let brawl: Brawl | null = null;

export function stopShowdownLab() {
  timers.forEach(clearTimeout);
  timers = [];
  brawl = null;
  if (useGame.getState().transport?.kind === 'practice' && (useGame.getState().transport as { lab?: boolean }).lab) useGame.setState({ transport: null });
}

export interface ShowdownLabOptions {
  mapId: MapId;
  gridSize: number;
  /** Dummy rival presses / s (0 = idle). With `spread`, rivals get rate − spread … rate + spread. */
  opponentRate: number;
  /** Fighters including me (2–10). */
  fighters?: number;
  /** Local Block Brawl (survivor stays in the match) instead of the final. */
  local?: boolean;
  /** Rival press-rate spread (presses/s), so the weakest differs. */
  spread?: number;
  duelMs?: number;
  introMs?: number;
  /** Start straight in the duel at this offset (2 fighters; e.g. −0.75 to see the edge panic). */
  startLead?: number;
  /** Force a tie (everybody presses identically) to preview the draw / tie-break. */
  tie?: boolean;
}

const rand = (max: number) => Math.floor(Math.random() * max);

export function startShowdownLab(base: PublicRoomState, o: ShowdownLabOptions) {
  stopShowdownLab();
  const n = Math.max(2, Math.min(10, o.fighters ?? 2));
  const introMs = o.introMs ?? (o.local ? SHOWDOWN.localIntroMs : SHOWDOWN.introMs);
  const c = Math.floor(o.gridSize / 2);
  const cell = [c, c] as const;
  const holes: string[] = [];
  for (let x = 0; x < o.gridSize; x++) for (let y = 0; y < o.gridSize; y++) if (x !== c || y !== c) holes.push(`${x},${y}`);
  const players = base.players.slice(0, n).map((p) => ({ ...p, alive: true, eliminatedRound: null }));
  const ids = players.map((p) => p.id);
  const b = new Brawl(`lab-${Date.now()}`, [cell[0], cell[1]], ids, { final: !o.local, rng: rand, durationMs: o.duelMs });
  brawl = b;
  const rates = new Map(ids.slice(1).map((id, i) => [id, o.tie ? 5 : Math.max(0, o.opponentRate + (n > 2 ? ((o.spread ?? 3) * (2 * i - (n - 2))) / Math.max(1, n - 2) : 0))]));
  const seqs = new Map<string, number>();
  let room: PublicRoomState = { ...base, holes, round: 9, aliveCount: n, players, brawls: [] };

  const publish = (phase: PublicRoomState['phase'] | null, duration?: number) => {
    const now = Date.now();
    const pos = b.positions();
    const out = new Set(b.eliminations.map((e) => e.id));
    room = {
      ...room,
      ...(phase ? { phase, phaseDuration: duration ?? 0, phaseEndsAt: duration ? now + duration : null } : {}),
      serverNow: now,
      brawls: [{ ...b.state(), kills: labBrawlKills(b.eliminations, room.players, b.id) }],
      aliveCount: n - out.size,
      players: room.players.map((p) => ({ ...p, position: pos.get(p.id) ?? p.position, alive: !out.has(p.id) })),
    };
    useGame.setState({ room, clockOffset: 0, ...(phase ? { phaseStartLocal: now } : {}) });
  };

  const transport: Transport & { lab: true } = {
    kind: 'practice',
    lab: true,
    request: async <T,>() => ({ ok: true, data: null }) as AckResult<T>,
    send(event: string, payload: unknown) {
      if (event !== C2S.push || brawl !== b) return;
      b.press('me', (payload as { seq: number }).seq, Date.now());
    },
    close() {},
  };
  useGame.setState({ transport, playerId: 'me', mode: 'practice', priv: { playerId: 'me', round: 9, role: null, attackType: null, target: null } });

  const finish = () => {
    timers.forEach(clearTimeout);
    timers = [];
    publish('FINAL_RESULT', o.local ? SHOWDOWN.localResultMs : SHOWDOWN.resultMs);
  };
  const window = () => {
    if (brawl !== b) return;
    const now = Date.now();
    for (const f of b.active()) {
      if (f.id === 'me' && !o.tie) continue;
      const exp = (rates.get(f.id) ?? 5) * (b.windowMs / 1000);
      const k = Math.floor(exp) + (Math.random() < exp % 1 ? 1 : 0);
      for (let i = 0; i < k; i++) {
        const s = (seqs.get(f.id) ?? 100_000) + 1;
        seqs.set(f.id, s);
        b.press(f.id, s, now);
      }
    }
    b.tick(now);
    if (b.result) return finish();
    publish(null);
    timers.push(setTimeout(window, b.windowMs));
  };
  const beginDuel = () => {
    b.start(Date.now());
    if (o.startLead && b.duel) {
      const lead = Math.round(Math.abs(o.startLead) * b.duel.leadToWin);
      if (o.startLead > 0) b.duel.a.presses = lead;
      else b.duel.b.presses = lead;
      b.duel.offset = o.startLead;
    }
    const total = b.durationMs + 2 * SHOWDOWN.tiebreakMs + SHOWDOWN.lateGraceMs + 500;
    publish('FINAL_DUEL', total);
    timers.push(setTimeout(window, b.windowMs));
    timers.push(
      setTimeout(() => {
        if (brawl !== b || b.result) return;
        b.forceEnd(Date.now());
        finish();
      }, total),
    );
  };
  if (introMs > 0) {
    publish('FINAL_COUNTDOWN', introMs);
    timers.push(setTimeout(beginDuel, introMs));
  } else beginDuel();
}
