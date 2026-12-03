/**
 * Rate Limiter Middleware
 * Token bucket implementation for request rate limiting
 * Zero-dependency implementation
 */

import { Cache } from '@cache/Cache';
import { Env } from '@config/env';
import { Logger } from '@config/logger';
import { createHash } from '@node-singletons/crypto';
import type { IRequest } from '@http/Request';
import type { IResponse } from '@http/Response';
import {
  respondWithMiddlewareFailure,
  type MiddlewareFailureResponder,
} from '@middleware/MiddlewareFailureResponder';
import type { Middleware } from '@middleware/MiddlewareStack';
import { normalizeEmailIdentity } from '@security/EmailIdentity';

export interface RateLimitOptions {
  /** Master switch (RATE_LIMIT_ENABLED). Defaults to the env value at import. */
  enabled?: boolean;
  windowMs: number; // Time window in milliseconds
  maxRequests: number; // Max requests per window
  message?: string;
  statusCode?: number;
  headers?: boolean;
  keyGenerator?: (req: IRequest) => string;
  /** Apply independent per-account and per-IP limits, not a combined IP/account key. */
  accountKeyGenerator?: (req: IRequest) => string | undefined;

  /**
   * Optional store selection for this middleware instance.
   * - 'memory' uses an in-process Map (default)
   * - 'redis' uses Cache.store('redis')
   * - 'kv' uses Cache.store('kv')
   * - 'db' uses Cache.store('mongodb')
   */
  store?: RateLimitStoreName;
  onFailure?: MiddlewareFailureResponder;
}

export type RateLimitStoreName = 'memory' | 'redis' | 'kv' | 'db';

interface ClientState {
  count: number;
  resetTime: number;
}

const MAX_MEMORY_ENTRIES = Math.max(1, Env.getInt('RATE_LIMIT_MAX_ENTRIES', 10_000));
const MEMORY_CLEANUP_INTERVAL_MS = Math.max(
  1_000,
  Math.min(Env.getInt('RATE_LIMIT_CLEANUP_INTERVAL_MS', 10_000), 60_000)
);

type RateLimitStore = Readonly<{
  consume?: (key: string, windowMs: number) => Promise<ClientState>;
  get: (key: string) => Promise<ClientState | null>;
  set: (key: string, value: ClientState, ttlSeconds: number) => Promise<void>;
  delete: (key: string) => Promise<void>;
}>;

const createMemoryStore = (): RateLimitStore => {
  const entries = new Map<string, ClientState>();
  let nextCleanupAt = Date.now() + MEMORY_CLEANUP_INTERVAL_MS;

  const cleanupExpired = (now: number): void => {
    if (now < nextCleanupAt) return;
    for (const [k, state] of entries.entries()) {
      if (now > state.resetTime) entries.delete(k);
    }
    nextCleanupAt = now + MEMORY_CLEANUP_INTERVAL_MS;
  };

  const evictOldestIfNeeded = (key: string): void => {
    if (entries.has(key) || entries.size < MAX_MEMORY_ENTRIES) return;
    for (const oldestKey of entries.keys()) {
      entries.delete(oldestKey);
      if (entries.size < MAX_MEMORY_ENTRIES) break;
    }
  };

  return Object.freeze({
    async consume(key: string, windowMs: number): Promise<ClientState> {
      const now = Date.now();
      cleanupExpired(now);
      const current = entries.get(key);
      const state =
        current === undefined || now >= current.resetTime
          ? { count: 0, resetTime: now + windowMs }
          : current;
      evictOldestIfNeeded(key);
      state.count += 1;
      entries.set(key, state);
      const snapshot = { ...state };
      await Promise.resolve();
      return snapshot;
    },
    async get(key: string): Promise<ClientState | null> {
      await Promise.resolve();
      const now = Date.now();
      cleanupExpired(now);
      const state = entries.get(key);
      if (!state) return null;
      if (now > state.resetTime) {
        entries.delete(key);
        return null;
      }
      return { ...state };
    },
    async set(key: string, value: ClientState): Promise<void> {
      await Promise.resolve();
      const now = Date.now();
      cleanupExpired(now);
      evictOldestIfNeeded(key);
      entries.set(key, { ...value });
    },
    async delete(key: string): Promise<void> {
      await Promise.resolve();
      entries.delete(key);
    },
  });
};

const createCacheStore = (storeName: string): RateLimitStore => {
  const store = Cache.store(storeName);
  let warned = false;
  return Object.freeze({
    get consume(): RateLimitStore['consume'] {
      const driver = store.getDriver?.();
      const atomicConsume = driver?.consumeRateLimit?.bind(driver);
      if (atomicConsume !== undefined) {
        return async (key: string, windowMs: number): Promise<ClientState> =>
          atomicConsume(key.startsWith('zt:') ? key : `zt:${key}`, windowMs);
      }
      if (!warned) {
        Logger.warn(
          `Rate-limit store '${storeName}' uses approximate GET/SET counters; use a Redis driver with atomic consumeRateLimit support for distributed authentication limits.`
        );
        warned = true;
      }
      return undefined;
    },
    async get(key: string): Promise<ClientState | null> {
      return store.get<ClientState>(key);
    },
    async set(key: string, value: ClientState, ttlSeconds: number): Promise<void> {
      await store.set(key, value, ttlSeconds);
    },
    async delete(key: string): Promise<void> {
      await store.delete(key);
    },
  });
};

const normalizeStoreName = (name: unknown): RateLimitStoreName => {
  const raw = (typeof name === 'string' ? name : '').trim().toLowerCase();
  if (raw === 'redis') return 'redis';
  if (raw === 'kv') return 'kv';
  if (raw === 'db' || raw === 'database' || raw === 'mongo' || raw === 'mongodb') return 'db';
  return 'memory';
};

const resolveStore = (
  name?: RateLimitStoreName
): { storeName: RateLimitStoreName; store: RateLimitStore } => {
  const selected = normalizeStoreName(
    (name ?? Env.RATE_LIMIT_STORE) || Env.RATE_LIMIT_DRIVER || 'memory'
  );

  if (selected === 'redis') return { storeName: 'redis', store: createCacheStore('redis') };
  if (selected === 'kv') return { storeName: 'kv', store: createCacheStore('kv') };
  if (selected === 'db') return { storeName: 'db', store: createCacheStore('mongodb') };
  return { storeName: 'memory', store: createMemoryStore() };
};

let serviceStoreSelection: RateLimitStoreName = normalizeStoreName(
  Env.RATE_LIMIT_STORE || Env.RATE_LIMIT_DRIVER || 'memory'
);
let serviceStore: RateLimitStore = resolveStore(serviceStoreSelection).store;

const prefixKey = (purpose: 'service' | 'middleware', key: string): string => {
  const prefix = Env.RATE_LIMIT_KEY_PREFIX.trim();
  return `${prefix}${purpose}:${key}`;
};

const consume = async (params: {
  store: RateLimitStore;
  key: string;
  maxRequests: number;
  windowMs: number;
}): Promise<{ count: number; resetTime: number; allowed: boolean }> => {
  const atomicConsume = params.store.consume;
  if (atomicConsume !== undefined) {
    const state = await atomicConsume(params.key, params.windowMs);
    return { ...state, allowed: state.count <= params.maxRequests };
  }
  const now = Date.now();
  const ttlSeconds = Math.max(1, Math.ceil(params.windowMs / 1000));
  const existing = await params.store.get(params.key);
  const state =
    existing === null || now > existing.resetTime
      ? { count: 0, resetTime: now + params.windowMs }
      : existing;

  const nextCount = state.count + 1;
  const nextState: ClientState = { count: nextCount, resetTime: state.resetTime };
  await params.store.set(
    params.key,
    nextState,
    Math.min(ttlSeconds, Math.max(1, Math.ceil((state.resetTime - now) / 1000)))
  );

  return {
    count: nextCount,
    resetTime: nextState.resetTime,
    allowed: nextCount <= params.maxRequests,
  };
};

const resolveRemoteAddress = (candidate: unknown): string | undefined => {
  if (candidate === null || candidate === undefined) return undefined;
  if (typeof candidate !== 'object') return undefined;

  const record = candidate as Record<string, unknown>;
  const ip = record['remoteAddress'];
  return typeof ip === 'string' && ip.length > 0 ? ip : undefined;
};

const resolveRemoteAddressFromRaw = (raw: unknown): string | undefined => {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw !== 'object') return undefined;

  const rawRecord = raw as Record<string, unknown>;
  return (
    resolveRemoteAddress(rawRecord['socket']) ??
    resolveRemoteAddress(rawRecord['connection']) ??
    resolveRemoteAddress(raw)
  );
};

type TrustedProxyConfig = Readonly<{ trustAll: boolean; proxies: ReadonlySet<string> }>;
let cachedTrustConfig: (TrustedProxyConfig & { cacheKey: string }) | undefined;

const normalizeIp = (value: string): string => {
  const trimmed = value.trim().toLowerCase();
  return trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
};

/**
 * X-Forwarded-For is only consulted when the direct peer is an explicitly trusted proxy.
 * TRUST_PROXY=true trusts any peer (operator opt-in); TRUSTED_PROXIES is an IP allowlist.
 */
const getTrustedProxyConfig = (): TrustedProxyConfig => {
  const trustProxyRaw = Env.get('TRUST_PROXY', '');
  const trustedProxiesRaw = Env.get('TRUSTED_PROXIES', '');
  const cacheKey = `${trustProxyRaw}\u0000${trustedProxiesRaw}`;
  if (cachedTrustConfig?.cacheKey === cacheKey) return cachedTrustConfig;

  const trustProxy = trustProxyRaw.trim().toLowerCase();
  const trustAll = trustProxy === 'true' || trustProxy === '1' || trustProxy === 'all';
  if (trustAll) {
    Logger.warn(
      'TRUST_PROXY=true trusts forwarded IPs from any peer; use TRUSTED_PROXIES and ensure your ingress overwrites X-Forwarded-For.'
    );
  }
  const proxies = new Set(
    trustedProxiesRaw
      .split(',')
      .map((entry) => normalizeIp(entry))
      .filter((entry) => entry !== '')
  );

  cachedTrustConfig = Object.freeze({ cacheKey, trustAll, proxies });
  return cachedTrustConfig;
};

const isTrustedPeer = (peer: string | undefined, config: TrustedProxyConfig): boolean => {
  if (config.trustAll) return true;
  if (peer === undefined) return false;
  return config.proxies.has(normalizeIp(peer));
};

const resolveClientKey = (req: IRequest): string => {
  const raw = req.getRaw() as unknown;
  const rawIp = resolveRemoteAddressFromRaw(raw);
  const config = getTrustedProxyConfig();

  if (isTrustedPeer(rawIp, config)) {
    const forwardedFor = req.getHeader('x-forwarded-for');
    if (typeof forwardedFor === 'string' && forwardedFor.trim() !== '') {
      const hops = forwardedFor
        .split(',')
        .map((hop) => normalizeIp(hop))
        .filter((hop) => hop !== '');

      // Take the right-most untrusted hop so a client cannot inject a fresh identity.
      for (let index = hops.length - 1; index >= 0; index--) {
        const hop = hops[index];
        if (hop !== undefined && !config.proxies.has(hop)) return hop;
      }
      if (hops.length > 0) return hops[0] ?? 'unknown';
    }
  }

  return rawIp ?? 'unknown';
};

const DEFAULT_OPTIONS: RateLimitOptions = {
  enabled: Env.getBool('RATE_LIMIT_ENABLED', true),
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 100, // 100 requests per minute
  message: 'Too many requests, please try again later.',
  statusCode: 429,
  headers: true,
  keyGenerator: resolveClientKey,
};

type ClientRegistry = Readonly<{
  cleanupExpiredClients: (now: number) => void;
  getOrInitClient: (key: string, now: number) => ClientState;
}>;

const createClientRegistry = (windowMs: number): ClientRegistry => {
  const clients = new Map<string, ClientState>();

  // Cleanup to prevent unbounded growth, done lazily to avoid timers in serverless runtimes.
  const cleanupIntervalMs = Math.min(windowMs, MEMORY_CLEANUP_INTERVAL_MS);
  let nextCleanupAt = Date.now() + cleanupIntervalMs;

  const cleanupExpiredClients = (now: number): void => {
    if (now < nextCleanupAt) return;
    for (const [k, state] of clients.entries()) {
      if (now > state.resetTime) clients.delete(k);
    }
    nextCleanupAt = now + cleanupIntervalMs;
  };

  const evictOldestIfNeeded = (key: string): void => {
    if (clients.has(key) || clients.size < MAX_MEMORY_ENTRIES) return;
    for (const oldestKey of clients.keys()) {
      clients.delete(oldestKey);
      if (clients.size < MAX_MEMORY_ENTRIES) break;
    }
  };

  const getOrInitClient = (key: string, now: number): ClientState => {
    let client = clients.get(key);
    if (!client || now > client.resetTime) {
      client = { count: 0, resetTime: now + windowMs };
      evictOldestIfNeeded(key);
      clients.set(key, client);
    }
    return client;
  };

  return Object.freeze({ cleanupExpiredClients, getOrInitClient });
};

export const RateLimiter = Object.freeze({
  accountKey(req: IRequest): string | undefined {
    const body: unknown = req.getBody();
    if (typeof body !== 'object' || body === null || !('email' in body)) return undefined;
    if (typeof body.email !== 'string' || body.email.trim() === '') return undefined;
    const email = normalizeEmailIdentity(body.email, false);
    if (email === '') return undefined;
    return createHash('sha256').update(email).digest('hex');
  },
  /**
   * Configure the store used by the programmatic API (attempt/tooManyAttempts/till/clear).
   * Defaults to 'memory'.
   */
  configure(config?: { store?: RateLimitStoreName }): void {
    serviceStoreSelection = normalizeStoreName(config?.store);
    serviceStore = resolveStore(serviceStoreSelection).store;
  },

  /**
   * Attempt to perform an action.
   *
   * Returns true if allowed (and records the hit), false if rate limited.
   */
  async attempt(key: string, maxAttempts: number, decaySeconds: number): Promise<boolean> {
    const windowMs = Math.max(1, Math.floor(decaySeconds * 1000));
    const namespacedKey = prefixKey('service', key);
    const out = await consume({
      store: serviceStore,
      key: namespacedKey,
      maxRequests: maxAttempts,
      windowMs,
    });
    return out.allowed;
  },

  /**
   * Check if the key is currently rate limited.
   */
  async tooManyAttempts(key: string, maxAttempts: number): Promise<boolean> {
    const now = Date.now();
    const namespacedKey = prefixKey('service', key);
    const state = await serviceStore.get(namespacedKey);
    if (!state || now > state.resetTime) return false;
    return state.count >= maxAttempts;
  },

  /**
   * Seconds until the key is available again.
   * Returns 0 if not rate limited.
   */
  async till(key: string): Promise<number> {
    const now = Date.now();
    const namespacedKey = prefixKey('service', key);
    const state = await serviceStore.get(namespacedKey);
    if (!state || now > state.resetTime) return 0;
    return Math.max(0, Math.ceil((state.resetTime - now) / 1000));
  },

  /**
   * Clear rate limit state for a key.
   */
  async clear(key: string): Promise<void> {
    const namespacedKey = prefixKey('service', key);
    await serviceStore.delete(namespacedKey);
  },

  /**
   * Create rate limiter middleware
   */
  create(options: RateLimitOptions = DEFAULT_OPTIONS): Middleware {
    const config = { ...DEFAULT_OPTIONS, ...options };
    if (config.enabled === false) {
      return async (_req: IRequest, _res: IResponse, next: () => Promise<void>): Promise<void> => {
        await next();
      };
    }

    const { storeName, store } = resolveStore(config.store);
    const useMemoryInstanceStore = storeName === 'memory';

    // Middleware store is per-instance (matches prior behavior).
    const { cleanupExpiredClients, getOrInitClient } = createClientRegistry(config.windowMs);
    const accountLimiter =
      config.accountKeyGenerator === undefined
        ? undefined
        : RateLimiter.create({
            ...config,
            accountKeyGenerator: undefined,
            keyGenerator: (req) => `account:${config.accountKeyGenerator?.(req) ?? 'missing'}`,
          });

    return async (req: IRequest, res: IResponse, next: () => Promise<void>): Promise<void> => {
      const key = config.keyGenerator ? config.keyGenerator(req) : 'unknown';
      const now = Date.now();

      let count: number;
      let resetAt: number;
      if (useMemoryInstanceStore) {
        cleanupExpiredClients(now);
        const client = getOrInitClient(key, now);
        client.count++;
        count = client.count;
        resetAt = client.resetTime;
      } else {
        // Include limiter config to avoid collisions between different middleware instances.
        const middlewareKey = prefixKey(
          'middleware',
          `${config.maxRequests}:${config.windowMs}:${key}`
        );
        const out = await consume({
          store,
          key: middlewareKey,
          maxRequests: config.maxRequests,
          windowMs: config.windowMs,
        });
        count = out.count;
        resetAt = out.resetTime;
      }

      const remaining = Math.max(0, config.maxRequests - count);
      const resetTime = Math.ceil((resetAt - now) / 1000);

      // Set headers
      if (config.headers ?? false) {
        res.setHeader('X-RateLimit-Limit', config.maxRequests.toString());
        res.setHeader('X-RateLimit-Remaining', remaining.toString());
        res.setHeader('X-RateLimit-Reset', resetTime.toString());
      }

      // Check limit
      if (count > config.maxRequests) {
        Logger.warn(`Rate limit exceeded for IP: ${key}`);
        const resolvedMessage = config.message ?? 'Too many requests';
        await respondWithMiddlewareFailure(req, res, config.onFailure, {
          middleware: 'rateLimit',
          reason: 'rate_limit_exceeded',
          statusCode: config.statusCode ?? 429,
          message: resolvedMessage,
          body: {
            error: 'Too Many Requests',
            message: resolvedMessage,
          },
        });
        return;
      }

      if (accountLimiter !== undefined && config.accountKeyGenerator?.(req) !== undefined) {
        await accountLimiter(req, res, next);
      } else {
        await next();
      }
    };
  },
});
