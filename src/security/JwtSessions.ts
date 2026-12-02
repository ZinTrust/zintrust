import { RemoteSignedJson, type RemoteSignedJsonSettings } from '@common/RemoteSignedJson';
import { Cloudflare } from '@config/cloudflare';
import { Env } from '@config/env';
import { Logger } from '@config/logger';
import { securityConfig } from '@config/security';
import type { DatabaseConfigShape } from '@config/type';
import { createRedisConnection } from '@config/workers';
import { ErrorFactory } from '@exceptions/ZintrustError';
import { useDatabase } from '@orm/Database';
import type { DatabaseConfig } from '@orm/DatabaseAdapter';
import { registerDatabasesFromRuntimeConfig } from '@orm/DatabaseRuntimeRegistration';
import {
  AUTH_STORE_CAPACITY_CLEANUP_INTERVAL_MS,
  hashAuthStoreToken,
  resolveAuthStoreMemoryLimit,
  shouldRetryAuthStoreInsertWithGeneratedId,
  withGeneratedAuthStoreId,
} from '@security/AuthStoreIds';
import { JwtManager } from '@security/JwtManager';

export type JwtSessionsDriverName = 'database' | 'memory' | 'redis' | 'kv' | 'kv-remote';

export type AuthorizationHeader = string | string[] | undefined;

type SessionKey = {
  id: string;
  expiresAtMs: number;
  sub?: string;
};

type JwtSessionsStore = {
  upsertActive: (key: SessionKey) => Promise<void>;
  isActive: (id: string) => Promise<boolean>;
  deleteById: (id: string) => Promise<void>;
  deleteAllForSub: (sub: string) => Promise<void>;
  cleanupExpired?: () => Promise<void>;
};

const DEFAULTS = {
  driver: 'database' as const,
  dbConnection: 'default',
  dbTable: 'zintrust_jwt_revocations',
  redisPrefix: 'zt:jwt:active:',
  kvBinding: 'CACHE',
  kvPrefix: 'zt:jwt:active:',
  kvRemoteNamespace: '',
  subIndexSuffix: ':sub:',
} as const;

const defaultTtlMs = Math.max(securityConfig.jwt.expiresIn * 1000, 60_000);

const normalizeDriverName = (raw: unknown): JwtSessionsDriverName => {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (value === 'db' || value === 'database') return 'database';
  if (value === 'redis') return 'redis';
  if (value === 'kv') return 'kv';
  if (value === 'kv-remote' || value === 'kvremote') return 'kv-remote';
  if (value === 'memory' || value === 'mem') return 'memory';
  return DEFAULTS.driver;
};

const getHeaderValue = (value: unknown): string => {
  if (Array.isArray(value)) return typeof value[0] === 'string' ? value[0] : '';
  return typeof value === 'string' ? value : '';
};

const getBearerToken = (authorizationHeader: AuthorizationHeader): string | null => {
  const header = getHeaderValue(authorizationHeader).trim();
  if (header === '') return null;

  const [scheme, ...rest] = header.split(/\s+/);
  if (typeof scheme !== 'string' || scheme.toLowerCase() !== 'bearer') return null;

  const token = rest.join(' ').trim();
  if (token === '') return null;
  return token;
};

const resolveKey = async (token: string): Promise<SessionKey> => {
  let decoded: Record<string, unknown> = {};

  try {
    decoded = JwtManager.create().decode(token) as unknown as Record<string, unknown>;
  } catch {
    decoded = {};
  }

  const expSeconds = typeof decoded['exp'] === 'number' ? decoded['exp'] : undefined;
  const expiresAtMs =
    expSeconds !== undefined && Number.isFinite(expSeconds) && expSeconds > 0
      ? Math.floor(expSeconds * 1000)
      : Date.now() + defaultTtlMs;

  const jti = typeof decoded['jti'] === 'string' ? decoded['jti'].trim() : '';
  const sub = typeof decoded['sub'] === 'string' ? decoded['sub'].trim() : '';

  return {
    id: jti === '' ? await hashAuthStoreToken(token) : jti,
    expiresAtMs,
    sub: sub === '' ? undefined : sub,
  };
};

const createSessionIndexes = (
  subIndex: Map<string, Set<string>>,
  idToSub: Map<string, string>
): {
  indexDelete: (id: string) => void;
  indexAdd: (sub: string | undefined, id: string) => void;
} => {
  const indexDelete = (id: string): void => {
    const sub = idToSub.get(id);
    if (sub === undefined) return;

    const set = subIndex.get(sub);
    if (set !== undefined) {
      set.delete(id);
      if (set.size === 0) {
        subIndex.delete(sub);
      }
    }

    idToSub.delete(id);
  };

  const indexAdd = (sub: string | undefined, id: string): void => {
    if (typeof sub !== 'string' || sub.trim() === '') {
      indexDelete(id);
      return;
    }

    const key = sub.trim();

    // If this id was previously indexed under another subject, remove it.
    const previous = idToSub.get(id);
    if (previous !== undefined && previous !== key) {
      indexDelete(id);
    }

    const existing = subIndex.get(key) ?? new Set<string>();
    existing.add(id);
    subIndex.set(key, existing);
    idToSub.set(id, key);
  };

  return { indexDelete, indexAdd };
};

const createMemoryStore = (): JwtSessionsStore => {
  const active = new Map<string, number>();
  const subIndex = new Map<string, Set<string>>();
  const idToSub = new Map<string, string>();
  const maxEntries = resolveAuthStoreMemoryLimit();
  let nextCapacityCleanupAt = 0;
  const { indexDelete, indexAdd } = createSessionIndexes(subIndex, idToSub);

  const cleanupExpired = (): void => {
    const now = Date.now();
    for (const [id, expiresAtMs] of active.entries()) {
      if (expiresAtMs <= now) {
        active.delete(id);
        indexDelete(id);
      }
    }
  };

  const reclaimExpiredCapacity = (now: number): void => {
    for (const id of active.keys()) {
      const expiresAtMs = active.get(id);
      if (expiresAtMs !== undefined && expiresAtMs <= now) {
        active.delete(id);
        indexDelete(id);
      }
    }
  };

  return {
    async upsertActive(key: SessionKey): Promise<void> {
      if (!active.has(key.id) && active.size >= maxEntries) {
        const now = Date.now();
        if (now >= nextCapacityCleanupAt) {
          cleanupExpired();
          nextCapacityCleanupAt = now + AUTH_STORE_CAPACITY_CLEANUP_INTERVAL_MS;
        } else {
          reclaimExpiredCapacity(now);
        }
        if (active.size >= maxEntries) {
          const oldest = active.keys().next();
          if (oldest.done !== true) {
            active.delete(oldest.value);
            indexDelete(oldest.value);
          }
        }
      }
      active.set(key.id, key.expiresAtMs);
      indexAdd(key.sub, key.id);
      await Promise.resolve();
    },
    async isActive(id: string): Promise<boolean> {
      const expiresAtMs = active.get(id);
      if (expiresAtMs === undefined) return false;
      if (expiresAtMs <= Date.now()) {
        active.delete(id);
        indexDelete(id);
        return false;
      }
      await Promise.resolve();
      return true;
    },
    async deleteById(id: string): Promise<void> {
      active.delete(id);
      indexDelete(id);
      await Promise.resolve();
    },
    async deleteAllForSub(sub: string): Promise<void> {
      const key = sub.trim();
      const ids = subIndex.get(key);
      if (!ids) return;
      for (const id of ids.values()) {
        active.delete(id);
        idToSub.delete(id);
      }
      subIndex.delete(key);
      await Promise.resolve();
    },
    async cleanupExpired(): Promise<void> {
      cleanupExpired();
      await Promise.resolve();
    },
  };
};

const createActiveSessionRecord = (key: SessionKey): Record<string, unknown> => {
  return {
    jti: key.id,
    sub: key.sub ?? null,
    user_id: key.sub ?? null,
    expires_at_ms: key.expiresAtMs,
    kind: 'active',
  };
};

const logWarnBestEffort = (message: string, meta: Record<string, unknown>): void => {
  const anyLogger = Logger as unknown as {
    warn?: (msg: string, meta?: unknown) => void;
    debug?: (msg: string, meta?: unknown) => void;
    info?: (msg: string, meta?: unknown) => void;
  };

  if (typeof anyLogger.warn === 'function') {
    anyLogger.warn(message, meta);
    return;
  }
  if (typeof anyLogger.debug === 'function') {
    anyLogger.debug(message, meta);
    return;
  }
  if (typeof anyLogger.info === 'function') {
    anyLogger.info(message, meta);
  }
};

type DatabaseStoreParams = {
  connection: string;
  table: string;
  /** Explicit config (e.g. a D1 binding passed by a Durable Object). */
  config?: DatabaseConfig;
};

type DatabaseConnectionResolver = () => Promise<ReturnType<typeof useDatabase>>;

/**
 * A Durable Object runs in its own isolate, so the main Worker boot (which
 * registers database connections from runtime config) never runs there.
 * Register lazily on first use, but never clobber a connection that an
 * explicit caller (or the boot sequence) already registered.
 */
const createDatabaseConnectionResolver = (
  params: DatabaseStoreParams
): DatabaseConnectionResolver => {
  let registrationAttempted = false;

  const ensureRuntimeRegistration = async (): Promise<void> => {
    if (registrationAttempted || params.config !== undefined) return;
    registrationAttempted = true;

    try {
      // Probe first: registering runtime config clears and rebuilds the
      // connection registry, which would discard an explicit registration.
      useDatabase(undefined, params.connection);
      return;
    } catch {
      // Connection missing (or unusable): try runtime config as a fallback.
    }

    try {
      // Lazy import keeps this module loadable in isolated/minimal runtimes
      // where the full config tree is unavailable.
      let runtimeConfig: DatabaseConfigShape | null = null;
      try {
        const configModule = await import('@config/database');
        runtimeConfig = configModule.databaseConfig;
      } catch {
        // Fall through to a minimal config so registration is still attempted.
      }

      registerDatabasesFromRuntimeConfig(
        runtimeConfig ?? {
          default: Env.get('DB_CONNECTION', 'mysql'),
          connections: {},
        }
      );
    } catch {
      // Best-effort. The caller still surfaces the original registration
      // error when no runtime config is available.
    }
  };

  return async () => {
    await ensureRuntimeRegistration();
    return params.config === undefined
      ? useDatabase(undefined, params.connection)
      : useDatabase(params.config, params.connection);
  };
};

const createDatabaseStore = (params: DatabaseStoreParams): JwtSessionsStore => {
  const resolveDb = createDatabaseConnectionResolver(params);

  return {
    async upsertActive(key: SessionKey): Promise<void> {
      const db = await resolveDb();
      const record = createActiveSessionRecord(key);

      try {
        try {
          await db.table(params.table).upsert(record, ['jti']);
        } catch (error) {
          if (!shouldRetryAuthStoreInsertWithGeneratedId(error)) throw error;
          await db.table(params.table).upsert(withGeneratedAuthStoreId(record), ['jti']);
        }
      } catch (error) {
        throw ErrorFactory.createDatabaseError(
          `JWT sessions database write failed for table '${params.table}'`,
          {
            table: params.table,
            error: error instanceof Error ? error.message : String(error),
          }
        );
      }
    },

    async isActive(id: string): Promise<boolean> {
      const db = await resolveDb();

      try {
        const row = await db
          .table(params.table)
          .where('jti', '=', id)
          .where('kind', '=', 'active')
          .first<Record<string, unknown>>();

        if (row === null) return false;

        const expiresAtMs = Number(row['expires_at_ms']);
        if (!Number.isFinite(expiresAtMs)) return true;
        if (expiresAtMs <= Date.now()) {
          await db.table(params.table).where('jti', '=', id).delete();
          return false;
        }

        return true;
      } catch (error) {
        throw ErrorFactory.createConfigError(
          `JWT sessions database table '${params.table}' is missing required columns (run migrations)`,
          {
            table: params.table,
            error: error instanceof Error ? error.message : String(error),
          }
        );
      }
    },

    async deleteById(id: string): Promise<void> {
      const db = await resolveDb();
      await db.table(params.table).where('jti', '=', id).delete();
    },

    async deleteAllForSub(sub: string): Promise<void> {
      const db = await resolveDb();
      await db.table(params.table).where('sub', '=', sub).where('kind', '=', 'active').delete();
    },

    async cleanupExpired(): Promise<void> {
      const db = await resolveDb();
      await db.table(params.table).where('expires_at_ms', '<=', Date.now()).delete();
    },
  };
};

const encodeSubIndexKey = (prefix: string, sub: string): string => {
  const trimmed = sub.trim();
  return `${prefix}${DEFAULTS.subIndexSuffix}${encodeURIComponent(trimmed)}`;
};

const parseSubIndexValue = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v) => typeof v === 'string')
    .map((s) => s.trim())
    .filter((s) => s !== '');
};

const createRedisStore = (params: { keyPrefix: string }): JwtSessionsStore => {
  const client = createRedisConnection(
    {
      host: Env.REDIS_HOST,
      port: Env.REDIS_PORT,
      password: Env.REDIS_PASSWORD,
      db: Env.getInt('JWT_REVOCATION_REDIS_DB', Env.REDIS_DB),
    },
    3,
    { subsystem: 'jwt-sessions' }
  );

  const indexGet = async (sub: string): Promise<string[]> => {
    const value = await client.get(encodeSubIndexKey(params.keyPrefix, sub));
    if (value === null) return [];
    try {
      return parseSubIndexValue(JSON.parse(value));
    } catch {
      return [];
    }
  };

  const indexSet = async (sub: string, ids: string[], ttlMs: number): Promise<void> => {
    const ttl = Math.max(0, ttlMs);
    if (ttl === 0) return;
    await client.set(encodeSubIndexKey(params.keyPrefix, sub), JSON.stringify(ids), 'PX', ttl);
  };

  return {
    async upsertActive(key: SessionKey): Promise<void> {
      const ttlMs = Math.max(0, key.expiresAtMs - Date.now());
      if (ttlMs === 0) return;
      await client.set(`${params.keyPrefix}${key.id}`, '1', 'PX', ttlMs);

      if (typeof key.sub === 'string' && key.sub.trim() !== '') {
        const existing = await indexGet(key.sub);
        const next = Array.from(new Set([...existing, key.id]));
        await indexSet(key.sub, next, ttlMs);
      }
    },

    async isActive(id: string): Promise<boolean> {
      const value = await client.get(`${params.keyPrefix}${id}`);
      return value !== null;
    },

    async deleteById(id: string): Promise<void> {
      await client.del(`${params.keyPrefix}${id}`);
    },

    async deleteAllForSub(sub: string): Promise<void> {
      const ids = await indexGet(sub);
      if (ids.length > 0) {
        await client.del(...ids.map((id) => `${params.keyPrefix}${id}`));
      }
      await client.del(encodeSubIndexKey(params.keyPrefix, sub));
    },
  };
};

type KVNamespace = NonNullable<ReturnType<typeof Cloudflare.getKVBinding>>;

const createKvStore = (params: { bindingName: string; keyPrefix: string }): JwtSessionsStore => {
  const getKvOrThrow = (): KVNamespace => {
    const kv = Cloudflare.getKVBinding(params.bindingName);
    if (kv === null) {
      throw ErrorFactory.createConfigError(`KV binding '${params.bindingName}' not found`, {
        bindingName: params.bindingName,
      });
    }
    return kv;
  };

  const indexGet = async (sub: string): Promise<string[]> => {
    const kv = getKvOrThrow();
    const rawValue = await kv.get(encodeSubIndexKey(params.keyPrefix, sub));
    if (typeof rawValue !== 'string') return [];
    const trimmed = rawValue.trim();
    if (trimmed === '') return [];
    try {
      return parseSubIndexValue(JSON.parse(trimmed));
    } catch {
      return [];
    }
  };

  const indexSet = async (sub: string, ids: string[], ttlMs: number): Promise<void> => {
    const ttlSeconds = Math.max(60, Math.ceil(ttlMs / 1000));
    const kv = getKvOrThrow();
    await kv.put(encodeSubIndexKey(params.keyPrefix, sub), JSON.stringify(ids), {
      expirationTtl: ttlSeconds,
    });
  };

  return {
    async upsertActive(key: SessionKey): Promise<void> {
      const ttlMs = Math.max(0, key.expiresAtMs - Date.now());
      if (ttlMs === 0) return;
      const ttlSeconds = Math.max(60, Math.ceil(ttlMs / 1000));
      const kv = getKvOrThrow();
      await kv.put(`${params.keyPrefix}${key.id}`, '1', { expirationTtl: ttlSeconds });

      if (typeof key.sub === 'string' && key.sub.trim() !== '') {
        const existing = await indexGet(key.sub);
        const next = Array.from(new Set([...existing, key.id]));
        await indexSet(key.sub, next, ttlMs);
      }
    },

    async isActive(id: string): Promise<boolean> {
      const kv = getKvOrThrow();
      const value = await kv.get(`${params.keyPrefix}${id}`);
      return value !== null;
    },

    async deleteById(id: string): Promise<void> {
      const kv = getKvOrThrow();
      await kv.delete(`${params.keyPrefix}${id}`);
    },

    async deleteAllForSub(sub: string): Promise<void> {
      const kv = getKvOrThrow();
      const ids = await indexGet(sub);
      for (const id of ids) {
        // eslint-disable-next-line no-await-in-loop
        await kv.delete(`${params.keyPrefix}${id}`);
      }
      await kv.delete(encodeSubIndexKey(params.keyPrefix, sub));
    },
  };
};

type KvRemoteProxySettings = {
  baseUrl: string;
  keyId: string;
  secret: string;
  timeoutMs: number;
};

type KvRemoteCtx = {
  keyPrefix: string;
  namespace: string;
  getProxySettings: () => KvRemoteProxySettings;
  createRemoteSettings: (proxy: KvRemoteProxySettings) => RemoteSignedJsonSettings;
  normalizeNamespace: (value: string) => string | undefined;
};

type KvGetResponse = { value: unknown };

type KvPutResponse = { ok: true };

type KvDeleteResponse = { ok: true };

const kvRemoteGetProxySettings = (): KvRemoteProxySettings => ({
  baseUrl: Env.get('KV_REMOTE_URL'),
  keyId: Env.get('KV_REMOTE_KEY_ID'),
  secret: Env.get('KV_REMOTE_SECRET', Env.APP_KEY),
  timeoutMs: Env.getInt('ZT_PROXY_TIMEOUT_MS', Env.REQUEST_TIMEOUT),
});

const kvRemoteNormalizeNamespace = (value: string): string | undefined => {
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

const kvRemoteCreateRemoteSettings = (proxy: KvRemoteProxySettings): RemoteSignedJsonSettings => ({
  baseUrl: proxy.baseUrl,
  keyId: proxy.keyId,
  secret: proxy.secret,
  timeoutMs: proxy.timeoutMs,
  signaturePathPrefixToStrip: undefined,
  missingUrlMessage: 'KV remote proxy URL is missing (KV_REMOTE_URL)',
  missingCredentialsMessage: `KV remote signing credentials are missing (${['KV_REMOTE', 'KEY_ID'].join('_')} / ${['KV_REMOTE', 'SECRET'].join('_')})`,
  messages: {
    unauthorized: 'KV remote proxy unauthorized',
    forbidden: 'KV remote proxy forbidden',
    rateLimited: 'KV remote proxy rate limited',
    rejected: 'KV remote proxy rejected request',
    error: 'KV remote proxy error',
    timedOut: 'KV remote proxy request timed out',
  },
});

const createKvRemoteOps = (
  ctx: KvRemoteCtx
): {
  remoteGetJson: (key: string) => Promise<unknown>;
  remotePutJson: (key: string, value: unknown, ttlSeconds?: number) => Promise<void>;
  remoteDelete: (key: string) => Promise<void>;
  indexGet: (sub: string) => Promise<string[]>;
  indexSet: (sub: string, ids: string[], ttlMs: number) => Promise<void>;
} => {
  const getRemoteOrThrow = (): RemoteSignedJsonSettings => {
    const proxy = ctx.getProxySettings();
    if (proxy.baseUrl.trim() === '') {
      throw ErrorFactory.createConfigError('KV remote proxy URL is missing (KV_REMOTE_URL)');
    }
    if (proxy.keyId.trim() === '' || proxy.secret.trim() === '') {
      throw ErrorFactory.createConfigError(
        'KV remote signing credentials are missing (KV_REMOTE_KEY_ID / KV_REMOTE_SECRET)'
      );
    }
    return ctx.createRemoteSettings(proxy);
  };

  const remoteGetJson = async (key: string): Promise<unknown> => {
    const remote = getRemoteOrThrow();
    const out = await RemoteSignedJson.request<KvGetResponse>(remote, '/zin/kv/get', {
      namespace: ctx.normalizeNamespace(ctx.namespace),
      key,
      type: 'text',
    });
    return out.value;
  };

  const remotePutJson = async (key: string, value: unknown, ttlSeconds?: number): Promise<void> => {
    const remote = getRemoteOrThrow();
    await RemoteSignedJson.request<KvPutResponse>(remote, '/zin/kv/put', {
      namespace: ctx.normalizeNamespace(ctx.namespace),
      key,
      value,
      ttlSeconds,
    });
  };

  const remoteDelete = async (key: string): Promise<void> => {
    const remote = getRemoteOrThrow();
    await RemoteSignedJson.request<KvDeleteResponse>(remote, '/zin/kv/delete', {
      namespace: ctx.normalizeNamespace(ctx.namespace),
      key,
    });
  };

  const indexGet = async (sub: string): Promise<string[]> => {
    const raw = await remoteGetJson(encodeSubIndexKey(ctx.keyPrefix, sub));
    if (typeof raw !== 'string') return [];
    try {
      return parseSubIndexValue(JSON.parse(raw));
    } catch {
      return [];
    }
  };

  const indexSet = async (sub: string, ids: string[], ttlMs: number): Promise<void> => {
    const ttlSeconds = Math.max(60, Math.ceil(Math.max(0, ttlMs) / 1000));
    await remotePutJson(encodeSubIndexKey(ctx.keyPrefix, sub), JSON.stringify(ids), ttlSeconds);
  };

  return { remoteGetJson, remotePutJson, remoteDelete, indexGet, indexSet };
};

const createKvRemoteStore = (params: {
  keyPrefix: string;
  namespace: string;
}): JwtSessionsStore => {
  const ctx: KvRemoteCtx = {
    keyPrefix: params.keyPrefix,
    namespace: params.namespace,
    getProxySettings: kvRemoteGetProxySettings,
    createRemoteSettings: kvRemoteCreateRemoteSettings,
    normalizeNamespace: kvRemoteNormalizeNamespace,
  };

  const ops = createKvRemoteOps(ctx);

  return {
    async upsertActive(key: SessionKey): Promise<void> {
      const ttlMs = Math.max(0, key.expiresAtMs - Date.now());
      if (ttlMs === 0) return;
      const ttlSeconds = Math.max(60, Math.ceil(ttlMs / 1000));
      await ops.remotePutJson(`${ctx.keyPrefix}${key.id}`, '1', ttlSeconds);

      if (typeof key.sub === 'string' && key.sub.trim() !== '') {
        const existing = await ops.indexGet(key.sub);
        const next = Array.from(new Set([...existing, key.id]));
        await ops.indexSet(key.sub, next, ttlMs);
      }
    },

    async isActive(id: string): Promise<boolean> {
      const raw = await ops.remoteGetJson(`${ctx.keyPrefix}${id}`);
      if (raw === null || raw === undefined) return false;
      if (typeof raw === 'string') return raw.trim() !== '';
      return true;
    },

    async deleteById(id: string): Promise<void> {
      await ops.remoteDelete(`${ctx.keyPrefix}${id}`);
    },

    async deleteAllForSub(sub: string): Promise<void> {
      const ids = await ops.indexGet(sub);
      for (const id of ids) {
        // eslint-disable-next-line no-await-in-loop
        await ops.remoteDelete(`${ctx.keyPrefix}${id}`);
      }
      await ops.remoteDelete(encodeSubIndexKey(ctx.keyPrefix, sub));
    },
  };
};

let cachedStore: JwtSessionsStore | null = null;
let cachedDriver: JwtSessionsDriverName | null = null;

const resolveStore = (): { driver: JwtSessionsDriverName; store: JwtSessionsStore } => {
  const driver = normalizeDriverName(
    Env.get('JWT_SESSION_DRIVER', Env.get('JWT_REVOCATION_DRIVER', DEFAULTS.driver))
  );

  if (cachedStore !== null && cachedDriver === driver) {
    return { driver, store: cachedStore };
  }

  if (driver === 'memory') {
    cachedStore = createMemoryStore();
    cachedDriver = driver;
    return { driver, store: cachedStore };
  }

  if (driver === 'database') {
    const connection = Env.get(
      'JWT_SESSION_DB_CONNECTION',
      Env.get('JWT_REVOCATION_DB_CONNECTION', DEFAULTS.dbConnection)
    );
    const table = Env.get(
      'JWT_SESSION_DB_TABLE',
      Env.get('JWT_REVOCATION_DB_TABLE', DEFAULTS.dbTable)
    );
    cachedStore = createDatabaseStore({ connection, table });
    cachedDriver = driver;
    return { driver, store: cachedStore };
  }

  if (driver === 'redis') {
    const keyPrefix = Env.get(
      'JWT_SESSION_REDIS_PREFIX',
      Env.get('JWT_REVOCATION_REDIS_PREFIX', DEFAULTS.redisPrefix)
    );
    cachedStore = createRedisStore({ keyPrefix });
    cachedDriver = driver;
    return { driver, store: cachedStore };
  }

  if (driver === 'kv') {
    const bindingName = Env.get(
      'JWT_SESSION_KV_BINDING',
      Env.get('JWT_REVOCATION_KV_BINDING', DEFAULTS.kvBinding)
    );
    const keyPrefix = Env.get('JWT_SESSION_KV_PREFIX', DEFAULTS.kvPrefix);
    cachedStore = createKvStore({ bindingName, keyPrefix });
    cachedDriver = driver;
    return { driver, store: cachedStore };
  }

  const namespace = Env.get('JWT_SESSION_KV_REMOTE_NAMESPACE', DEFAULTS.kvRemoteNamespace);
  const keyPrefix = Env.get('JWT_SESSION_KV_REMOTE_PREFIX', DEFAULTS.kvPrefix);
  cachedStore = createKvRemoteStore({ keyPrefix, namespace });
  cachedDriver = driver;
  return { driver, store: cachedStore };
};

export type JwtSessionsApi = {
  register: (token: string) => Promise<void>;
  isActive: (token: string) => Promise<boolean>;
  logout: (header: AuthorizationHeader) => Promise<string | null>;
  logoutAll: (sub: string) => Promise<void>;
  cleanupExpired: () => Promise<void>;
  getDriver: () => JwtSessionsDriverName;
};

type ResolvedStore = { driver: JwtSessionsDriverName; store: JwtSessionsStore };

const createJwtSessionsApi = (resolveSessionStore: () => ResolvedStore): JwtSessionsApi =>
  Object.freeze({
    async register(token: string): Promise<void> {
      const { store } = resolveSessionStore();
      await store.upsertActive(await resolveKey(token));
    },

    async isActive(token: string): Promise<boolean> {
      try {
        const { store } = resolveSessionStore();
        const key = await resolveKey(token);
        return await store.isActive(key.id);
      } catch (error) {
        // Fail closed: an auth-store error must deny the session instead of
        // throwing into request or WebSocket handlers.
        logWarnBestEffort('JwtSessions auth store check failed (treating session as inactive)', {
          error: error instanceof Error ? error.message : String(error),
        });
        return false;
      }
    },

    async logout(header: AuthorizationHeader): Promise<string | null> {
      const token = getBearerToken(header);
      if (token === null) return null;

      const { store } = resolveSessionStore();
      const key = await resolveKey(token);
      await store.deleteById(key.id);
      return token;
    },

    async logoutAll(sub: string): Promise<void> {
      const normalized = typeof sub === 'string' ? sub.trim() : '';
      if (normalized === '') return;

      const { store } = resolveSessionStore();
      await store.deleteAllForSub(normalized);
    },

    async cleanupExpired(): Promise<void> {
      const { store } = resolveSessionStore();
      await store.cleanupExpired?.();
    },

    getDriver(): JwtSessionsDriverName {
      return resolveSessionStore().driver;
    },
  });

export const JwtSessions = Object.freeze({
  ...createJwtSessionsApi(resolveStore),

  /**
   * Scoped facade backed by an explicit database config, for isolates (such as
   * Durable Objects) that never run the main Worker boot sequence and therefore
   * have no registered connection or `globalThis.env`.
   *
   * Example: `JwtSessions.withConnection({ driver: 'd1', d1: env.ZIN_DB })`.
   */
  withConnection(config: DatabaseConfig): JwtSessionsApi {
    const table = Env.get(
      'JWT_SESSION_DB_TABLE',
      Env.get('JWT_REVOCATION_DB_TABLE', DEFAULTS.dbTable)
    );
    const store = createDatabaseStore({ connection: DEFAULTS.dbConnection, table, config });
    return createJwtSessionsApi(() => ({ driver: 'database', store }));
  },

  _resetForTests(): void {
    cachedStore = null;
    cachedDriver = null;
  },
});

export default JwtSessions;
