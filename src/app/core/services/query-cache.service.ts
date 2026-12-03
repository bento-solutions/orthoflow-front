import { Injectable, effect, inject, untracked } from '@angular/core';
import { AuthService } from './auth.service';

interface Entry<T> {
  value: T;
  at: number;
}

export interface CacheOptions {
  /** How long an answer is served without asking the server again. */
  ttlMs: number;
  /**
   * Also keep it in sessionStorage, so a reload in the same tab starts from it. Only for figures
   * that name no patient: patient data never goes to browser storage (see forgetCachedClinicalData).
   */
  persist?: boolean;
  /** Ask the server even when the kept answer is still fresh (a poll, a live event). */
  force?: boolean;
}

const STORAGE_PREFIX = 'of_cache:';

/**
 * A small stale-while-revalidate cache for read-only figures that are not critical to the
 * moment: monthly rankings, goals, period rates. Screens show what is kept at once and refresh
 * it behind the scenes. Today's schedule, the front desk board and money figures do not go
 * through here: they are always asked for fresh.
 *
 * Entries are kept per signed-in person and dropped at sign-out.
 */
@Injectable({ providedIn: 'root' })
export class QueryCache {
  private readonly auth = inject(AuthService);
  private readonly memory = new Map<string, Entry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();

  constructor() {
    this.auth.onSignOut(() => this.clear());
    // A different person signing in on this tab never sees the last one's figures.
    let owner: string | null | undefined;
    effect(() => {
      const user = this.owner();
      untracked(() => {
        if (owner !== undefined && owner !== user) this.clear();
        owner = user;
      });
    });
  }

  /** What is kept under the key, whatever its age; undefined when nothing is. */
  peek<T>(key: string): T | undefined {
    return this.read<T>(key)?.value;
  }

  /** The kept answer while it is fresh, otherwise the loader's (shared by callers asking at once). */
  async get<T>(key: string, loader: () => Promise<T>, options: CacheOptions): Promise<T> {
    const hit = this.read<T>(key);
    if (hit && !options.force && Date.now() - hit.at < options.ttlMs) {
      return hit.value;
    }
    const full = this.fullKey(key);
    const running = this.inflight.get(full) as Promise<T> | undefined;
    if (running) return running;
    const request = loader()
      .then((value) => {
        this.write(key, value, options.persist ?? false);
        return value;
      })
      .finally(() => this.inflight.delete(full));
    this.inflight.set(full, request);
    return request;
  }

  clear(): void {
    this.memory.clear();
    this.inflight.clear();
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k?.startsWith(STORAGE_PREFIX)) sessionStorage.removeItem(k);
      }
    } catch {
      // Storage unavailable (private mode quota, disabled): memory is cleared, that is enough.
    }
  }

  private owner(): string | null {
    const user = this.auth.currentUser();
    return user ? String(user.id ?? user.email ?? '') : null;
  }

  private fullKey(key: string): string {
    return `${STORAGE_PREFIX}${untracked(() => this.owner()) ?? 'anon'}:${key}`;
  }

  private read<T>(key: string): Entry<T> | undefined {
    const full = this.fullKey(key);
    const inMemory = this.memory.get(full) as Entry<T> | undefined;
    if (inMemory) return inMemory;
    try {
      const raw = sessionStorage.getItem(full);
      if (!raw) return undefined;
      const entry = JSON.parse(raw) as Entry<T>;
      this.memory.set(full, entry);
      return entry;
    } catch {
      return undefined;
    }
  }

  private write<T>(key: string, value: T, persist: boolean): void {
    const full = this.fullKey(key);
    const entry: Entry<T> = { value, at: Date.now() };
    this.memory.set(full, entry);
    if (!persist) return;
    try {
      sessionStorage.setItem(full, JSON.stringify(entry));
    } catch {
      // Full or unavailable storage only costs the next reload a request.
    }
  }
}
