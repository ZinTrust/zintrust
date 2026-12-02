import type { IRequest } from '@/http/Request';
import type { IResponse } from '@/http/Response';
import { SecurityMiddleware } from '@/middleware/SecurityMiddleware';
import { Logger } from '@config/logger';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@config/logger', () => ({ Logger: { warn: vi.fn() } }));

describe('SecurityMiddleware', () => {
  let req: IRequest;
  let res: IResponse;
  let next: () => Promise<void>;
  let headers: Record<string, string>;

  beforeEach(() => {
    headers = {};
    req = {
      getHeader: vi.fn((name: string) => headers[name.toLowerCase()]),
      getMethod: vi.fn(() => 'GET'),
      getPath: vi.fn(() => '/'),
    } as unknown as IRequest;

    res = {
      setHeader: vi.fn((name: string, value: string | string[]) => {
        headers[name.toLowerCase()] = Array.isArray(value) ? value.join(',') : value;
        return res;
      }),
      setStatus: vi.fn().mockReturnThis(),
      send: vi.fn(),
    } as unknown as IResponse;

    next = vi.fn().mockResolvedValue(undefined);
  });

  it('should set default security headers', async () => {
    const middleware = SecurityMiddleware.create();
    await middleware(req, res, next);

    expect(res.setHeader).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff');
    expect(res.setHeader).toHaveBeenCalledWith('Referrer-Policy', 'no-referrer');
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Security-Policy',
      expect.stringContaining("default-src 'self'")
    );
    expect(res.setHeader).toHaveBeenCalledWith(
      'Strict-Transport-Security',
      expect.stringContaining('max-age=')
    );
  });

  it('should allow Swagger UI CDN assets only on the docs route', async () => {
    vi.mocked(req.getPath).mockReturnValue('/docs');

    await SecurityMiddleware.create()(req, res, next);

    const docsCsp = headers['content-security-policy'];
    expect(docsCsp).toContain("script-src 'self' 'unsafe-inline' https://unpkg.com");
    expect(docsCsp).toContain(
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com"
    );
    expect(docsCsp).toContain(
      "style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com"
    );

    headers = {};
    vi.mocked(req.getPath).mockReturnValue('/');
    await SecurityMiddleware.create()(req, res, next);

    expect(headers['content-security-policy']).not.toContain('https://unpkg.com');
  });

  it('should set CORS headers when configured', async () => {
    const middleware = SecurityMiddleware.create({
      cors: {
        origin: 'https://example.com',
        methods: ['GET', 'POST'],
      },
    });

    (req.getHeader as any).mockReturnValue('https://example.com');

    await middleware(req, res, next);

    expect(res.setHeader).toHaveBeenCalledWith(
      'Access-Control-Allow-Origin',
      'https://example.com'
    );
    expect(res.setHeader).toHaveBeenCalledWith('Access-Control-Allow-Methods', 'GET, POST');
  });

  it('warns about credentialed wildcard CORS without reflecting an origin', async () => {
    vi.mocked(req.getHeader).mockReturnValue('https://untrusted.example');
    await SecurityMiddleware.create({
      cors: { origin: '*', credentials: true },
    })(req, res, next);
    expect(Logger.warn).toHaveBeenCalledWith(expect.stringContaining('Wildcard CORS'));
    expect(headers['access-control-allow-origin']).toBeUndefined();
  });

  it('should handle preflight OPTIONS requests', async () => {
    const middleware = SecurityMiddleware.create({
      cors: { origin: '*' },
    });

    (req.getMethod as any).mockReturnValue('OPTIONS');
    (req.getHeader as any).mockImplementation((name: string) => {
      if (name === 'origin') return 'https://example.com';
      return undefined;
    });

    await middleware(req, res, next);

    expect(res.setStatus).toHaveBeenCalledWith(204);
    expect(res.send).toHaveBeenCalledWith('');
    expect(next).not.toHaveBeenCalled();
  });

  it('should keep default CORS fields when only origin is overridden', async () => {
    const middleware = SecurityMiddleware.create({
      cors: { origin: 'https://example.com' },
    });

    (req.getHeader as any).mockReturnValue('https://example.com');

    await middleware(req, res, next);

    expect(res.setHeader).toHaveBeenCalledWith(
      'Access-Control-Allow-Origin',
      'https://example.com'
    );
    expect(res.setHeader).toHaveBeenCalledWith(
      'Access-Control-Allow-Headers',
      expect.stringContaining('Content-Type')
    );
    expect(res.setHeader).toHaveBeenCalledWith(
      'Access-Control-Allow-Methods',
      expect.stringContaining('POST')
    );
  });

  it('should use securityConfig CORS defaults when options are omitted', async () => {
    vi.resetModules();
    vi.doMock('@config/security', () => ({
      securityConfig: {
        cors: {
          origins: ['https://ui.example'],
          methods: ['GET', 'POST'],
          allowedHeaders: ['Authorization', 'X-CSRF-Token'],
          credentials: false,
          maxAge: 600,
        },
      },
    }));

    const { SecurityMiddleware: MockedSecurityMiddleware } =
      await import('@/middleware/SecurityMiddleware');

    const localHeaders: Record<string, string> = {};
    const localReq = {
      getHeader: vi.fn(() => 'https://ui.example'),
      getMethod: vi.fn(() => 'GET'),
      getPath: vi.fn(() => '/'),
    } as unknown as IRequest;
    const localRes = {
      setHeader: vi.fn((name: string, value: string | string[]) => {
        localHeaders[name.toLowerCase()] = Array.isArray(value) ? value.join(',') : value;
        return localRes;
      }),
      setStatus: vi.fn().mockReturnThis(),
      send: vi.fn(),
    } as unknown as IResponse;
    const localNext = vi.fn().mockResolvedValue(undefined);

    await MockedSecurityMiddleware.create()(localReq, localRes, localNext);

    expect(localRes.setHeader).toHaveBeenCalledWith(
      'Access-Control-Allow-Origin',
      'https://ui.example'
    );
    expect(localHeaders['access-control-allow-methods']).toBe('GET, POST');
    expect(localHeaders['access-control-allow-headers']).toBe('Authorization, X-CSRF-Token');
    expect(localHeaders['access-control-allow-credentials']).toBe('false');
    expect(localHeaders['access-control-max-age']).toBe('600');

    vi.doUnmock('@config/security');
    vi.resetModules();
  });

  it('merges requested preflight headers so electron clients are not blocked', async () => {
    const middleware = SecurityMiddleware.create({
      cors: {
        origin: ['http://localhost:8091'],
        allowedHeaders: ['Content-Type', 'Authorization'],
      },
    });

    (req.getMethod as any).mockReturnValue('OPTIONS');
    (req.getHeader as any).mockImplementation((name: string) => {
      if (name === 'origin') return 'http://localhost:8091';
      if (name === 'access-control-request-headers') {
        return 'authorization, content-type, x-requested-with, z-client';
      }
      return undefined;
    });

    await middleware(req, res, next);

    expect(headers['access-control-allow-origin']).toBe('http://localhost:8091');
    expect(headers['access-control-allow-headers']).toContain('Content-Type');
    expect(headers['access-control-allow-headers']).toContain('Authorization');
    expect(headers['access-control-allow-headers']).toContain('x-requested-with');
    expect(headers['access-control-allow-headers']).toContain('z-client');
    expect(res.setStatus).toHaveBeenCalledWith(204);
    expect(next).not.toHaveBeenCalled();
  });

  it('does not reflect arbitrary origins for wildcard CORS with credentials', async () => {
    const middleware = SecurityMiddleware.create({
      cors: {
        origin: '*',
        methods: ['*'],
        allowedHeaders: ['*'],
        exposedHeaders: ['*'],
        credentials: true,
      },
    });

    (req.getMethod as any).mockReturnValue('OPTIONS');
    (req.getHeader as any).mockImplementation((name: string) => {
      if (name === 'origin') return 'http://localhost:8091';
      if (name === 'access-control-request-method') return 'POST';
      if (name === 'access-control-request-headers') {
        return 'authorization, content-type, x-requested-with, z-client';
      }
      return undefined;
    });

    await middleware(req, res, next);

    // Wildcard + credentials must fail closed: no origin reflection, no CORS headers.
    expect(headers).not.toHaveProperty('access-control-allow-origin');
    expect(headers).not.toHaveProperty('access-control-allow-credentials');
    expect(res.setStatus).not.toHaveBeenCalledWith(204);
    expect(next).toHaveBeenCalled();

    // The same wildcard config without credentials still allows all origins.
    const openHeaders: Record<string, string> = {};
    const openReq = {
      getMethod: vi.fn(() => 'OPTIONS'),
      getHeader: vi.fn((name: string) => (name === 'origin' ? 'http://localhost:8091' : undefined)),
      getPath: vi.fn(() => '/'),
    } as unknown as IRequest;
    const openRes = {
      setHeader: vi.fn((name: string, value: string) => {
        openHeaders[name.toLowerCase()] = value;
        return openRes;
      }),
      setStatus: vi.fn().mockReturnThis(),
      send: vi.fn(),
    } as unknown as IResponse;
    const openNext = vi.fn().mockResolvedValue(undefined);

    const openMiddleware = SecurityMiddleware.create({ cors: { origin: '*', credentials: false } });
    await openMiddleware(openReq, openRes, openNext);

    expect(openHeaders['access-control-allow-origin']).toBe('*');
    expect(openRes.setStatus).toHaveBeenCalledWith(204);
    expect(openNext).not.toHaveBeenCalled();
  });
});
