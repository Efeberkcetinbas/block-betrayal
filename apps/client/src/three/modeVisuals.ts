/**
 * P15 presentation helpers for the game modes (team rings, infected rings, multi-winner stage). Presentation
 * only — everything is derived from public room state.
 */
import * as THREE from "three";
import type { PublicRoomState, TeamId } from "@bb/shared";
import { viewState } from "./coords";

export const TEAM_COLORS: Record<TeamId, string> = {
  red: "#ff3b4f",
  blue: "#3e8cff",
};
export const INFECTED_COLOR = "#7dff4f";

export const teamRingGeo = new THREE.RingGeometry(0.33, 0.41, 32).rotateX(
  -Math.PI / 2,
);
const ringMat = (c: string) =>
  new THREE.MeshBasicMaterial({
    color: c,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    toneMapped: false,
  });
/** Shared materials (never disposed — a handful for the whole app). */
export const TEAM_RING_MATS: Record<TeamId, THREE.MeshBasicMaterial> = {
  red: ringMat(TEAM_COLORS.red),
  blue: ringMat(TEAM_COLORS.blue),
};
export const INFECTED_RING_MAT = ringMat(INFECTED_COLOR);

export interface CastStage {
  key: string;
  kind: "team" | "podium";
  /** Board coordinates of the stage centre. */
  center: [number, number];
  /** Camera-right direction (board x/y) frozen when the ceremony started, so the row never slides. */
  right: { x: number; y: number };
  slots: Map<string, { x: number; y: number; lift: number; slot: number }>;
  n: number;
}

let cache: CastStage | null = null;

/** Lateral order of the slots: 0 in the middle, then left / right alternately. */
const lateral = (slot: number) =>
  slot === 0 ? 0 : slot % 2 === 1 ? -(slot + 1) / 2 : slot / 2;

/**
 * The multi-winner stage of a Team / Infection victory or a tournament podium (null for a single winner). Positions
 * are on the middle of the board, in a row across the camera, the best in the centre; podium places are raised.
 */
export function castStage(
  room: PublicRoomState | null,
  size: number,
): CastStage | null {
  const go = room?.phase === "GAME_OVER" ? room.gameOver : null;
  const cast = go?.ceremony?.cast;
  if (!go || !cast?.length) return null;
  const key = `${go.matchKey ?? room!.matchId}`;
  if (cache?.key === key) return cache;
  const f = viewState.forward;
  const l = Math.hypot(f.x, f.z) || 1;
  const right = { x: -f.z / l, y: f.x / l };
  const kind = go.ceremony!.kind ?? "team";
  const c: [number, number] = [(size - 1) / 2, (size - 1) / 2];
  const slots = new Map<
    string,
    { x: number; y: number; lift: number; slot: number }
  >();
  for (const e of cast) {
    const off =
      kind === "podium"
        ? ([0, -1.15, 1.15][e.slot] ?? 0)
        : lateral(e.slot) * 1.0;
    const lift = kind === "podium" ? ([0.62, 0.4, 0.24][e.slot] ?? 0) : 0;
    slots.set(e.id, {
      x: c[0] + right.x * off,
      y: c[1] + right.y * off,
      lift,
      slot: e.slot,
    });
  }
  cache = { key, kind, center: c, right, slots, n: cast.length };
  return cache;
}

/** Colours of separate attack areas (Chaos / teams / Infection): order is random on the server, never an owner. */
export const GROUP_COLORS = ["#ff3b4f", "#ffb02e", "#ff4fd8", "#3ec7ff"];
