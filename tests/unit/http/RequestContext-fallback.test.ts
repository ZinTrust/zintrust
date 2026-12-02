import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const loggerState = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock('@config/logger', () => ({ Logger: loggerState }));

describe('RequestContext fallback storage', () => {
  beforeEach(() => {
    vi.resetModules();
    loggerState.warn.mockClear();
    vi.doMock('@node-singletons/async_hooks', () => {
      throw new Error('no async hooks');
    });
  });

  afterEach(() => {
    vi.doUnmock('@node-singletons/async_hooks');
  });

  it('disables unsafe ambient context and preserves explicit request-scoped state', async () => {
    const { RequestContext } = await import('@/http/RequestContext');
    const createContext = (requestId: string) => ({
      requestId,
      startTime: 0,
      method: 'GET',
      path: '/',
    });
    const reqA = { context: {} } as any;
    const reqB = { context: {} } as any;
    RequestContext.attach(reqA, createContext('request-a'));
    RequestContext.attach(reqB, createContext('request-b'));

    const observations = await Promise.all([
      RequestContext.run(createContext('ambient-a'), async () => {
        await Promise.resolve();
        RequestContext.setUserId(reqA, 'user-a');
        return {
          ambient: await RequestContext.current(),
          explicit: RequestContext.get(reqA)?.requestId,
        };
      }),
      RequestContext.run(createContext('ambient-b'), async () => {
        await Promise.resolve();
        RequestContext.setUserId(reqB, 'user-b');
        return {
          ambient: await RequestContext.current(),
          explicit: RequestContext.get(reqB)?.requestId,
        };
      }),
    ]);

    expect(observations).toEqual([
      { ambient: undefined, explicit: 'request-a' },
      { ambient: undefined, explicit: 'request-b' },
    ]);
    expect(reqA.context.userId).toBe('user-a');
    expect(reqB.context.userId).toBe('user-b');
    expect(loggerState.warn).toHaveBeenCalledTimes(1);
  });
});
