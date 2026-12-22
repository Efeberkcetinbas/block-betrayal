/**
 * Server-side cost measurement on the real GameEngine (virtual clock, real CPU time):
 *  - simulation tick duration (MOVEMENT, 20 Hz) and phase-transition handler duration
 *  - bytes per client per second (JSON payload size; Socket.IO framing adds a few bytes per message)
 * Usage: npx tsx tools/measure-server.ts [--matches 20] [--players 10] [--mode classic|chaos|team|…] [--team-size 5]
 */
import { performance } from 'node:perf_hooks';
import { GameEngine, LookDelta, roomPatch, type PublicRoomState, type Scheduler, type TimerHandle } from '../packages/shared/src/index';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
};
const MATCHES = Number(arg('matches', '20'));
const PLAYERS = Number(arg('players', '10'));
/** P15: any game mode (Classic sends no mode field, exactly like the client). */
const MODE = arg('mode', 'classic');
const TEAM_SIZE = Number(arg('team-size', String(Math.floor(PLAYERS / 2))));
const modeSettings = MODE === 'classic' ? {} : { mode: MODE, ...(MODE === 'team' ? { teamSize: TEAM_SIZE } : {}) };

const tickMs: number[] = [];
const phaseMs: number[] = [];
let movementMs = 0;
let publicBytesInMovement = 0;
let publicBytesTotal = 0;
let publicMsgs = 0;
/** P14.12: the same broadcasts as sent on the wire (unchanged looks omitted, see LookDelta). */
let publicBytesWire = 0;
/** P15.19: the same for P15 clients (brawl windows sent as patches). */
let publicBytesP15 = 0;
let patchMsgs = 0;
let privateBytes = 0;
let moveBytes = 0;
let moveMsgs = 0;
let matchMs = 0;

class TimedClock implements Scheduler {
  t = 0;
  private q: { at: number; fn: () => void; id: number }[] = [];
  private n = 0;
  phase = () => 'LOBBY';
  now = () => this.t;
  setTimeout = (fn: () => void, ms: number) => {
    const id = ++this.n;
    this.q.push({ at: this.t + ms, fn, id });
    return id as unknown as TimerHandle;
  };
  clearTimeout = (h: TimerHandle) => {
    this.q = this.q.filter((x) => x.id !== (h as unknown as number));
  };
  runUntil(done: () => boolean, maxMs: number) {
    while (!done() && this.t < maxMs) {
      this.q.sort((a, b) => a.at - b.at);
      const next = this.q.shift();
      if (!next) break;
      const dt = next.at - this.t;
      const wasMoving = this.phase() === 'MOVEMENT';
      if (wasMoving) movementMs += dt;
      this.t = next.at;
      const t0 = performance.now();
      next.fn();
      const spent = performance.now() - t0;
      // 50 ms callbacks during MOVEMENT are the simulation tick; the rest are phase handlers.
      if (wasMoving && this.phase() === 'MOVEMENT') tickMs.push(spent);
      else phaseMs.push(spent);
    }
  }
}

let seed = 777;
const rng = (max: number) => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return max <= 1 ? 0 : seed % max;
};

for (let m = 0; m < MATCHES; m++) {
  const clock = new TimedClock();
  let phase = 'LOBBY';
  clock.phase = () => phase;
  const delta = new LookDelta();
  let lastWire: PublicRoomState | null = null;
  const engine = new GameEngine({
    code: 'MEAS',
    settings: { gridSize: 'auto', map: 'grass', suddenDeath: true, moveSeconds: 0, ...modeSettings } as never,
    scheduler: clock,
    rng,
    output: {
      toAll: (s: PublicRoomState) => {
        phase = s.phase;
        const b = JSON.stringify(s).length;
        publicBytesTotal += b;
        const wire = delta.strip(s);
        const wb = JSON.stringify(wire).length;
        publicBytesWire += wb;
        const patch = lastWire && lastWire.phase === 'FINAL_DUEL' && wire.phase === 'FINAL_DUEL' && wire.round === lastWire.round ? roomPatch(lastWire, wire) : null;
        publicBytesP15 += patch ? JSON.stringify(patch).length : wb;
        if (patch) patchMsgs++;
        lastWire = wire;
        publicMsgs++;
        if (s.phase === 'MOVEMENT') publicBytesInMovement += b;
      },
      toPlayer: (_id, p) => {
        privateBytes += JSON.stringify(p).length;
      },
      toPlayerMove: (_id, snap) => {
        moveBytes += JSON.stringify(snap).length;
        moveMsgs++;
      },
    },
  });
  // One human (receives own snapshots) + bots. The human just stands still.
  engine.addMember('human', 'Human', false);
  for (let i = 1; i < PLAYERS; i++) engine.addMember(`bot-${i}`, `BOT ${i}`, true);
  engine.startMatch('human');
  // A tournament keeps going after a GAME_OVER: stop at its end (the last match's results).
  clock.runUntil(() => engine.phase === 'GAME_OVER' && (MODE !== 'tournament' || !!engine.tournamentState()?.done), 3_600_000);
  matchMs += clock.t;
  engine.dispose?.();
}

const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0;
};
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const f = (n: number) => n.toFixed(3);
const sec = matchMs / 1000;
console.log(
  `# Server measurement — ${MATCHES} ${MODE === 'tournament' ? 'tournaments' : 'matches'} × ${PLAYERS} players (1 human + ${PLAYERS - 1} bots), mode ${MODE}${MODE === 'team' ? ` ${TEAM_SIZE}v${TEAM_SIZE}` : ''}, Node ${process.version}`,
);
console.log(`simulation tick (MOVEMENT): n=${tickMs.length} avg ${f(avg(tickMs))} ms · p99 ${f(q(tickMs, 0.99))} ms · max ${f(Math.max(...tickMs))} ms (budget 50 ms)`);
console.log(`phase handlers: n=${phaseMs.length} avg ${f(avg(phaseMs))} ms · p99 ${f(q(phaseMs, 0.99))} ms · max ${f(Math.max(...phaseMs))} ms`);
console.log(`public state: ${publicMsgs} msgs, avg ${(publicBytesTotal / publicMsgs).toFixed(0)} B/msg, ${(publicBytesTotal / sec).toFixed(0)} B/s per client over the match`);
console.log(`public state on the wire (P14.12 look delta): avg ${(publicBytesWire / publicMsgs).toFixed(0)} B/msg, ${(publicBytesWire / sec).toFixed(0)} B/s per client (newcomers get one full state)`);
console.log(`P15 clients (P15.19 brawl patches): ${patchMsgs} of ${publicMsgs} msgs as patches, ${(publicBytesP15 / sec).toFixed(0)} B/s per client`);
console.log(`public state during MOVEMENT: ${(publicBytesInMovement / (movementMs / 1000)).toFixed(1)} B/s per client`);
console.log(`own movement snapshots: ${(moveBytes / Math.max(1, moveMsgs)).toFixed(0)} B/msg, ${(moveBytes / (movementMs / 1000)).toFixed(0)} B/s for a moving player`);
console.log(`private state: ${(privateBytes / sec).toFixed(1)} B/s`);
