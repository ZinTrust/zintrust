import { CLI_COMMANDS } from '../docs.js';
import { emittedFile, reviewHeader } from './header.js';
import { preflightTarget, writeGenerated } from './target.js';
import type { GenerationResult } from './index.js';
import type { Manifest, ManifestItem } from '../types.js';

interface AdapterProfile {
  env: string;
  fallback: string;
  task?: string;
}

const ADAPTERS: Readonly<Record<string, AdapterProfile>> = Object.freeze({
  cache: { env: 'CACHE_DRIVER', fallback: 'memory', task: 'add redis cache' },
  session: { env: 'SESSION_DRIVER', fallback: 'memory' },
  queue: { env: 'QUEUE_CONNECTION', fallback: 'sync', task: 'add redis queue' },
  filesystems: { env: 'FILESYSTEM_DISK', fallback: 'local', task: 'add s3 storage' },
  storage: { env: 'FILESYSTEM_DISK', fallback: 'local', task: 'add r2 storage' },
  broadcasting: { env: 'BROADCAST_DRIVER', fallback: 'log' },
  mail: { env: 'MAIL_MAILER', fallback: 'log', task: 'add mail smtp' },
  database: { env: 'DB_CONNECTION', fallback: 'sqlite', task: 'add sqlite' },
});

const adapterFor = (item: ManifestItem): { name: string; profile: AdapterProfile } | undefined => {
  const file = item.legacyPath.split('/').pop()?.replace(/\.php$/, '') ?? '';
  if (file in ADAPTERS) return { name: file, profile: ADAPTERS[file] as AdapterProfile };
  return undefined;
};

const render = (name: string, profile: AdapterProfile, item: ManifestItem): string => {
  const body = [
    "import { Env } from '@zintrust/core';",
    '',
    `export const ${name}Config = Object.freeze({`,
    `  driver: Env.get('${profile.env}', '${profile.fallback}'),`,
    '});',
    '',
    `export default ${name}Config;`,
  ].join('\n');
  return emittedFile(reviewHeader({ item, target: `config/${name}.ts` }), body);
};

/** Generate reviewable config stubs for Laravel driver settings and plugin hints. */
export const generateConfigAndAdapters = (
  manifest: Manifest,
  targetPath: string,
  overwrite: boolean
): GenerationResult => {
  const result: GenerationResult = { written: [], skipped: [], needsReview: [], errors: [] };
  const root = preflightTarget(targetPath, manifest.source.root).root;
  for (const item of manifest.items.filter((entry) => entry.kind === 'config')) {
    const adapter = adapterFor(item);
    if (adapter === undefined) continue;
    const relative = `config/${adapter.name}.ts`;
    const outcome = writeGenerated(root, relative, render(adapter.name, adapter.profile, item), overwrite);
    if (outcome.status === 'skipped') {
      result.skipped.push(relative);
      continue;
    }
    result.written.push(relative);
    const command = adapter.profile.task === undefined ? undefined : CLI_COMMANDS[adapter.profile.task];
    result.needsReview.push({
      file: relative,
      mapping: item.mapping,
      warnings: [
        ...item.warnings,
        ...(command === undefined ? [] : [`NEEDS REVIEW: install with \`${command}\` if this driver is used`]),
      ],
    });
  }
  return result;
};
