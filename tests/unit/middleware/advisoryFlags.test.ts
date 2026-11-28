import type { IRequest } from '@http/Request';
import type { IResponse } from '@http/Response';
import { CsrfMiddleware } from '@middleware/CsrfMiddleware';
import { RateLimiter } from '@middleware/RateLimiter';
import { SecurityMiddleware } from '@middleware/SecurityMiddleware';
import { describe, expect, it, vi } from 'vitest';

const createReqRes = (): { req: IRequest; res: IResponse; setHeader: ReturnType<typeof vi.fn> } => {
  const setHeader = vi.fn();
  const req = {
    getMethod: () => 'GET',
    getHeader: () => undefined,
    getPath: () => '/',
    url: '/',
    body: {},
  } as unknown as IRequest;
  const res = {
    setHeader,
    getHeader: () => undefined,
    setStatus: vi.fn(),
    json: vi.fn(),
    send: vi.fn(),
    end: vi.fn(),
  } as unknown as IResponse;
  return { req, res, setHeader };
};

describe('advisory security flag wiring', () => {
  it('CSRF_ENABLED=false produces a pass-through middleware', async () => {
    const { req, res, setHeader } = createReqRes();
    const next = vi.fn().mockResolvedValue(undefined);
    await CsrfMiddleware.create({ enabled: false })(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(setHeader).not.toHaveBeenCalledWith('Set-Cookie', expect.anything());
  });

  it('RATE_LIMIT_ENABLED=false produces a pass-through middleware', async () => {
    const { req, res, setHeader } = createReqRes();
    const next = vi.fn().mockResolvedValue(undefined);
    const middleware = RateLimiter.create({ enabled: false, windowMs: 1000, maxRequests: 1 });
    await Promise.all([middleware(req, res, next), middleware(req, res, next), middleware(req, res, next)]);
    expect(next).toHaveBeenCalledTimes(3);
    expect(setHeader).not.toHaveBeenCalledWith('X-RateLimit-Limit', expect.anything());
  });

  it('HELMET_ENABLED=false and XSS_ENABLED=false suppress their headers', async () => {
    const { req, res, setHeader } = createReqRes();
    const next = vi.fn().mockResolvedValue(undefined);
    await SecurityMiddleware.create({ helmet: false, xss: false })(req, res, next);
    const names = setHeader.mock.calls.map((call) => String(call[0]).toLowerCase());
    expect(names).not.toContain('strict-transport-security');
    expect(names).not.toContain('x-frame-options');
    expect(names).not.toContain('x-content-type-options');
    expect(names).not.toContain('referrer-policy');
    expect(names).not.toContain('content-security-policy');
    expect(names).not.toContain('x-xss-protection');
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('X-XSS-Protection is emitted by default', async () => {
    const { req, res, setHeader } = createReqRes();
    await SecurityMiddleware.create()(req, res, vi.fn().mockResolvedValue(undefined));
    expect(setHeader).toHaveBeenCalledWith('X-XSS-Protection', '1; mode=block');
  });
});
