import type { IRequest } from '@/http/Request';
import type { IResponse } from '@/http/Response';
import { setRequestBody } from '@/http/middleware/BodyParsingMiddleware';
import { RateLimiter } from '@/middleware/RateLimiter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('RateLimiter', () => {
  let req: IRequest;
  let res: IResponse;
  let next: () => Promise<void>;
  let headers: Record<string, string>;

  beforeEach(() => {
    headers = {};
    req = {
      getHeader: vi.fn(),
      getRaw: vi.fn(() => ({ socket: { remoteAddress: '127.0.0.1' } })),
    } as unknown as IRequest;

    res = {
      setHeader: vi.fn((name: string, value: string | string[]) => {
        headers[name.toLowerCase()] = Array.isArray(value) ? value.join(',') : value;
        return res;
      }),
      setStatus: vi.fn().mockReturnThis(),
      json: vi.fn(),
    } as unknown as IResponse;

    next = vi.fn().mockResolvedValue(undefined);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should allow requests within limit', async () => {
    const middleware = RateLimiter.create({ maxRequests: 2, windowMs: 1000 });

    await middleware(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(headers['x-ratelimit-remaining']).toBe('1');

    await middleware(req, res, next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(headers['x-ratelimit-remaining']).toBe('0');
  });

  it('independently limits an account across different client IPs', async () => {
    let ip = '192.0.2.1';
    req.getRaw = vi.fn(() => ({ socket: { remoteAddress: ip } })) as IRequest['getRaw'];
    let email = 'User@Example.com';
    req.getBody = vi.fn(() => ({ email })) as IRequest['getBody'];
    const middleware = RateLimiter.create({
      maxRequests: 1,
      windowMs: 60_000,
      accountKeyGenerator: RateLimiter.accountKey,
    });
    await middleware(req, res, next);
    ip = '192.0.2.2';
    email = 'user+@example.com';
    await middleware(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.setStatus).toHaveBeenCalledWith(429);
  });

  it('uses authentication normalization for tagged form-urlencoded login emails', () => {
    const accountKeyForForm = (email: string): string | undefined => {
      let body: unknown;
      const formRequest = {
        getBody: () => body,
        setBody: (value: unknown) => {
          body = value;
        },
      } as unknown as IRequest;
      const formBody = `email=${encodeURIComponent(email)}`;
      setRequestBody(
        formRequest,
        { ok: true, bytes: Buffer.from(formBody), text: formBody },
        'application/x-www-form-urlencoded'
      );
      return RateLimiter.accountKey(formRequest);
    };

    expect(accountKeyForForm('user<one>@example.com')).toBe(
      accountKeyForForm('user<two>@example.com')
    );
    expect(accountKeyForForm('user<one>@example.com')).toBe(accountKeyForForm('user@example.com'));
  });

  it('should block requests exceeding limit', async () => {
    const middleware = RateLimiter.create({ maxRequests: 1, windowMs: 1000 });

    await middleware(req, res, next); // 1st request (ok)
    await middleware(req, res, next); // 2nd request (blocked)

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.setStatus).toHaveBeenCalledWith(429);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: 'Too Many Requests',
      })
    );
  });

  it('should delegate limit failures to onFailure', async () => {
    const onFailure = vi.fn(async (_req, response, context) => {
      response.setStatus(context.statusCode).json({ reason: context.reason });
    });
    const middleware = RateLimiter.create({ maxRequests: 1, windowMs: 1000, onFailure });

    await middleware(req, res, next);
    await middleware(req, res, next);

    expect(onFailure).toHaveBeenCalledWith(
      req,
      res,
      expect.objectContaining({
        middleware: 'rateLimit',
        reason: 'rate_limit_exceeded',
        statusCode: 429,
      })
    );
    expect(res.json).toHaveBeenLastCalledWith({ reason: 'rate_limit_exceeded' });
  });

  it('should reset limit after window expires', async () => {
    const middleware = RateLimiter.create({ maxRequests: 1, windowMs: 1000 });

    await middleware(req, res, next); // 1st request
    expect(headers['x-ratelimit-remaining']).toBe('0');

    // Advance time past window
    vi.advanceTimersByTime(1001);

    await middleware(req, res, next); // 2nd request (should be allowed now)
    expect(next).toHaveBeenCalledTimes(2);
    expect(headers['x-ratelimit-remaining']).toBe('0');
  });

  it('should not create background timers (lazy cleanup)', () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    RateLimiter.create({ maxRequests: 2, windowMs: 1000 });
    expect(setIntervalSpy).not.toHaveBeenCalled();
    setIntervalSpy.mockRestore();
  });

  it('keyGenerator uses x-forwarded-for first IP (split + trim)', async () => {
    (req.getHeader as any).mockReturnValue(' 1.2.3.4, 5.6.7.8 ');
    (req.getRaw as any).mockReturnValue({});

    const middleware = RateLimiter.create({ maxRequests: 1, windowMs: 1000 });
    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('keyGenerator falls back to raw.connection.remoteAddress', async () => {
    (req.getHeader as any).mockReturnValue('');
    (req.getRaw as any).mockReturnValue({ connection: { remoteAddress: '10.0.0.10' } });

    const middleware = RateLimiter.create({ maxRequests: 1, windowMs: 1000 });
    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('keyGenerator falls back to raw.remoteAddress when socket/connection missing', async () => {
    (req.getHeader as any).mockReturnValue('');
    (req.getRaw as any).mockReturnValue({ remoteAddress: '10.0.0.11' });

    const middleware = RateLimiter.create({ maxRequests: 1, windowMs: 1000 });
    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });
});
