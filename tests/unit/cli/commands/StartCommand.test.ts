import { StartCommand } from '@cli/commands/StartCommand';
import { EnvFileLoader } from '@cli/utils/EnvFileLoader';
import { SpawnUtil } from '@cli/utils/spawn';
import { resolveNpmPath } from '@common/index';
import { Logger } from '@config/logger';
import * as fs from '@node-singletons/fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const isExistingManifestPath = (value: string, projectRoot: string): boolean => {
  return (
    value === `${projectRoot}/package.json` || value === `${projectRoot}/src/boot/bootstrap.ts`
  );
};

const createProjectRuntimeMock = (manifest: unknown[]) => ({
  ProjectRuntime: {
    clear: vi.fn(),
    tryLoadNodeRuntime: vi.fn(async () => undefined),
    getServiceManifest: () => manifest,
  },
});

const { mockFsPromises } = vi.hoisted(() => ({
  mockFsPromises: {
    mkdir: vi.fn(),
    readFile: vi.fn(),
    writeFile: vi.fn(),
  },
}));

vi.mock('@cli/utils/EnvFileLoader', () => ({
  EnvFileLoader: {
    ensureLoaded: vi.fn(),
    applyCliOverrides: vi.fn(),
  },
}));

vi.mock('@cli/utils/spawn', () => ({
  SpawnUtil: {
    spawnAndWait: vi.fn(),
  },
}));

vi.mock('@config/logger', () => ({
  Logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('@common/index', () => ({
  resolveNpmPath: vi.fn(),
}));

vi.mock('@common/utility', () => ({
  generateUuid: vi.fn(() => 'test-uuid'),
}));

vi.mock('@node-singletons/fs', () => ({
  existsSync: vi.fn(),
  fsPromises: mockFsPromises,
  mkdirSync: vi.fn(),
  readFileSync: vi.fn(),
  renameSync: vi.fn(),
  unlinkSync: vi.fn(),
  writeFileSync: vi.fn(),
  default: {
    existsSync: vi.fn(),
    fsPromises: mockFsPromises,
    mkdirSync: vi.fn(),
    readFileSync: vi.fn(),
    renameSync: vi.fn(),
    unlinkSync: vi.fn(),
    writeFileSync: vi.fn(),
  },
}));

describe('StartCommand', () => {
  const originalEnv = process.env;
  const originalArgv = process.argv;

  beforeEach(() => {
    vi.resetAllMocks();
    process.env = { ...originalEnv };
    delete process.env['ZINTRUST_PROJECT_ROOT'];
    process.argv = [...originalArgv];
    vi.mocked(fs.fsPromises.mkdir).mockResolvedValue(undefined);
    vi.mocked(fs.fsPromises.readFile).mockRejectedValue(new Error('missing env file'));
    vi.mocked(fs.fsPromises.writeFile).mockResolvedValue(undefined);
    vi.spyOn(process, 'exit').mockImplementation((code: any) => {
      throw new Error(`process.exit: ${code}`);
    });
  });

  afterEach(() => {
    process.env = originalEnv;
    process.argv = originalArgv;
  });

  it('should have correct name and description', () => {
    const command = StartCommand.create();
    expect(command.name).toBe('start');
    expect(command.description).toBeDefined();
  });

  it('should start in development mode by default', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('package.json')) return true;
      if (p.toString().endsWith('bootstrap.ts')) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);

    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'tsx',
        args: ['watch', expect.stringContaining('zin-start-node.ts')],
        env: expect.objectContaining({
          ZINTRUST_BOOTSTRAP_PREFERENCE: 'source',
        }),
      })
    );
  });

  it('should prefer ZINTRUST_PROJECT_ROOT over shell cwd when resolving the app root', async () => {
    const command = StartCommand.create();
    const originalCwd = process.cwd();
    const targetProjectRoot = '/tmp/trace-proxy-repro-sender';

    process.env['ZINTRUST_PROJECT_ROOT'] = targetProjectRoot;

    vi.spyOn(process, 'cwd').mockReturnValue('/opt/homebrew/var/www/Sites/zintrust');
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      const value = String(p);
      if (value === `${targetProjectRoot}/package.json`) return true;
      if (value === `${targetProjectRoot}/src/index.ts`) return true;
      if (value.endsWith('bootstrap.ts')) return false;
      return false;
    });
    vi.mocked(fs.readFileSync).mockImplementation((p: any) => {
      if (String(p) === `${targetProjectRoot}/package.json`) {
        return JSON.stringify({ name: 'trace-proxy-repro-sender', scripts: { dev: 'zin s' } });
      }

      return JSON.stringify({ name: '@zintrust/core' });
    });
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);

    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'tsx',
        args: ['watch', expect.stringContaining(`${targetProjectRoot}/tmp/zin-start-node.ts`)],
        env: expect.objectContaining({
          ZINTRUST_PROJECT_ROOT: targetProjectRoot,
          ZINTRUST_BOOTSTRAP_PREFERENCE: 'source',
        }),
      })
    );

    vi.mocked(process.cwd).mockRestore?.();
    process.chdir(originalCwd);
  });

  it('should start in production mode when --mode production is provided', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('bootstrap.js')) return true;
      return false;
    });
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ mode: 'production' })).rejects.toThrow(/process.exit/);

    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'node',
        args: [expect.stringContaining('zin-start-node.mjs')],
        env: expect.objectContaining({
          ZINTRUST_BOOTSTRAP_PREFERENCE: 'compiled',
        }),
      })
    );
  });

  it('should start in wrangler mode when --wrangler is provided', async () => {
    const command = StartCommand.create();
    process.env['HOST'] = 'localhost';
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('wrangler.toml')) return true;
      return false;
    });
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ wrangler: true })).rejects.toThrow(/process.exit/);

    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'wrangler',
        args: ['dev'],
      })
    );
  });

  it('forwards --host and --ip to Wrangler and warns for non-loopback addresses', async () => {
    delete process.env['HOST'];
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('wrangler.toml')) return true;
      return false;
    });
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(process.exit).mockImplementation(() => undefined as never);

    try {
      const parseWithHostFlag = async (hostFlag: string): Promise<void> => {
        await StartCommand.create()
          .getCommand()
          .parseAsync(['--wrangler', hostFlag, '0.0.0.0', '--port', '8787'], { from: 'user' });
      };
      await parseWithHostFlag('--host');
      await parseWithHostFlag('--ip');

      expect(SpawnUtil.spawnAndWait).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          command: 'wrangler',
          args: expect.arrayContaining(['--ip', '0.0.0.0', '--port', '8787']),
        })
      );
      expect(SpawnUtil.spawnAndWait).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          command: 'wrangler',
          args: expect.arrayContaining(['--ip', '0.0.0.0', '--port', '8787']),
        })
      );
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('0.0.0.0'));
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('uses a non-localhost HOST environment value when no bind option is supplied', async () => {
    const command = StartCommand.create();
    process.env['HOST'] = '192.168.1.20';
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('wrangler.toml')) return true;
      return false;
    });
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ wrangler: true })).rejects.toThrow(/process.exit/);

    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'wrangler',
        args: expect.arrayContaining(['--ip', '192.168.1.20']),
      })
    );
  });

  it('should start in wrangler mode when --wg is provided', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('wrangler.toml')) return true;
      if (p.toString().endsWith('src/index.ts')) return true;
      return false;
    });
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ wg: true })).rejects.toThrow(/process.exit/);

    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'wrangler',
        args: expect.arrayContaining(['dev']),
        env: expect.objectContaining({
          WORKER_ENABLED: 'false',
          CLOUDFLARE_WORKER: 'true',
          DOCKER_WORKER: 'false',
        }),
      })
    );
  });

  it('should warn when wrangler entry boots getKernel before the core handler', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('wrangler.toml')) return true;
      if (p.toString().endsWith('src/index.ts')) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockImplementation((p: any) => {
      if (String(p).endsWith('src/index.ts')) {
        return `import cloudflareWorker from '@zintrust/core/start';
import { getKernel } from '@zintrust/core';
export default { async fetch(request, env, ctx) { await getKernel(); return cloudflareWorker.fetch(request, env, ctx); } };`;
      }
      return '';
    });
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ wg: true })).rejects.toThrow(/process.exit/);

    expect(Logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Unsafe Worker bootstrap detected in src/index.ts')
    );
  });

  it('should start in deno adapter mode when --deno is provided', async () => {
    const command = StartCommand.create();
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ deno: true })).rejects.toThrow(/process.exit/);

    expect(fs.mkdirSync).toHaveBeenCalled();
    expect(fs.writeFileSync).toHaveBeenCalled();
    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'tsx',
        args: expect.arrayContaining([expect.stringContaining('zin-start-deno.ts')]),
      })
    );
  });

  it('should generate deno runner with local src/start.ts when available', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      return p.toString().endsWith('src/start.ts');
    });
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ deno: true })).rejects.toThrow(/process.exit/);

    const denoRunnerWriteCall = vi
      .mocked(fs.writeFileSync)
      .mock.calls.find((call) => call[0].toString().endsWith('zin-start-deno.ts'));

    expect(denoRunnerWriteCall).toBeDefined();
    expect(String(denoRunnerWriteCall?.[1] ?? '')).toMatch(
      /import \{ deno \} from ['"]\.\.\/src\/start\.ts['"];/
    );
  });

  it('should generate lambda runner with package start fallback when local src/start.ts is missing', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      return !p.toString().endsWith('src/start.ts');
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ lambda: true })).rejects.toThrow(/process.exit/);

    const lambdaRunnerWriteCall = vi
      .mocked(fs.writeFileSync)
      .mock.calls.find((call) => call[0].toString().endsWith('zin-start-lambda.ts'));

    expect(lambdaRunnerWriteCall).toBeDefined();
    expect(String(lambdaRunnerWriteCall?.[1] ?? '')).toMatch(
      /import \{ handler as lambdaHandler \} from ['"]@zintrust\/core\/start['"];/
    );
  });

  it('should start in lambda adapter mode when --lambda is provided', async () => {
    const command = StartCommand.create();
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ lambda: true })).rejects.toThrow(/process.exit/);

    expect(fs.mkdirSync).toHaveBeenCalled();
    expect(fs.writeFileSync).toHaveBeenCalled();
    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'tsx',
        args: expect.arrayContaining([expect.stringContaining('zin-start-lambda.ts')]),
      })
    );
  });

  it('should handle invalid mode', async () => {
    const command = StartCommand.create();
    await expect(command.execute({ mode: 'invalid' })).rejects.toThrow(/Invalid --mode/);
  });

  it('should instruct users to run --wg when RUNTIME=cloudflare is configured', async () => {
    const command = StartCommand.create();
    process.env['RUNTIME'] = 'cloudflare';

    await expect(command.execute({})).rejects.toThrow(/zin start --wg|zin s --wg/);
    expect(SpawnUtil.spawnAndWait).not.toHaveBeenCalled();
  });

  it('should handle invalid port', async () => {
    const command = StartCommand.create();
    await expect(command.execute({ port: '99999' })).rejects.toThrow(/Invalid --port/);
  });

  it('should handle both --watch and --no-watch', async () => {
    const command = StartCommand.create();
    process.argv.push('--watch', '--no-watch');
    await expect(command.execute({})).rejects.toThrow(/Cannot use both --watch and --no-watch/);
  });

  it('should handle missing package.json', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockReturnValue(false);
    await expect(command.execute({})).rejects.toThrow(/No ZinTrust app found/);
  });

  it('should start a service directory using the nearest project package.json', async () => {
    const command = StartCommand.create();
    const serviceCwd = '/workspace/src/services/app/gatewaynext';
    const projectRoot = '/workspace';

    vi.spyOn(process, 'cwd').mockReturnValue(serviceCwd);
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      const value = String(p);
      if (value === `${serviceCwd}/package.json`) return false;
      if (value === `${projectRoot}/package.json`) return true;
      if (value === `${serviceCwd}/src/index.ts`) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'consumer-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);

    expect(EnvFileLoader.ensureLoaded).toHaveBeenCalledWith({
      cwd: projectRoot,
      includeCwd: true,
      extraCwds: [serviceCwd],
    });

    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'tsx',
        args: ['watch', expect.stringContaining('zin-start-node.ts')],
        env: expect.objectContaining({ ZINTRUST_PROJECT_ROOT: projectRoot }),
      })
    );
  });

  it('should pass project root env when starting wrangler from a service directory', async () => {
    const command = StartCommand.create();
    const serviceCwd = '/workspace/src/services/app/gatewaynext';
    const projectRoot = '/workspace';

    process.env['APP_KEY'] = 'shared-secret';
    process.env['SESSION_SECRET'] = 'session-secret';
    process.env['UNRELATED_SECRET'] = 'ignore-me';

    vi.spyOn(process, 'cwd').mockReturnValue(serviceCwd);
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      const value = String(p);
      if (value === `${serviceCwd}/wrangler.jsonc`) return true;
      if (value === `${projectRoot}/package.json`) return true;
      if (value === `${projectRoot}/.zintrust.json`) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockImplementation((value: any) => {
      const filePath = String(value);
      if (filePath === `${projectRoot}/.zintrust.json`) {
        return JSON.stringify({
          cloudflare: {
            shared_env: ['APP_KEY', 'SESSION_SECRET'],
          },
        });
      }

      return JSON.stringify({ name: 'consumer-app' });
    });
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ wg: true })).rejects.toThrow(/process.exit/);

    expect(EnvFileLoader.ensureLoaded).toHaveBeenCalledWith({
      cwd: projectRoot,
      includeCwd: true,
      extraCwds: [serviceCwd],
    });

    const wranglerCall = vi.mocked(SpawnUtil.spawnAndWait).mock.calls.at(-1)?.[0];
    expect(wranglerCall).toEqual(
      expect.objectContaining({
        command: 'wrangler',
        args: expect.arrayContaining(['dev']),
        env: expect.objectContaining({ ZINTRUST_PROJECT_ROOT: projectRoot }),
      })
    );

    expect(fs.fsPromises.mkdir).toHaveBeenCalledWith(serviceCwd, { recursive: true });
    expect(fs.fsPromises.writeFile).toHaveBeenCalledWith(
      `${serviceCwd}/.dev.vars`,
      expect.stringContaining('ZINTRUST_PROJECT_ROOT='),
      'utf-8'
    );
    expect(fs.fsPromises.writeFile).toHaveBeenCalledWith(
      `${serviceCwd}/.dev.vars`,
      expect.stringContaining('APP_KEY="shared-secret"'),
      'utf-8'
    );
    const devVarsOutput = vi
      .mocked(fs.fsPromises.writeFile)
      .mock.calls.find((call) => call[0] === `${serviceCwd}/.dev.vars`)?.[1];
    expect(String(devVarsOutput ?? '')).not.toContain('UNRELATED_SECRET');
  });

  it('should recover a stale wrangler env backup instead of creating new backup names', async () => {
    const command = StartCommand.create();
    const serviceCwd = '/workspace/src/services/app/gatewaynext';
    const projectRoot = '/workspace';
    const targetPath = `${serviceCwd}/.dev.vars`;
    const backupPath = `${serviceCwd}/.dev.vars.disabled-by-zin`;
    const existingPaths = new Set<string>([
      `${serviceCwd}/wrangler.jsonc`,
      `${projectRoot}/package.json`,
      backupPath,
    ]);

    vi.spyOn(process, 'cwd').mockReturnValue(serviceCwd);
    vi.mocked(fs.existsSync).mockImplementation((p: any) => existingPaths.has(String(p)));
    vi.mocked(fs.renameSync).mockImplementation((from: any, to: any) => {
      existingPaths.delete(String(from));
      existingPaths.add(String(to));
    });
    vi.mocked(fs.unlinkSync).mockImplementation((value: any) => {
      existingPaths.delete(String(value));
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'consumer-app' }));
    vi.mocked(fs.writeFileSync).mockImplementation((value: any) => {
      existingPaths.add(String(value));
    });
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ wg: true })).rejects.toThrow(/process.exit/);

    expect(fs.renameSync).toHaveBeenNthCalledWith(1, backupPath, targetPath);
    expect(fs.renameSync).toHaveBeenNthCalledWith(2, targetPath, backupPath);
    expect(fs.renameSync).toHaveBeenNthCalledWith(3, backupPath, targetPath);
  });

  it('should skip manifest env preloading when a manifest entry sets loadEnv to false', async () => {
    const projectRoot = '/workspace';

    vi.resetModules();
    vi.doMock('@runtime/ProjectRuntime', () =>
      createProjectRuntimeMock([
        {
          id: 'app/gatewaynext',
          domain: 'app',
          name: 'gatewaynext',
          monolithEnabled: true,
          loadEnv: false,
        },
      ])
    );

    const { StartCommand: StartCommandWithMock } = await import('@cli/commands/StartCommand');
    const { EnvFileLoader: EnvFileLoaderWithMock } = await import('@cli/utils/EnvFileLoader');
    const command = StartCommandWithMock.create();

    vi.spyOn(process, 'cwd').mockReturnValue(projectRoot);
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      const value = String(p);
      return isExistingManifestPath(value, projectRoot);
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'consumer-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);

    expect(EnvFileLoaderWithMock.ensureLoaded).toHaveBeenCalledWith({
      cwd: projectRoot,
      includeCwd: true,
      extraCwds: [],
    });
  });

  it('should keep root env authoritative for monolith manifest preload when RUN_AS_MONOLITH is enabled', async () => {
    const projectRoot = '/workspace';

    process.env['RUN_AS_MONOLITH'] = 'true';

    vi.resetModules();
    vi.doMock('@runtime/ProjectRuntime', () =>
      createProjectRuntimeMock([
        {
          id: 'app/gatewaynext',
          domain: 'app',
          name: 'gatewaynext',
          monolithEnabled: true,
        },
      ])
    );

    const { StartCommand: StartCommandWithMock } = await import('@cli/commands/StartCommand');
    const { EnvFileLoader: EnvFileLoaderWithMock } = await import('@cli/utils/EnvFileLoader');
    const command = StartCommandWithMock.create();

    vi.spyOn(process, 'cwd').mockReturnValue(projectRoot);
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      const value = String(p);
      return isExistingManifestPath(value, projectRoot);
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'consumer-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);

    expect(EnvFileLoaderWithMock.ensureLoaded).toHaveBeenLastCalledWith({
      cwd: projectRoot,
      includeCwd: true,
      envPaths: ['/workspace/src/services/app/gatewaynext'],
      envPathsOverrideExisting: false,
    });
  });

  it('should handle missing production build', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockReturnValue(false);
    await expect(command.execute({ mode: 'production' })).rejects.toThrow(/Compiled app not found/);
  });

  it('should allow explicit envPath and skipping root env for standalone service start', async () => {
    const command = StartCommand.create();
    const serviceCwd = '/workspace/src/services/app/gatewaynext';
    const projectRoot = '/workspace';

    vi.spyOn(process, 'cwd').mockReturnValue(serviceCwd);
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      const value = String(p);
      if (value === `${projectRoot}/package.json`) return true;
      if (value === `${serviceCwd}/src/index.ts`) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'consumer-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(
      command.execute({ envPath: 'config/env/ms/gateway/.env.local', rootEnv: false })
    ).rejects.toThrow(/process.exit/);

    expect(EnvFileLoader.ensureLoaded).toHaveBeenCalledWith({
      cwd: projectRoot,
      includeCwd: false,
      envPaths: ['/workspace/config/env/ms/gateway/.env.local'],
      extraCwds: [],
    });
  });

  it('should prefer standalone service port env over root APP_PORT in wrangler mode', async () => {
    const command = StartCommand.create();
    const serviceCwd = '/workspace/src/services/app/gatewaynext';
    const projectRoot = '/workspace';

    process.env['APP_PORT'] = '7788';
    process.env['GATEWAYNEXT_PORT'] = '3011';

    vi.spyOn(process, 'cwd').mockReturnValue(serviceCwd);
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      const value = String(p);
      if (value === `${projectRoot}/package.json`) return true;
      if (value === `${serviceCwd}/src/index.ts`) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'consumer-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ wg: true })).rejects.toThrow(/process.exit/);

    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'wrangler',
        args: ['dev', 'src/index.ts', '--port', '3011'],
      })
    );
  });

  it('should handle testing mode error', async () => {
    const command = StartCommand.create();
    await expect(command.execute({ mode: 'testing' })).rejects.toThrow(
      /Cannot start server in testing mode/
    );
  });

  it('should register options', () => {
    const command = StartCommand.create();
    const mockCommander = {
      alias: vi.fn().mockReturnThis(),
      option: vi.fn().mockReturnThis(),
    } as any;

    // @ts-ignore
    command.addOptions(mockCommander);

    expect(mockCommander.alias).toHaveBeenCalledWith('s');
  });

  it('should throw error when --wrangler and --runtime are used together', async () => {
    const command = StartCommand.create();
    await expect(command.execute({ wrangler: true, runtime: 'nodejs' })).rejects.toThrow(
      /--runtime is not supported with --wrangler/
    );
  });

  it('should throw error when wrangler config and entry are missing', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockReturnValue(false);
    await expect(command.execute({ wrangler: true })).rejects.toThrow(/wrangler config not found/);
  });

  it('should start in cf mode when --cf is provided', async () => {
    const command = StartCommand.create();
    delete process.env['HOST'];
    vi.mocked(fs.existsSync).mockImplementation((p: any) =>
      p.toString().endsWith('cloudflare.config.ts')
    );
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ cf: true })).rejects.toThrow(/process.exit/);

    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'cf',
        args: ['dev'],
        cwd: process.cwd(),
      })
    );
  });

  it('forwards port and host to cf dev after --', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) =>
      p.toString().endsWith('cloudflare.config.ts')
    );
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ cf: true, port: '8787', host: '127.0.0.1' })).rejects.toThrow(
      /process.exit/
    );

    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'cf',
        args: ['dev', '--', '--port', '8787', '--ip', '127.0.0.1'],
      })
    );
  });

  it('should reject --cf when cloudflare.config.ts is missing', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockReturnValue(false);

    await expect(command.execute({ cf: true })).rejects.toThrow(
      /--cf requires cloudflare\.config\.ts/
    );
  });

  it('should reject --cf when the project uses Wrangler', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) =>
      p.toString().endsWith('wrangler.jsonc')
    );

    await expect(command.execute({ cf: true })).rejects.toThrow(/this project uses Wrangler/);
  });

  it('should reject --cf combined with --wg', async () => {
    const command = StartCommand.create();
    await expect(command.execute({ cf: true, wg: true })).rejects.toThrow(/Choose only one/);
  });

  it('should reject --wg when the project uses cf even if a src/index.ts entry exists', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      const value = p.toString();
      return value.endsWith('cloudflare.config.ts') || value.endsWith('src/index.ts');
    });

    await expect(command.execute({ wrangler: true })).rejects.toThrow(/configured for cf/);
    expect(SpawnUtil.spawnAndWait).not.toHaveBeenCalled();
  });

  it('should reject --wg when both cloudflare.config.ts and a wrangler config exist', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      const value = p.toString();
      return value.endsWith('cloudflare.config.ts') || value.endsWith('wrangler.jsonc');
    });

    await expect(command.execute({ wrangler: true })).rejects.toThrow(
      /Both cloudflare\.config\.ts and wrangler\.jsonc are present/
    );
    expect(SpawnUtil.spawnAndWait).not.toHaveBeenCalled();
  });

  it('should use wrangler entry if config is missing', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('cloudflare.ts')) return true;
      return false;
    });
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ wrangler: true })).rejects.toThrow(/process.exit/);
  });

  it('should pass port to wrangler', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('wrangler.toml')) return true;
      return false;
    });
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ wrangler: true, port: '4000' })).rejects.toThrow(/process.exit/);
  });

  it('should handle --no-watch in development mode', async () => {
    const command = StartCommand.create();
    process.argv.push('--no-watch');
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('package.json')) return true;
      if (p.toString().endsWith('bootstrap.ts')) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);
  });

  it('should resolve port from APP_PORT env', async () => {
    const command = StartCommand.create();
    process.env['APP_PORT'] = '5000';
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);
  });

  it('should resolve mode from NODE_ENV env', async () => {
    const command = StartCommand.create();
    process.env['NODE_ENV'] = 'production';
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('bootstrap.js')) return true;
      return false;
    });
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);
  });

  it('should handle framework repo mode', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('package.json')) return true;
      if (p.toString().endsWith('bootstrap.ts')) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: '@zintrust/core' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);
  });

  it('should fallback to src/index.ts if bootstrap is missing', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('package.json')) return true;
      if (p.toString().endsWith('src/index.ts')) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);
  });

  it('should use dev script if available and safe', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('package.json')) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(
      JSON.stringify({
        name: 'my-app',
        scripts: { dev: 'custom-dev-command' },
      })
    );
    vi.mocked(resolveNpmPath).mockReturnValue('npm');
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);
  });

  it('should throw if dev script calls zin', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('package.json')) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(
      JSON.stringify({
        name: 'my-app',
        scripts: { dev: 'zin start' },
      })
    );

    await expect(command.execute({})).rejects.toThrow(/No entry point found/);
  });

  it('should return undefined if APP_PORT is empty', async () => {
    const command = StartCommand.create();
    process.env['APP_PORT'] = '';
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);
  });

  it('should handle readFileSync error in readPackageJson', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.readFileSync).mockImplementation(() => {
      throw new Error('Read error');
    });

    await expect(command.execute({})).rejects.toThrow(/Failed to read package.json/);
  });

  it('should normalize various mode inputs', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('package.json')) return true;
      if (p.toString().endsWith('bootstrap.ts')) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);
    await expect(command.execute({ mode: 'dev' })).rejects.toThrow(/process.exit/);

    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('bootstrap.js')) return true;
      return false;
    });
    await expect(command.execute({ mode: 'prod' })).rejects.toThrow(/process.exit/);
  });

  it('should return undefined if PORT is empty', async () => {
    const command = StartCommand.create();
    Reflect.deleteProperty(process.env, 'APP_PORT');
    process.env['PORT'] = '';
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);
  });

  it('should throw error for invalid APP_PORT env', async () => {
    const command = StartCommand.create();
    process.env['APP_PORT'] = 'invalid';
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('package.json')) return true;
      if (p.toString().endsWith('bootstrap.ts')) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));

    await expect(command.execute({})).rejects.toThrow(/Invalid APP_PORT\/PORT/);
  });

  it('should handle non-zero exit code in development mode', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(1);

    await expect(command.execute({})).rejects.toThrow('process.exit: 1');
  });

  it('should reach return after wrangler start (coverage)', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation(
      (p: any) => !p.toString().endsWith('cloudflare.config.ts')
    );
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
      return undefined as never;
    });

    await command.execute({ wrangler: true });

    expect(exitSpy).toHaveBeenCalledWith(0);
    exitSpy.mockRestore();
  });

  it('should handle options.watch as boolean', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({ watch: true })).rejects.toThrow(/process.exit/);
    await expect(command.execute({ watch: false })).rejects.toThrow(/process.exit/);
  });

  it('should fallback to src/index.ts when watch is disabled and bootstrap is missing', async () => {
    const command = StartCommand.create();
    process.argv.push('--no-watch');
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('package.json')) return true;
      if (p.toString().endsWith('src/index.ts')) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);

    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        args: [expect.stringContaining('zin-start-node.ts')],
      })
    );
  });

  it('should handle --watch flag', async () => {
    const command = StartCommand.create();
    process.argv.push('--watch');
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);
    await expect(command.execute({})).rejects.toThrow(/process.exit/);
  });

  it('should handle missing scripts in package.json', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('package.json')) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: 'my-app' }));
    // No scripts property
    await expect(command.execute({})).rejects.toThrow(/No entry point found/);
  });

  it('should use src/index.ts if bootstrap is missing in framework repo', async () => {
    const command = StartCommand.create();
    vi.mocked(fs.existsSync).mockImplementation((p: any) => {
      if (p.toString().endsWith('package.json')) return true;
      if (p.toString().endsWith('src/index.ts')) return true;
      return false;
    });
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({ name: '@zintrust/core' }));
    vi.mocked(SpawnUtil.spawnAndWait).mockResolvedValue(0);

    await expect(command.execute({})).rejects.toThrow(/process.exit/);
    expect(SpawnUtil.spawnAndWait).toHaveBeenCalledWith(
      expect.objectContaining({
        args: ['watch', expect.stringContaining('zin-start-node.ts')],
      })
    );
  });
});
