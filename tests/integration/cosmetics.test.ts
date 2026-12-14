import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { C2S, CATALOG, DEFAULT_LOADOUT, equip, loadoutIds, type Loadout } from '@bb/shared';
import { FAST, makeRoom, setMoveSeconds, startServer, TestClient } from './helpers';
import type { GameServer } from '../../apps/server/src/createServer';

/** Cosmetic sync with 10 real Socket.IO clients (one process, real server). Test clients, not people. */
let server: GameServer;
let url: string;
const all: TestClient[] = [];

beforeAll(async () => {
  ({ server, url } = await startServer({ timings: { ...FAST }, rateLimit: { capacity: 5000, refillPerSec: 5000 } }));
});
afterAll(async () => {
  all.forEach((c) => c.close());
  await server.close();
});

const costumes = CATALOG.filter((x) => x.slot === 'costume' && x.ready).map((x) => x.id);
function lookFor(i: number): string[] {
  let l: Loadout = { ...DEFAULT_LOADOUT };
  if (i % 2 === 0) l = equip(l, 'costume', costumes[i % costumes.length]);
  else {
    l = equip(l, 'hat', ['hat.cap', 'hat.crown', 'hat.viking', 'hat.wizard', 'hat.halo'][i % 5]);
    l = equip(l, 'wings', ['wings.angel', 'wings.bat', 'wings.dragon'][i % 3]);
    l = equip(l, 'top', 'top.varsity');
  }
  return loadoutIds(l);
}

describe('cosmetics — 10 real clients', () => {
  it('every client equips a different look; everyone sees all ten; invalid payloads are refused; looks lock during the match', async () => {
    const cs = await makeRoom(url, 10, { gridSize: 7, maxPlayers: 10 });
    all.push(...cs);
    const looks = cs.map((_, i) => lookFor(i));
    for (const [i, c] of cs.entries()) expect(await c.emit(C2S.setCosmetics, { look: looks[i] })).toEqual({ ok: true, data: null });
    await Promise.all(cs.map((c) => c.waitFor((s) => s.players.every((p) => (p.look?.length ?? 0) > 0) && cs.every((x, i) => s.players.find((p) => p.id === x.playerId)!.look!.join() === looks[i].join()))));
    expect(new Set(looks.map((l) => l.join())).size).toBe(10);

    // Malformed / malicious payloads.
    const c0 = cs[0];
    expect(await c0.emit(C2S.setCosmetics, { look: ['hat.nope'] })).toEqual({ ok: false, error: 'INVALID_COSMETIC' });
    expect(await c0.emit(C2S.setCosmetics, { look: ['<script>alert(1)</script>'] })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(await c0.emit(C2S.setCosmetics, { look: Array.from({ length: 40 }, () => 'hat.cap') })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(await c0.emit(C2S.setCosmetics, { look: ['hat.cap'], extra: 1 } as never)).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(await c0.emit(C2S.setCosmetics, { look: ['x'.repeat(41) + '.a'] })).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    expect(await c0.emit(C2S.setCosmetics, { look: [...looks[1], 'costume.zombie'].filter((x) => !x.startsWith('costume.') || x === 'costume.zombie') })).toEqual({ ok: false, error: 'INVALID_COSMETIC' }); // costume + top/hat
    // (every catalog item is built now; "unbuilt" is covered by the shared unit tests)
    expect(await c0.emit(C2S.setCosmetics, { look: loadoutIds({ ...DEFAULT_LOADOUT, top: null }) })).toEqual({ ok: false, error: 'INVALID_COSMETIC' });
    expect(c0.state.players.find((p) => p.id === c0.playerId)!.look).toEqual(looks[0]);

    // Match with all ten: looks stay, cannot change mid-match, never carry positions.
    setMoveSeconds(server, c0.code, 1);
    await c0.emit(C2S.startMatch, {});
    const moving = await Promise.all(cs.map((c) => c.waitPhase('MOVEMENT', undefined, 8000)));
    for (const s of moving) {
      expect(s.players.map((p) => p.look?.join())).toEqual(cs.map((c) => looks[cs.indexOf(c)].join()));
      expect(JSON.stringify(s.players.map((p) => p.look))).not.toMatch(/\d\.\d/); // only ids, no coordinates
    }
    expect(await cs[3].emit(C2S.setCosmetics, { look: looks[4] })).toEqual({ ok: false, error: 'WRONG_PHASE' });
    const over = await Promise.all(cs.map((c) => c.waitPhase('GAME_OVER', undefined, 200_000)));
    for (const s of over) for (const [i, c] of cs.entries()) expect(s.players.find((p) => p.id === c.playerId)!.look).toEqual(looks[i]);
    // Reward data (P7): one shared, unique match key; per-attack victims only in the game-over payload.
    const keys = new Set(over.map((s) => s.gameOver!.matchKey));
    expect(keys.size).toBe(1);
    expect([...keys][0]).toMatch(new RegExp(`^${c0.code}-`));
    for (const s of over) for (const h of s.gameOver!.destroyerHistory) expect(Array.isArray(h.eliminated)).toBe(true);
    for (const c of cs) for (const st of c.states) if (st.phase !== 'GAME_OVER') expect(st.gameOver).toBeNull();
    // After the match the look can change again.
    expect(await cs[3].emit(C2S.setCosmetics, { look: looks[4] })).toEqual({ ok: true, data: null });
  }, 260_000);

  it('emotes: my equipped emote is shown to everyone in the lobby, rate-limited, refused during the match, never in the secret phases', async () => {
    const cs = await makeRoom(url, 3, { gridSize: 7 });
    all.push(...cs);
    const [a, b, c] = cs;
    const look = loadoutIds(equip({ ...DEFAULT_LOADOUT }, 'emote', 'emote.dance'));
    expect(await a.emit(C2S.setCosmetics, { look })).toEqual({ ok: true, data: null });
    expect(await a.emit(C2S.emote, {})).toEqual({ ok: true, data: null });
    for (const x of [b, c]) {
      const s = await x.waitFor((st) => !!st.emotes?.some((e) => e.playerId === a.playerId));
      expect(s.emotes!.find((e) => e.playerId === a.playerId)!.emote).toBe('emote.dance');
    }
    // Spamming is rate limited (one per 2.5 s).
    expect((await a.emit(C2S.emote, {})).ok).toBe(false);
    expect(await a.emit(C2S.emote, { extra: 1 } as never)).toEqual({ ok: false, error: 'BAD_PAYLOAD' });
    // During the match: refused, and no emotes field in the state.
    setMoveSeconds(server, a.code, 1);
    await a.emit(C2S.startMatch, {});
    const s = await b.waitPhase('MOVEMENT', undefined, 8000);
    expect(s.emotes ?? []).toEqual([]);
    expect((await c.emit(C2S.emote, {})).ok).toBe(false);
  }, 30_000);
});
