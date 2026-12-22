import { ACHIEVEMENTS, ECONOMY, MODE_IDS, itemById, normalizeLoadout, type Loadout, type ModeId } from '@bb/shared';

/**
 * Versioned DEMO save document (one per browser). NOT a secure account: anything here can be edited
 * by the player. It exists so the demo shop / locker / progression can be played and tested before a
 * real database exists (ROADMAP P10). Loading never throws: corrupt, partial or old data is repaired.
 */
export const SAVE_KEY = 'bb-demo-save';
export const SAVE_VERSION = 2;

/**
 * P15.13 statistics of one game mode (the general `stats` stay as they were). Tournament: matches = finished
 * tournaments, wins = titles. Infection: `infectionWins` as the infected, `survivorWins` as a survivor.
 */
export interface ModeStats {
  matches: number;
  wins: number;
  losses: number;
  elims: number;
  /** Best place ever (0 = none yet). */
  bestPlace: number;
  bestRounds: number;
  brawlWins: number;
  teamWins: number;
  tournamentWins: number;
  infectionWins: number;
  survivorWins: number;
}
export const emptyModeStats = (): ModeStats => ({ matches: 0, wins: 0, losses: 0, elims: 0, bestPlace: 0, bestRounds: 0, brawlWins: 0, teamWins: 0, tournamentWins: 0, infectionWins: 0, survivorWins: 0 });

export interface LedgerEntry {
  /** Idempotency key (purchase id, match key + reward kind …). */
  tx: string;
  delta: number;
  reason: string;
  at: number;
}

export interface QuestSlot {
  id: string;
  progress: number;
  claimed: boolean;
}
export interface QuestPeriod {
  /** "2026-12-14" (daily) / "2026-W51" (weekly), UTC. */
  period: string;
  list: QuestSlot[];
  /** Distinct worlds played in this period (for the "2 different maps" quest). */
  maps: string[];
}

export interface Stats {
  matches: number;
  wins: number;
  roundsSurvived: number;
  elims: number;
  brawlWins: number;
  finalWins: number;
  closeCalls: number;
  timesDestroyer: number;
  multiElims: number;
  bestRoundsInMatch: number;
  comebackWins: number;
  blocksDestroyed: number;
  practiceMatches: number;
  playMs: number;
  records: { mostElimsMatch: number; mostRoundsMatch: number; longestMatchMs: number; fastestWinMs: number };
}

export interface MatchLog {
  key: string;
  at: number;
  practice: boolean;
  place: number;
  players: number;
  won: boolean;
  coins: number;
  xp: number;
  mapId: string;
}

export interface DemoSave {
  version: number;
  demo: true;
  profile: { id: string; name: string; createdAt: number };
  wallet: { coins: number; ledger: LedgerEntry[] };
  inventory: { owned: Record<string, number>; seen: string[]; favorites: string[] };
  cosmetics: { loadout: Loadout; presets: { id: string; name: string; loadout: Loadout }[] };
  progression: { xp: number; claimedLevels: number[]; firstMatch: boolean; firstWin: boolean };
  quests: { daily: QuestPeriod; weekly: QuestPeriod };
  achievements: Record<string, { progress: number; tier: number }>;
  stats: Stats;
  /** P15.13 per-mode statistics (save v2). */
  modeStats: Record<ModeId, ModeStats>;
  /** Matches already rewarded (dedupe; newest last, capped). */
  processed: string[];
  history: MatchLog[];
  practiceCoins: { day: string; coins: number };
  prefs: Record<string, string | number | boolean>;
}

export const MAX_LEDGER = 120;
export const MAX_PROCESSED = 300;
export const MAX_HISTORY = 30;
export const MAX_PRESETS = 6;

const emptyStats = (): Stats => ({
  matches: 0,
  wins: 0,
  roundsSurvived: 0,
  elims: 0,
  brawlWins: 0,
  finalWins: 0,
  closeCalls: 0,
  timesDestroyer: 0,
  multiElims: 0,
  bestRoundsInMatch: 0,
  comebackWins: 0,
  blocksDestroyed: 0,
  practiceMatches: 0,
  playMs: 0,
  records: { mostElimsMatch: 0, mostRoundsMatch: 0, longestMatchMs: 0, fastestWinMs: 0 },
});

const rid = () => {
  try {
    return crypto.randomUUID();
  } catch {
    return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
};

export function freshSave(now = Date.now(), name = ''): DemoSave {
  return {
    version: SAVE_VERSION,
    demo: true,
    profile: { id: rid(), name, createdAt: now },
    wallet: { coins: ECONOMY.startCoins, ledger: [{ tx: 'start', delta: ECONOMY.startCoins, reason: 'start', at: now }] },
    inventory: { owned: {}, seen: [], favorites: [] },
    cosmetics: { loadout: normalizeLoadout(null), presets: [] },
    progression: { xp: 0, claimedLevels: [], firstMatch: false, firstWin: false },
    quests: { daily: { period: '', list: [], maps: [] }, weekly: { period: '', list: [], maps: [] } },
    achievements: Object.fromEntries(ACHIEVEMENTS.map((x) => [x.id, { progress: 0, tier: 0 }])),
    stats: emptyStats(),
    modeStats: Object.fromEntries(MODE_IDS.map((m) => [m, emptyModeStats()])) as Record<ModeId, ModeStats>,
    processed: [],
    history: [],
    practiceCoins: { day: '', coins: 0 },
    prefs: {},
  };
}

// ───────────────────────────── migrations ─────────────────────────────

type Raw = Record<string, unknown>;
/**
 * migrations[n] upgrades a document of version n-1 to version n. Add a new entry (and bump
 * SAVE_VERSION) whenever the shape changes; never edit an old migration.
 */
export const MIGRATIONS: Record<number, (doc: Raw) => Raw> = {
  // v0 → v1: pre-versioned documents (none were shipped; keeps the path tested).
  1: (doc) => ({ ...doc, version: 1, demo: true }),
  // v1 → v2 (P15 Game Modes): per-mode stats start empty; coins, inventory, quests, presets and stats are kept as they are.
  2: (doc) => ({ ...doc, version: 2, modeStats: {} }),
};

/** Parses + migrates + sanitizes. Never throws; returns a fresh save when nothing usable is left. */
export function loadSave(text: string | null, now = Date.now()): { save: DemoSave; repaired: boolean; fresh: boolean } {
  if (!text) return { save: freshSave(now), repaired: false, fresh: true };
  let doc: Raw;
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    doc = parsed as Raw;
  } catch {
    return { save: freshSave(now), repaired: true, fresh: true };
  }
  let v = typeof doc.version === 'number' && Number.isFinite(doc.version) ? Math.floor(doc.version) : 0;
  if (v > SAVE_VERSION) {
    // Written by a newer build (e.g. after a rollback): keep what we understand, do not crash.
    v = SAVE_VERSION;
  }
  try {
    while (v < SAVE_VERSION) {
      v++;
      doc = MIGRATIONS[v](doc);
    }
  } catch {
    return { save: freshSave(now), repaired: true, fresh: true };
  }
  const { save, repaired } = sanitize(doc, now);
  return { save, repaired, fresh: false };
}

// ───────────────────────────── sanitizing ─────────────────────────────

const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const num = (v: unknown, def = 0, min = 0, max = Number.MAX_SAFE_INTEGER) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : def);
const str = (v: unknown, def = '', max = 64) => (typeof v === 'string' ? v.slice(0, max) : def);
const bool = (v: unknown, def = false) => (typeof v === 'boolean' ? v : def);
const strs = (v: unknown, max = 500, len = 64) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, len)).slice(-max) : []);

function quest(v: unknown): QuestPeriod {
  const o = obj(v);
  return {
    period: str(o.period, '', 16),
    list: Array.isArray(o.list)
      ? o.list.slice(0, 10).map((q) => {
          const x = obj(q);
          return { id: str(x.id), progress: num(x.progress), claimed: bool(x.claimed) };
        })
      : [],
    maps: strs(o.maps, 20, 24),
  };
}

/** Repairs every field to the expected type/range; `repaired` = something had to be fixed. */
export function sanitize(doc: Raw, now = Date.now()): { save: DemoSave; repaired: boolean } {
  const base = freshSave(now);
  const before = JSON.stringify(doc);
  const p = obj(doc.profile);
  const w = obj(doc.wallet);
  const inv = obj(doc.inventory);
  const cos = obj(doc.cosmetics);
  const pr = obj(doc.progression);
  const q = obj(doc.quests);
  const st = obj(doc.stats);
  const rec = obj(st.records);
  const owned: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(inv.owned)).slice(0, 2000)) if (typeof k === 'string' && k.length <= 64) owned[k] = num(v, now);
  // Items owned without their granted extras (older save, Lab grant): the costume's signature kill effect comes with it.
  for (const id of Object.keys(owned)) for (const g of itemById(id)?.grants ?? []) if (!(g in owned)) owned[g] = owned[id];
  const ownedFn = (id: string) => id in owned;
  const ach: DemoSave['achievements'] = {};
  for (const a of ACHIEVEMENTS) {
    const x = obj(obj(doc.achievements)[a.id]);
    ach[a.id] = { progress: num(x.progress), tier: num(x.tier, 0, 0, a.tiers.length) };
  }
  const statsOut = { ...emptyStats() };
  for (const k of Object.keys(statsOut) as (keyof Stats)[]) if (k !== 'records') (statsOut[k] as number) = num(st[k]);
  statsOut.records = {
    mostElimsMatch: num(rec.mostElimsMatch),
    mostRoundsMatch: num(rec.mostRoundsMatch),
    longestMatchMs: num(rec.longestMatchMs),
    fastestWinMs: num(rec.fastestWinMs),
  };
  const save: DemoSave = {
    version: SAVE_VERSION,
    demo: true,
    profile: { id: str(p.id, base.profile.id, 80) || base.profile.id, name: str(p.name, '', 16), createdAt: num(p.createdAt, now) },
    wallet: {
      coins: num(w.coins, ECONOMY.startCoins, 0, 1e9),
      ledger: Array.isArray(w.ledger)
        ? w.ledger.slice(-MAX_LEDGER).map((e) => {
            const x = obj(e);
            return { tx: str(x.tx, '', 120), delta: num(x.delta, 0, -1e9, 1e9), reason: str(x.reason, '', 40), at: num(x.at, now) };
          })
        : [],
    },
    inventory: { owned, seen: strs(inv.seen, 2000), favorites: strs(inv.favorites, 300) },
    cosmetics: {
      loadout: normalizeLoadout(obj(cos.loadout), ownedFn),
      presets: Array.isArray(cos.presets)
        ? cos.presets.slice(0, MAX_PRESETS).map((x, i) => {
            const o = obj(x);
            return { id: str(o.id, `preset-${i}`, 40) || `preset-${i}`, name: str(o.name, `Preset ${i + 1}`, 20) || `Preset ${i + 1}`, loadout: normalizeLoadout(obj(o.loadout), ownedFn) };
          })
        : [],
    },
    progression: {
      xp: num(pr.xp, 0, 0, 1e9),
      claimedLevels: (Array.isArray(pr.claimedLevels) ? pr.claimedLevels : []).filter((n): n is number => typeof n === 'number' && Number.isFinite(n)).slice(-200),
      firstMatch: bool(pr.firstMatch),
      firstWin: bool(pr.firstWin),
    },
    quests: { daily: quest(q.daily), weekly: quest(q.weekly) },
    achievements: ach,
    stats: statsOut,
    modeStats: Object.fromEntries(
      MODE_IDS.map((m) => {
        const x = obj(obj(doc.modeStats)[m]);
        const out = emptyModeStats();
        for (const k of Object.keys(out) as (keyof ModeStats)[]) out[k] = num(x[k]);
        return [m, out];
      }),
    ) as Record<ModeId, ModeStats>,
    processed: strs(doc.processed, MAX_PROCESSED, 120),
    history: Array.isArray(doc.history)
      ? doc.history.slice(-MAX_HISTORY).map((h) => {
          const x = obj(h);
          return { key: str(x.key, '', 120), at: num(x.at, now), practice: bool(x.practice), place: num(x.place, 0, 0, 99), players: num(x.players, 0, 0, 99), won: bool(x.won), coins: num(x.coins), xp: num(x.xp), mapId: str(x.mapId, '', 24) };
        })
      : [],
    practiceCoins: { day: str(obj(doc.practiceCoins).day, '', 16), coins: num(obj(doc.practiceCoins).coins) },
    prefs: Object.fromEntries(
      Object.entries(obj(doc.prefs))
        .filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))
        .slice(0, 50)
        .map(([k, v]) => [k.slice(0, 40), typeof v === 'string' ? v.slice(0, 200) : (v as number | boolean)]),
    ),
  };
  return { save, repaired: JSON.stringify(save) !== before };
}
