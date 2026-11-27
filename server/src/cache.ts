import { Redis } from 'ioredis';
import { env } from './env.js';

/**
 * Small cache abstraction: Upstash/Redis when REDIS_URL is set, in-memory otherwise.
 * Used for online presence, profile caching and short-lived data.
 */
interface Cache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del(key: string): Promise<void>;
  incr(key: string): Promise<number>;
  decr(key: string): Promise<number>;
}

class MemoryCache implements Cache {
  private store = new Map<string, { v: string; exp: number }>();
  async get(key: string) {
    const e = this.store.get(key);
    if (!e) return null;
    if (e.exp && e.exp < Date.now()) {
      this.store.delete(key);
      return null;
    }
    return e.v;
  }
  async set(key: string, v: string, ttl?: number) {
    this.store.set(key, { v, exp: ttl ? Date.now() + ttl * 1000 : 0 });
  }
  async del(key: string) {
    this.store.delete(key);
  }
  async incr(key: string) {
    const n = Number((await this.get(key)) ?? 0) + 1;
    await this.set(key, String(n));
    return n;
  }
  async decr(key: string) {
    const n = Math.max(0, Number((await this.get(key)) ?? 0) - 1);
    await this.set(key, String(n));
    return n;
  }
}

class RedisCache implements Cache {
  constructor(private r: Redis) {}
  get(key: string) {
    return this.r.get(key);
  }
  async set(key: string, v: string, ttl?: number) {
    if (ttl) await this.r.set(key, v, 'EX', ttl);
    else await this.r.set(key, v);
  }
  async del(key: string) {
    await this.r.del(key);
  }
  incr(key: string) {
    return this.r.incr(key);
  }
  async decr(key: string) {
    const n = await this.r.decr(key);
    if (n < 0) {
      await this.r.set(key, '0');
      return 0;
    }
    return n;
  }
}

export const redis = env.REDIS_URL ? new Redis(env.REDIS_URL, { maxRetriesPerRequest: 3 }) : null;
export const cache: Cache = redis ? new RedisCache(redis) : new MemoryCache();

if (!redis) console.warn('⚠️  REDIS_URL not set – using in-memory cache (fine for local dev only).');

export async function cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const hit = await cache.get(key);
  if (hit) return JSON.parse(hit) as T;
  const value = await load();
  if (value !== null && value !== undefined) await cache.set(key, JSON.stringify(value), ttl);
  return value;
}

export const keys = {
  profile: (id: string) => `profile:${id}`,
  sockets: (id: string) => `sockets:${id}`,
};
