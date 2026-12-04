import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareLaravelMcp } from '../../../scripts/ci/prepare-laravel-mcp.mjs';
import {
  formatCommand,
  getPublisherAssetName,
  parsePublishOptions,
  publishLaravelMcp,
  resolveGitHubLoginArgs,
  resolveReleaseVersion,
} from '../../../scripts/release/publish-laravel-mcp.mjs';

const directories: string[] = [];
const version = '4.99.2';
const metadata = {
  name: '@zintrust/laravel-to-zintrust',
  version,
  mcpName: 'io.github.ZinTrust/laravel-to-zintrust',
};

const output = async (): Promise<string> => {
  const directory = await mkdtemp(path.join(tmpdir(), 'laravel-mcp-publish-'));
  directories.push(directory);
  return path.join(directory, 'server.json');
};

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('Laravel MCP release preparation', () => {
  it('uses the released npm version for both version fields, including release-time bumps', async () => {
    const outputPath = await output();
    const fetchMetadata = vi.fn(async () => Response.json(metadata));
    await prepareLaravelMcp({ version, outputPath, fetchMetadata });
    const server = JSON.parse(await readFile(outputPath, 'utf8'));
    expect(server.version).toBe(version);
    expect(server.packages[0].version).toBe(version);
    expect(fetchMetadata.mock.calls[0]?.[0]).toBe(
      'https://registry.npmjs.org/%40zintrust%2Flaravel-to-zintrust/4.99.2'
    );
  });

  it('waits for npm propagation only on 404', async () => {
    const fetchMetadata = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(Response.json(metadata));
    const wait = vi.fn(async () => undefined);
    await prepareLaravelMcp({ version, outputPath: await output(), fetchMetadata, wait });
    expect(fetchMetadata).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledExactlyOnceWith(10_000);
  });

  it('fails explicitly on registry outages rather than treating them as unpublished', async () => {
    const wait = vi.fn();
    await expect(prepareLaravelMcp({
      version,
      outputPath: await output(),
      fetchMetadata: async () => new Response('', { status: 503 }),
      wait,
    })).rejects.toThrow('HTTP 503');
    expect(wait).not.toHaveBeenCalled();
  });

  it.each([
    { ...metadata, mcpName: undefined },
    { ...metadata, mcpName: 'io.github.other/server' },
    { ...metadata, mcpName: 'io.github.zintrust/laravel-to-zintrust' },
    { ...metadata, version: '4.6.0' },
    { ...metadata, name: '@other/server' },
  ])('refuses mismatched published ownership/version: %j', async (published) => {
    const outputPath = await output();
    await expect(prepareLaravelMcp({
      version,
      outputPath,
      fetchMetadata: async () => Response.json(published),
    })).rejects.toThrow('Publish a new npm version first');
    await expect(readFile(outputPath)).rejects.toThrow(/ENOENT/);
  });

  it('fails after bounded propagation retries when npm publication did not succeed', async () => {
    const fetchMetadata = vi.fn(async () => new Response('', { status: 404 }));
    const wait = vi.fn(async () => undefined);
    await expect(prepareLaravelMcp({
      version, outputPath: await output(), fetchMetadata, wait,
    })).rejects.toThrow('Publish a new npm version first');
    expect(fetchMetadata).toHaveBeenCalledTimes(6);
    expect(wait).toHaveBeenCalledTimes(5);
  });
});

describe('Laravel MCP local publisher', () => {
  it.each([
    ['darwin', 'arm64', 'mcp-publisher_darwin_arm64.tar.gz'],
    ['darwin', 'x64', 'mcp-publisher_darwin_amd64.tar.gz'],
    ['linux', 'arm64', 'mcp-publisher_linux_arm64.tar.gz'],
    ['linux', 'x64', 'mcp-publisher_linux_amd64.tar.gz'],
  ])('selects the publisher asset for %s/%s', (platform, arch, expected) => {
    expect(getPublisherAssetName(platform, arch)).toBe(expected);
  });

  it('rejects unsupported platforms explicitly', () => {
    expect(() => getPublisherAssetName('win32', 'x64')).toThrow('Unsupported platform');
  });

  it('defaults to the latest published npm version and supports overrides', () => {
    const latest = vi.fn(() => '4.7.2');
    expect(resolveReleaseVersion(undefined, latest)).toBe('4.7.2');
    expect(latest).toHaveBeenCalledOnce();
    expect(resolveReleaseVersion('4.7.3', latest)).toBe('4.7.3');
  });

  it('parses dry-run and version options', () => {
    expect(parsePublishOptions(['--dry-run', '--version', '4.7.2'])).toMatchObject({
      dryRun: true,
      version: '4.7.2',
    });
  });

  it('uses a classic PAT from the environment for the org namespace', () => {
    expect(resolveGitHubLoginArgs({ MCP_PUBLISHER_GITHUB_TOKEN: 'ghp_example' })).toEqual([
      'login',
      'github',
      '--token',
      'ghp_example',
    ]);
  });

  it.each([{}, { MCP_PUBLISHER_GITHUB_TOKEN: '   ' }])(
    'refuses to fall back to interactive device login without a PAT: %j',
    (env) => {
      expect(() => resolveGitHubLoginArgs(env)).toThrow('MCP_PUBLISHER_GITHUB_TOKEN');
      expect(() => resolveGitHubLoginArgs(env)).toThrow('read:org');
    }
  );

  it('redacts secret values when reporting a failed command', () => {
    expect(formatCommand('mcp-publisher', ['login', 'github', '--token', 'ghp_secret'])).toBe(
      'mcp-publisher login github --token <redacted>'
    );
  });

  it('accepts a pre-downloaded publisher path', () => {
    expect(parsePublishOptions(['--publisher', './mcp-publisher'])).toMatchObject({
      publisherPath: './mcp-publisher',
    });
    expect(parsePublishOptions(['--publisher=/tmp/mcp-publisher'])).toMatchObject({
      publisherPath: '/tmp/mcp-publisher',
    });
  });

  it('skips the download when a publisher binary is supplied', async () => {
    vi.stubEnv('MCP_PUBLISHER_GITHUB_TOKEN', 'ghp_test');
    const publisherPath = path.resolve('tests/unit/release/laravel-mcp-publish.test.ts');
    const runCommand = vi.fn();
    const fetchPublisher = vi.fn();
    await publishLaravelMcp({
      version,
      dryRun: false,
      root: process.cwd(),
      publisherPath,
      fetchPublisher,
      runCommand,
      prepareMetadata: async () => undefined,
    });

    expect(fetchPublisher).not.toHaveBeenCalled();
    expect(runCommand.mock.calls.map((call) => call[1])).toEqual([
      ['validate', expect.stringContaining('laravel-mcp-server.json')],
      ['login', 'github', '--token', 'ghp_test'],
      ['publish', expect.stringContaining('laravel-mcp-server.json')],
    ]);
  });

  it('refuses to publish when the PAT is missing', async () => {
    vi.stubEnv('MCP_PUBLISHER_GITHUB_TOKEN', undefined);
    await expect(
      publishLaravelMcp({
        version,
        dryRun: false,
        root: process.cwd(),
        publisherPath: path.resolve('tests/unit/release/laravel-mcp-publish.test.ts'),
        fetchPublisher: vi.fn(),
        runCommand: vi.fn(),
        prepareMetadata: async () => undefined,
      })
    ).rejects.toThrow('MCP_PUBLISHER_GITHUB_TOKEN');
  });
});
