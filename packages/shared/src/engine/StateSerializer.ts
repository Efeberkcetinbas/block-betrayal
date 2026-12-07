/**
 * The ONLY place where engine state is turned into network payloads.
 *
 * Security contract:
 *  - toPublic() never contains the destroyer identity, any target before DESTRUCTION,
 *    or any live position during MOVEMENT (players keep their last revealed position until
 *    REVEAL). Destroyer history is only part of GAME_OVER.
 *  - toPrivate() contains secrets for exactly one player (their own role/targets).
 *  - Live movement snapshots (GameEngine.moveSnapshot) go to their owner only.
 */
import type { Phase, PrivateState, PublicPlayer, PublicRoomState, ShowdownState } from '../types';
import { SHOWDOWN } from '../showdown';
import type { GameEngine } from './GameEngine';

/** FREEZE is deliberately excluded: positions are locked but not yet public. */
/** Rounds of history sent with every public state (traffic). */
const PUBLIC_HISTORY = 8;
const REVEAL_VISIBLE: Phase[] = ['REVEAL', 'DANGER', 'COLLAPSE', 'ROUND_RESULT'];
const DESTRUCTION_VISIBLE: Phase[] = ['DANGER', 'COLLAPSE', 'ROUND_RESULT'];
const ROLE_VISIBLE: Phase[] = ['ROLE_ASSIGNMENT', 'MOVEMENT', 'FREEZE', 'REVEAL', 'DANGER', 'COLLAPSE', 'ROUND_RESULT'];

const FINAL_PHASES: Phase[] = ['FINAL_COUNTDOWN', 'FINAL_DUEL', 'FINAL_RESULT'];

/** The duel is fully public (both players are visible to everyone); pending window presses are not sent. */
function showdownOf(engine: GameEngine): ShowdownState {
  const d = engine.duel!;
  return {
    cell: [d.cell[0], d.cell[1]],
    a: d.a.id,
    b: d.b.id,
    presses: [d.a.presses, d.b.presses],
    offset: d.offset,
    leadToWin: d.leadToWin,
    maxPressRate: SHOWDOWN.maxPressRate,
    duelEndsAt: d.startedAt === null ? null : d.startedAt + engine.duelMs(),
    result: d.result ? { winnerId: d.result.winnerId, reason: d.result.reason } : null,
  };
}

export const StateSerializer = {
  toPublic(engine: GameEngine, now: number): PublicRoomState {
    const cur = engine.current;
    const aliveIds = engine.aliveIds();
    const players: PublicPlayer[] = [...engine.members.values()]
      .sort((a, b) => a.joinOrder - b.joinOrder)
      .map((m) => ({
        id: m.id,
        name: m.name,
        color: m.color,
        isBot: m.isBot,
        isHost: m.id === engine.hostId,
        connected: m.connected,
        inMatch: m.inMatch,
        alive: m.alive,
        position: m.position ? [m.position[0], m.position[1]] : null,
        lobbyReady: m.lobbyReady,
        eliminatedRound: m.eliminatedRound,
      }));

    const outcome = cur?.outcome ?? null;

    return {
      code: engine.code,
      hostId: engine.hostId,
      settings: { ...engine.settings },
      phase: engine.phase,
      round: engine.round,
      phaseEndsAt: engine.phaseEndsAt,
      phaseDuration: engine.phaseDuration,
      serverNow: now,
      mapId: engine.board.mapId,
      gridSize: engine.board.size,
      holes: [...engine.board.holes].sort(),
      players,
      aliveCount: aliveIds.length,
      attackType: cur?.attackType ?? 'single',
      moveSecondsThisRound: cur?.moveSeconds ?? engine.settings.moveSeconds,
      suddenDeath: engine.suddenDeathActive,
      shrink: cur && engine.isRoundPhase() ? cur.shrink.map((c) => [c[0], c[1]] as const) : [],
      targetLockAt: engine.phase === 'MOVEMENT' ? engine.targetLockAt : null,
      matchStartedAt: engine.matchStartedAt,
      // Clients only show recent rounds (spectator panel: last 6); full history is in the game-over data.
      history: structuredClone(engine.history.slice(-PUBLIC_HISTORY)),
      // Presentation data: the effect id from REVEAL on, the round's moments only at ROUND_RESULT.
      effect: cur?.effect && REVEAL_VISIBLE.includes(engine.phase) ? { ...cur.effect } : null,
      moments: cur && engine.phase === 'ROUND_RESULT' ? structuredClone(cur.moments) : [],
      reveal: outcome && REVEAL_VISIBLE.includes(engine.phase) ? structuredClone(outcome.reveal) : null,
      destruction: outcome && DESTRUCTION_VISIBLE.includes(engine.phase) ? structuredClone(outcome.destruction) : null,
      gameOver: engine.phase === 'GAME_OVER' && engine.gameOver ? structuredClone(engine.gameOver) : null,
      matchId: engine.matchId,
      showdown: engine.duel && FINAL_PHASES.includes(engine.phase) ? showdownOf(engine) : null,
    };
  },

  toPrivate(engine: GameEngine, playerId: string): PrivateState {
    const cur = engine.current;
    const m = engine.members.get(playerId);
    const participates = !!(cur && m && m.inMatch && cur.isParticipant(playerId) && ROLE_VISIBLE.includes(engine.phase));
    const isDestroyer = participates && cur!.destroyerId === playerId;
    return {
      playerId,
      round: engine.round,
      role: participates ? (isDestroyer ? 'destroyer' : 'runner') : null,
      attackType: isDestroyer ? cur!.attackType : null,
      target: isDestroyer && cur!.target ? structuredClone(cur!.target) : null,
    };
  },
};
