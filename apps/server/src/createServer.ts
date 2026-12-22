import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import cors from 'cors';
import express from 'express';
import { Server, type Socket } from 'socket.io';
import type { ZodType } from 'zod';
import {
  C2S,
  S2C,
  createRoomSchema,
  emptySchema,
  joinRoomSchema,
  moveBatchSchema,
  quickPlaySchema,
  readySchema,
  removeBotSchema,
  resumeSchema,
  sanitizeName,
  settingsSchema,
  targetSchema,
  pushSchema,
  cosmeticSchema,
  type AckResult,
  type ClientToServerEvents,
  type ErrorCode,
  type GameEngine,
  type JoinResult,
  type PublicRoomState,
  type RoomSettings,
  type ServerToClientEvents,
  LookDelta,
  roomPatch,
  MODES,
  MODE_IDS,
  PROTOCOL_VERSION,
  powerUseSchema,
  teamAutoSchema,
  teamSetSchema,
  validateNewRoom,
} from '@bb/shared';
import { loadConfig, type ServerConfig } from './config';
import { log } from './logger';
import { PlayerManager, type Session } from './PlayerManager';
import { RateLimiter } from './RateLimiter';
import { RoomManager } from './RoomManager';

type IO = Server<ClientToServerEvents, ServerToClientEvents>;
type ClientSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const roomChannel = (code: string) => `room:${code}`;
const playerChannel = (id: string) => `player:${id}`;
const fail = (error: ErrorCode): AckResult<never> => ({ ok: false, error });
const ok = <T>(data: T): AckResult<T> => ({ ok: true, data });
const VERSION = '0.1.0';

export interface GameServer {
  http: HttpServer;
  io: IO;
  rooms: RoomManager;
  players: PlayerManager;
  listen(port?: number): Promise<number>;
  close(): Promise<void>;
}

export function createGameServer(overrides: Partial<ServerConfig> = {}): GameServer {
  const config: ServerConfig = { ...loadConfig(), ...overrides };
  const isAllowedOrigin = (origin: string | undefined) => {
    if (!origin) return true; // non-browser clients (health checks, tests)
    const o = origin.replace(/\/$/, '');
    if (config.allowedOrigins.includes(o)) return true;
    // Development: localhost and private LAN addresses (to test with phones on the same Wi-Fi).
    return (
      config.allowLocalhost &&
      /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(o)
    );
  };
  const corsOrigin = (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) =>
    cb(null, isAllowedOrigin(origin));

  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: corsOrigin }));

  const http = createHttpServer(app);
  const io: IO = new Server(http, {
    cors: { origin: corsOrigin, methods: ['GET', 'POST'] },
    maxHttpBufferSize: 16_000,
    pingInterval: 10_000,
    pingTimeout: 8_000,
    allowRequest: (req, cb) => cb(null, isAllowedOrigin(req.headers.origin)),
  });

  /** P15.19: per room, the sockets that received its previous broadcast (the base a patch applies to). */
  const primedByRoom = new Map<string, Set<string>>();
  /** A socket that just got a direct FULL state has a different base than the last broadcast: no patch next time. */
  const unprime = (code: string, socketId: string) => primedByRoom.get(code)?.delete(socketId);
  const rooms = new RoomManager(
    (code) => {
      // P14.12: unchanged looks are not repeated in every room broadcast (see LookDelta).
      const looks = new LookDelta();
      let last: PublicRoomState | null = null;
      const primed = new Set<string>();
      primedByRoom.set(code, primed);
      return {
      toAll: (state) => {
        const channel = roomChannel(code);
        const wire = looks.strip(state);
        const ids = [...(io.sockets.adapter.rooms.get(channel) ?? [])];
        // P15.19: during a running brawl, P15 clients that saw the previous broadcast get only what changed.
        const patch = last && last.phase === 'FINAL_DUEL' && wire.phase === 'FINAL_DUEL' && wire.round === last.round ? roomPatch(last, wire) : null;
        if (patch) {
          const fast: string[] = [];
          const full: string[] = [];
          for (const id of ids) {
            const sock = io.sockets.sockets.get(id);
            (sock && primed.has(id) && protocolOf(sock) >= PROTOCOL_VERSION ? fast : full).push(id);
          }
          if (fast.length) io.to(fast).emit(S2C.roomPatch, patch);
          if (full.length) io.to(full).emit(S2C.roomState, wire);
        } else io.to(channel).emit(S2C.roomState, wire);
        last = wire;
        primed.clear();
        for (const id of ids) primed.add(id);
      },
      toPlayer: (id, state) => io.to(playerChannel(id)).emit(S2C.privateState, state),
      // Live position goes ONLY to its owner's private channel.
      toPlayerMove: (id, snap) => io.to(playerChannel(id)).emit(S2C.moveState, snap),
      };
    },
    config.timings,
    (code) => primedByRoom.delete(code),
  );
  const players = new PlayerManager(config.reconnectGraceMs);

  app.get('/health', (_req, res) => {
    // `commit`: the deployed git commit (Render sets RENDER_GIT_COMMIT) — public anyway (public repo), lets us verify deploys.
    res.json({
      ok: true,
      name: 'block-betrayal-server',
      version: VERSION,
      commit: process.env.RENDER_GIT_COMMIT?.slice(0, 7) ?? null,
      protocol: PROTOCOL_VERSION,
      modes: MODE_IDS.filter((m) => MODES[m].ready),
      uptime: Math.round(process.uptime()),
      rooms: rooms.size,
      players: players.count,
    });
  });
  app.get('/', (_req, res) => {
    res.type('text/plain').send('Block Betrayal game server is running. See /health.');
  });

  const expire = (s: Session) => {
    const engine = rooms.get(s.roomCode);
    players.remove(s);
    if (engine) {
      engine.removeMember(s.playerId);
      rooms.cleanup(engine.code);
    }
  };

  const leaveCurrent = (socket: ClientSocket) => {
    const s = players.bySocketId(socket.id);
    if (!s) return;
    socket.leave(roomChannel(s.roomCode));
    socket.leave(playerChannel(s.playerId));
    expire(s);
  };

  /** Protocol of a connection (handshake query `v`; missing = a client from before P15). */
  const protocolOf = (socket: ClientSocket) => Number(socket.handshake.query?.v ?? 1) || 1;

  const joinEngine = (socket: ClientSocket, engine: GameEngine, rawName: string): AckResult<JoinResult> => {
    const name = sanitizeName(rawName);
    if (!name) return fail('BAD_NAME');
    // An older client only understands Classic rooms.
    if (engine.settings.mode !== 'classic' && protocolOf(socket) < PROTOCOL_VERSION) return fail('CLIENT_OUTDATED');
    if (engine.members.size >= engine.settings.maxPlayers) return fail('ROOM_FULL');
    leaveCurrent(socket);
    const s = players.create(engine.code, socket.id);
    socket.join(playerChannel(s.playerId));
    const err = engine.addMember(s.playerId, name);
    if (err) {
      socket.leave(playerChannel(s.playerId));
      players.remove(s);
      rooms.cleanup(engine.code);
      return fail(err);
    }
    log.info('join', engine.code, `members=${engine.members.size}`);
    // The newcomer joins the room channel only now, so the first state it sees is this FULL one (every look);
    // room broadcasts only repeat looks that changed (LookDelta).
    socket.join(roomChannel(engine.code));
    socket.emit(S2C.roomState, engine.publicState());
    unprime(engine.code, socket.id);
    return ok({ playerId: s.playerId, token: s.token, code: engine.code });
  };

  io.on('connection', (socket: ClientSocket) => {
    const limiter = new RateLimiter(config.rateLimit?.capacity ?? 40, config.rateLimit?.refillPerSec ?? 20);

    function on<T>(event: keyof ClientToServerEvents, schema: ZodType<T>, handler: (data: T) => AckResult<unknown>) {
      socket.on(event, ((payload: unknown, ack: unknown) => {
        const reply = typeof ack === 'function' ? (ack as (r: AckResult<unknown>) => void) : () => {};
        if (!limiter.take()) return reply(fail('RATE_LIMITED'));
        const parsed = schema.safeParse(payload ?? undefined);
        if (!parsed.success) return reply(fail('BAD_PAYLOAD'));
        try {
          reply(handler(parsed.data));
        } catch (e) {
          // Only the event name and message are logged — never payloads (they may contain secret plans).
          log.error('handler failed', event, e instanceof Error ? e.message : 'unknown');
          reply(fail('INTERNAL'));
        }
      }) as never);
    }

    /** Resolves the caller's session and room. */
    const ctx = (): { s: Session; engine: GameEngine } | null => {
      const s = players.bySocketId(socket.id);
      const engine = s && rooms.get(s.roomCode);
      return s && engine ? { s, engine } : null;
    };
    const withRoom = (fn: (c: { s: Session; engine: GameEngine }) => ErrorCode | null) => {
      const c = ctx();
      if (!c) return fail('NOT_IN_ROOM');
      const err = fn(c);
      return err ? fail(err) : ok(null);
    };

    on(C2S.ping, emptySchema, () => ok({ serverNow: Date.now() }));

    on(C2S.createRoom, createRoomSchema, ({ name, settings }) => {
      if (!sanitizeName(name)) return fail('BAD_NAME');
      const bad = validateNewRoom(settings as Partial<RoomSettings> | undefined);
      if (bad) return fail(bad);
      const engine = rooms.create(settings as Partial<RoomSettings> | undefined);
      const res = joinEngine(socket, engine, name);
      if (!res.ok) rooms.cleanup(engine.code);
      return res;
    });

    on(C2S.joinRoom, joinRoomSchema, ({ code, name }) => {
      const engine = rooms.get(code);
      if (!engine) return fail('ROOM_NOT_FOUND');
      return joinEngine(socket, engine, name);
    });

    on(C2S.quickPlay, quickPlaySchema, ({ name }) => {
      if (!sanitizeName(name)) return fail('BAD_NAME');
      const engine = rooms.findQuickPlay() ?? rooms.create({ isPrivate: false });
      return joinEngine(socket, engine, name);
    });

    on(C2S.listRooms, emptySchema, () => ok(rooms.list()));

    on(C2S.leaveRoom, emptySchema, () => {
      leaveCurrent(socket);
      return ok(null);
    });

    on(C2S.resume, resumeSchema, ({ token }) => {
      const s = players.byTokenValue(token);
      const engine = s && rooms.get(s.roomCode);
      if (!s || !engine || !engine.members.has(s.playerId)) return fail('BAD_TOKEN');
      const current = players.bySocketId(socket.id);
      if (current && current !== s) leaveCurrent(socket);
      const previous = players.attach(s, socket.id);
      if (previous) {
        const old = io.sockets.sockets.get(previous);
        old?.emit(S2C.kicked, { reason: 'resumed_elsewhere' });
        old?.disconnect(true);
      }
      socket.join(roomChannel(engine.code));
      socket.join(playerChannel(s.playerId));
      engine.setConnected(s.playerId, true);
      socket.emit(S2C.roomState, engine.publicState());
      unprime(engine.code, socket.id);
      socket.emit(S2C.privateState, engine.privateState(s.playerId));
      const snap = engine.moveSnapshot(s.playerId);
      if (snap) socket.emit(S2C.moveState, snap);
      return ok({ playerId: s.playerId, token: s.token, code: engine.code });
    });

    on(C2S.setReady, readySchema, ({ ready }) => withRoom(({ s, engine }) => engine.setLobbyReady(s.playerId, ready)));
    on(C2S.updateSettings, settingsSchema, ({ settings }) =>
      withRoom(({ s, engine }) => engine.updateSettings(s.playerId, settings)),
    );
    on(C2S.addBot, emptySchema, () => withRoom(({ s, engine }) => engine.addBot(s.playerId)));
    on(C2S.removeBot, removeBotSchema, ({ playerId }) => withRoom(({ s, engine }) => engine.removeBot(s.playerId, playerId)));
    on(C2S.startMatch, emptySchema, () => withRoom(({ s, engine }) => engine.startMatch(s.playerId)));
    // Inputs only — the server integrates them; clients can never send positions.
    on(C2S.moveInput, moveBatchSchema, (p) => withRoom(({ s, engine }) => engine.applyMoveInputs(s.playerId, p.round, p.inputs)));
    on(C2S.setTargets, targetSchema, (p) => withRoom(({ s, engine }) => engine.setTarget(s.playerId, p.round, p.anchor, p.rotation, p.cells)));
    // Final Showdown: a press is just {duel, seq}; the engine counts it in its server-time window.
    on(C2S.push, pushSchema, (p) => withRoom(({ s, engine }) => engine.push(s.playerId, p.brawl, p.seq)));
    on(C2S.setCosmetics, cosmeticSchema, (p) => withRoom(({ s, engine }) => engine.setCosmetics(s.playerId, p.look)));
    on(C2S.playAgain, emptySchema, () => withRoom(({ s, engine }) => engine.playAgain(s.playerId)));
    on(C2S.toLobby, emptySchema, () => withRoom(({ s, engine }) => engine.toLobby(s.playerId)));
    on(C2S.emote, emptySchema, () => withRoom(({ s, engine }) => engine.emote(s.playerId)));
    // P15 Game Modes — every rule check is the engine's.
    on(C2S.setTeam, teamSetSchema, ({ team }) => withRoom(({ s, engine }) => engine.setTeam(s.playerId, team)));
    on(C2S.autoTeams, teamAutoSchema, ({ random }) => withRoom(({ s, engine }) => engine.autoTeams(s.playerId, random)));
    on(C2S.usePower, powerUseSchema, (p) => withRoom(({ s, engine }) => engine.usePower(s.playerId, p.round, p.seq, p.cell)));

    socket.on('disconnect', () => {
      const s = players.detach(socket.id, expire);
      if (!s) return;
      rooms.get(s.roomCode)?.setConnected(s.playerId, false);
    });
  });

  return {
    http,
    io,
    rooms,
    players,
    listen(port = config.port) {
      return new Promise((resolve) => {
        http.listen(port, () => resolve((http.address() as AddressInfo).port));
      });
    },
    async close() {
      rooms.disposeAll();
      players.clear();
      await new Promise<void>((resolve) => io.close(() => resolve()));
      if (http.listening) await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
