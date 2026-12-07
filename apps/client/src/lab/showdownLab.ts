import { C2S, Duel, SHOWDOWN, type AckResult, type MapId, type PublicRoomState, type ShowdownState } from '@bb/shared';
import { useGame } from '../store/game';
import type { Transport } from '../net/transport';

/**
 * Polish Lab — Final Showdown preview on the REAL shared duel model (`Duel`), locally: the intro,
 * 3-2-1-FIGHT, manual PUSH (SPACE / button, through the same `pushOnce()` path as a match), a dummy
 * opponent pressing at a chosen rate, the timer, push-off / time-out / draw and the result.
 * Dev only: the "transport" below only accepts `final:push` and talks to this local duel.
 */
let timers: ReturnType<typeof setTimeout>[] = [];
let duel: Duel | null = null;

export function stopShowdownLab() {
  timers.forEach(clearTimeout);
  timers = [];
  duel = null;
  if (useGame.getState().transport?.kind === 'practice' && (useGame.getState().transport as { lab?: boolean }).lab) useGame.setState({ transport: null });
}

export interface ShowdownLabOptions {
  mapId: MapId;
  gridSize: number;
  /** Dummy opponent presses / s (0 = idle). */
  opponentRate: number;
  duelMs?: number;
  introMs?: number;
  /** Start straight in the duel at this offset (e.g. 0.8 to see the edge panic). */
  startLead?: number;
  /** Force a tie (both press identically) to preview the draw. */
  tie?: boolean;
}

export function startShowdownLab(base: PublicRoomState, o: ShowdownLabOptions) {
  stopShowdownLab();
  const introMs = o.introMs ?? SHOWDOWN.introMs;
  const duelMs = o.duelMs ?? SHOWDOWN.duelMs;
  const c = Math.floor(o.gridSize / 2);
  const cell = [c, c] as const;
  const holes: string[] = [];
  for (let x = 0; x < o.gridSize; x++) for (let y = 0; y < o.gridSize; y++) if (x !== c || y !== c) holes.push(`${x},${y}`);
  const d = new Duel(cell, 'me', 'p1');
  duel = d;
  let oppSeq = 0;
  let room: PublicRoomState = {
    ...base,
    holes,
    round: 9,
    aliveCount: 2,
    players: base.players.slice(0, 2).map((p) => ({ ...p, alive: true, eliminatedRound: null })),
  };

  const view = (): ShowdownState => ({
    cell: [cell[0], cell[1]],
    a: 'me',
    b: 'p1',
    presses: [d.a.presses, d.b.presses],
    offset: d.offset,
    leadToWin: d.leadToWin,
    maxPressRate: SHOWDOWN.maxPressRate,
    duelEndsAt: d.startedAt === null ? null : d.startedAt + duelMs,
    result: d.result ? { winnerId: d.result.winnerId, reason: d.result.reason } : null,
  });
  const publish = (phase: PublicRoomState['phase'] | null, duration?: number) => {
    const now = Date.now();
    const [pa, pb] = d.positions();
    room = {
      ...room,
      ...(phase ? { phase, phaseDuration: duration ?? 0, phaseEndsAt: duration ? now + duration : null } : {}),
      serverNow: now,
      showdown: view(),
      players: room.players.map((p) => ({ ...p, position: p.id === 'me' ? pa : pb, alive: d.result?.loserId === p.id ? false : p.alive })),
    };
    useGame.setState({ room, clockOffset: 0, ...(phase ? { phaseStartLocal: now } : {}) });
  };

  const transport: Transport & { lab: true } = {
    kind: 'practice',
    lab: true,
    request: async <T,>() => ({ ok: true, data: null }) as AckResult<T>,
    send(event: string, payload: unknown) {
      if (event !== C2S.push || duel !== d) return;
      d.press('me', (payload as { seq: number }).seq, Date.now());
    },
    close() {},
  };
  useGame.setState({ transport, playerId: 'me', mode: 'practice', priv: { playerId: 'me', round: 9, role: null, attackType: null, target: null } });

  const finish = () => {
    timers.forEach(clearTimeout);
    timers = [];
    publish('FINAL_RESULT', SHOWDOWN.resultMs);
  };
  const window = () => {
    if (duel !== d) return;
    const now = Date.now();
    const exp = (o.tie ? 5 : o.opponentRate) * (d.windowMs / 1000);
    const n = Math.floor(exp) + (Math.random() < exp % 1 ? 1 : 0);
    for (let i = 0; i < n; i++) d.press('p1', ++oppSeq, now);
    if (o.tie) for (let i = 0; i < n; i++) d.press('me', 100_000 + oppSeq * 10 + i, now);
    d.evaluate(now);
    if (d.result) return finish();
    publish(null);
    timers.push(setTimeout(window, d.windowMs));
  };
  const beginDuel = () => {
    d.start(Date.now());
    if (o.startLead) {
      const lead = Math.round(Math.abs(o.startLead) * d.leadToWin);
      if (o.startLead > 0) d.a.presses = lead;
      else d.b.presses = lead;
      d.offset = o.startLead;
    }
    publish('FINAL_DUEL', duelMs + SHOWDOWN.lateGraceMs);
    timers.push(setTimeout(window, d.windowMs));
    timers.push(
      setTimeout(() => {
        if (duel !== d || d.result) return;
        d.finish(Date.now());
        finish();
      }, duelMs + SHOWDOWN.lateGraceMs),
    );
  };
  if (introMs > 0) {
    publish('FINAL_COUNTDOWN', introMs);
    timers.push(setTimeout(beginDuel, introMs));
  } else beginDuel();
}
