/**
 * Offline practice: runs the very same GameEngine in the browser with bots.
 * It is an extra mode and never replaces the real multiplayer server.
 */
import {
  C2S,
  GameEngine,
  cryptoRng,
  emptySchema,
  moveBatchSchema,
  readySchema,
  realScheduler,
  removeBotSchema,
  settingsSchema,
  targetSchema,
  pushSchema,
  cosmeticSchema,
  teamSetSchema,
  teamAutoSchema,
  powerUseSchema,
  type AckResult,
  type ErrorCode,
  type RoomSettings,
  type Scheduler,
} from '@bb/shared';
import type { Transport, TransportHandlers } from './transport';

const LOCAL_ID = 'local-player';

export class LocalTransport implements Transport {
  readonly kind = 'practice' as const;
  readonly engine: GameEngine;
  readonly playerId = LOCAL_ID;

  constructor(h: TransportHandlers, name: string, bots: number, settings: Partial<RoomSettings>, scheduler: Scheduler = realScheduler) {
    this.engine = new GameEngine({
      code: 'PRACTICE',
      settings: { ...settings, isPrivate: true, maxPlayers: 10 },
      scheduler,
      rng: cryptoRng,
      output: {
        // structuredClone mimics the network boundary (no shared mutable references).
        toAll: (s) => h.onState(structuredClone(s)),
        toPlayer: (id, p) => id === LOCAL_ID && h.onPrivate(structuredClone(p)),
        toPlayerMove: (id, m) => id === LOCAL_ID && h.onMove(structuredClone(m)),
      },
    });
    h.onStatus('connected');
    this.engine.addMember(LOCAL_ID, name);
    for (let i = 0; i < bots; i++) this.engine.addBot(LOCAL_ID);
  }

  async request<T = null>(event: string, payload: unknown = {}): Promise<AckResult<T>> {
    const e = this.engine;
    const res = (err: ErrorCode | null): AckResult<T> => (err ? { ok: false, error: err } : ({ ok: true, data: null } as AckResult<T>));
    const parse = <S>(schema: { safeParse(v: unknown): { success: boolean; data?: S } }) => {
      const r = schema.safeParse(payload);
      return r.success ? (r.data as S) : null;
    };
    switch (event) {
      case C2S.setReady: {
        const p = parse<{ ready: boolean }>(readySchema);
        return p ? res(e.setLobbyReady(LOCAL_ID, p.ready)) : res('BAD_PAYLOAD');
      }
      case C2S.updateSettings: {
        const p = parse<{ settings: Partial<RoomSettings> }>(settingsSchema);
        return p ? res(e.updateSettings(LOCAL_ID, p.settings as never)) : res('BAD_PAYLOAD');
      }
      case C2S.addBot:
        return res(e.addBot(LOCAL_ID));
      case C2S.removeBot: {
        const p = parse<{ playerId: string }>(removeBotSchema);
        return p ? res(e.removeBot(LOCAL_ID, p.playerId)) : res('BAD_PAYLOAD');
      }
      case C2S.startMatch:
        return res(e.startMatch(LOCAL_ID));
      case C2S.moveInput: {
        const p = parse<{ round: number; inputs: { s: number; x: number; y: number; r: boolean }[] }>(moveBatchSchema);
        return p ? res(e.applyMoveInputs(LOCAL_ID, p.round, p.inputs)) : res('BAD_PAYLOAD');
      }
      case C2S.setTargets: {
        const p = parse<{ round: number; anchor: [number, number] | null; rotation: number; cells?: [number, number][] }>(targetSchema);
        return p ? res(e.setTarget(LOCAL_ID, p.round, p.anchor, p.rotation, p.cells)) : res('BAD_PAYLOAD');
      }
      case C2S.push: {
        const p = parse<{ brawl: string; seq: number }>(pushSchema);
        return p ? res(e.push(LOCAL_ID, p.brawl, p.seq)) : res('BAD_PAYLOAD');
      }
      case C2S.setCosmetics: {
        const p = parse<{ look: string[] }>(cosmeticSchema);
        return p ? res(e.setCosmetics(LOCAL_ID, p.look)) : res('BAD_PAYLOAD');
      }
      case C2S.playAgain:
        return res(e.playAgain(LOCAL_ID));
      case C2S.emote:
        return res(e.emote(LOCAL_ID));
      case C2S.toLobby:
        return res(e.toLobby(LOCAL_ID));
      case C2S.setTeam: {
        const p = parse<{ team: 'red' | 'blue' }>(teamSetSchema);
        return p ? res(e.setTeam(LOCAL_ID, p.team)) : res('BAD_PAYLOAD');
      }
      case C2S.autoTeams: {
        const p = parse<{ random: boolean }>(teamAutoSchema);
        return p ? res(e.autoTeams(LOCAL_ID, p.random)) : res('BAD_PAYLOAD');
      }
      case C2S.usePower: {
        const p = parse<{ round: number; seq?: number; cell?: [number, number] }>(powerUseSchema);
        return p ? res(e.usePower(LOCAL_ID, p.round, p.seq, p.cell)) : res('BAD_PAYLOAD');
      }
      case C2S.leaveRoom:
        this.close();
        return res(null);
      case C2S.ping:
        return parse(emptySchema) !== null || payload === undefined
          ? ({ ok: true, data: { serverNow: Date.now() } } as AckResult<T>)
          : res('BAD_PAYLOAD');
      default:
        return res('WRONG_PHASE');
    }
  }

  send(event: string, payload: unknown) {
    void this.request(event, payload);
  }

  close() {
    this.engine.dispose();
  }
}
