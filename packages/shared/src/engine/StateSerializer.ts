/**
 * The ONLY place where engine state is turned into network payloads.
 *
 * Security contract:
 *  - toPublic() never contains the destroyer identity, any target before DESTRUCTION,
 *    or any planned path before REVEAL. Destroyer history is only part of GAME_OVER.
 *  - toPrivate() contains secrets for exactly one player (their own role/plan).
 */
import type { Phase, PrivateState, PublicPlayer, PublicRoomState } from '../types';
import type { GameEngine } from './GameEngine';

const REVEAL_VISIBLE: Phase[] = ['REVEAL', 'DESTRUCTION', 'ELIMINATION', 'ROUND_RESULT'];
const DESTRUCTION_VISIBLE: Phase[] = ['DESTRUCTION', 'ELIMINATION', 'ROUND_RESULT'];
const ROLE_VISIBLE: Phase[] = ['ROLE_ASSIGNMENT', 'PLANNING', 'LOCKED', 'REVEAL', 'DESTRUCTION', 'ELIMINATION', 'ROUND_RESULT'];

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
    const readyCount =
      engine.phase === 'LOBBY'
        ? players.filter((p) => p.lobbyReady).length
        : engine.phase === 'PLANNING' && cur
          ? cur.lockedCount(aliveIds)
          : aliveIds.length;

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
      readyCount,
      aliveCount: aliveIds.length,
      targetsThisRound: cur?.maxTargets ?? 1,
      planningSecondsThisRound: cur?.planningSeconds ?? engine.settings.planningSeconds,
      reveal: outcome && REVEAL_VISIBLE.includes(engine.phase) ? structuredClone(outcome.reveal) : null,
      destruction: outcome && DESTRUCTION_VISIBLE.includes(engine.phase) ? structuredClone(outcome.destruction) : null,
      gameOver: engine.phase === 'GAME_OVER' && engine.gameOver ? structuredClone(engine.gameOver) : null,
      matchId: engine.matchId,
    };
  },

  toPrivate(engine: GameEngine, playerId: string): PrivateState {
    const cur = engine.current;
    const m = engine.members.get(playerId);
    const participates = !!(cur && m && m.inMatch && cur.isParticipant(playerId) && ROLE_VISIBLE.includes(engine.phase));
    const plan = participates ? cur!.plans.get(playerId)! : null;
    const isDestroyer = participates && cur!.destroyerId === playerId;
    return {
      playerId,
      round: engine.round,
      role: participates ? (isDestroyer ? 'destroyer' : 'runner') : null,
      path: plan ? plan.path.map((c) => [c[0], c[1]] as const) : [],
      targets: plan && isDestroyer ? plan.targets.map((c) => [c[0], c[1]] as const) : [],
      locked: plan?.locked ?? false,
      maxTargets: isDestroyer ? cur!.maxTargets : 0,
    };
  },
};
