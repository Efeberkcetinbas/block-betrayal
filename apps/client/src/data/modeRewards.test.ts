import { describe, expect, it } from 'vitest';
import { ECONOMY, matchRewardLines, MODE_IDS, tournamentBonus, type GameOverData, type RankingEntry } from '@bb/shared';
import { MemoryStore } from './storage';
import { createLocalDataLayer } from './repositories';
import { createRewards, type MatchReport } from './rewards';
import { loadSave, SAVE_KEY, SAVE_VERSION } from './save';

/** P15.13 mode rewards, per-mode stats and the save migration (demo economy, local only). */
const NOW = Date.UTC(2026, 11, 22, 12, 0, 0);
const layer = (store = new MemoryStore()) => {
  const d = createLocalDataLayer(store, () => NOW);
  return { d, r: createRewards(d), store };
};
const rank = (id: string, place: number, o: Partial<RankingEntry['stats']> = {}): RankingEntry => ({
  playerId: id,
  name: id,
  color: '#fff',
  isBot: id !== 'me',
  place,
  roundsSurvived: o.roundsSurvived ?? 0,
  eliminatedRound: null,
  stats: { roundsSurvived: 0, timesDestroyer: 0, eliminationsCaused: 0, blocksDestroyed: 0, selfHits: 0, fellOffEdge: 0, closeCalls: 0, ...o },
});
const rep = (go: Partial<GameOverData>, o: { practice?: boolean } = {}): MatchReport => ({
  gameOver: {
    matchKey: 'k1',
    winnerId: 'me',
    draw: false,
    rounds: 8,
    durationMs: 150_000,
    rankings: [rank('me', 1, { roundsSurvived: 6, eliminationsCaused: 2 }), rank('b1', 2)],
    destroyerHistory: [],
    ...go,
  },
  meId: 'me',
  practice: o.practice ?? false,
  humans: 2,
  mapId: 'grass',
  serverNow: NOW,
});

describe('P15.13 rewards per mode', () => {
  it('Classic lines are exactly the old ones; short modes are scaled by the real match length', () => {
    const classic = matchRewardLines(rep({}).gameOver, 'me')!;
    const E = ECONOMY.rewards;
    expect(classic.scale).toBe(1);
    expect(classic.lines.reduce((a, l) => a + l[1], 0)).toBe(E.matchComplete + 6 * E.roundSurvived + 2 * E.elimination + E.matchWin);
    // A 20-second Brawl Royale bout pays a fraction (mul 0.8 × 20/75), never more per match than a long Classic.
    const br = matchRewardLines(
      rep({ mode: 'brawl_royale', durationMs: 20_000, rounds: 1, series: { needed: 1, of: 1, bouts: [{ winnerId: 'me', reason: 'push' }], wins: { me: 1 } } })
        .gameOver,
      'me',
    )!;
    expect(br.scale).toBeCloseTo(0.8 * (20 / 75), 2);
    expect(br.lines.reduce((a, l) => a + l[1], 0)).toBeLessThan(classic.lines.reduce((a, l) => a + l[1], 0));
  });

  it('teams: my team’s win is my win (eliminated members too); infected who fell on their own don’t share the win', () => {
    const team = rep({
      mode: 'team',
      winnerId: 'b1',
      teams: {
        winner: 'red',
        mvp: 'b1',
        members: { red: ['me', 'b1'], blue: ['x', 'y'] },
        stats: { red: { eliminations: 2, teamKills: 0, survivors: 1 }, blue: { eliminations: 0, teamKills: 1, survivors: 0 } },
      },
    }).gameOver;
    expect(matchRewardLines(team, 'me')!.won).toBe(true);
    const inf = rep({
      mode: 'infection',
      infection: {
        winner: 'infected',
        survivors: [],
        infected: ['me', 'b1'],
        converts: [
          { id: 'b1', round: 0, how: 'start' },
          { id: 'me', round: 2, how: 'self' },
        ],
      },
    }).gameOver;
    expect(matchRewardLines(inf, 'me')!.won).toBe(false);
    expect(matchRewardLines(inf, 'b1')!.won).toBe(true);
  });

  it('per-mode stats, the tournament bonus once per tournament, no double rewards for sub-matches', async () => {
    const { d, r } = layer();
    await r.processMatch(rep({ mode: 'chaos', matchKey: 'c1' }));
    await r.processMatch(rep({ mode: 'chaos', matchKey: 'c1' })); // duplicate
    const s = d.tx.snapshot();
    expect(s.modeStats.chaos.matches).toBe(1);
    expect(s.modeStats.chaos.wins).toBe(1);
    expect(s.modeStats.classic.matches).toBe(0);
    const standings = [
      { playerId: 'me', name: 'me', color: '#fff', points: 30, places: [2], matches: 2, left: false, rank: 1 },
      { playerId: 'b1', name: 'b1', color: '#fff', points: 24, places: [0, 2], matches: 2, left: false, rank: 2 },
    ];
    const t = (key: string) =>
      rep({ mode: 'speed', matchKey: key, tournament: { index: 1, total: 2, final: true, standings, key: 'T1', points: { me: 15, b1: 12 } } });
    const first = await r.processMatch(t('t-m2'));
    expect(first.bonus.find((b) => b.label === 'tournament')!.amount).toBeGreaterThan(0);
    const again = await r.processMatch(t('t-m2-replayed-key'));
    expect(again.bonus.find((b) => b.label === 'tournament')).toBeUndefined();
    const s2 = d.tx.snapshot();
    expect(s2.modeStats.tournament.tournamentWins).toBe(1);
    expect(s2.modeStats.speed.matches).toBe(2);
  });

  it('the tournament bonus grows with the tournament length (short tournaments are not a faster way to earn)', () => {
    const standings = [{ playerId: 'me', name: 'me', color: '#fff', points: 45, places: [3], matches: 3, left: false, rank: 1 }];
    const go = (total: number) => ({ tournament: { index: total - 1, total, final: true, standings, key: 'T', points: {} } }) as unknown as GameOverData;
    const b3 = tournamentBonus(go(3), 'me')!;
    const b10 = tournamentBonus(go(10), 'me')!;
    expect(b10.coins).toBe(300);
    expect(b3.coins).toBe(90);
    // Per match of the tournament the bonus is the same.
    expect(b3.coins / 3).toBeCloseTo(b10.coins / 10, 5);
    expect(tournamentBonus({ tournament: { ...go(3).tournament!, final: false } } as GameOverData, 'me')).toBeNull();
  });
});

describe('P15.13 demo save migration v1 → v2', () => {
  it('keeps coins, inventory, quests, presets and stats; adds empty per-mode stats', () => {
    const v1 = {
      version: 1,
      demo: true,
      profile: { id: 'p1', name: 'Efe', createdAt: 1 },
      wallet: { coins: 12345, ledger: [{ tx: 'start', delta: 10000, reason: 'start', at: 1 }] },
      inventory: { owned: { 'hat.cap': 5 }, seen: [], favorites: ['hat.cap'] },
      cosmetics: { loadout: {}, presets: [{ id: 'a', name: 'Mine', loadout: {} }] },
      progression: { xp: 999, claimedLevels: [2], firstMatch: true, firstWin: true },
      quests: { daily: { period: '2026-12-22', list: [{ id: 'd_win1', progress: 1, claimed: false }], maps: [] }, weekly: { period: '', list: [], maps: [] } },
      achievements: {},
      stats: { matches: 42, wins: 7 },
      processed: ['old-key'],
      history: [],
      practiceCoins: { day: '', coins: 0 },
      prefs: {},
    };
    const { save, fresh } = loadSave(JSON.stringify(v1), NOW);
    expect(fresh).toBe(false);
    expect(save.version).toBe(SAVE_VERSION);
    expect(save.wallet.coins).toBe(12345);
    expect(save.inventory.owned['hat.cap']).toBe(5);
    expect(save.cosmetics.presets.length).toBe(1);
    expect(save.quests.daily.list[0].id).toBe('d_win1');
    expect(save.stats.matches).toBe(42);
    expect(save.processed).toContain('old-key');
    for (const m of MODE_IDS) expect(save.modeStats[m].matches).toBe(0);
    void SAVE_KEY;
  });
});
