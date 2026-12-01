import type { IServiceContainer } from '@container/ServiceContainer';
import type { IRouter } from '@core-routes/Router';
import { Router } from '@core-routes/Router';
import { Kernel } from '@http/Kernel';
import type { IRequest } from '@http/Request';
import type { IResponse } from '@http/Response';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@config/logger', () => ({
  Logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
  },
}));

vi.mock('@config/middleware', () => ({
  middlewareConfig: { global: [], route: {} },
}));

vi.mock('@core-routes/Router', async () => {
  const actual = await vi.importActual<typeof import('@core-routes/Router')>('@core-routes/Router');
  return {
    ...actual,
    Router: { ...actual.Router, match: vi.fn() },
  };
});

describe('Kernel middleware-chain cache and params handling', () => {
  let router: IRouter;
  let container: IServiceContainer;
  let req: IRequest;
  let res: IResponse;

  beforeEach(() => {
    vi.clearAllMocks();
    router = { routes: [] } as unknown as IRouter;
    container = {} as unknown as IServiceContainer;
    req = {
      getMethod: vi.fn(() => 'GET'),
      getPath: vi.fn(() => '/test'),
      getHeader: vi.fn(() => undefined),
      setParams: vi.fn(),
      context: {},
    } as unknown as IRequest;
    res = {
      setStatus: vi.fn().mockReturnThis(),
      json: vi.fn(),
      getRaw: vi.fn(() => ({ writableEnded: false })),
      locals: {},
    } as unknown as IResponse;
  });

  it('uses a replaced route middleware instead of a stale cached chain', async () => {
    const kernel = Kernel.create(router, container);
    const events: string[] = [];

    kernel.registerRouteMiddleware('r1', async (_q, _s, next) => {
      events.push('v1');
      await next();
    });

    vi.mocked(Router.match).mockReturnValue({
      params: {},
      middleware: ['r1'],
      handler: async () => {
        events.push('handler');
      },
    } as any);

    await kernel.handleRequest(req, res);

    kernel.registerRouteMiddleware('r1', async (_q, _s, next) => {
      events.push('v2');
      await next();
    });

    await kernel.handleRequest(req, res);

    expect(events).toEqual(['v1', 'handler', 'v2', 'handler']);
  });

  it('rebuilds trace wrappers when the trace emitter is replaced', async () => {
    const kernel = Kernel.create(router, container);
    kernel.registerRouteMiddleware('r1', async (_q, _s, next) => {
      await next();
    });
    vi.mocked(Router.match).mockReturnValue({
      params: {},
      middleware: ['r1'],
      handler: async () => undefined,
    } as any);

    const globalState = globalThis as typeof globalThis & {
      __zintrust_trace_middleware_emit__?: (...args: unknown[]) => void;
    };

    const emit1 = vi.fn();
    const emit2 = vi.fn();
    try {
      globalState.__zintrust_trace_middleware_emit__ = emit1;
      await kernel.handleRequest(req, res);

      globalState.__zintrust_trace_middleware_emit__ = emit2;
      await kernel.handleRequest(req, res);
    } finally {
      delete globalState.__zintrust_trace_middleware_emit__;
    }

    expect(emit1).toHaveBeenCalled();
    expect(emit2).toHaveBeenCalled();
    expect(emit2.mock.calls[0]?.[0]).toBe('r1');
  });

  it('reuses the router params object for parameterless routes', async () => {
    const kernel = Kernel.create(router, container);
    const matchParams = {};
    vi.mocked(Router.match).mockReturnValue({
      params: matchParams,
      handler: async () => undefined,
    } as any);

    await kernel.handleRequest(req, res);

    const passedParams = vi.mocked(req.setParams).mock.calls[0]?.[0];
    expect(passedParams).toBe(matchParams);
  });

  it('still coerces non-string params for routes with parameters', async () => {
    const kernel = Kernel.create(router, container);
    vi.mocked(Router.match).mockReturnValue({
      params: { id: 42, active: true },
      handler: async () => undefined,
    } as any);

    await kernel.handleRequest(req, res);

    expect(req.setParams).toHaveBeenCalledWith({ id: '42', active: 'true' });
  });
});
