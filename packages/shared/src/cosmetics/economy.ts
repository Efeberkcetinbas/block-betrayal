import type { Rarity } from './types';

/**
 * DEMO economy (Party Royale P2/P5/P7). All values live here (central + tunable).
 *
 * IMPORTANT: in this demo the balance, inventory and progress are stored in the browser (localStorage).
 * They are NOT a secure economy: a player can edit their own browser storage. No real money, no payment
 * API, no premium currency, no paid random boxes. A server-authoritative economy needs the planned
 * database phase (P10, see ROADMAP.md).
 */
export const ECONOMY = {
  demo: true,
  currency: 'Block Coins',
  short: 'BC',
  /** Every new demo profile starts with this much, so the shop can be tried right away. */
  startCoins: 10_000,
  rewards: {
    matchComplete: 30,
    roundSurvived: 5,
    elimination: 15,
    localBrawlWin: 25,
    matchWin: 100,
    levelUp: 150,
    firstMatch: 250,
    firstWin: 500,
  },
  xp: {
    matchComplete: 60,
    roundSurvived: 12,
    elimination: 30,
    localBrawlWin: 50,
    finalWin: 60,
    matchWin: 150,
  },
  /** Per-match caps, so a single very long match cannot produce absurd numbers. */
  matchCoinCap: 600,
  matchXpCap: 900,
  priceRanges: {
    common: [100, 300],
    uncommon: [300, 600],
    rare: [600, 1200],
    epic: [1200, 2500],
    legendary: [2500, 5000],
    mythic: [5000, 10_000],
  } as Record<Rarity, [number, number]>,
  dailyQuestReward: [75, 200] as [number, number],
  weeklyQuestReward: [300, 600] as [number, number],
  achievementReward: [100, 1000] as [number, number],
  /**
   * Practice (offline bots) and online matches with fewer than 2 humans: reduced rewards + a daily cap
   * (no unlimited coin farming with bots). Quests/achievements still count real play.
   */
  practice: { coinMultiplier: 0.25, xpMultiplier: 0.5, dailyCoinCap: 300 },
  /** A match only pays the completion reward if it lasted at least this long and this many rounds. */
  minMatchMs: 30_000,
  minRounds: 2,
  maxLevel: 100,
  dailyQuests: 3,
  weeklyQuests: 3,
} as const;

/** Price inside the rarity's range: step 0 (cheapest) … 4 (most expensive), rounded to 50. */
export function priceFor(rarity: Rarity, step = 2): number {
  const [lo, hi] = ECONOMY.priceRanges[rarity];
  const s = Math.max(0, Math.min(4, step));
  return Math.round((lo + ((hi - lo) * s) / 4) / 50) * 50;
}

/** XP needed to go from `level` to `level + 1`: quick early levels, gradually slower later. */
export function xpToNext(level: number): number {
  const l = Math.max(1, Math.floor(level)) - 1;
  return Math.round(100 + 40 * l + 6 * Math.pow(l, 1.6));
}

/** Level and progress from total XP. */
export function levelFromXp(totalXp: number): { level: number; into: number; need: number } {
  let level = 1;
  let rest = Math.max(0, Math.floor(totalXp));
  while (level < ECONOMY.maxLevel && rest >= xpToNext(level)) {
    rest -= xpToNext(level);
    level++;
  }
  return { level, into: rest, need: level >= ECONOMY.maxLevel ? 0 : xpToNext(level) };
}

// ───────────────────────────── quests & achievements ─────────────────────────────

/**
 * Metrics a finished match produces. Every one of them comes from server-verified data
 * (`gameOver` rankings/stats, brawls, destroyer history) — never from client-side guesses.
 */
export type Metric =
  | 'matches'
  | 'wins'
  | 'roundsSurvived'
  | 'elims'
  | 'brawlWins'
  | 'finalWins'
  | 'closeCalls'
  | 'mapsDistinct'
  | 'timesDestroyer'
  | 'multiElims'
  | 'bestRoundsInMatch'
  | 'comebackWins'
  | 'itemsOwned'
  | 'costumesOwned'
  // P15 Game Modes (from the per-mode stats of the demo save)
  | 'chaosWins'
  | 'brawlRoyaleWins'
  | 'teamWins'
  | 'speedWins'
  | 'powerWins'
  | 'madnessWins'
  | 'tournamentWins'
  | 'survivorWins'
  | 'infectionWins'
  | 'modesWon';

export interface QuestDef {
  id: string;
  metric: Metric;
  goal: number;
  coins: number;
  xp: number;
  text: { en: string; tr: string };
}

export const DAILY_QUESTS: QuestDef[] = [
  { id: 'd_matches3', metric: 'matches', goal: 3, coins: 100, xp: 120, text: { en: 'Complete 3 matches', tr: '3 maç tamamla' } },
  { id: 'd_survive5', metric: 'roundsSurvived', goal: 5, coins: 75, xp: 100, text: { en: 'Survive 5 rounds', tr: '5 tur hayatta kal' } },
  { id: 'd_elims3', metric: 'elims', goal: 3, coins: 150, xp: 150, text: { en: 'Eliminate 3 rivals as the destroyer', tr: 'Ebe olarak 3 rakip ele' } },
  { id: 'd_brawl1', metric: 'brawlWins', goal: 1, coins: 150, xp: 150, text: { en: 'Win a Block Brawl', tr: 'Bir Block Brawl kazan' } },
  { id: 'd_win1', metric: 'wins', goal: 1, coins: 200, xp: 200, text: { en: 'Win a match', tr: 'Bir maç kazan' } },
  { id: 'd_maps2', metric: 'mapsDistinct', goal: 2, coins: 100, xp: 100, text: { en: 'Play on 2 different worlds', tr: 'İki farklı haritada oyna' } },
  { id: 'd_destroyer2', metric: 'timesDestroyer', goal: 2, coins: 75, xp: 90, text: { en: 'Be the destroyer twice', tr: 'İki kez ebe ol' } },
  { id: 'd_close1', metric: 'closeCalls', goal: 1, coins: 100, xp: 110, text: { en: 'Pull off a close call', tr: 'Bir kıl payı kurtulma yap' } },
];

export const WEEKLY_QUESTS: QuestDef[] = [
  { id: 'w_matches20', metric: 'matches', goal: 20, coins: 500, xp: 600, text: { en: 'Complete 20 matches', tr: '20 maç tamamla' } },
  { id: 'w_elims10', metric: 'elims', goal: 10, coins: 450, xp: 500, text: { en: 'Eliminate 10 rivals', tr: '10 rakip ele' } },
  { id: 'w_wins5', metric: 'wins', goal: 5, coins: 600, xp: 700, text: { en: 'Win 5 matches', tr: '5 maç kazan' } },
  { id: 'w_finals3', metric: 'finalWins', goal: 3, coins: 500, xp: 600, text: { en: 'Win 3 Final Showdowns', tr: '3 Final Showdown kazan' } },
  { id: 'w_close10', metric: 'closeCalls', goal: 10, coins: 400, xp: 450, text: { en: 'Pull off 10 close calls', tr: '10 kıl payı kurtulma gerçekleştir' } },
  { id: 'w_survive40', metric: 'roundsSurvived', goal: 40, coins: 300, xp: 400, text: { en: 'Survive 40 rounds', tr: '40 tur hayatta kal' } },
];

export interface AchievementDef {
  id: string;
  name: string;
  metric: Metric;
  /** Tier goals (ascending). One tier = a single goal. */
  tiers: number[];
  /** Coins per tier (same length as tiers). */
  coins: number[];
  xp: number;
  /** Cosmetic ids unlocked at tier index → id. */
  items?: Record<number, string>;
  text: { en: string; tr: string };
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_blood', name: 'First Blood', metric: 'elims', tiers: [1], coins: [100], xp: 50, items: { 0: 'title.first_blood' }, text: { en: 'Eliminate your first rival', tr: 'İlk rakibini ele' } },
  { id: 'first_victory', name: 'First Victory', metric: 'wins', tiers: [1], coins: [200], xp: 100, items: { 0: 'title.winner' }, text: { en: 'Win your first match', tr: 'İlk maçını kazan' } },
  { id: 'betrayal_master', name: 'Betrayal Master', metric: 'elims', tiers: [10, 50, 100, 500, 1000], coins: [150, 300, 500, 800, 1000], xp: 120, items: { 2: 'title.betrayer', 4: 'banner.betrayal' }, text: { en: 'Eliminate rivals as the destroyer', tr: 'Ebe olarak rakip ele' } },
  { id: 'brawl_king', name: 'Brawl King', metric: 'brawlWins', tiers: [1, 5, 25, 100], coins: [150, 300, 600, 1000], xp: 120, items: { 1: 'title.brawl_king' }, text: { en: 'Win Block Brawls', tr: 'Block Brawl kazan' } },
  { id: 'lucky_survivor', name: 'Lucky Survivor', metric: 'bestRoundsInMatch', tiers: [8, 15], coins: [200, 500], xp: 120, text: { en: 'Survive many rounds in one match', tr: 'Tek maçta çok tur hayatta kal' } },
  { id: 'triple_trouble', name: 'Triple Trouble', metric: 'multiElims', tiers: [1, 10], coins: [300, 800], xp: 150, items: { 0: 'emote.evil_laugh' }, text: { en: 'Eliminate 3+ rivals with one attack', tr: 'Tek saldırıyla 3+ rakip ele' } },
  { id: 'the_original', name: 'The Original', metric: 'matches', tiers: [1], coins: [100], xp: 50, items: { 0: 'banner.original' }, text: { en: 'Play a match in the Party Royale demo', tr: 'Party Royale demosunda bir maç oyna' } },
  { id: 'collector', name: 'Collector', metric: 'itemsOwned', tiers: [25, 50, 100, 200], coins: [150, 300, 600, 1000], xp: 100, items: { 2: 'title.collector' }, text: { en: 'Own cosmetic items', tr: 'Kozmetik ürün sahibi ol' } },
  { id: 'fashion_icon', name: 'Fashion Icon', metric: 'costumesOwned', tiers: [1, 5, 12, 24], coins: [100, 300, 600, 1000], xp: 100, items: { 3: 'title.fashion_icon' }, text: { en: 'Own costumes', tr: 'Kostüm sahibi ol' } },
  { id: 'legendary_survivor', name: 'Legendary Survivor', metric: 'roundsSurvived', tiers: [50, 250, 1000], coins: [200, 500, 1000], xp: 150, items: { 2: 'title.legend' }, text: { en: 'Survive rounds', tr: 'Tur hayatta kal' } },
  { id: 'comeback_king', name: 'Comeback King', metric: 'comebackWins', tiers: [1, 10], coins: [300, 800], xp: 150, text: { en: 'Win a match after a close call', tr: 'Kıl payı kurtulduğun bir maçı kazan' } },
  { id: 'final_master', name: 'Final Master', metric: 'finalWins', tiers: [1, 5, 25], coins: [200, 500, 1000], xp: 150, items: { 1: 'title.finalist' }, text: { en: 'Win Final Showdowns', tr: 'Final Showdown kazan' } },
  { id: 'close_call_expert', name: 'Close Call Expert', metric: 'closeCalls', tiers: [10, 50, 250], coins: [150, 400, 1000], xp: 120, items: { 1: 'title.close_call' }, text: { en: 'Pull off close calls', tr: 'Kıl payı kurtul' } },
  { id: 'veteran', name: 'Veteran', metric: 'matches', tiers: [10, 50, 100, 500, 1000], coins: [100, 250, 500, 800, 1000], xp: 120, items: { 2: 'title.veteran', 4: 'banner.veteran' }, text: { en: 'Complete matches', tr: 'Maç tamamla' } },
  { id: 'destroyer', name: 'Destroyer', metric: 'timesDestroyer', tiers: [5, 25, 100, 500], coins: [100, 300, 600, 1000], xp: 120, items: { 1: 'title.destroyer' }, text: { en: 'Be the destroyer', tr: 'Ebe ol' } },
  // P15 Game Modes — coins / XP only (no new shop items or collections).
  { id: 'chaos_survivor', name: 'Chaos Survivor', metric: 'chaosWins', tiers: [1, 10, 50], coins: [200, 500, 1000], xp: 150, text: { en: 'Win Chaos matches', tr: 'Chaos maçı kazan' } },
  { id: 'brawl_champion', name: 'Brawl Champion', metric: 'brawlRoyaleWins', tiers: [1, 10, 50], coins: [150, 400, 900], xp: 120, text: { en: 'Win Brawl Royale matches', tr: 'Brawl Royale kazan' } },
  { id: 'team_player', name: 'Team Player', metric: 'teamWins', tiers: [1, 10, 50], coins: [200, 500, 1000], xp: 150, text: { en: 'Win Team Betrayal matches with your team', tr: 'Takımınla Team Betrayal kazan' } },
  { id: 'speed_master', name: 'Speed Master', metric: 'speedWins', tiers: [1, 10, 50], coins: [150, 400, 900], xp: 120, text: { en: 'Win Speed matches', tr: 'Speed maçı kazan' } },
  { id: 'power_master', name: 'Power Master', metric: 'powerWins', tiers: [1, 10, 50], coins: [150, 400, 900], xp: 120, text: { en: 'Win Power-Up matches', tr: 'Power-Up maçı kazan' } },
  { id: 'madness_survivor', name: 'Madness Survivor', metric: 'madnessWins', tiers: [1, 10, 50], coins: [150, 400, 900], xp: 120, text: { en: 'Win Random Madness matches', tr: 'Random Madness kazan' } },
  { id: 'tournament_champion', name: 'Tournament Champion', metric: 'tournamentWins', tiers: [1, 5, 20], coins: [400, 800, 1000], xp: 200, text: { en: 'Win a tournament', tr: 'Turnuva kazan' } },
  { id: 'last_survivor', name: 'Last Survivor', metric: 'survivorWins', tiers: [1, 10, 50], coins: [200, 500, 1000], xp: 150, text: { en: 'Survive an Infection match', tr: 'Infection maçında hayatta kal' } },
  { id: 'infection_master', name: 'Infection Master', metric: 'infectionWins', tiers: [1, 10, 50], coins: [200, 500, 1000], xp: 150, text: { en: 'Win Infection matches as the infected', tr: 'Enfekte olarak Infection kazan' } },
  { id: 'multiverse_champion', name: 'Multiverse Champion', metric: 'modesWon', tiers: [3, 6, 9], coins: [300, 600, 1000], xp: 200, text: { en: 'Win in different game modes', tr: 'Farklı oyun modlarında kazan' } },
];

/** Cosmetics earned at player levels (besides the per-level coin reward). */
export const LEVEL_REWARDS: { level: number; item: string }[] = [
  { level: 2, item: 'title.rookie' },
  { level: 3, item: 'emote.thumbs_up' },
  { level: 5, item: 'banner.sunrise' },
  { level: 7, item: 'hat.propeller' },
  { level: 10, item: 'title.block_star' },
  { level: 12, item: 'trail.stardust' },
  { level: 15, item: 'banner.galaxy' },
  { level: 20, item: 'victory.level_twenty' },
  { level: 25, item: 'title.party_royal' },
  { level: 30, item: 'wings.level_thirty' },
];
