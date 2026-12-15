/** Simple in-memory TTL cache for provider responses (swappable with Cloudflare KV / Redis). */
interface Entry<T> {
  value: T;
  expiresAt: number;
}

export class TtlCache {
  private store = new Map<string, Entry<unknown>>();
  constructor(private maxEntries = 200) {}

  get<T>(key: string, now = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (now >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number, now = Date.now()): void {
    if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest) this.store.delete(oldest);
    }
    this.store.set(key, { value, expiresAt: now + ttlMs });
  }
}

export const TTL = {
  SEAT_MAP_MS: 90_000,
  DISCOVERY_MS: 5 * 60_000,
  METADATA_MS: 24 * 60 * 60_000,
} as const;
