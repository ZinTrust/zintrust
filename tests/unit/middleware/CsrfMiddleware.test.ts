import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { IRequest } from '@/http/Request';
import type { IResponse } from '@/http/Response';
import { CsrfMiddleware } from '@/middleware/CsrfMiddleware';
import { SessionMiddleware } from '@/middleware/SessionMiddleware';
import { SESSION_REGENERATE_LOCALS_KEY } from '@/session/SessionManager';

vi.mock('@/common/utility', () => ({
  generateSecureJobId: vi.fn(async () => 'secure-session-id'),
}));

describe('CsrfMiddleware', () => {
  let req: IRequest;
  let res: IResponse;
  let next: () => Promise<void>;
  let requestHeaders: Record<string, string>;
  let responseHeaders: Record<string, string | string[]>;
  let locals: Record<string, any>;

  beforeEach(() => {
    requestHeaders = {};
    responseHeaders = {};
    locals = {};
    req = {
      getMethod: vi.fn(() => 'GET'),
      getHeader: vi.fn((name: string) => requestHeaders[name.toLowerCase()]),
      getBody: vi.fn(() => ({})),
      context: { sessionId: 'test-session' },
    } as unknown as IRequest;

    res = {
      setHeader: vi.fn((name: string, value: string | string[]) => {
        responseHeaders[name.toLowerCase()] = value;
        return res;
      }),
      getHeader: vi.fn((name: string) => responseHeaders[name.toLowerCase()]),
      setStatus: vi.fn().mockReturnThis(),
      json: vi.fn(),
      locals,
    } as unknown as IResponse;

    next = vi.fn().mockResolvedValue(undefined);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should generate token for safe methods', async () => {
    const middleware = CsrfMiddleware.create();

    await middleware(req, res, next);

    const setCookieCalls = (res.setHeader as any).mock.calls
      .filter((c: any[]) => c[0] === 'Set-Cookie')
      .map((c: any[]) => c[1]) as Array<string | string[]>;

    const flattened = setCookieCalls.flatMap((value) => (Array.isArray(value) ? value : [value]));

    expect(flattened.some((cookie) => cookie.includes('XSRF-TOKEN='))).toBe(true);
    expect(res.locals['csrfToken']).toBeDefined();
    expect(next).toHaveBeenCalled();
  });

  it('sets Set-Cookie directly when no existing header is present (session cookie already exists)', async () => {
    const middleware = CsrfMiddleware.create();

    // Provide a session cookie so SessionManager does not set a Set-Cookie header.
    requestHeaders['cookie'] = 'ZIN_SESSION_ID=existing-session-id';

    await middleware(req, res, next);

    // Should have set a single Set-Cookie string for the CSRF token.
    expect(responseHeaders['set-cookie']).toEqual(expect.stringContaining('XSRF-TOKEN='));
  });

  it('appends to Set-Cookie array when Set-Cookie is already an array', async () => {
    const middleware = CsrfMiddleware.create();

    requestHeaders['cookie'] = 'ZIN_SESSION_ID=existing-session-id';
    responseHeaders['set-cookie'] = ['a=1'];

    await middleware(req, res, next);

    expect(responseHeaders['set-cookie']).toEqual(['a=1', expect.stringContaining('XSRF-TOKEN=')]);
  });

  it('should generate a secure session id when missing', async () => {
    const { generateSecureJobId } = await import('@/common/utility');
    const middleware = CsrfMiddleware.create();

    // No cookie + no req.context.sessionId
    (req.context as any).sessionId = undefined;

    await middleware(req, res, next);

    expect(generateSecureJobId).toHaveBeenCalledWith(
      'SessionManager: secure crypto API not available to generate a session id'
    );
    expect(res.locals['csrfToken']).toBeDefined();
    expect(next).toHaveBeenCalled();
  });

  it('should validate token for unsafe methods', async () => {
    const middleware = CsrfMiddleware.create();

    // 1. Generate token first
    await middleware(req, res, next);
    const token = res.locals['csrfToken'];

    // 2. Simulate POST request with valid token
    (req.getMethod as any).mockReturnValue('POST');
    requestHeaders.cookie = `XSRF-TOKEN=${token}`;
    (req.getHeader as any).mockImplementation((name: string) => {
      if (name === 'X-CSRF-Token') return token;
      return requestHeaders[name.toLowerCase()] ?? null;
    });

    await middleware(req, res, next);
    expect(next).toHaveBeenCalledTimes(2); // Once for GET, once for POST
  });

  it('rotates the CSRF-bound session and both cookies after successful authentication', async () => {
    const middleware = CsrfMiddleware.create();
    requestHeaders.cookie = 'ZIN_SESSION_ID=before-login';
    await middleware(req, res, next);
    const oldToken = res.locals['csrfToken'];
    const rotate = res.locals[SESSION_REGENERATE_LOCALS_KEY] as () => Promise<string>;

    const newSessionId = await rotate();

    expect(newSessionId).not.toBe('before-login');
    expect((req.context as Record<string, unknown>)['sessionId']).toBe(newSessionId);
    const cookies = responseHeaders['set-cookie'];
    const flattened = (Array.isArray(cookies) ? cookies : [cookies]).filter(
      (cookie): cookie is string => typeof cookie === 'string'
    );
    expect(flattened.some((cookie) => cookie.includes(`ZIN_SESSION_ID=${newSessionId}`))).toBe(
      true
    );
    expect(flattened.some((cookie) => cookie.includes(`XSRF-TOKEN=${oldToken}`))).toBe(false);
    expect(flattened.some((cookie) => cookie.includes('XSRF-TOKEN='))).toBe(true);
    expect(res.locals['csrfToken']).not.toBe(oldToken);
  });

  it.each(['csrf-first', 'session-first'])(
    'rotates session and CSRF tokens together with %s middleware order',
    async (order) => {
      const csrf = CsrfMiddleware.create();
      const session = SessionMiddleware.create({ cleanupIntervalMs: 0 });
      requestHeaders.cookie = 'ZIN_SESSION_ID=before-login';
      const run = async (): Promise<void> => {
        if (order === 'csrf-first') await csrf(req, res, () => session(req, res, next));
        else await session(req, res, () => csrf(req, res, next));
      };
      await run();
      const oldToken = res.locals['csrfToken'];
      const rotate = res.locals[SESSION_REGENERATE_LOCALS_KEY] as () => Promise<string>;
      const newSessionId = await rotate();
      const newToken = res.locals['csrfToken'];
      const cookies = [responseHeaders['set-cookie']].flat();
      expect(newSessionId).not.toBe('before-login');
      expect(newToken).not.toBe(oldToken);
      expect(cookies).toContainEqual(expect.stringContaining(`ZIN_SESSION_ID=${newSessionId}`));
      expect(cookies).toContainEqual(expect.stringContaining(`XSRF-TOKEN=${newToken}`));
      expect(cookies).not.toContainEqual(expect.stringContaining(`XSRF-TOKEN=${oldToken}`));

      (req.getMethod as ReturnType<typeof vi.fn>).mockReturnValue('POST');
      (req.getHeader as ReturnType<typeof vi.fn>).mockImplementation((name: string) => {
        if (name.toLowerCase() === 'x-csrf-token') return requestHeaders['token'];
        return requestHeaders[name.toLowerCase()];
      });
      req.sessionId = undefined;
      req.context = {};
      next = vi.fn().mockResolvedValue(undefined);
      requestHeaders.cookie = `ZIN_SESSION_ID=before-login; XSRF-TOKEN=${oldToken}`;
      requestHeaders.token = oldToken;
      await csrf(req, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(res.setStatus).toHaveBeenCalledWith(403);

      req.sessionId = undefined;
      req.context = {};
      requestHeaders.cookie = `ZIN_SESSION_ID=${newSessionId}; XSRF-TOKEN=${newToken}`;
      requestHeaders.token = newToken;
      await csrf(req, res, next);
      expect(next).toHaveBeenCalledOnce();
    }
  );

  it.each(['csrf-first', 'session-first'])(
    'validates and rotates a custom session cookie with %s order',
    async (order) => {
      const sessionOptions = { cookieName: 'APP_SESSION', cleanupIntervalMs: 0 };
      const csrf = CsrfMiddleware.create(
        order === 'csrf-first' ? { session: sessionOptions } : {}
      );
      const session = SessionMiddleware.create(sessionOptions);
      const run = async (handler: () => Promise<void>): Promise<void> => {
        if (order === 'csrf-first') await csrf(req, res, () => session(req, res, handler));
        else await session(req, res, () => csrf(req, res, handler));
      };
      requestHeaders.cookie = 'APP_SESSION=before-login; ZIN_SESSION_ID=unrelated';
      req.context = {};
      await run(next);
      const oldToken = res.locals['csrfToken'] as string;
      (req.getMethod as ReturnType<typeof vi.fn>).mockReturnValue('POST');
      requestHeaders['x-csrf-token'] = oldToken;
      requestHeaders.cookie = `APP_SESSION=before-login; ZIN_SESSION_ID=unrelated; XSRF-TOKEN=${oldToken}`;
      req.sessionId = undefined;
      req.context = {};
      res.locals = {};
      responseHeaders = {};
      let newSessionId = '';
      await run(async () => {
        const rotate = res.locals[SESSION_REGENERATE_LOCALS_KEY] as () => Promise<string>;
        newSessionId = await rotate();
      });
      const newToken = res.locals['csrfToken'] as string;
      expect(newSessionId).not.toBe('');
      expect(newToken).not.toBe(oldToken);
      expect([responseHeaders['set-cookie']].flat()).toContainEqual(
        expect.stringContaining(`APP_SESSION=${newSessionId}`)
      );
      expect([responseHeaders['set-cookie']].flat()).toContainEqual(
        expect.stringContaining(`XSRF-TOKEN=${newToken}`)
      );

      requestHeaders.cookie = `APP_SESSION=${newSessionId}; ZIN_SESSION_ID=unrelated; XSRF-TOKEN=${newToken}`;
      requestHeaders['x-csrf-token'] = newToken;
      req.sessionId = undefined;
      req.context = {};
      res.locals = {};
      next = vi.fn().mockResolvedValue(undefined);
      await run(next);
      expect(next).toHaveBeenCalledOnce();

      requestHeaders.cookie = `APP_SESSION=before-login; XSRF-TOKEN=${oldToken}`;
      requestHeaders['x-csrf-token'] = oldToken;
      req.sessionId = undefined;
      req.context = {};
      res.locals = {};
      next = vi.fn().mockResolvedValue(undefined);
      await run(next);
      expect(next).not.toHaveBeenCalled();
      expect(res.setStatus).toHaveBeenCalledWith(403);
    }
  );

  it('should reject a CSRF cookie without an echoed header or body token', async () => {
    const middleware = CsrfMiddleware.create();

    await middleware(req, res, next);
    const token = res.locals['csrfToken'];

    next.mockClear();
    (req.getMethod as any).mockReturnValue('POST');
    requestHeaders.cookie = `XSRF-TOKEN=${token}`;

    await middleware(req, res, next);

    expect(res.setStatus).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('should reject mismatched cookie and submitted CSRF tokens', async () => {
    const middleware = CsrfMiddleware.create();

    await middleware(req, res, next);
    const token = res.locals['csrfToken'];

    next.mockClear();
    (req.getMethod as any).mockReturnValue('POST');
    requestHeaders.cookie = 'XSRF-TOKEN=another-token';
    (req.getHeader as any).mockImplementation((name: string) => {
      if (name === 'X-CSRF-Token') return token;
      return requestHeaders[name.toLowerCase()] ?? null;
    });

    await middleware(req, res, next);

    expect(res.setStatus).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('should reject invalid token', async () => {
    const middleware = CsrfMiddleware.create();

    (req.getMethod as any).mockReturnValue('POST');
    (req.getHeader as any).mockReturnValue('invalid-token');

    await middleware(req, res, next);

    expect(res.setStatus).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('delegates invalid CSRF responses to onFailure', async () => {
    const onFailure = vi.fn(async (_req, response, context) => {
      response.setStatus(context.statusCode).json({ reason: context.reason });
    });
    const middleware = CsrfMiddleware.create({ onFailure });

    (req.getMethod as any).mockReturnValue('POST');
    (req.getHeader as any).mockReturnValue('invalid-token');

    await middleware(req, res, next);

    expect(onFailure).toHaveBeenCalledWith(
      req,
      res,
      expect.objectContaining({
        middleware: 'csrf',
        reason: 'invalid_csrf_token',
        statusCode: 403,
      })
    );
    expect(res.json).toHaveBeenCalledWith({ reason: 'invalid_csrf_token' });
    expect(next).not.toHaveBeenCalled();
  });

  it('bypasses CSRF validation for matching skipPaths', async () => {
    const middleware = CsrfMiddleware.create({ skipPaths: ['/api/*'] });

    // Simulate POST request to an API route without a token.
    (req.getMethod as any).mockReturnValue('POST');
    (req as any).getPath = vi.fn(() => '/api/v1/auth/register');
    (req.getHeader as any).mockReturnValue(undefined);

    await middleware(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(res.setStatus).not.toHaveBeenCalledWith(403);
  });
});
