/** Runtime validation for every client -> server payload. */
import { z } from 'zod';
import { MAX_PLAYERS, MIN_PLAYERS, NAME_MAX, ROOM_CODE_LENGTH } from './constants';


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
    planningSeconds: z.number().int().min(5).max(60),
    maxMoves: z.number().int().min(1).max(6),
    isPrivate: z.boolean(),
    suddenDeath: z.boolean(),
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

export const planSchema = z
  .object({
    round: z.number().int().min(1).max(1000),
    path: z.array(cellSchema).max(8),
    targets: z.array(cellSchema).max(6).optional(),
  })
  .strict();

export const lockSchema = planSchema;
export const emptySchema = z.object({}).strict().optional();

export type CreateRoomPayload = z.infer<typeof createRoomSchema>;
export type JoinRoomPayload = z.infer<typeof joinRoomSchema>;
export type PlanPayload = z.infer<typeof planSchema>;
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;
