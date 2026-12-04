import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('cache-redis release build', () => {
  it('builds the package against the generated core shim', async () => {
    const root = process.cwd();
    const fixture = await mkdtemp(path.join(tmpdir(), 'cache-redis-publish-'));

    try {
      const packageDir = path.join(fixture, 'packages', 'cache-redis');
      await mkdir(packageDir, { recursive: true });
      await cp(path.join(root, 'packages', 'cache-redis', 'src'), path.join(packageDir, 'src'), {
        recursive: true,
      });
      await Promise.all(
        ['package.json', 'tsconfig.json'].map((file) =>
          cp(path.join(root, 'packages', 'cache-redis', file), path.join(packageDir, file))
        )
      );
      const packageJson = JSON.parse(await readFile(path.join(packageDir, 'package.json'), 'utf8'));
      await writeFile(
        path.join(fixture, 'package.json'),
        JSON.stringify({ name: '@zintrust/core', version: packageJson.version, private: true })
      );
      await symlink(path.join(root, 'node_modules'), path.join(fixture, 'node_modules'), 'dir');
      await symlink(path.join(root, 'scripts'), path.join(fixture, 'scripts'), 'dir');

      const output = execFileSync(
        process.execPath,
        [
          path.join(root, 'scripts/release/publish-packages.mjs'),
          '--dry-run',
          '--only',
          'cache-redis',
        ],
        {
          cwd: fixture,
          encoding: 'utf8',
          env: {
            ...process.env,
            CI: 'false',
            NODE_AUTH_TOKEN: '',
            npm_config_registry: 'http://127.0.0.1:9',
            npm_config_userconfig: path.join(fixture, '.npmrc'),
            npm_config_fetch_retries: '0',
            npm_config_fetch_timeout: '1000',
            npm_config_fetch_retry_maxtimeout: '1000',
            npm_config_fetch_retry_mintimeout: '100',
          },
        }
      );

      expect(output).toContain('Dry-run publishing @zintrust/cache-redis');
      const built = await readFile(path.join(packageDir, 'dist', 'index.js'), 'utf8');
      expect(built).toContain('parseRateLimitState');
      expect(built).toContain('RATE_LIMIT_CONSUME_SCRIPT');
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  }, 60_000);
});
