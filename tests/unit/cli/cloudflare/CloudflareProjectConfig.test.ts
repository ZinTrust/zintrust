import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockProjectFiles = (existing: string[]): void => {
  vi.doMock('@node-singletons/fs', () => ({
    existsSync: (candidate: string) => existing.includes(candidate),
  }));
  vi.doMock('@node-singletons/path', async () => await import('node:path'));
};

const loadResolver = async () => {
  const module = await import('../../../../src/cli/cloudflare/CloudflareProjectConfig');
  return module.CloudflareProjectConfig;
};

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.doUnmock('@node-singletons/fs');
  vi.doUnmock('@node-singletons/path');
});

describe('cli/cloudflare/CloudflareProjectConfig', () => {
  it('detects a cf project and its state directory', async () => {
    mockProjectFiles(['/repo/cloudflare.config.ts']);
    const resolver = await loadResolver();

    expect(resolver.resolve('/repo')).toEqual({
      cli: 'cf',
      configPath: '/repo/cloudflare.config.ts',
      stateDir: '/repo/.cloudflare/state',
      persistTo: '/repo/.cloudflare/state',
    });
  });

  it('detects a Wrangler project and its state directories', async () => {
    mockProjectFiles(['/repo/wrangler.jsonc']);
    const resolver = await loadResolver();

    expect(resolver.resolve('/repo')).toEqual({
      cli: 'wrangler',
      configPath: '/repo/wrangler.jsonc',
      stateDir: '/repo/.wrangler/state',
      d1StateDir: '/repo/.wrangler/state/v3/d1/miniflare-D1DatabaseObject',
    });
  });

  it('supports wrangler.toml when jsonc/json are absent', async () => {
    mockProjectFiles(['/repo/wrangler.toml']);
    const resolver = await loadResolver();

    expect(resolver.resolve('/repo')).toEqual(
      expect.objectContaining({ cli: 'wrangler', configPath: '/repo/wrangler.toml' })
    );
  });

  it('returns none when no Cloudflare config is present', async () => {
    mockProjectFiles([]);
    const resolver = await loadResolver();

    expect(resolver.resolve('/repo')).toEqual({ cli: 'none' });
  });

  it('rejects a project that keeps both cf and Wrangler configs', async () => {
    mockProjectFiles(['/repo/cloudflare.config.ts', '/repo/wrangler.jsonc']);
    const resolver = await loadResolver();

    expect(() => resolver.resolve('/repo')).toThrow(
      /Both cloudflare\.config\.ts and wrangler\.jsonc are present/
    );
  });

  it('lets an explicit config path override detection', async () => {
    mockProjectFiles(['/repo/cloudflare.config.ts', '/repo/wrangler.jsonc']);
    const resolver = await loadResolver();

    expect(resolver.resolve('/repo', 'wrangler.jsonc')).toEqual(
      expect.objectContaining({ cli: 'wrangler', configPath: '/repo/wrangler.jsonc' })
    );
    expect(resolver.resolve('/repo', 'cloudflare.config.ts')).toEqual(
      expect.objectContaining({ cli: 'cf', configPath: '/repo/cloudflare.config.ts' })
    );
  });

  it('supports absolute explicit config paths', async () => {
    mockProjectFiles(['/elsewhere/cloudflare.config.ts']);
    const resolver = await loadResolver();

    expect(resolver.resolve('/repo', '/elsewhere/cloudflare.config.ts')).toEqual(
      expect.objectContaining({ cli: 'cf', configPath: '/elsewhere/cloudflare.config.ts' })
    );
  });

  it('reports a missing explicit config path', async () => {
    mockProjectFiles([]);
    const resolver = await loadResolver();

    expect(() => resolver.resolve('/repo', 'wrangler.jsonc')).toThrow(
      /Cloudflare config not found: wrangler\.jsonc/
    );
  });

  it('rejects an unsupported explicit config file', async () => {
    mockProjectFiles(['/repo/custom.json']);
    const resolver = await loadResolver();

    expect(() => resolver.resolve('/repo', 'custom.json')).toThrow(
      /Unsupported Cloudflare config "custom\.json"/
    );
  });
});
