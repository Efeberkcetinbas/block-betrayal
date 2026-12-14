/**
 * Key-value storage behind the demo repositories. The UI never touches localStorage directly.
 * LocalStorage can be missing (private mode, blocked cookies), full (quota) or throw — every access is
 * guarded and falls back to memory so the game always starts.
 */
export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): boolean;
  remove(key: string): void;
  /** True when values survive a page reload. */
  readonly persistent: boolean;
}

export class MemoryStore implements KeyValueStore {
  readonly persistent = false;
  private m = new Map<string, string>();
  get(key: string) {
    return this.m.get(key) ?? null;
  }
  set(key: string, value: string) {
    this.m.set(key, value);
    return true;
  }
  remove(key: string) {
    this.m.delete(key);
  }
}

export class LocalStorageStore implements KeyValueStore {
  private fallback = new MemoryStore();
  readonly persistent: boolean;
  constructor() {
    let ok = false;
    try {
      const k = '__bb_probe__';
      localStorage.setItem(k, '1');
      ok = localStorage.getItem(k) === '1';
      localStorage.removeItem(k);
    } catch {
      ok = false;
    }
    this.persistent = ok;
  }
  get(key: string) {
    if (!this.persistent) return this.fallback.get(key);
    try {
      return localStorage.getItem(key);
    } catch {
      return this.fallback.get(key);
    }
  }
  set(key: string, value: string) {
    this.fallback.set(key, value);
    if (!this.persistent) return false;
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false; // quota / blocked: keep playing from memory
    }
  }
  remove(key: string) {
    this.fallback.remove(key);
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
}
