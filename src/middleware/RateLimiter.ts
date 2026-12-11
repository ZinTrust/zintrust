/**
 * Rate Limiter Middleware
 * Token bucket implementation for request rate limiting
 * Zero-dependency implementation
 */

import { Cache } from '@cache/Cache';
import type { CacheRateLimitMode } from '@cache/CacheDriver';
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
  /**
   * Optional application-provided atomic consumer. It receives the namespaced
   * rate-limit key and the window in milliseconds.
   */
  consumeRateLimit?: RateLimitAtomicConsumer;
  onFailure?: MiddlewareFailureResponder;
}

export type RateLimitStoreName = 'memory' | 'redis' | 'kv' | 'db';

export type RateLimitAtomicConsumer = (
  key: string,
  windowMs: number
) => Promise<{ count: number; resetTime: number }>;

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
  /** Mark the atomic path unusable after a capability error so later calls fall back. */
  disableAtomicConsume?: (error: unknown) => void;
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

const primitiveErrorText = (value: unknown): string | undefined => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'bigint' || typeof value === 'symbol') return value.toString();
  if (typeof value === 'function') return value.name;
  return undefined;
};

const collectErrorText = (value: unknown, seen: WeakSet<object>, depth = 0): string => {
  if (depth > 3) return '';
  const primitive = primitiveErrorText(value);
  if (primitive !== undefined) return primitive;
  if (typeof value !== 'object' || value === null) return '';
  if (seen.has(value)) return '';
  seen.add(value);
  const record = value as Record<string, unknown>;
  return ['name', 'message', 'code', 'details', 'cause', 'error']
    .map((key) => collectErrorText(record[key], seen, depth + 1))
    .filter((part) => part.trim() !== '')
    .join(' ');
};

const describeError = (error: unknown): string =>
  collectErrorText(error, new WeakSet<object>()).trim();

/**
 * A gateway may accept GET/SET but deny EVAL. Only treat explicit Lua/script
 * capability failures as a fallback signal; outages must still propagate.
 */
const isUnsupportedAtomicRateLimitError = (error: unknown): boolean => {
  const text = describeError(error).toLowerCase();
  if (!/(^|[^a-z])(eval|evalsha|lua|script)([^a-z]|$)/.test(text)) return false;
  return /(not allowed|not supported|unsupported|no permissions|noperm|unknown command|disabled|forbidden|denied)/.test(
    text
  );
};

const resolveDriverRateLimitMode = (driver: {
  rateLimitMode?: CacheRateLimitMode;
  consumeRateLimit?: unknown;
}): CacheRateLimitMode => {
  if (
    driver.rateLimitMode === 'eval' ||
    driver.rateLimitMode === 'set-nx' ||
    driver.rateLimitMode === 'get-set'
  ) {
    return driver.rateLimitMode;
  }
  // Backwards compatibility for drivers written before rateLimitMode existed.
  return driver.consumeRateLimit === undefined ? 'get-set' : 'eval';
};

const createCacheStore = (storeName: string): RateLimitStore => {
  const store = Cache.store(storeName);
  let warned = false;
  let atomicDisabled = false;

  const warnApproximate = (capability: string, reason: string, error?: unknown): void => {
    if (warned) return;
    warned = true;
    Logger.warn(
      `Rate-limit store '${storeName}' cannot use atomic ${capability}; falling back to approximate GET/SET counters.`,
      {
        store: storeName,
        capability,
        reason,
        ...(error === undefined ? {} : { error: describeError(error) }),
      }
    );
  };

  return Object.freeze({
    disableAtomicConsume(error: unknown): void {
      if (atomicDisabled) return;
      atomicDisabled = true;
      warnApproximate('consumeRateLimit', 'redis.eval', error);
    },
    get consume(): RateLimitStore['consume'] {
      if (atomicDisabled) return undefined;
      const driver = store.getDriver?.();
      const atomicConsume = driver?.consumeRateLimit?.bind(driver);
      if (atomicConsume === undefined) {
        warnApproximate('consumeRateLimit', 'consumeRateLimit is not implemented');
        return undefined;
      }
      if (resolveDriverRateLimitMode(driver) === 'get-set') {
        warnApproximate('consumeRateLimit', 'rateLimitMode=get-set');
        return undefined;
      }
      return async (key: string, windowMs: number): Promise<ClientState> =>
        atomicConsume(key.startsWith('zt:') ? key : `zt:${key}`, windowMs);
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

const withAtomicConsumer = (
  store: RateLimitStore,
  consumeRateLimit?: RateLimitAtomicConsumer
): RateLimitStore => {
  if (consumeRateLimit === undefined) return store;

  let disabled = false;
  const disableBase = store.disableAtomicConsume;
  return Object.freeze({
    get consume(): RateLimitStore['consume'] {
      return disabled ? undefined : consumeRateLimit;
    },
    disableAtomicConsume(error: unknown): void {
      if (disabled) return;
      disabled = true;
      disableBase?.(error);
    },
    get: store.get,
    set: store.set,
    delete: store.delete,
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
    try {
      const state = await atomicConsume(params.key, params.windowMs);
      return { ...state, allowed: state.count <= params.maxRequests };
    } catch (error) {
      if (
        !isUnsupportedAtomicRateLimitError(error) ||
        params.store.disableAtomicConsume === undefined
      ) {
        throw error;
      }
      params.store.disableAtomicConsume(error);
    }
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
  configure(config?: {
    store?: RateLimitStoreName;
    consumeRateLimit?: RateLimitAtomicConsumer;
  }): void {
    serviceStoreSelection = normalizeStoreName(config?.store);
    serviceStore = withAtomicConsumer(
      resolveStore(serviceStoreSelection).store,
      config?.consumeRateLimit
    );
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

    const { storeName, store: resolvedStore } = resolveStore(config.store);
    const store = withAtomicConsumer(resolvedStore, config.consumeRateLimit);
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
