import { SLOTS } from './cosmetics/types';
/** Runtime validation for every client -> server payload. */
import { z } from 'zod';
import { MAX_PLAYERS, MIN_PLAYERS, NAME_MAX, ROOM_CODE_LENGTH } from './constants';
import { MOVE_CONFIG } from './movement';
import { MODE_IDS, TOURNAMENT_MODES, type ModeId } from './modes';

const coord = z.number().int().min(0).max(15);
export const cellSchema = z.tuple([coord, coord]);

export const nameSchema = z.string().min(1).max(NAME_MAX * 2);
export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .length(ROOM_CODE_LENGTH)
  .regex(/^[A-Z0-9]+$/);

export const settingsPatchSchema = z
  .object({
    maxPlayers: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS),
    map: z.enum(['grass', 'lava', 'frozen', 'cyber', 'desert', 'space', 'random']),
    gridSize: z.union([z.literal('auto'), z.literal(5), z.literal(6), z.literal(7), z.literal(8)]),
    moveSeconds: z.union([z.literal(0), z.number().int().min(5).max(60)]),
    moveSpeed: z.enum(['slow', 'normal', 'fast']),
    sprint: z.boolean(),
    isPrivate: z.boolean(),
    suddenDeath: z.boolean(),
    attackMode: z.enum(['classic', 'mixed']),
    targetLock: z.boolean(),
    edgeFalling: z.boolean(),
    botDifficulty: z.enum(['easy', 'normal', 'hard']),
    // P15 Game Modes (the server checks the mode is playable and fits the room).
    mode: z.enum(MODE_IDS as [ModeId, ...ModeId[]]),
    teamSize: z.number().int().min(2).max(5),
    series: z.union([z.literal(1), z.literal(3), z.literal(5)]),
    boutSeconds: z.union([z.literal(15), z.literal(20), z.literal(30)]),
    infectionRounds: z.union([z.literal(8), z.literal(10), z.literal(12)]),
    madnessEdge: z.boolean(),
    tournamentLength: z.union([z.literal(3), z.literal(5), z.literal(10), z.literal('random')]),
    tournamentModes: z
      .array(z.enum(TOURNAMENT_MODES as [ModeId, ...ModeId[]]))
      .min(1)
      .max(TOURNAMENT_MODES.length)
      .refine((a) => new Set(a).size === a.length, 'duplicate'),
  })
  .partial()
  .strict();

export const createRoomSchema = z
  .object({
    name: nameSchema,
    settings: settingsPatchSchema.optional(),
  })
  .strict();

export const joinRoomSchema = z.object({ code: roomCodeSchema, name: nameSchema }).strict();
export const quickPlaySchema = z.object({ name: nameSchema }).strict();
export const resumeSchema = z.object({ token: z.string().regex(/^[a-f0-9]{48}$/) }).strict();
export const readySchema = z.object({ ready: z.boolean() }).strict();
export const settingsSchema = z.object({ settings: settingsPatchSchema }).strict();
export const removeBotSchema = z.object({ playerId: z.string().min(1).max(40) }).strict();

const roundSchema = z.number().int().min(1).max(1000);

/** One fixed-tick movement input: direction in board axes (clamped to |v| ≤ 1 by physics) + sprint. */
export const moveInputSchema = z
  .object({
    s: z.number().int().min(1).max(1_000_000),
    x: z.number().min(-1).max(1),
    y: z.number().min(-1).max(1),
    r: z.boolean(),
  })
  .strict();

export const moveBatchSchema = z
  .object({ round: roundSchema, inputs: z.array(moveInputSchema).min(1).max(MOVE_CONFIG.maxInputsPerMessage) })
  .strict();

/** Shape anchor: may overhang the board by one (a shape around an edge block); the cells must be on the board. */
const anchorCoord = z.number().int().min(-1).max(16);
/**
 * Target placement (Flexible Attack System): `cells` = the blocks to destroy (1 … attack capacity,
 * inside the shape footprint at anchor/rotation). Omitted `cells` = every standing footprint block.
 */
export const targetSchema = z
  .object({
    round: roundSchema,
    anchor: z.tuple([anchorCoord, anchorCoord]).nullable(),
    rotation: z.number().int().min(0).max(3),
    cells: z.array(cellSchema).min(1).max(5).optional(),
  })
  .strict();

/** One Block Brawl / Final Showdown press. `brawl` = the brawl's unique id (stale ids are rejected). */
export const pushSchema = z.object({ brawl: z.string().min(1).max(40), seq: z.number().int().positive().max(1_000_000) }).strict();

/** Equipped cosmetics as a list of catalog ids (one per slot; validated against the catalog by the server). */
export const cosmeticSchema = z
  .object({ look: z.array(z.string().min(3).max(40).regex(/^[a-zA-Z]+\.[a-z0-9_]+$/)).max(SLOTS.length) })
  .strict();

/** Team Betrayal (lobby): pick my team. */
export const teamSetSchema = z.object({ team: z.enum(['red', 'blue']) }).strict();
/** Team Betrayal (host, lobby): balance the teams (`random` = shuffle everyone). */
export const teamAutoSchema = z.object({ random: z.boolean() }).strict();
/**
 * Power-Up: use my power. Movement powers name the first movement input they apply to (`seq`); the Repair Token
 * names the destroyed block to rebuild (`cell`).
 */
export const powerUseSchema = z
  .object({ round: roundSchema, seq: z.number().int().min(1).max(1_000_000).optional(), cell: cellSchema.optional() })
  .strict();

export const emptySchema = z.object({}).strict().optional();

export type CreateRoomPayload = z.infer<typeof createRoomSchema>;
export type JoinRoomPayload = z.infer<typeof joinRoomSchema>;
export type MoveBatchPayload = z.infer<typeof moveBatchSchema>;
export type TargetPayload = z.infer<typeof targetSchema>;
export type PushPayload = z.infer<typeof pushSchema>;
export type CosmeticPayload = z.infer<typeof cosmeticSchema>;
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;
