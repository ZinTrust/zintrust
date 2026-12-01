import { Command } from 'commander';
import { analyzeProject, mappingCoverage, migrationStatus, saveManifest } from './index.js';
import { generateAuthAndPolicies } from './generate/auth.js';
import { generateConfigAndAdapters } from './generate/config.js';
import {
  generateJobsAndWorkers,
  generateMigration,
  generateModel,
  generateRoutesAndControllers,
  generateSchedules,
} from './generate/index.js';
import { generateIntegrations } from './generate/integrations.js';
import type { Manifest } from './types.js';

interface CommandOptions {
  target?: string;
  stateDir?: string;
}

interface CliCommandProvider {
  getCommand: () => Command;
  name?: string;
}

interface Registry {
  register: (id: string, provider: CliCommandProvider) => void;
}

const generateInto = (manifest: Manifest, target: string): Record<string, number> => {
  let models = 0;
  let migrations = 0;
  for (const item of manifest.items.filter((entry) => entry.kind === 'model')) {
    models += generateModel(manifest, item.id, target, false).written.length;
  }
  for (const item of manifest.items.filter((entry) => entry.kind === 'migration')) {
    migrations += generateMigration(manifest, item.id, target, false).written.length;
  }
  const groups = {
    routesAndControllers: generateRoutesAndControllers(manifest, target, false).written.length,
    jobsAndWorkers: generateJobsAndWorkers(manifest, target, false).written.length,
    schedules: generateSchedules(manifest, target, false).written.length,
    integrations: generateIntegrations(manifest, target, false).written.length,
    authAndPolicies: generateAuthAndPolicies(manifest, target, false).written.length,
    configAndAdapters: generateConfigAndAdapters(manifest, target, false).written.length,
  };
  return { models, migrations, ...groups };
};

const command = new Command('migrate-laravel')
  .description('Analyze a Laravel repository and optionally generate a ZinTrust migration into an existing app')
  .argument('<repoPath>', 'Absolute path to the Laravel repository (read-only)')
  .option('--target <path>', 'Existing zin app to generate into')
  .option('--state-dir <path>', 'Directory outside the source repo to checkpoint the manifest')
  .action(async (repoPath: string, options: CommandOptions) => {
    try {
      const manifest = analyzeProject(repoPath);
      const summary = {
        manifestId: manifest.manifestId,
        source: manifest.source,
        summary: manifest.summary,
        mappingCoverage: mappingCoverage(manifest),
        checkpoint: options.stateDir === undefined
          ? undefined
          : saveManifest(manifest, options.stateDir, manifest.source.root),
        generated: options.target === undefined ? undefined : generateInto(manifest, options.target),
        status: options.target === undefined ? undefined : migrationStatus(manifest, options.target),
      };
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    } catch (error) {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    }
  });

export const LaravelMigrateCommand = Object.freeze({
  name: 'migrate-laravel',
  getCommand: (): Command => command,
});

/** Register the optional `zin migrate-laravel` command with a ZinTrust CLI registry. */
export const registerLaravelMigrationCommand = (registry: Registry): void => {
  registry.register(LaravelMigrateCommand.name ?? 'migrate-laravel', LaravelMigrateCommand);
};

type GlobalWithRegistry = {
  __zintrust_cli_command_registry__?: Map<string, CliCommandProvider>;
};

const globalWithRegistry = globalThis as unknown as GlobalWithRegistry;
const globalRegistry =
  globalWithRegistry.__zintrust_cli_command_registry__ ??
  (globalWithRegistry.__zintrust_cli_command_registry__ = new Map<string, CliCommandProvider>());

registerLaravelMigrationCommand({
  register: (id, provider) => {
    globalRegistry.set(id, provider);
  },
});

try {
  const core = (await import('@zintrust/' + 'core')) as unknown as {
    OptionalCliCommandRegistry?: Registry;
  };
  if (core.OptionalCliCommandRegistry !== undefined) {
    registerLaravelMigrationCommand(core.OptionalCliCommandRegistry);
  }
} catch {
  // CLI integration is optional; the MCP server works without core installed.
}
