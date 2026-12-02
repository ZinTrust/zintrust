import { generateSecureJobId } from '@/common/utility';
import { securityConfig } from '@config/security';
import { ErrorFactory } from '@exceptions/ZintrustError';

export type SessionData = Record<string, unknown>;

export const SESSION_REGENERATE_LOCALS_KEY = 'regenerateSessionId';
export const SESSION_ROTATION_BASE_LOCALS_KEY = 'zintrustSessionRotationBase';

export interface ISession {
  id: string;
  get<T = unknown>(key: string): T | undefined;
  set(key: string, value: unknown): void;
  has(key: string): boolean;
  forget(key: string): void;
  all(): SessionData;
  clear(): void;
}

export interface ISessionManager {
  getIdFromCookieHeader(cookieHeader: string | undefined): string | undefined;
  getIdFromRequest(req: {
    getHeader: (name: string) => unknown;
    sessionId?: unknown;
    context?: Record<string, unknown>;
  }): string | undefined;
  ensureSessionId(
    req: {
      getHeader: (name: string) => unknown;
      sessionId?: unknown;
      context: Record<string, unknown>;
    },
    res: {
      getHeader: (name: string) => unknown;
      setHeader: (name: string, value: string | string[]) => unknown;
    }
  ): Promise<string>;
  regenerateSessionId(
    req: {
      getHeader: (name: string) => unknown;
      sessionId?: unknown;
      context: Record<string, unknown>;
    },
    res: {
      getHeader: (name: string) => unknown;
      setHeader: (name: string, value: string | string[]) => unknown;
    }
  ): Promise<string>;
  get(sessionId: string): ISession;
  destroy(sessionId: string): void;
  cleanup(): number;
  dispose(): void;
}

export interface SessionManagerOptions {
  cookieName?: string;
  headerName?: string;
  allowHeaderId?: boolean;
  ttlMs?: number;
  maxSessions?: number;
  cleanupIntervalMs?: number;
}

type StoredSession = {
  data: SessionData;
  expiresAt: number;
};

const DEFAULT_OPTIONS: Required<SessionManagerOptions> = {
  cookieName: 'ZIN_SESSION_ID',
  headerName: 'x-session-id',
  allowHeaderId: false,
  ttlMs: 7 * 24 * 60 * 60 * 1000,
  maxSessions: 10000,
  cleanupIntervalMs: 60000,
};

type UnrefableTimer = { unref: () => void };

function isUnrefableTimer(value: unknown): value is UnrefableTimer {
  return (
    typeof value === 'object' &&
    value instanceof Object &&
    'unref' in value &&
    typeof (value as UnrefableTimer).unref === 'function'
  );
}

function cleanupExpiredSessions(sessions: Map<string, StoredSession>): number {
  const now = Date.now();
  let removed = 0;

  for (const [id, stored] of sessions.entries()) {
    if (stored.expiresAt <= now) {
      sessions.delete(id);
      removed++;
    }
  }

  return removed;
}

function enforceSessionCapacity(
  sessions: Map<string, StoredSession>,
  maxSessions: number,
  preserveId: string
): void {
  if (sessions.size < maxSessions) return;

  cleanupExpiredSessions(sessions);
  if (sessions.size < maxSessions) return;

  for (const id of sessions.keys()) {
    if (id === preserveId) continue;
    sessions.delete(id);
    break;
  }
}

function parseCookies(cookieHeader: string): Record<string, string> {
  const list: Record<string, string> = {};
  if (cookieHeader.length === 0) return list;

  cookieHeader.split(';').forEach((cookie) => {
    const parts = cookie.split('=');
    const name = parts.shift()?.trim();
    const value = parts.join('=');
    if (name === null || name === undefined) return;
    try {
      list[name] = decodeURIComponent(value);
    } catch {
      // Ignore malformed cookie values and issue a fresh session identifier.
    }
  });

  return list;
}

function appendSetCookie(
  res: {
    getHeader: (name: string) => unknown;
    setHeader: (name: string, value: string | string[]) => unknown;
  },
  cookie: string
): void {
  const existing = res.getHeader('Set-Cookie');

  if (existing === undefined) {
    res.setHeader('Set-Cookie', cookie);
    return;
  }

  if (Array.isArray(existing)) {
    const existingCookies = existing.map(String);
    res.setHeader('Set-Cookie', [...existingCookies, cookie]);
    return;
  }

  if (typeof existing === 'string') {
    res.setHeader('Set-Cookie', [existing, cookie]);
    return;
  }

  res.setHeader('Set-Cookie', cookie);
}

function buildSessionCookie(cookieName: string, sessionId: string): string {
  const session = securityConfig?.session;
  const httpOnly = session?.httpOnly ?? true;
  const sameSite = session?.sameSite ?? 'lax';
  const secure = session?.secure ?? false;
  // SESSION_HTTP_ONLY / SESSION_SAME_SITE / SESSION_SECURE now control the
  // cookie. Defaults come from securityConfig (HttpOnly + Lax, Secure enabled
  // unless the scaffold's SESSION_SECURE=false is used).
  const attributes = [`${cookieName}=${encodeURIComponent(sessionId)}`, 'Path=/'];
  if (httpOnly) attributes.push('HttpOnly');
  attributes.push(`SameSite=${sameSite}`);
  if (secure) attributes.push('Secure');
  return attributes.join('; ');
}

function isValidSessionId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._~-]{1,128}$/.test(value);
}

async function generateSessionId(): Promise<string> {
  const sessionId = await Promise.resolve(
    generateSecureJobId('SessionManager: secure crypto API not available to generate a session id')
  );
  if (!isValidSessionId(sessionId)) {
    throw ErrorFactory.createConfigError('Secure crypto API generated an invalid session id');
  }
  return sessionId;
}

function replaceCookie(
  res: {
    getHeader: (name: string) => unknown;
    setHeader: (name: string, value: string | string[]) => unknown;
  },
  cookieName: string,
  cookie: string
): void {
  const existing = res.getHeader('Set-Cookie');
  let existingCookies: string[] = [];
  if (Array.isArray(existing)) existingCookies = existing.map(String);
  else if (typeof existing === 'string') existingCookies = [existing];
  const otherCookies = existingCookies.filter((value) => {
    const name = value.split('=', 1)[0]?.trim();
    return name !== cookieName;
  });
  res.setHeader('Set-Cookie', [...otherCookies, cookie]);
}

function createSessionApi(
  sessions: Map<string, StoredSession>,
  sessionId: string,
  ttlMs: number,
  maxSessions: number
): ISession {
  const withoutKey = (data: SessionData, key: string): SessionData => {
    if (!Object.hasOwn(data, key)) return data;
    const record = data as Record<string, unknown>;
    const { [key]: _removed, ...rest } = record;
    return rest;
  };

  const ensureStored = (): StoredSession => {
    const existing = sessions.get(sessionId);
    const now = Date.now();

    if (existing !== undefined && existing.expiresAt > now) {
      return existing;
    }

    enforceSessionCapacity(sessions, maxSessions, sessionId);

    const created: StoredSession = { data: {}, expiresAt: now + ttlMs };
    sessions.set(sessionId, created);
    return created;
  };

  return {
    id: sessionId,

    get<T = unknown>(key: string): T | undefined {
      return ensureStored().data[key] as T | undefined;
    },

    set(key: string, value: unknown): void {
      const stored = ensureStored();
      stored.data[key] = value;
      stored.expiresAt = Date.now() + ttlMs;
    },

    has(key: string): boolean {
      return Object.hasOwn(ensureStored().data, key);
    },

    forget(key: string): void {
      const stored = ensureStored();
      stored.data = withoutKey(stored.data, key);
      stored.expiresAt = Date.now() + ttlMs;
    },

    all(): SessionData {
      return { ...ensureStored().data };
    },

    clear(): void {
      const stored = ensureStored();
      stored.data = {};
      stored.expiresAt = Date.now() + ttlMs;
    },
  };
}

function createSessionCleanupInterval(
  config: Required<SessionManagerOptions>,
  sessions: Map<string, StoredSession>
): ReturnType<typeof globalThis.setInterval> | undefined {
  if (config.cleanupIntervalMs <= 0) return undefined;
  const timer = globalThis.setInterval(() => {
    cleanupExpiredSessions(sessions);
  }, config.cleanupIntervalMs);
  if (isUnrefableTimer(timer)) timer.unref();
  return timer;
}

export const SessionManager = Object.freeze({
  /**
   * Create a session manager. The expiry sweep timer is unref'd (Node) so it never keeps a
   * process alive, but every manager still owns its timer and session Map: call `dispose()`
   * when a per-tenant/per-request manager is no longer needed. The application-wide singleton
   * is disposed during shutdown by the framework.
   */
  create(options: SessionManagerOptions = {}): ISessionManager {
    const config = { ...DEFAULT_OPTIONS, ...options };
    const sessions = new Map<string, StoredSession>();
    const cleanupInterval = createSessionCleanupInterval(config, sessions);

    return {
      getIdFromCookieHeader(cookieHeader: string | undefined): string | undefined {
        if (cookieHeader === undefined || cookieHeader.length === 0) return undefined;
        const cookies = parseCookies(cookieHeader);
        const sessionId = cookies[config.cookieName];
        return isValidSessionId(sessionId) ? sessionId : undefined;
      },

      getIdFromRequest(req): string | undefined {
        const cookieHeader = req.getHeader('cookie');
        if (typeof cookieHeader === 'string') {
          const fromCookie = this.getIdFromCookieHeader(cookieHeader);
          if (fromCookie !== undefined) return fromCookie;
        }

        const fromHeader = req.getHeader(config.headerName);
        if (config.allowHeaderId && isValidSessionId(fromHeader)) return fromHeader;

        if (isValidSessionId(req.sessionId)) return req.sessionId;

        const fromContext = req.context?.['sessionId'];
        if (isValidSessionId(fromContext)) return fromContext;

        return undefined;
      },

      async ensureSessionId(req, res): Promise<string> {
        const existing = this.getIdFromRequest(req);
        const sessionId = existing ?? (await generateSessionId());

        req.context['sessionId'] = sessionId;

        // If the cookie is missing, set it.
        const cookieHeader = req.getHeader('cookie');
        const fromCookie =
          typeof cookieHeader === 'string' ? this.getIdFromCookieHeader(cookieHeader) : undefined;
        if (fromCookie === undefined) {
          appendSetCookie(res, buildSessionCookie(config.cookieName, sessionId));
        }

        return sessionId;
      },

      async regenerateSessionId(req, res): Promise<string> {
        let previousId: string | undefined;
        if (isValidSessionId(req.sessionId)) previousId = req.sessionId;
        else if (isValidSessionId(req.context['sessionId'])) {
          previousId = req.context['sessionId'];
        } else previousId = this.getIdFromRequest(req);
        let sessionId = await generateSessionId();
        if (sessionId === previousId) {
          sessionId = await generateSessionId();
        }
        if (sessionId === previousId) {
          throw ErrorFactory.createConfigError('Unable to generate a new session id');
        }

        if (previousId !== undefined) sessions.delete(previousId);

        req.sessionId = sessionId;
        req.context['sessionId'] = sessionId;
        replaceCookie(res, config.cookieName, buildSessionCookie(config.cookieName, sessionId));
        return sessionId;
      },

      get(sessionId: string): ISession {
        if (!isValidSessionId(sessionId)) {
          throw ErrorFactory.createValidationError('Invalid session id');
        }
        return createSessionApi(sessions, sessionId, config.ttlMs, config.maxSessions);
      },

      destroy(sessionId: string): void {
        sessions.delete(sessionId);
      },

      cleanup(): number {
        return cleanupExpiredSessions(sessions);
      },

      dispose(): void {
        if (cleanupInterval !== undefined) {
          clearInterval(cleanupInterval);
        }
        sessions.clear();
      },
    };
  },
});

export default SessionManager;
