import { MAX_PRESETS, MAX_LEDGER, SAVE_KEY, freshSave, loadSave, type DemoSave, type LedgerEntry, type MatchLog, type QuestPeriod, type Stats } from './save';
import type { KeyValueStore } from './storage';
import { normalizeLoadout, type Loadout } from '@bb/shared';

/**
 * Data access layer. UI and stores talk to these interfaces only. Today they are implemented on top of
 * a local demo document (`LocalDemoBackend`); later the same interfaces can be backed by server APIs
 * (Supabase / PostgreSQL behind the Render backend) without touching the UI. All methods are async for
 * that reason, even though the local implementation answers immediately.
 */

export interface PlayerProfile {
  id: string;
  name: string;
  createdAt: number;
  /** Always true for this implementation: not a secure account. */
  demo: boolean;
}

export interface PlayerProfileRepository {
  get(): Promise<PlayerProfile>;
  setName(name: string): Promise<void>;
}

export type WalletError = 'INSUFFICIENT_FUNDS' | 'BAD_AMOUNT' | 'DUPLICATE_TX';
export interface WalletRepository {
  balance(): Promise<number>;
  /** Idempotent: the same tx id is applied at most once (returns DUPLICATE_TX the second time). */
  credit(tx: string, amount: number, reason: string): Promise<{ ok: true; balance: number } | { ok: false; error: WalletError }>;
  /** Never goes below zero. */
  debit(tx: string, amount: number, reason: string): Promise<{ ok: true; balance: number } | { ok: false; error: WalletError }>;
  ledger(): Promise<LedgerEntry[]>;
}

export interface InventoryRepository {
  owned(): Promise<Record<string, number>>;
  has(id: string): Promise<boolean>;
  grant(ids: string[]): Promise<string[]>;
  seen(): Promise<string[]>;
  markSeen(ids: string[]): Promise<void>;
  favorites(): Promise<string[]>;
  toggleFavorite(id: string): Promise<boolean>;
}

export interface Preset {
  id: string;
  name: string;
  loadout: Loadout;
}
export interface CosmeticRepository {
  loadout(): Promise<Loadout>;
  setLoadout(l: Loadout): Promise<Loadout>;
  presets(): Promise<Preset[]>;
  savePreset(p: { id?: string; name: string; loadout: Loadout }): Promise<Preset[] | null>;
  deletePreset(id: string): Promise<Preset[]>;
}

export interface ProgressionState {
  xp: number;
  claimedLevels: number[];
  firstMatch: boolean;
  firstWin: boolean;
  achievements: DemoSave['achievements'];
}
export interface ProgressionRepository {
  get(): Promise<ProgressionState>;
}

export interface QuestRepository {
  get(): Promise<{ daily: QuestPeriod; weekly: QuestPeriod }>;
}

export interface StatisticsRepository {
  get(): Promise<Stats>;
  history(): Promise<MatchLog[]>;
  isProcessed(matchKey: string): Promise<boolean>;
}

/** Multi-domain atomic changes (purchase = debit + grant; match rewards = coins + xp + stats + quests). */
export interface DemoTransactions {
  transact<T>(fn: (doc: DemoSave) => T): Promise<T>;
  snapshot(): DemoSave;
  /** Wipes the demo profile (dev tools / "reset demo data"). */
  reset(keepName?: boolean): Promise<void>;
  readonly persistent: boolean;
  /** The stored document had to be repaired at load. */
  readonly repairedAtLoad: boolean;
}

export interface DataLayer {
  profile: PlayerProfileRepository;
  wallet: WalletRepository;
  inventory: InventoryRepository;
  cosmetics: CosmeticRepository;
  progression: ProgressionRepository;
  quests: QuestRepository;
  stats: StatisticsRepository;
  tx: DemoTransactions;
}

// ───────────────────────────── local implementation ─────────────────────────────

const clone = <T,>(v: T): T => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));

/** One demo document in a key-value store. Every change: re-read (other tabs) → apply → write. */
export class LocalDemoBackend implements DemoTransactions {
  private doc: DemoSave;
  readonly repairedAtLoad: boolean;
  private listeners = new Set<(d: DemoSave) => void>();
  constructor(
    private store: KeyValueStore,
    private now: () => number = Date.now,
  ) {
    const r = loadSave(store.get(SAVE_KEY), now());
    this.doc = r.save;
    this.repairedAtLoad = r.repaired;
    if (r.fresh || r.repaired) this.write();
  }
  get persistent() {
    return this.store.persistent;
  }
  private write() {
    this.store.set(SAVE_KEY, JSON.stringify(this.doc));
  }
  private reload() {
    const text = this.store.get(SAVE_KEY);
    if (text) this.doc = loadSave(text, this.now()).save;
  }
  subscribe(fn: (d: DemoSave) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  snapshot() {
    return clone(this.doc);
  }
  /** Re-reads the stored document (another tab changed it) and notifies listeners. */
  refresh() {
    this.reload();
    for (const l of this.listeners) l(this.doc);
  }
  async transact<T>(fn: (doc: DemoSave) => T): Promise<T> {
    this.reload();
    const next = clone(this.doc);
    const out = fn(next); // throws → nothing is written (all-or-nothing)
    this.doc = next;
    this.write();
    for (const l of this.listeners) l(this.doc);
    return out;
  }
  async reset(keepName = true) {
    const name = keepName ? this.doc.profile.name : '';
    this.doc = freshSave(this.now(), name);
    this.write();
    for (const l of this.listeners) l(this.doc);
  }
}

export function createLocalDataLayer(store: KeyValueStore, now: () => number = Date.now): DataLayer & { backend: LocalDemoBackend } {
  const backend = new LocalDemoBackend(store, now);
  const read = <T,>(fn: (d: DemoSave) => T) => Promise.resolve(fn(backend.snapshot()));
  const credit = (doc: DemoSave, tx: string, amount: number, reason: string) => {
    if (doc.wallet.ledger.some((e) => e.tx === tx)) return { ok: false as const, error: 'DUPLICATE_TX' as const };
    doc.wallet.coins += amount;
    doc.wallet.ledger = [...doc.wallet.ledger, { tx, delta: amount, reason, at: now() }].slice(-MAX_LEDGER);
    return { ok: true as const, balance: doc.wallet.coins };
  };
  return {
    backend,
    tx: backend,
    profile: {
      get: () => read((d) => ({ ...d.profile, demo: true })),
      setName: (name) => backend.transact((d) => void (d.profile.name = name.slice(0, 16))),
    },
    wallet: {
      balance: () => read((d) => d.wallet.coins),
      ledger: () => read((d) => d.wallet.ledger),
      credit: (tx, amount, reason) =>
        backend.transact((d) => {
          if (!Number.isInteger(amount) || amount <= 0) return { ok: false as const, error: 'BAD_AMOUNT' as const };
          return credit(d, tx, amount, reason);
        }),
      debit: (tx, amount, reason) =>
        backend.transact((d) => {
          if (!Number.isInteger(amount) || amount <= 0) return { ok: false as const, error: 'BAD_AMOUNT' as const };
          if (d.wallet.ledger.some((e) => e.tx === tx)) return { ok: false as const, error: 'DUPLICATE_TX' as const };
          if (d.wallet.coins < amount) return { ok: false as const, error: 'INSUFFICIENT_FUNDS' as const };
          return credit(d, tx, -amount, reason);
        }),
    },
    inventory: {
      owned: () => read((d) => d.inventory.owned),
      has: (id) => read((d) => id in d.inventory.owned),
      grant: (ids) =>
        backend.transact((d) => {
          const added = ids.filter((id) => !(id in d.inventory.owned));
          for (const id of added) d.inventory.owned[id] = now();
          return added;
        }),
      seen: () => read((d) => d.inventory.seen),
      markSeen: (ids) =>
        backend.transact((d) => {
          const s = new Set(d.inventory.seen);
          ids.forEach((i) => s.add(i));
          d.inventory.seen = [...s].slice(-2000);
        }),
      favorites: () => read((d) => d.inventory.favorites),
      toggleFavorite: (id) =>
        backend.transact((d) => {
          const on = !d.inventory.favorites.includes(id);
          d.inventory.favorites = on ? [...d.inventory.favorites, id].slice(-300) : d.inventory.favorites.filter((x) => x !== id);
          return on;
        }),
    },
    cosmetics: {
      loadout: () => read((d) => d.cosmetics.loadout),
      setLoadout: (l) =>
        backend.transact((d) => {
          // Only owned (or free) items: the local save cannot equip what it does not have.
          d.cosmetics.loadout = normalizeLoadout(l, (id) => id in d.inventory.owned);
          return d.cosmetics.loadout;
        }),
      presets: () => read((d) => d.cosmetics.presets),
      savePreset: (p) =>
        backend.transact((d) => {
          const loadout = normalizeLoadout(p.loadout, (id) => id in d.inventory.owned);
          const name = p.name.trim().slice(0, 20) || `Preset ${d.cosmetics.presets.length + 1}`;
          const i = p.id ? d.cosmetics.presets.findIndex((x) => x.id === p.id) : -1;
          if (i >= 0) d.cosmetics.presets[i] = { id: p.id!, name, loadout };
          else {
            if (d.cosmetics.presets.length >= MAX_PRESETS) return null;
            d.cosmetics.presets.push({ id: `preset-${now().toString(36)}-${d.cosmetics.presets.length}`, name, loadout });
          }
          return d.cosmetics.presets;
        }),
      deletePreset: (id) =>
        backend.transact((d) => {
          d.cosmetics.presets = d.cosmetics.presets.filter((x) => x.id !== id);
          return d.cosmetics.presets;
        }),
    },
    progression: {
      get: () => read((d) => ({ ...d.progression, achievements: d.achievements })),
    },
    quests: { get: () => read((d) => d.quests) },
    stats: {
      get: () => read((d) => d.stats),
      history: () => read((d) => d.history),
      isProcessed: (key) => read((d) => d.processed.includes(key)),
    },
  };
}
