import { describe, expect, it } from 'vitest';
import { BotManager, type BotView } from './engine/BotManager';
import { resolveAttack, type AttackType } from './attacks';
import type { BoardInfo } from './rules';

/** Flexible Attack System — destroyer bots use partial shapes (they can hit a player on an isolated block). */
const only = (size: number, keep: string[]): BoardInfo => {
  const k = new Set(keep);
  const holes = new Set<string>();
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!k.has(`${x},${y}`)) holes.add(`${x},${y}`);
  return { size, holes };
};

describe('bots and flexible attacks', () => {
  for (const attackType of ['double', 'triple', 'square', 'cross'] as AttackType[])
    it(`a ${attackType} bot targets the opponent's isolated block (the server accepts it)`, () => {
      let r = 1;
      const bots = new BotManager((max) => ((r = (r * 48271) % 2147483647), max <= 1 ? 0 : r % max));
      const board = only(7, ['1,1', '2,1', '1,2', '5,5']); // bot's 3-block island + the opponent alone on (5,5)
      const view: BotView = {
        selfId: 'bot',
        role: 'destroyer',
        board,
        others: [{ id: 'p', pos: [5, 5] }],
        self: [1, 1],
        attackType,
        shrink: [],
        observedMoves: new Map([['p', [0]]]),
        speed: 2.7,
      };
      const pick = bots.pickTarget(view, attackType, 'hard')!;
      const res = resolveAttack(attackType, pick.anchor, pick.rotation, board);
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.cells).toEqual([[5, 5]]);
    });
});
