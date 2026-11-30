/** Local route editing helpers (pure). The server re-validates everything. */
import { finalCell, isWalkable, sameCell, shortestPath, type BoardInfo, type Cell } from '@bb/shared';

export function stepDir(start: Cell, path: Cell[], dir: Cell, board: BoardInfo, maxMoves: number): Cell[] | null {
  const end = finalCell(start, path);
  const next: Cell = [end[0] + dir[0], end[1] + dir[1]];
  const prev = path.length >= 2 ? path[path.length - 2] : path.length === 1 ? start : null;
  // Moving back onto the previous cell undoes the last step.
  if (prev && sameCell(prev, next)) return path.slice(0, -1);
  if (path.length >= maxMoves || !isWalkable(next, board)) return null;
  return [...path, next];
}

export function clickCell(start: Cell, path: Cell[], cell: Cell, board: BoardInfo, maxMoves: number): Cell[] | null {
  if (sameCell(cell, start)) return [];
  const idx = path.findIndex((c) => sameCell(c, cell));
  if (idx >= 0) return path.slice(0, idx + 1);
  const end = finalCell(start, path);
  const extend = shortestPath(end, cell, board, maxMoves - path.length);
  if (extend) return [...path, ...extend];
  return shortestPath(start, cell, board, maxMoves);
}

export function toggleTarget(targets: Cell[], cell: Cell, max: number, board: BoardInfo): Cell[] | null {
  if (!isWalkable(cell, board)) return null;
  const i = targets.findIndex((t) => sameCell(t, cell));
  if (i >= 0) return targets.filter((_, j) => j !== i);
  if (max <= 1) return [cell];
  if (targets.length >= max) return [...targets.slice(1), cell];
  return [...targets, cell];
}

/** Snap a camera-relative direction (screen up/right) to a grid direction given the camera azimuth. */
export function screenToGridDir(key: 'up' | 'down' | 'left' | 'right', forward: { x: number; z: number }): Cell {
  const snap = (x: number, z: number): Cell => (Math.abs(x) >= Math.abs(z) ? [Math.sign(x), 0] : [0, Math.sign(z)]);
  const f = snap(forward.x, forward.z);
  const r: Cell = [-f[1], f[0]];
  switch (key) {
    case 'up':
      return f;
    case 'down':
      return [-f[0], -f[1]];
    case 'right':
      return r;
    case 'left':
      return [-r[0], -r[1]];
  }
}
