import { Cloudflare } from '@config/cloudflare';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

type MutableGlobal = Record<string, unknown> & { env?: unknown };

const globalRef = (): MutableGlobal => globalThis as MutableGlobal;

describe('Cloudflare binding defaults (ZIN_DB / ZIN_KV)', () => {
  beforeEach(() => {
    delete globalRef()['env'];
    delete globalRef()['DB'];
    delete globalRef()['zintrust_db'];
    delete globalRef()['ZIN_DB'];
  });

  afterEach(() => {
    delete globalRef()['env'];
    delete globalRef()['DB'];
    delete globalRef()['zintrust_db'];
    delete globalRef()['ZIN_DB'];
  });

  it('finds a D1 binding exposed as ZIN_DB in globalThis.env', () => {
    const db = { prepare: () => undefined };
    globalRef()['env'] = { ZIN_DB: db };

    expect(Cloudflare.getD1Binding({ driver: 'd1' } as never)).toBe(db);
  });

  it('finds a D1 binding exposed as ZIN_DB on globalThis', () => {
    const db = { prepare: () => undefined };
    globalRef()['ZIN_DB'] = db;

    expect(Cloudflare.getD1Binding({ driver: 'd1' } as never)).toBe(db);
  });

  it('keeps legacy D1 names and explicit config.d1 ahead of ZIN_DB', () => {
    const legacy = { name: 'legacy' };
    const newDefault = { name: 'zin-db' };
    const explicit = { name: 'explicit' };
    globalRef()['env'] = { DB: legacy, ZIN_DB: newDefault };

    expect(Cloudflare.getD1Binding({ driver: 'd1' } as never)).toBe(legacy);
    expect(Cloudflare.getD1Binding({ driver: 'd1', d1: explicit } as never)).toBe(explicit);
  });

  it('keeps the D1_BINDING var ahead of the new ZIN_DB default', () => {
    const configured = { name: 'configured' };
    const fallback = { name: 'fallback' };
    globalRef()['env'] = { D1_BINDING: 'CONFIGURED_DB', CONFIGURED_DB: configured, ZIN_DB: fallback };

    expect(Cloudflare.getD1Binding({ driver: 'd1' } as never)).toBe(configured);
  });

  it('finds a KV binding exposed as ZIN_KV when no explicit name is set', () => {
    const kv = { get: async () => null };
    globalRef()['env'] = { ZIN_KV: kv };

    expect(Cloudflare.getKVBinding()).toBe(kv);
  });

  it('keeps CACHE as the first KV default and explicit names ahead of ZIN_KV', () => {
    const cache = { name: 'cache' };
    const zinKv = { name: 'zin-kv' };
    const explicit = { name: 'explicit' };
    globalRef()['env'] = { CACHE: cache, ZIN_KV: zinKv, OTHER: explicit };

    expect(Cloudflare.getKVBinding()).toBe(cache);
    expect(Cloudflare.getKVBinding('OTHER')).toBe(explicit);
    expect(Cloudflare.getKVBinding('MISSING')).toBeNull();
  });

  it('honours KV_NAMESPACE over the ZIN_KV default', () => {
    const configured = { name: 'configured' };
    const fallback = { name: 'fallback' };
    globalRef()['env'] = { KV_NAMESPACE: 'CONFIGURED_KV', CONFIGURED_KV: configured, ZIN_KV: fallback };

    expect(Cloudflare.getKVBinding()).toBe(configured);
  });
});
