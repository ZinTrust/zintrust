import { afterEach, describe, expect, it, vi } from 'vitest';

describe('RateLimiter plugin registration', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('resolves the Redis driver after the plugin registers, not during core import', async () => {
    vi.stubEnv('RATE_LIMIT_STORE', 'redis');
    vi.resetModules();
    const { RateLimiter } = await import('@/middleware/RateLimiter');
    const { CacheDriverRegistry } = await import('@/cache/CacheDriverRegistry');
    const { Cache } = await import('@/cache/Cache');
    const consumeRateLimit = vi.fn(async () => ({ count: 1, resetTime: Date.now() + 60_000 }));
    const factory = vi.fn(() => ({
      get: async <T>(): Promise<T | null> => null,
      set: async (): Promise<void> => {},
      delete: async (): Promise<void> => {},
      clear: async (): Promise<void> => {},
      has: async (): Promise<boolean> => false,
      consumeRateLimit,
    }));
    try {
      CacheDriverRegistry.register('redis', factory);
      expect(factory).not.toHaveBeenCalled();
      await expect(RateLimiter.attempt('login', 1, 60)).resolves.toBe(true);
      expect(factory).toHaveBeenCalledOnce();
      expect(consumeRateLimit).toHaveBeenCalledWith(expect.stringContaining('zt:'), 60_000);
    } finally {
      await Cache.reset();
      CacheDriverRegistry.clear();
    }
  });
});
