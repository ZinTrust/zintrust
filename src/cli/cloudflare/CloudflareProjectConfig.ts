import { ErrorFactory } from '@exceptions/ZintrustError';
import { existsSync } from '@node-singletons/fs';
import { basename, join, resolve } from '@node-singletons/path';

const CF_CONFIG_FILE = 'cloudflare.config.ts';
const WRANGLER_CONFIG_FILES: readonly string[] = [
  'wrangler.jsonc',
  'wrangler.json',
  'wrangler.toml',
];

export type CloudflareProjectCli = 'wrangler' | 'cf' | 'none';

export type CloudflareProjectConfig =
  | {
      cli: 'wrangler';
      configPath: string;
      stateDir: string;
      d1StateDir: string;
    }
  | {
      cli: 'cf';
      configPath: string;
      stateDir: string;
      persistTo: string;
    }
  | {
      cli: 'none';
      configPath?: undefined;
    };

const toAbsolutePath = (projectRoot: string, configPath: string): string =>
  resolve(projectRoot, configPath);

const classifyConfigFile = (configPath: string): CloudflareProjectCli | undefined => {
  const fileName = basename(configPath);
  if (fileName === CF_CONFIG_FILE) return 'cf';
  if (WRANGLER_CONFIG_FILES.includes(fileName)) return 'wrangler';
  return undefined;
};

const findWranglerConfigPath = (projectRoot: string): string | undefined => {
  for (const candidate of WRANGLER_CONFIG_FILES) {
    const fullPath = join(projectRoot, candidate);
    if (existsSync(fullPath)) return fullPath;
  }
  return undefined;
};

const findCfConfigPath = (projectRoot: string): string | undefined => {
  const fullPath = join(projectRoot, CF_CONFIG_FILE);
  return existsSync(fullPath) ? fullPath : undefined;
};

const getWranglerStateDir = (projectRoot: string): string =>
  join(projectRoot, '.wrangler', 'state');

const getWranglerD1StateDir = (projectRoot: string): string =>
  join(getWranglerStateDir(projectRoot), 'v3', 'd1', 'miniflare-D1DatabaseObject');

const getCfStateDir = (projectRoot: string): string => join(projectRoot, '.cloudflare', 'state');

const createExplicitConfig = (
  projectRoot: string,
  explicitConfigPath: string
): CloudflareProjectConfig => {
  const configPath = toAbsolutePath(projectRoot, explicitConfigPath.trim());
  if (!existsSync(configPath)) {
    throw ErrorFactory.createCliError(`Cloudflare config not found: ${explicitConfigPath}`);
  }

  const cli = classifyConfigFile(configPath);
  if (cli === 'cf') {
    const stateDir = getCfStateDir(projectRoot);
    return { cli, configPath, stateDir, persistTo: stateDir };
  }
  if (cli === 'wrangler') {
    return {
      cli,
      configPath,
      stateDir: getWranglerStateDir(projectRoot),
      d1StateDir: getWranglerD1StateDir(projectRoot),
    };
  }

  throw ErrorFactory.createCliError(
    `Unsupported Cloudflare config "${basename(configPath)}". Expected ${CF_CONFIG_FILE}, wrangler.jsonc, wrangler.json, or wrangler.toml.`
  );
};

const resolveProjectConfig = (
  projectRoot: string,
  explicitConfigPath?: string
): CloudflareProjectConfig => {
  const normalizedExplicit = explicitConfigPath?.trim() ?? '';
  if (normalizedExplicit.length > 0) {
    return createExplicitConfig(projectRoot, normalizedExplicit);
  }

  const cfConfigPath = findCfConfigPath(projectRoot);
  const wranglerConfigPath = findWranglerConfigPath(projectRoot);

  if (cfConfigPath !== undefined && wranglerConfigPath !== undefined) {
    throw ErrorFactory.createCliError(
      `Both ${CF_CONFIG_FILE} and ${basename(
        wranglerConfigPath
      )} are present. Use one Cloudflare CLI per project, or pass an explicit config path.`
    );
  }

  if (cfConfigPath !== undefined) {
    const stateDir = getCfStateDir(projectRoot);
    return { cli: 'cf', configPath: cfConfigPath, stateDir, persistTo: stateDir };
  }

  if (wranglerConfigPath !== undefined) {
    return {
      cli: 'wrangler',
      configPath: wranglerConfigPath,
      stateDir: getWranglerStateDir(projectRoot),
      d1StateDir: getWranglerD1StateDir(projectRoot),
    };
  }

  return { cli: 'none' };
};

export const CloudflareProjectConfig = Object.freeze({
  CF_CONFIG_FILE,
  WRANGLER_CONFIG_FILES,

  resolve(projectRoot: string, explicitConfigPath?: string): CloudflareProjectConfig {
    return resolveProjectConfig(projectRoot, explicitConfigPath);
  },

  findWranglerConfigPath(projectRoot: string): string | undefined {
    return findWranglerConfigPath(projectRoot);
  },

  findCfConfigPath(projectRoot: string): string | undefined {
    return findCfConfigPath(projectRoot);
  },

  getWranglerStateDir(projectRoot: string): string {
    return getWranglerStateDir(projectRoot);
  },

  getWranglerD1StateDir(projectRoot: string): string {
    return getWranglerD1StateDir(projectRoot);
  },

  getCfStateDir(projectRoot: string): string {
    return getCfStateDir(projectRoot);
  },
});
