import {
  GameEngine,
  realScheduler,
  type EngineOutput,
  type PhaseTimings,
  type RoomSettings,
  type RoomSummary,
} from '@bb/shared';
import { newRoomCode, secureRng } from './ids';
import { log } from './logger';

/**
 * Owns every room. Each room is an isolated GameEngine instance with its own timer,
 * so state can never leak between rooms. In-memory for now; the interface is small
 * enough to back with Redis later (see docs/ARCHITECTURE.md).
 */
export class RoomManager {
  private rooms = new Map<string, GameEngine>();

  constructor(
    private readonly outputFor: (code: string) => EngineOutput,
    private readonly timings?: Partial<PhaseTimings>,
    /** Called once a room is disposed (the server drops its per-room transport state). */
    private readonly onClosed?: (code: string) => void,
  ) {}

  create(settings?: Partial<RoomSettings>): GameEngine {
    let code = newRoomCode();
    while (this.rooms.has(code)) code = newRoomCode();
    const engine = new GameEngine({
      code,
      settings,
      scheduler: realScheduler,
      rng: secureRng,
      output: this.outputFor(code),
      timings: this.timings,
    });
    this.rooms.set(code, engine);
    log.info('room created', code);
    return engine;
  }

  get(code: string) {
    return this.rooms.get(code.toUpperCase());
  }

  findQuickPlay(): GameEngine | undefined {
    return [...this.rooms.values()]
      // Quick Play is Classic matchmaking: other modes are joined by code / invite link only.
      .filter((r) => !r.settings.isPrivate && r.settings.mode === 'classic' && r.phase === 'LOBBY' && r.members.size < r.settings.maxPlayers && r.connectedHumans.length > 0)
      .sort((a, b) => b.members.size - a.members.size)[0];
  }

  list(): RoomSummary[] {
    return [...this.rooms.values()]
      .filter((r) => !r.settings.isPrivate && r.connectedHumans.length > 0)
      .map((r) => ({
        code: r.code,
        hostName: r.members.get(r.hostId ?? '')?.name ?? '—',
        playerCount: r.members.size,
        maxPlayers: r.settings.maxPlayers,
        phase: r.phase,
        mapId: r.settings.map,
        inGame: r.phase !== 'LOBBY',
        ...(r.settings.mode !== 'classic' ? { mode: r.settings.mode } : {}),
      }))
      .sort((a, b) => Number(a.inGame) - Number(b.inGame) || b.playerCount - a.playerCount)
      .slice(0, 50);
  }

  /** Disposes rooms without any human members. */
  cleanup(code: string) {
    const r = this.rooms.get(code);
    if (r && r.humanCount === 0) {
      r.dispose();
      this.rooms.delete(code);
      this.onClosed?.(code);
      log.info('room closed', code);
    }
  }

  get size() {
    return this.rooms.size;
  }

  disposeAll() {
    for (const r of this.rooms.values()) {
      r.dispose();
      this.onClosed?.(r.code);
    }
    this.rooms.clear();
  }
}
