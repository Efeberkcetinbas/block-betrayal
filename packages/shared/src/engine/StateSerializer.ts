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
import type { Phase, PrivateState, PublicPlayer, PublicRoomState } from '../types';
import type { GameEngine } from './GameEngine';
import { DEFAULT_KILL_FX, killFxOfLook, publicLook } from '../cosmetics/kill';
import { attackSize } from '../attacks';
import { POWERS } from '../powers';

/** FREEZE is deliberately excluded: positions are locked but not yet public. */
/** Rounds of history sent with every public state (traffic). */
const PUBLIC_HISTORY = 8;
const REVEAL_VISIBLE: Phase[] = ['REVEAL', 'DANGER', 'COLLAPSE', 'ROUND_RESULT'];
const DESTRUCTION_VISIBLE: Phase[] = ['DANGER', 'COLLAPSE', 'ROUND_RESULT'];
const ROLE_VISIBLE: Phase[] = ['ROLE_ASSIGNMENT', 'MOVEMENT', 'FREEZE', 'REVEAL', 'DANGER', 'COLLAPSE', 'ROUND_RESULT'];

const FINAL_PHASES: Phase[] = ['FINAL_COUNTDOWN', 'FINAL_DUEL', 'FINAL_RESULT'];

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
        // The kill effect slot is never public: an effect seen on a victim must not identify its owner.
        ...(m.look ? { look: publicLook(m.look) } : {}),
        // P15 (public by design): the team, and whether a player is infected — never who attacks.
        ...(m.team ? { team: m.team } : {}),
        ...(m.infected !== undefined && m.inMatch ? { infected: m.infected } : {}),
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
      ...(engine.phase === 'LOBBY' || engine.phase === 'GAME_OVER' ? { emotes: engine.recentEmotes() } : {}),
      // Presentation data: the effect id from REVEAL on, the round's moments only at ROUND_RESULT.
      effect: cur?.effect && REVEAL_VISIBLE.includes(engine.phase) ? { ...cur.effect } : null,
      moments: cur && engine.phase === 'ROUND_RESULT' ? structuredClone(cur.moments) : [],
      reveal: outcome && REVEAL_VISIBLE.includes(engine.phase) ? structuredClone(outcome.reveal) : null,
      destruction: outcome && DESTRUCTION_VISIBLE.includes(engine.phase) ? structuredClone(outcome.destruction) : null,
      gameOver: engine.phase === 'GAME_OVER' && engine.gameOver ? structuredClone(engine.gameOver) : null,
      matchId: engine.matchId,
      brawls: FINAL_PHASES.includes(engine.phase) ? engine.brawls.map((b) => engine.publicBrawl(b)) : [],
      // All at once from the match start (never while people join / change looks in the lobby, which could
      // tie an effect to one player).
      killFx: engine.phase === 'LOBBY' ? [] : [...new Set([...engine.members.values()].filter((m) => m.inMatch).map((m) => killFxOfLook(m.look)))].filter((x) => x !== DEFAULT_KILL_FX).sort(),
      // P15 — only outside Classic (Classic payloads stay exactly as they were).
      ...(engine.matchMode !== 'classic' || engine.settings.mode !== 'classic' ? { matchMode: engine.matchMode } : {}),
      // The NUMBER of hidden destroyers and Random Madness' rule are announced; never who.
      ...(cur && engine.matchMode !== 'classic' && ROLE_VISIBLE.includes(engine.phase) ? { roundInfo: { destroyers: cur.destroyerIds.length, modifier: cur.modifier } } : {}),
      ...(engine.series ? { series: { bout: engine.series.bout, needed: engine.series.needed, of: engine.series.of, wins: Object.fromEntries(engine.series.wins) } } : {}),
      ...(engine.tour ? { tournament: engine.tournamentState()! } : {}),
      ...(engine.rules.destroyers === 'infection' && engine.phase !== 'LOBBY' ? { infection: { limit: engine.settings.infectionRounds } } : {}),
    };
  },

  toPrivate(engine: GameEngine, playerId: string): PrivateState {
    const cur = engine.current;
    const m = engine.members.get(playerId);
    const participates = !!(cur && m && m.inMatch && cur.isParticipant(playerId) && ROLE_VISIBLE.includes(engine.phase));
    const isDestroyer = participates && cur!.isDestroyer(playerId);
    const own = isDestroyer ? cur!.targets.get(playerId) : undefined;
    // Power-Up: my held power, or the activation running this round (nobody else's).
    const active = cur?.movers.get(playerId)?.power;
    const power = m?.power
      ? { id: m.power.id, active: null, ...(m.power.temporary ? { temporary: true } : {}) }
      : active && engine.phase === 'MOVEMENT'
        ? { id: active.id, active: { fromSeq: active.fromSeq, toSeq: active.fromSeq + POWERS[active.id].ticks } }
        : null;
    return {
      playerId,
      round: engine.round,
      role: participates ? (isDestroyer ? 'destroyer' : 'runner') : null,
      attackType: isDestroyer ? cur!.attackType : null,
      target: own ? structuredClone(own) : null,
      killFx: m?.look ? killFxOfLook(m.look) : null,
      ...(isDestroyer && cur!.attackCap < attackSize(cur!.attackType) ? { attackCap: cur!.attackCap } : {}),
      ...(engine.rules.powers || engine.rules.modifiers || power ? { power } : {}),
    };
  },
};
