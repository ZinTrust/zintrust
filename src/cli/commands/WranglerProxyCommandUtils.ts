import type { CommandOptions, IBaseCommand } from '@cli/BaseCommand';
import { BaseCommand } from '@cli/BaseCommand';
import { CloudflareProjectConfig } from '@cli/cloudflare/CloudflareProjectConfig';
import { withWranglerDevVarsSnapshot } from '@cli/cloudflare/CloudflareWranglerDevEnv';
import {
  ensureProxyEnvLoadedForCwd,
  maybeRunProxyWatchMode,
  parseIntOption,
} from '@cli/commands/ProxyCommandUtils';
import {
  ensureProxyEntrypoint,
  ensureWranglerConfig,
  renderProxyWranglerDevConfig,
  resolveConfigPath,
} from '@cli/commands/ProxyScaffoldUtils';
import { SpawnUtil } from '@cli/utils/spawn';
import { Logger } from '@config/logger';
import { ErrorFactory } from '@exceptions/ZintrustError';
import { isNonEmptyString } from '@helper/index';
import { mkdirSync, writeFileSync } from '@node-singletons/fs';
import { basename, dirname, join } from '@node-singletons/path';
import type { Command } from 'commander';

export type WranglerProxyCommandOptions = CommandOptions & {
  config?: string;
  port?: string;
  watch?: boolean;
};

type CreateWranglerProxyCommandInput<TValues, TOptions extends WranglerProxyCommandOptions> = {
  name: string;
  aliases: string[];
  description: string;
  envName: string;
  defaultPort?: number;
  defaultConfig: string;
  compatibilityDate: string;
  entryFile: string;
  exportName: string;
  moduleSpecifier: string;
  addOptions: (command: Command) => void;
  resolveValues: (content: string | undefined, options: TOptions) => TValues;
  renderEnvBlock: (values: TValues) => string;
  afterConfigResolved?: (values: TValues) => void;
};

export const addWranglerProxyBaseOptions = (command: Command, defaultConfig: string): void => {
  command.option('-c, --config <path>', `Cloudflare config file (default: ${defaultConfig})`);
  command.option('--port <port>', 'Local Wrangler dev port');
  command.option('--watch', 'Auto-restart proxy on file changes');
};

const toRootedProxyConfigContent = (content: string): string => {
  return content.replaceAll('": "../../', '": "./');
};

const isTruthyFlag = (value: string | undefined): boolean => {
  if (!isNonEmptyString(value)) return false;

  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
};

const createWranglerDevSpawnEnv = (runtimeEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  if (isTruthyFlag(runtimeEnv['ZIN_WRANGLER_DEV_KEEP_API_TOKEN'])) {
    return runtimeEnv;
  }

  if (!isNonEmptyString(runtimeEnv['CLOUDFLARE_API_TOKEN'])) {
    return runtimeEnv;
  }

  Logger.warn(
    'Ignoring CLOUDFLARE_API_TOKEN for local wrangler dev. Wrangler 4.92+ blocks interactive OAuth login when that variable is exported. Set ZIN_WRANGLER_DEV_KEEP_API_TOKEN=true to preserve token-based auth.'
  );

  const env = { ...runtimeEnv };
  delete env['CLOUDFLARE_API_TOKEN'];
  return env;
};

const buildWranglerDevArgs = (configPath: string, port: number | undefined): string[] => {
  const args = ['dev', '--config', configPath];
  if (port !== undefined) {
    args.push('--port', String(port));
  }
  return args;
};

const createCfProxyError = (envName: string): Error =>
  ErrorFactory.createCliError(
    `Error: ${CloudflareProjectConfig.CF_CONFIG_FILE} detected. ZinTrust proxy commands currently scaffold Wrangler configuration only and will not modify a cf project. Add the ${envName} proxy Worker to cloudflare.config.ts manually, or pass --config <wrangler-file> to target a Wrangler config.`
  );

const assertWranglerProxyProject = (
  cwd: string,
  options: WranglerProxyCommandOptions,
  envName: string
): void => {
  const explicitConfig = options.config?.trim() ?? '';
  if (explicitConfig !== '') {
    if (basename(explicitConfig) === CloudflareProjectConfig.CF_CONFIG_FILE) {
      throw createCfProxyError(envName);
    }
    return;
  }

  if (CloudflareProjectConfig.findCfConfigPath(cwd) !== undefined) {
    throw createCfProxyError(envName);
  }
};

export const createWranglerProxyCommand = <TValues, TOptions extends WranglerProxyCommandOptions>(
  input: CreateWranglerProxyCommandInput<TValues, TOptions>
): IBaseCommand => {
  return BaseCommand.create({
    name: input.name,
    aliases: input.aliases,
    description: input.description,
    addOptions: input.addOptions,
    execute: async (options: CommandOptions): Promise<void> => {
      const typedOptions = options as TOptions;
      const cwd = process.cwd();

      assertWranglerProxyProject(cwd, typedOptions, input.envName);
      await maybeRunProxyWatchMode(typedOptions.watch);

      const port = parseIntOption(
        typedOptions.port ??
          (input.defaultPort === undefined ? undefined : String(input.defaultPort)),
        'port'
      );
      const projectRoot = ensureProxyEnvLoadedForCwd(cwd);

      const entrypoint = ensureProxyEntrypoint({
        cwd,
        entryFile: input.entryFile,
        exportName: input.exportName,
        moduleSpecifier: input.moduleSpecifier,
      });
      const configPath = join(cwd, resolveConfigPath(typedOptions.config, input.defaultConfig));
      const result = ensureWranglerConfig({
        configPath,
        options: typedOptions,
        envName: input.envName,
        resolveValues: input.resolveValues,
        renderEnvBlock: input.renderEnvBlock,
        compatibilityDate: input.compatibilityDate,
      });

      if (entrypoint.created) {
        Logger.info(`Created ${entrypoint.entryFilePath} from @zintrust/core proxy entrypoint.`);
      }

      if (result.createdFile) {
        Logger.info(`Created ${configPath} with a default ${input.envName} environment.`);
      } else if (result.insertedEnv) {
        Logger.info(`Added env.${input.envName} to ${configPath}.`);
      }

      input.afterConfigResolved?.(result.values);

      const proxyConfigContent = renderProxyWranglerDevConfig(result.content, input.envName);
      const proxyConfigDir = cwd;
      const proxyConfigPath = join(proxyConfigDir, `.zin.proxy.${input.envName}.jsonc`);

      if (proxyConfigContent !== undefined) {
        mkdirSync(proxyConfigDir, { recursive: true });
        writeFileSync(proxyConfigPath, toRootedProxyConfigContent(proxyConfigContent), 'utf-8');
      }

      const wranglerRunConfigPath = proxyConfigContent === undefined ? configPath : proxyConfigPath;
      const wranglerDevVarsCwd = proxyConfigContent === undefined ? cwd : dirname(proxyConfigPath);
      const wranglerDevVarsEnvName = proxyConfigContent === undefined ? input.envName : '';

      const args = buildWranglerDevArgs(wranglerRunConfigPath, port);

      const wranglerSpawnEnv = createWranglerDevSpawnEnv(process.env);

      const exitCode = await withWranglerDevVarsSnapshot(
        {
          cwd: wranglerDevVarsCwd,
          projectRoot,
          envName: wranglerDevVarsEnvName,
          configPath,
          runtimeEnv: process.env,
        },
        async () => {
          return SpawnUtil.spawnAndWait({
            command: 'wrangler',
            args,
            env: wranglerSpawnEnv,
            forwardSignals: false,
          });
        }
      );

      if (exitCode !== 0) {
        process.exit(exitCode);
      }
    },
  });
};
