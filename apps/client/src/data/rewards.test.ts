import { describe, expect, it } from 'vitest';
import { ECONOMY, levelFromXp, type GameOverData, type RankingEntry } from '@bb/shared';
import { MemoryStore } from './storage';
import { createLocalDataLayer } from './repositories';
import { createRewards, isoWeek, questDef, type MatchReport } from './rewards';

const NOW = Date.UTC(2026, 11, 14, 12, 0, 0);
const layer = () => {
  const d = createLocalDataLayer(new MemoryStore(), () => NOW);
  return { d, r: createRewards(d) };
};
const rank = (id: string, place: number, o: Partial<RankingEntry['stats']> = {}): RankingEntry => ({ playerId: id, name: id, color: '#fff', isBot: id !== 'me', place, roundsSurvived: o.roundsSurvived ?? 0, eliminatedRound: null, stats: { roundsSurvived: 0, timesDestroyer: 0, eliminationsCaused: 0, blocksDestroyed: 0, selfHits: 0, fellOffEdge: 0, closeCalls: 0, ...o } });
function report(o: { key?: string; won?: boolean; stats?: Partial<RankingEntry['stats']>; practice?: boolean; humans?: number; durationMs?: number; rounds?: number; brawls?: GameOverData['brawls']; history?: GameOverData['destroyerHistory']; map?: string; now?: number } = {}): MatchReport {
  return {
    gameOver: {
      matchKey: o.key ?? 'm1',
      winnerId: o.won ? 'me' : 'b1',
      draw: false,
      rounds: o.rounds ?? 6,
      durationMs: o.durationMs ?? 120_000,
      rankings: [rank(o.won ? 'me' : 'b1', 1, o.won ? o.stats : {}), rank(o.won ? 'b1' : 'me', 2, o.won ? {} : o.stats)],
      destroyerHistory: o.history ?? [],
      brawls: o.brawls,
    },
    meId: 'me',
    practice: o.practice ?? false,
    humans: o.humans ?? 2,
    mapId: o.map ?? 'grass',
    serverNow: o.now ?? NOW,
  };
}

describe('match rewards (demo, from the server-verified game over)', () => {
  it('pays the configured coins / XP for what the server reports: complete, survived rounds, eliminations, local brawl wins, win', async () => {
    const { d, r } = layer();
    const s = await r.processMatch(report({ won: true, stats: { roundsSurvived: 4, eliminationsCaused: 2 }, brawls: [{ id: 'b', final: false, cell: [0, 0], fighters: ['me', 'x'], winnerId: 'me', reason: 'push', eliminated: [] }] }));
    const E = ECONOMY.rewards;
    const expected = E.matchComplete + 4 * E.roundSurvived + 2 * E.elimination + E.localBrawlWin + E.matchWin;
    expect(s.processed).toBe(true);
    expect(s.coins.reduce((a, l) => a + l.amount, 0)).toBe(expected);
    expect(s.firstMatch && s.firstWin).toBe(true);
    const balance = await d.wallet.balance();
    expect(balance).toBeGreaterThanOrEqual(ECONOMY.startCoins + expected + E.firstMatch + E.firstWin);
    const st = await d.stats.get();
    expect([st.matches, st.wins, st.elims, st.roundsSurvived, st.brawlWins]).toEqual([1, 1, 2, 4, 1]);
  });

  it('the same match is never rewarded twice', async () => {
    const { d, r } = layer();
    await r.processMatch(report({ key: 'dup', stats: { roundsSurvived: 2 } }));
    const b1 = await d.wallet.balance();
    const again = await r.processMatch(report({ key: 'dup', stats: { roundsSurvived: 2 } }));
    expect(again).toMatchObject({ processed: false, reason: 'DUPLICATE', totalCoins: 0 });
    expect(await d.wallet.balance()).toBe(b1);
    expect((await d.stats.get()).matches).toBe(1);
  });

  it('a player not in the match gets nothing; too-short matches pay no completion reward', async () => {
    const { r } = layer();
    const rep = report();
    rep.meId = 'spectator';
    expect(await r.processMatch(rep)).toMatchObject({ processed: false, reason: 'NOT_IN_MATCH' });
    const short = await r.processMatch(report({ key: 'short', durationMs: 5000, rounds: 1 }));
    expect(short.coins.find((l) => l.label === 'matchComplete')).toBeUndefined();
  });

  it('practice / bot-only matches: reduced coins with a daily cap (no unlimited farming)', async () => {
    const { r } = layer();
    let total = 0;
    for (let i = 0; i < 40; i++) {
      const s = await r.processMatch(report({ key: `p${i}`, won: true, practice: true, humans: 1, stats: { roundsSurvived: 10, eliminationsCaused: 5 } }));
      if (i > 0) total += s.totalCoins - s.levelUps.reduce((a, x) => a + x.coins, 0) - s.achievements.reduce((a, x) => a + x.coins, 0) - s.collections.length * 500;
    }
    expect(total).toBeLessThanOrEqual(ECONOMY.practice.dailyCoinCap);
    // Next (server) day the cap resets.
    const next = await r.processMatch(report({ key: 'nextday', won: true, practice: true, humans: 1, stats: { roundsSurvived: 1 }, now: NOW + 86_400_000 }));
    expect(next.practiceCapped).toBe(false);
  });

  it('per-match caps keep one huge match bounded', async () => {
    const { r } = layer();
    const s = await r.processMatch(report({ won: true, stats: { roundsSurvived: 200, eliminationsCaused: 100 } }));
    expect(s.coins.reduce((a, l) => a + l.amount, 0)).toBeGreaterThan(ECONOMY.matchCoinCap);
    const matchCoins = s.totalCoins - ECONOMY.rewards.firstMatch - ECONOMY.rewards.firstWin - s.levelUps.reduce((a, x) => a + x.coins, 0) - s.achievements.reduce((a, x) => a + x.coins, 0);
    expect(matchCoins).toBe(ECONOMY.matchCoinCap);
    expect(s.totalXp).toBe(ECONOMY.matchXpCap);
  });

  it('XP levels up with +150 BC per level and level reward items (once)', async () => {
    const { d, r } = layer();
    for (let i = 0; i < 12; i++) await r.processMatch(report({ key: `l${i}`, won: true, stats: { roundsSurvived: 10, eliminationsCaused: 4 } }));
    const save = d.tx.snapshot();
    const lv = levelFromXp(save.progression.xp).level;
    expect(lv).toBeGreaterThanOrEqual(5);
    expect(save.progression.claimedLevels.slice().sort((a, b) => a - b)).toEqual(Array.from({ length: lv - 1 }, (_, i) => i + 2));
    expect(save.inventory.owned['title.rookie']).toBeDefined(); // level 2 reward
    expect(save.inventory.owned['banner.sunrise']).toBeDefined(); // level 5 reward
    expect(save.wallet.ledger.filter((e) => e.tx.startsWith('level:')).length).toBe(lv - 1);
  });

  it('quests: daily / weekly from server time, progress from verified stats, claim once', async () => {
    const { d, r } = layer();
    await r.processMatch(report({ key: 'q1', won: true, stats: { roundsSurvived: 3, eliminationsCaused: 3, timesDestroyer: 2, closeCalls: 1 }, map: 'lava' }));
    const save = d.tx.snapshot();
    expect(save.quests.daily.period).toBe('2026-12-14');
    expect(save.quests.weekly.period).toBe(isoWeek(NOW));
    expect(save.quests.daily.list).toHaveLength(ECONOMY.dailyQuests);
    const done = [...save.quests.daily.list, ...save.quests.weekly.list].find((q) => q.progress >= questDef(q.id)!.goal);
    const notDone = [...save.quests.daily.list, ...save.quests.weekly.list].find((q) => q.progress < questDef(q.id)!.goal);
    if (notDone) expect(await r.claimQuest(notDone.id, NOW)).toEqual({ ok: false });
    if (done) {
      const b = await d.wallet.balance();
      const c = await r.claimQuest(done.id, NOW);
      expect(c.ok).toBe(true);
      expect(await d.wallet.balance()).toBe(b + questDef(done.id)!.coins + (c.ok ? c.levelUps.reduce((a, x) => a + x.coins, 0) + c.achievements.reduce((a, x) => a + x.coins, 0) : 0));
      expect(await r.claimQuest(done.id, NOW)).toEqual({ ok: false }); // once
    }
    // A new day rolls the daily quests; claimed rewards and XP are kept.
    const xp = d.tx.snapshot().progression.xp;
    await r.refresh(NOW + 86_400_000);
    expect(d.tx.snapshot().quests.daily.period).toBe('2026-12-15');
    expect(d.tx.snapshot().progression.xp).toBe(xp);
  });

  it('achievements: tiers unlock once with coins / titles; multi-elimination from the destroyer history', async () => {
    const { d, r } = layer();
    const s = await r.processMatch(report({ key: 'a1', won: true, stats: { eliminationsCaused: 3, timesDestroyer: 1 }, history: [{ round: 2, playerId: 'me', name: 'me', attackType: 'square', targets: [], autoTarget: false, eliminated: ['a', 'b', 'c'] }] }));
    const ids = s.achievements.map((a) => a.id);
    expect(ids).toContain('first_blood');
    expect(ids).toContain('first_victory');
    expect(ids).toContain('triple_trouble');
    expect(ids).toContain('the_original');
    const save = d.tx.snapshot();
    expect(save.inventory.owned['title.first_blood']).toBeDefined();
    expect(save.inventory.owned['emote.evil_laugh']).toBeDefined();
    const s2 = await r.processMatch(report({ key: 'a2', stats: { eliminationsCaused: 1 } }));
    expect(s2.achievements.map((a) => a.id)).not.toContain('first_blood');
  });

  it('purchases unlock collector / costume achievements once; levels reached by achievement XP are paid once', async () => {
    const { d, r } = layer();
    const { createShop } = await import('./services');
    const shop = createShop(d);
    const costume = (await import('@bb/shared')).CATALOG.find((x) => x.slot === 'costume' && x.price > 0 && x.ready)!;
    expect((await shop.buy(costume.id)).ok).toBe(true);
    const a = await r.afterPurchase();
    expect(a.achievements.map((x) => x.id)).toContain('fashion_icon');
    expect((await r.afterPurchase()).achievements).toEqual([]); // once
    // Achievement XP that crosses a level is paid at the next check, exactly once.
    const save = d.tx.snapshot();
    const lv = levelFromXp(save.progression.xp).level;
    expect(save.progression.claimedLevels.length).toBe(lv - 1);
    await r.processMatch(report({ key: 'after-buy', stats: { roundsSurvived: 1 } }));
    const after = d.tx.snapshot();
    expect(new Set(after.progression.claimedLevels).size).toBe(after.progression.claimedLevels.length);
  });
});

