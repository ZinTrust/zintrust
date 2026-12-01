import { afterEach, describe, expect, it } from 'vitest';

import { Env, invalidateEnvCache } from '@config/env';

const CACHE_FLAG = 'ZINTRUST_ENV_CACHE';
const originalFlag = process.env[CACHE_FLAG];

afterEach(() => {
  Env.setSource(null);
  invalidateEnvCache();
  if (originalFlag === undefined) Reflect.deleteProperty(process.env, CACHE_FLAG);
  else process.env[CACHE_FLAG] = originalFlag;
});

describe('Env resolution cache', () => {
  it('reuses the resolved state for a stable source and invalidates explicitly', () => {
    process.env[CACHE_FLAG] = 'true';
    const source: Record<string, unknown> = { CACHED_KEY: 'first' };
    Env.setSource(source);

    expect(Env.get('CACHED_KEY')).toBe('first');

    // In-place mutation of a captured source is intentionally not observed
    // until invalidation; callers must use Env.set/unset/setSource.
    source['CACHED_KEY'] = 'second';
    expect(Env.get('CACHED_KEY')).toBe('first');

    invalidateEnvCache();
    expect(Env.get('CACHED_KEY')).toBe('second');
  });

  it('invalidates on setSource, set and unset', () => {
    process.env[CACHE_FLAG] = 'true';
    Env.setSource({ SWITCH_KEY: 'a' });
    expect(Env.get('SWITCH_KEY')).toBe('a');

    Env.setSource({ SWITCH_KEY: 'b' });
    expect(Env.get('SWITCH_KEY')).toBe('b');

    Env.setSource(null);
    Env.set('ENV_CACHE_TEST_KEY', 'one');
    expect(Env.get('ENV_CACHE_TEST_KEY')).toBe('one');
    Env.set('ENV_CACHE_TEST_KEY', 'two');
    expect(Env.get('ENV_CACHE_TEST_KEY')).toBe('two');
    Env.unset('ENV_CACHE_TEST_KEY');
    expect(Env.get('ENV_CACHE_TEST_KEY', 'missing')).toBe('missing');
  });

  it('honours the ZINTRUST_ENV_CACHE=false escape hatch', () => {
    process.env[CACHE_FLAG] = 'false';
    const source: Record<string, unknown> = { UNCACHED_KEY: 'first' };
    Env.setSource(source);
    expect(Env.get('UNCACHED_KEY')).toBe('first');

    source['UNCACHED_KEY'] = 'second';
    expect(Env.get('UNCACHED_KEY')).toBe('second');
  });

  it('returns fresh containers from getResolvedState', () => {
    process.env[CACHE_FLAG] = 'true';
    Env.setSource({ FRESH_KEY: 'value' });
    const first = Env.getResolvedState();
    first.values['FRESH_KEY'] = 'mutated';
    expect(Env.get('FRESH_KEY')).toBe('value');
    expect(Env.getResolvedState().values['FRESH_KEY']).toBe('value');
  });
});
