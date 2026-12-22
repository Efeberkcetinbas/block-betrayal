import { ACHIEVEMENTS, CATALOG, DAILY_QUESTS, ECONOMY, itemById, LEVEL_REWARDS, levelFromXp, matchRewardLines, MODE_IDS, tournamentBonus, WEEKLY_QUESTS, type GameOverData, type Metric, type QuestDef } from '@bb/shared';
import type { DataLayer } from './repositories';
import { MAX_HISTORY, MAX_PROCESSED, type DemoSave, type QuestPeriod } from './save';

/**
 * Match rewards, XP, levels, quests and achievements (Party Royale P7) — DEMO, stored locally.
 * Everything is derived from the server-verified `gameOver` (rankings, stats, brawls, destroyer history)
 * and applied once per `matchKey`. Practice / bot-only matches give reduced coins with a daily cap.
 * Not a secure economy: the local save can be edited (docs/DEMO-DATA.md).
 */
export interface MatchReport {
  gameOver: GameOverData;
  meId: string;
  practice: boolean;
  /** Humans that played the match (bots excluded). */
  humans: number;
  mapId: string;
  /** Server time when the match ended (daily / weekly periods use server time). */
  serverNow: number;
}
export interface Line {
  label: string;
  amount: number;
}
export interface RewardSummary {
  key: string;
  processed: boolean;
  reason?: 'DUPLICATE' | 'NOT_IN_MATCH';
  /** Server-verified coin lines before the practice multiplier / caps. */
  coins: Line[];
  /** Coins actually paid for the match itself (after practice multiplier, caps, daily limit). */
  matchCoins: number;
  /** One-time bonuses paid with this match (first match / win, achievements, level-ups, collections). */
  bonus: Line[];
  xp: Line[];
  totalCoins: number;
  totalXp: number;
  levelBefore: number;
  levelAfter: number;
  xpBefore: number;
  xpAfter: number;
  levelUps: { level: number; coins: number; item?: string }[];
  questsProgressed: { id: string; text: QuestDef['text']; progress: number; goal: number; done: boolean }[];
  achievements: { id: string; name: string; tier: number; coins: number; item?: string }[];
  newItems: string[];
  firstMatch: boolean;
  firstWin: boolean;
  practiceCapped: boolean;
  records: string[];
  collections: string[];
  won: boolean;
}

const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);
/** ISO week id ("2026-W51"), UTC. */
export function isoWeek(t: number) {
  const d = new Date(t);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThu.getTime()) / 86400000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
function pickQuests(pool: QuestDef[], period: string, n: number): QuestDef[] {
  let h = 2166136261;
  for (const c of period) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const idx = pool.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    h = (Math.imul(h, 1103515245) + 12345) >>> 0;
    const j = h % (i + 1);
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx.slice(0, n).map((i) => pool[i]);
}
export const questDef = (id: string) => DAILY_QUESTS.find((q) => q.id === id) ?? WEEKLY_QUESTS.find((q) => q.id === id);

/** Rolls daily / weekly quests over when the period changed (earned rewards are never lost: claimed ones stay claimed in history). */
export function refreshQuests(d: DemoSave, now: number) {
  const day = utcDay(now);
  const week = isoWeek(now);
  if (d.quests.daily.period !== day) d.quests.daily = { period: day, list: pickQuests(DAILY_QUESTS, day, ECONOMY.dailyQuests).map((q) => ({ id: q.id, progress: 0, claimed: false })), maps: [] };
  if (d.quests.weekly.period !== week) d.quests.weekly = { period: week, list: pickQuests(WEEKLY_QUESTS, week, ECONOMY.weeklyQuests).map((q) => ({ id: q.id, progress: 0, claimed: false })), maps: [] };
}

const credit = (d: DemoSave, tx: string, amount: number, reason: string) => {
  if (amount <= 0 || d.wallet.ledger.some((e) => e.tx === tx)) return 0;
  d.wallet.coins += amount;
  d.wallet.ledger = [...d.wallet.ledger, { tx, delta: amount, reason, at: Date.now() }].slice(-120);
  return amount;
};
const grant = (d: DemoSave, id: string | undefined, out: string[]) => {
  if (!id || id in d.inventory.owned || !itemById(id)) return;
  d.inventory.owned[id] = Date.now();
  out.push(id);
};

/** Metric values reached so far (cumulative stats, per-match bests, collection counts). */
function metricValue(d: DemoSave, m: Metric): number {
  const s = d.stats;
  switch (m) {
    case 'matches':
      return s.matches;
    case 'wins':
      return s.wins;
    case 'roundsSurvived':
      return s.roundsSurvived;
    case 'elims':
      return s.elims;
    case 'brawlWins':
      return s.brawlWins;
    case 'finalWins':
      return s.finalWins;
    case 'closeCalls':
      return s.closeCalls;
    case 'timesDestroyer':
      return s.timesDestroyer;
    case 'multiElims':
      return s.multiElims;
    case 'bestRoundsInMatch':
      return s.bestRoundsInMatch;
    case 'comebackWins':
      return s.comebackWins;
    case 'itemsOwned':
      return Object.keys(d.inventory.owned).length + CATALOG.filter((x) => x.free).length;
    case 'costumesOwned':
      return Object.keys(d.inventory.owned).filter((id) => id.startsWith('costume.')).length;
    // P15 per-mode metrics
    case 'chaosWins':
      return d.modeStats.chaos.wins;
    case 'brawlRoyaleWins':
      return d.modeStats.brawl_royale.wins;
    case 'teamWins':
      return d.modeStats.team.teamWins;
    case 'speedWins':
      return d.modeStats.speed.wins;
    case 'powerWins':
      return d.modeStats.powerup.wins;
    case 'madnessWins':
      return d.modeStats.madness.wins;
    case 'tournamentWins':
      return d.modeStats.tournament.tournamentWins;
    case 'survivorWins':
      return d.modeStats.infection.survivorWins;
    case 'infectionWins':
      return d.modeStats.infection.infectionWins;
    case 'modesWon':
      return MODE_IDS.filter((m) => (m === 'tournament' ? d.modeStats[m].tournamentWins : d.modeStats[m].wins) > 0).length;
    default:
      return 0;
  }
}

/** Unlocks achievement tiers reached (coins + items, once per tier). Used after matches and purchases. */
export function checkAchievements(d: DemoSave, out: RewardSummary['achievements'], items: string[]) {
  for (const a of ACHIEVEMENTS) {
    const st = d.achievements[a.id] ?? { progress: 0, tier: 0 };
    st.progress = metricValue(d, a.metric);
    while (st.tier < a.tiers.length && st.progress >= a.tiers[st.tier]) {
      const coins = credit(d, `ach:${a.id}:${st.tier}`, a.coins[st.tier], 'achievement');
      d.progression.xp += a.xp;
      const item = a.items?.[st.tier];
      grant(d, item, items);
      out.push({ id: a.id, name: a.name, tier: st.tier + 1, coins, item });
      st.tier++;
    }
    d.achievements[a.id] = st;
  }
}

/** Effect collection completion: all built effects of a collection owned → one-time reward. */
export const COLLECTION_REWARD = 500;
export function checkCollections(d: DemoSave, out: string[]) {
  for (const c of ['elemental', 'cosmic', 'funny', 'digital', 'magic', 'luxury', 'cartoon', 'mystery']) {
    const items = CATALOG.filter((x) => x.ready && x.collection === c);
    if (!items.length || d.prefs[`coll:${c}`]) continue;
    if (items.every((x) => x.id in d.inventory.owned)) {
      d.prefs[`coll:${c}`] = true;
      credit(d, `coll:${c}`, COLLECTION_REWARD, 'collection');
      out.push(c);
    }
  }
}

/**
 * Level rewards (+150 BC each and the level items) for every level reached and not yet claimed — also levels
 * reached through achievement XP after a purchase, so nothing is skipped and nothing is paid twice.
 */
function levelUps(d: DemoSave, after: number, out: RewardSummary['levelUps'], items: string[]) {
  for (let lv = 2; lv <= after; lv++) {
    if (d.progression.claimedLevels.includes(lv)) continue;
    d.progression.claimedLevels.push(lv);
    const coins = credit(d, `level:${lv}`, ECONOMY.rewards.levelUp, 'level');
    const item = LEVEL_REWARDS.find((x) => x.level === lv)?.item;
    grant(d, item, items);
    out.push({ level: lv, coins, item });
  }
}

export function computeAndApply(d: DemoSave, r: MatchReport): RewardSummary {
  const go = r.gameOver;
  const key = go.matchKey ?? `${r.mapId}-${go.rounds}-${go.durationMs}-${go.winnerId ?? 'draw'}`;
  const lvl0 = levelFromXp(d.progression.xp);
  const base: RewardSummary = { key, processed: false, coins: [], matchCoins: 0, bonus: [], xp: [], totalCoins: 0, totalXp: 0, levelBefore: lvl0.level, levelAfter: lvl0.level, xpBefore: d.progression.xp, xpAfter: d.progression.xp, levelUps: [], questsProgressed: [], achievements: [], newItems: [], firstMatch: false, firstWin: false, practiceCapped: false, records: [], collections: [], won: false };
  const me = go.rankings.find((x) => x.playerId === r.meId);
  if (!me) return { ...base, reason: 'NOT_IN_MATCH' };
  if (d.processed.includes(key)) return { ...base, reason: 'DUPLICATE' };
  d.processed = [...d.processed, key].slice(-MAX_PROCESSED);
  const now = r.serverNow;
  refreshQuests(d, now);

  // Mode-aware lines (Classic: exactly the original lines; see shared modeRewards.ts).
  const rl = matchRewardLines(go, r.meId)!;
  const won = rl.won;
  const st = me.stats;
  const localBrawlWins = rl.localBrawlWins;
  const finalWin = rl.finalWin;
  const multi = go.destroyerHistory.filter((h) => h.playerId === r.meId && (h.eliminated?.length ?? 0) >= 3).length;
  const reduced = r.practice || r.humans < 2;
  const R = ECONOMY.rewards;
  const lines = rl.lines;
  let coins = Math.min(ECONOMY.matchCoinCap, lines.reduce((a, l) => a + l[1], 0));
  let xp = Math.min(ECONOMY.matchXpCap, lines.reduce((a, l) => a + l[2], 0));
  if (reduced) {
    coins = Math.floor(coins * ECONOMY.practice.coinMultiplier);
    xp = Math.floor(xp * ECONOMY.practice.xpMultiplier);
    const day = utcDay(now);
    if (d.practiceCoins.day !== day) d.practiceCoins = { day, coins: 0 };
    const room = Math.max(0, ECONOMY.practice.dailyCoinCap - d.practiceCoins.coins);
    if (coins > room) base.practiceCapped = true;
    coins = Math.min(coins, room);
    d.practiceCoins.coins += coins;
  }
  base.coins = lines.filter((l) => l[1] > 0).map(([label, c]) => ({ label, amount: c }));
  base.xp = lines.filter((l) => l[2] > 0).map(([label, , x]) => ({ label, amount: x }));
  base.matchCoins = credit(d, `match:${key}`, coins, reduced ? 'practice' : 'match');
  base.totalCoins = base.matchCoins;
  base.totalXp = xp;
  d.progression.xp += xp;

  // First match / first win (once ever).
  if (!d.progression.firstMatch) {
    d.progression.firstMatch = true;
    base.firstMatch = true;
    const c = credit(d, 'first-match', R.firstMatch, 'first match');
    base.totalCoins += c;
    base.bonus.push({ label: 'firstMatch', amount: c });
  }
  if (won && !d.progression.firstWin) {
    d.progression.firstWin = true;
    base.firstWin = true;
    const c = credit(d, 'first-win', R.firstWin, 'first win');
    base.totalCoins += c;
    base.bonus.push({ label: 'firstWin', amount: c });
  }

  // Statistics + records.
  const s = d.stats;
  s.matches++;
  if (reduced) s.practiceMatches++;
  if (won) s.wins++;
  s.roundsSurvived += st.roundsSurvived;
  s.elims += st.eliminationsCaused;
  s.brawlWins += localBrawlWins;
  if (finalWin) s.finalWins++;
  s.closeCalls += st.closeCalls;
  s.timesDestroyer += st.timesDestroyer;
  s.multiElims += multi;
  s.blocksDestroyed += st.blocksDestroyed;
  s.playMs += go.durationMs;
  if (won && st.closeCalls > 0) s.comebackWins++;
  s.bestRoundsInMatch = Math.max(s.bestRoundsInMatch, st.roundsSurvived);
  // P15.13 per-mode stats (the match's own mode; a tournament's matches count under their mode).
  const ms = d.modeStats[go.mode ?? 'classic'];
  ms.matches++;
  if (won) ms.wins++;
  else ms.losses++;
  ms.elims += st.eliminationsCaused;
  ms.bestPlace = ms.bestPlace ? Math.min(ms.bestPlace, me.place) : me.place;
  ms.bestRounds = Math.max(ms.bestRounds, st.roundsSurvived);
  ms.brawlWins += localBrawlWins + (go.mode === 'brawl_royale' ? (go.series?.wins[r.meId] ?? 0) : 0);
  if (go.teams && won) ms.teamWins++;
  if (go.infection && won) {
    if (go.infection.winner === 'survivors') ms.survivorWins++;
    else ms.infectionWins++;
  }
  // Tournament finale: a separate bonus, processed once per tournament (its own key, never with a match key).
  const tb = tournamentBonus(go, r.meId);
  if (tb && go.tournament && !d.processed.includes(`tour:${go.tournament.key}`)) {
    d.processed = [...d.processed, `tour:${go.tournament.key}`].slice(-MAX_PROCESSED);
    const ts = d.modeStats.tournament;
    ts.matches++;
    if (tb.rank === 1) (ts.tournamentWins++, ts.wins++);
    else ts.losses++;
    ts.bestPlace = ts.bestPlace ? Math.min(ts.bestPlace, tb.rank) : tb.rank;
    const coins = Math.floor(tb.coins * (reduced ? ECONOMY.practice.coinMultiplier : 1));
    const c = credit(d, `tour:${go.tournament.key}`, coins, 'tournament');
    base.totalCoins += c;
    base.bonus.push({ label: 'tournament', amount: c });
    const xpB = Math.floor(tb.xp * (reduced ? ECONOMY.practice.xpMultiplier : 1));
    base.totalXp += xpB;
    d.progression.xp += xpB;
  }
  const rec = s.records;
  if (st.eliminationsCaused > rec.mostElimsMatch) (rec.mostElimsMatch = st.eliminationsCaused), base.records.push('mostElimsMatch');
  if (st.roundsSurvived > rec.mostRoundsMatch) (rec.mostRoundsMatch = st.roundsSurvived), base.records.push('mostRoundsMatch');
  if (go.durationMs > rec.longestMatchMs) (rec.longestMatchMs = go.durationMs), base.records.push('longestMatchMs');
  if (won && (rec.fastestWinMs === 0 || go.durationMs < rec.fastestWinMs)) (rec.fastestWinMs = go.durationMs), base.records.push('fastestWinMs');

  // Quests (progress counts; rewards are claimed in the Missions screen, once).
  const perMatch: Partial<Record<Metric, number>> = { matches: 1, wins: won ? 1 : 0, roundsSurvived: st.roundsSurvived, elims: st.eliminationsCaused, brawlWins: localBrawlWins, finalWins: finalWin ? 1 : 0, closeCalls: st.closeCalls, timesDestroyer: st.timesDestroyer };
  for (const per of [d.quests.daily, d.quests.weekly] as QuestPeriod[]) {
    if (!per.maps.includes(r.mapId)) per.maps = [...per.maps, r.mapId].slice(-20);
    for (const q of per.list) {
      const def = questDef(q.id);
      if (!def) continue;
      const add = def.metric === 'mapsDistinct' ? per.maps.length - q.progress : (perMatch[def.metric] ?? 0);
      const before = q.progress;
      q.progress = Math.min(def.goal, q.progress + Math.max(0, add));
      if (q.progress !== before) base.questsProgressed.push({ id: q.id, text: def.text, progress: q.progress, goal: def.goal, done: q.progress >= def.goal });
    }
  }

  // Achievements (auto-granted), collections, level-ups.
  checkAchievements(d, base.achievements, base.newItems);
  checkCollections(d, base.collections);
  const lv1 = levelFromXp(d.progression.xp);
  levelUps(d, lv1.level, base.levelUps, base.newItems);
  base.levelAfter = lv1.level;
  base.xpAfter = d.progression.xp;
  const achCoins = base.achievements.reduce((a, x) => a + x.coins, 0);
  const lvlCoins = base.levelUps.reduce((a, x) => a + x.coins, 0);
  const collCoins = base.collections.length * COLLECTION_REWARD;
  if (achCoins) base.bonus.push({ label: 'achievements', amount: achCoins });
  if (lvlCoins) base.bonus.push({ label: 'levelUps', amount: lvlCoins });
  if (collCoins) base.bonus.push({ label: 'collections', amount: collCoins });
  base.totalCoins += achCoins + lvlCoins + collCoins;
  base.won = won;
  base.processed = true;
  d.history = [...d.history, { key, at: now, practice: reduced, place: me.place, players: go.rankings.length, won, coins: base.totalCoins, xp: base.totalXp, mapId: r.mapId }].slice(-MAX_HISTORY);
  return base;
}

export function createRewards(data: DataLayer) {
  return {
    processMatch: (r: MatchReport) => data.tx.transact((d) => computeAndApply(d, r)),
    /** Claims a completed quest's reward (once). */
    claimQuest: (id: string, now: number) =>
      data.tx.transact((d) => {
        refreshQuests(d, now);
        const q = [...d.quests.daily.list, ...d.quests.weekly.list].find((x) => x.id === id);
        const def = questDef(id);
        if (!q || !def || q.claimed || q.progress < def.goal) return { ok: false as const };
        q.claimed = true;
        const period = d.quests.daily.list.includes(q) ? d.quests.daily.period : d.quests.weekly.period;
        const coins = credit(d, `quest:${period}:${id}`, def.coins, 'quest');
        d.progression.xp += def.xp;
        const ups: RewardSummary['levelUps'] = [];
        const items: string[] = [];
        const ach: RewardSummary['achievements'] = [];
        checkAchievements(d, ach, items);
        levelUps(d, levelFromXp(d.progression.xp).level, ups, items);
        return { ok: true as const, coins, xp: def.xp, levelUps: ups, items, achievements: ach };
      }),
    /** Opens the current quest periods (after a day / week change). */
    refresh: (now: number) => data.tx.transact((d) => refreshQuests(d, now)),
    /** After a purchase: collection / collector achievements. */
    afterPurchase: () =>
      data.tx.transact((d) => {
        const ach: RewardSummary['achievements'] = [];
        const items: string[] = [];
        const colls: string[] = [];
        const ups: RewardSummary['levelUps'] = [];
        checkAchievements(d, ach, items);
        checkCollections(d, colls);
        levelUps(d, levelFromXp(d.progression.xp).level, ups, items);
        return { achievements: ach, items, collections: colls, levelUps: ups };
      }),
  };
}
