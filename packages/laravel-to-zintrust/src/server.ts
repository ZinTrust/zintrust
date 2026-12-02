import { McpServer } from '@modelcontextprotocol/server';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { analyzeProject } from './analyze.js';
import { listManifests, loadManifest, saveManifest } from './checkpoint.js';
import { generateAuthAndPolicies } from './generate/auth.js';
import { generateConfigAndAdapters } from './generate/config.js';
import { generateIntegrations } from './generate/integrations.js';
import {
  createMigrationPlan,
  generateJobsAndWorkers,
  generateMigration,
  generateModel,
  generateRoutesAndControllers,
  generateSchedules,
} from './generate/index.js';
import { generationCoverageByProfile, mappingCoverage } from './coverage.js';
import { CLI_COMMANDS, DOC_SLUGS, docUrl, MAPPINGS } from './docs.js';
import { markResolved, reviewItem } from './review.js';
import { inspectRuntime } from './runtime.js';
import { migrationStatus, resumePlan } from './status.js';
import { verifyMigration } from './verify.js';
import type { ArtifactKind, Manifest } from './types.js';
import { detectLaravelVersion } from './version.js';

const MAX_DOC_CHARS = 50000;
const manifests = new Map<string, Manifest>();
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageMetadata: { version: string } = JSON.parse(
  readFileSync(path.join(packageRoot, 'package.json'), 'utf8')
);

type TextResult = {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
};

const textResult = (text: string): TextResult => ({ content: [{ type: 'text', text }] });
const errorResult = (text: string): TextResult => ({ content: [{ type: 'text', text }], isError: true });

const getManifest = (manifestId: string): Manifest | undefined => manifests.get(manifestId);

const findItem = (itemId: string, manifestId?: string): { manifest: Manifest; item: Manifest['items'][number] } | undefined => {
  const candidates = manifestId === undefined ? [...manifests.values()] : [manifests.get(manifestId)].filter(
    (item): item is Manifest => item !== undefined
  );
  for (const manifest of candidates) {
    const item = manifest.items.find((entry) => entry.id === itemId);
    if (item !== undefined) return { manifest, item };
  }
  return undefined;
};

const registerAnalyzeTools = (server: McpServer): void => {
  server.registerTool(
    'detect_laravel_version',
    {
      description: 'Detect the Laravel major version, profile and minimum PHP version from a local repository.',
      inputSchema: z.object({ repoPath: z.string().describe('Absolute path to the Laravel repository') }),
    },
    async ({ repoPath }) => textResult(JSON.stringify(detectLaravelVersion(repoPath), null, 2))
  );

  server.registerTool(
    'analyze_laravel_project',
    {
      description: 'Read-only inventory of a Laravel repository. Never writes to the source repo.',
      inputSchema: z.object({
        repoPath: z.string().describe('Absolute path to the Laravel repository'),
        include: z.array(z.string()).optional().describe('Include globs, e.g. app/**/*.php'),
        exclude: z.array(z.string()).optional().describe('Extra exclude globs'),
        stateDir: z.string().optional().describe('Optional directory outside the repo to checkpoint the manifest'),
      }),
    },
    async ({ repoPath, include, exclude, stateDir }) => {
      const manifest = analyzeProject(repoPath, { include, exclude });
      manifests.set(manifest.manifestId, manifest);
      const checkpointPath =
        stateDir === undefined ? undefined : saveManifest(manifest, stateDir, repoPath);
      return textResult(
        JSON.stringify(
          {
            manifestId: manifest.manifestId,
            source: manifest.source,
            summary: manifest.summary,
            manualDecisions: manifest.manualDecisions.length,
            parseWarnings: manifest.parseWarnings,
            checkpointPath,
          },
          null,
          2
        )
      );
    }
  );

  server.registerTool(
    'inspect_laravel_runtime',
    {
      description: 'Optional read-only artisan introspection when PHP and vendor/ are available.',
      inputSchema: z.object({ repoPath: z.string() }),
    },
    async ({ repoPath }) => textResult(JSON.stringify(inspectRuntime(repoPath), null, 2))
  );
};

const registerLookupTools = (server: McpServer): void => {
  server.registerTool(
    'list_artifacts',
    {
      description: 'List inventoried artifacts from a previous analysis, optionally filtered by kind.',
      inputSchema: z.object({
        manifestId: z.string(),
        kind: z.string().optional().describe('Artifact kind filter, e.g. model, route, migration'),
      }),
    },
    async ({ manifestId, kind }) => {
      const manifest = getManifest(manifestId);
      if (manifest === undefined) return errorResult(`Unknown manifestId: ${manifestId}`);
      const items = kind === undefined ? manifest.items : manifest.items.filter((item) => item.kind === kind);
      return textResult(JSON.stringify(items, null, 2));
    }
  );

  server.registerTool(
    'get_mapping',
    {
      description: 'Show the Laravel to ZinTrust mapping, source/target snippets and doc links for one artifact.',
      inputSchema: z.object({
        itemId: z.string(),
        manifestId: z.string().optional(),
      }),
    },
    async ({ itemId, manifestId }) => {
      const found = findItem(itemId, manifestId);
      if (found === undefined) return errorResult(`Unknown itemId: ${itemId}`);
      const info = MAPPINGS[found.item.kind as ArtifactKind];
      return textResult(
        JSON.stringify(
          {
            item: found.item,
            explanation: info.explanation,
            docs: info.slugs.map(docUrl),
            warnings: found.item.warnings,
            confidence: found.item.confidence,
          },
          null,
          2
        )
      );
    }
  );

  server.registerTool(
    'find_unsupported',
    {
      description: 'List constructs that could not be mapped safely, grouped as manual decisions.',
      inputSchema: z.object({ manifestId: z.string() }),
    },
    async ({ manifestId }) => {
      const manifest = getManifest(manifestId);
      if (manifest === undefined) return errorResult(`Unknown manifestId: ${manifestId}`);
      return textResult(JSON.stringify(manifest.manualDecisions, null, 2));
    }
  );
};

const withManifest = (
  manifestId: string,
  run: (manifest: Manifest) => unknown
): TextResult => {
  const manifest = getManifest(manifestId);
  if (manifest === undefined) return errorResult(`Unknown manifestId: ${manifestId}`);
  return textResult(JSON.stringify(run(manifest), null, 2));
};

const registerItemGenerateTools = (server: McpServer): void => {
  server.registerTool(
    'create_migration_plan',
    {
      description: 'Return the ordered migration plan for a manifest. Does not write files.',
      inputSchema: z.object({ manifestId: z.string() }),
    },
    async ({ manifestId }) => withManifest(manifestId, createMigrationPlan)
  );

  const itemGeneration = (
    toolName: string,
    description: string,
    kind: string,
    run: (manifest: Manifest, itemId: string, targetPath: string, overwrite: boolean) => unknown
  ): void => {
    server.registerTool(
      toolName,
      {
        description,
        inputSchema: z.object({
          manifestId: z.string(),
          itemId: z.string().describe(`Item id from list_artifacts (kind: ${kind})`),
          targetPath: z.string().describe('Path to an existing zin app'),
          overwrite: z.boolean().optional().default(false),
        }),
      },
      async ({ manifestId, itemId, targetPath, overwrite }) =>
        withManifest(manifestId, (manifest) => run(manifest, itemId, targetPath, overwrite ?? false))
    );
  };

  itemGeneration('generate_model', 'Generate one ZinTrust model from an Eloquent model.', 'model', generateModel);
  itemGeneration(
    'generate_migration',
    'Generate one ZinTrust migration from a Laravel Schema call.',
    'migration',
    generateMigration
  );

};

const registerBulkGenerateTools = (server: McpServer): void => {
  const bulkGeneration = (
    toolName: string,
    description: string,
    run: (manifest: Manifest, targetPath: string, overwrite: boolean) => unknown
  ): void => {
    server.registerTool(
      toolName,
      {
        description,
        inputSchema: z.object({
          manifestId: z.string(),
          targetPath: z.string().describe('Path to an existing zin app'),
          overwrite: z.boolean().optional().default(false),
        }),
      },
      async ({ manifestId, targetPath, overwrite }) =>
        withManifest(manifestId, (manifest) => run(manifest, targetPath, overwrite ?? false))
    );
  };

  bulkGeneration(
    'generate_routes_and_controllers',
    'Generate controllers and routes/laravel.ts, then register it in routes/api.ts.',
    generateRoutesAndControllers
  );
  bulkGeneration('generate_jobs_and_workers', 'Generate queue jobs and workers.', generateJobsAndWorkers);
  bulkGeneration('generate_schedules', 'Generate scheduled tasks.', generateSchedules);
  bulkGeneration(
    'generate_integrations',
    'Generate review stubs for policies, events, listeners, notifications, mail and broadcasts.',
    generateIntegrations
  );
  bulkGeneration(
    'generate_auth_and_policies',
    'Generate JWT/bulletproof auth setup and policy stubs with explicit package decisions.',
    generateAuthAndPolicies
  );
  bulkGeneration(
    'generate_config_and_adapters',
    'Generate config stubs and plugin hints for cache, queue, storage, mail and database drivers.',
    generateConfigAndAdapters
  );
};

const registerVerifyTools = (server: McpServer): void => {
  server.registerTool(
    'verify_migration',
    {
      description: 'Diff expected routes/schedules against the target app and optionally smoke-test both runtimes and QA.',
      inputSchema: z.object({
        manifestId: z.string(),
        targetPath: z.string(),
        runtimes: z.boolean().optional().default(true),
        qa: z.boolean().optional().default(false),
      }),
    },
    async ({ manifestId, targetPath, runtimes, qa }) =>
      withManifest(manifestId, (manifest) => verifyMigration(manifest, targetPath, { runtimes, qa }))
  );

  server.registerTool(
    'migration_status',
    {
      description: 'Report generated/missing artifacts and coverage in the target app.',
      inputSchema: z.object({ manifestId: z.string(), targetPath: z.string() }),
    },
    async ({ manifestId, targetPath }) => withManifest(manifestId, (manifest) => migrationStatus(manifest, targetPath))
  );

  server.registerTool(
    'resume',
    {
      description: 'List the plan items that still need generation.',
      inputSchema: z.object({ manifestId: z.string(), targetPath: z.string() }),
    },
    async ({ manifestId, targetPath }) => withManifest(manifestId, (manifest) => resumePlan(manifest, targetPath))
  );

};

const registerReviewTools = (server: McpServer): void => {
  server.registerTool(
    'mapping_coverage',
    {
      description: 'Report the share of inventoried artifacts with a mechanical Laravel to ZinTrust mapping (80% gate).',
      inputSchema: z.object({ manifestId: z.string() }),
    },
    async ({ manifestId }) => withManifest(manifestId, mappingCoverage)
  );

  server.registerTool(
    'coverage_by_profile',
    {
      description: 'Aggregate generation coverage per Laravel profile across one or more target apps.',
      inputSchema: z.object({
        entries: z.array(
          z.object({
            manifestId: z.string(),
            targetPath: z.string(),
          })
        ),
      }),
    },
    async ({ entries }) => {
      const resolved: Array<{ manifest: Manifest; targetPath: string }> = [];
      for (const entry of entries) {
        const manifest = getManifest(entry.manifestId);
        if (manifest === undefined) return errorResult(`Unknown manifestId: ${entry.manifestId}`);
        resolved.push({ manifest, targetPath: entry.targetPath });
      }
      return textResult(JSON.stringify(generationCoverageByProfile(resolved), null, 2));
    }
  );

  server.registerTool(
    'mark_resolved',
    {
      description: 'Record a human decision for an unsupported construct and checkpoint the manifest.',
      inputSchema: z.object({
        manifestId: z.string(),
        decisionId: z.string(),
        resolution: z.string(),
        stateDir: z.string(),
      }),
    },
    async ({ manifestId, decisionId, resolution, stateDir }) =>
      withManifest(manifestId, (manifest) =>
        markResolved(manifest, decisionId, resolution, stateDir, manifest.source.root)
      )
  );

  server.registerTool(
    'review_item',
    {
      description: 'Record a review note for a generated artifact and checkpoint the manifest.',
      inputSchema: z.object({
        manifestId: z.string(),
        itemId: z.string(),
        note: z.string(),
        stateDir: z.string(),
      }),
    },
    async ({ manifestId, itemId, note, stateDir }) =>
      withManifest(manifestId, (manifest) =>
        reviewItem(manifest, itemId, note, stateDir, manifest.source.root)
      )
  );
};

const registerCheckpointTools = (server: McpServer): void => {
  server.registerTool(
    'load_manifest',
    {
      description: 'Restore a previously checkpointed manifest so analysis can resume across sessions.',
      inputSchema: z.object({
        manifestId: z.string(),
        stateDir: z.string().describe('Directory passed as stateDir to analyze_laravel_project'),
      }),
    },
    async ({ manifestId, stateDir }) => {
      const manifest = loadManifest(manifestId, stateDir);
      if (manifest === undefined) return errorResult(`No checkpoint for ${manifestId} in ${stateDir}`);
      manifests.set(manifest.manifestId, manifest);
      return textResult(
        JSON.stringify(
          { manifestId: manifest.manifestId, source: manifest.source, summary: manifest.summary },
          null,
          2
        )
      );
    }
  );

  server.registerTool(
    'list_manifests',
    {
      description: 'List checkpointed manifests in a state directory.',
      inputSchema: z.object({ stateDir: z.string() }),
    },
    async ({ stateDir }) => textResult(JSON.stringify(listManifests(stateDir), null, 2))
  );
};

const readLocalDoc = (slug: string): string | undefined => {
  const local = path.resolve(packageRoot, '..', '..', 'docs', `${slug}.md`);
  if (!existsSync(local)) return undefined;
  const text = readFileSync(local, 'utf8');
  return text.length > MAX_DOC_CHARS ? `${text.slice(0, MAX_DOC_CHARS)}\n[truncated]` : text;
};

const registerDocTools = (server: McpServer): void => {
  server.registerTool(
    'list_doc_pages',
    {
      description: 'List ZinTrust documentation slugs used by mapping output.',
      inputSchema: z.object({}),
    },
    async () => textResult(DOC_SLUGS.join('\n'))
  );

  server.registerTool(
    'get_doc_page',
    {
      description: 'Read a local ZinTrust doc page when available, otherwise return its published URL.',
      inputSchema: z.object({ slug: z.string() }),
    },
    async ({ slug }) => {
      if (!DOC_SLUGS.includes(slug)) return errorResult(`Unknown page: ${slug}`);
      const local = readLocalDoc(slug);
      return textResult(local ?? `No local copy. Published at ${docUrl(slug)}`);
    }
  );

  server.registerTool(
    'cli_command',
    {
      description: 'Get the zin CLI command for a common migration or verification task.',
      inputSchema: z.object({ task: z.string() }),
    },
    async ({ task }) => {
      const command = CLI_COMMANDS[task];
      return command === undefined
        ? errorResult(`Unknown task. Available: ${Object.keys(CLI_COMMANDS).join(', ')}`)
        : textResult(command);
    }
  );
};

export const buildServer = (): McpServer => {
  const server = new McpServer({ name: 'laravel-to-zintrust', version: packageMetadata.version });
  registerAnalyzeTools(server);
  registerLookupTools(server);
  registerItemGenerateTools(server);
  registerBulkGenerateTools(server);
  registerVerifyTools(server);
  registerReviewTools(server);
  registerCheckpointTools(server);
  registerDocTools(server);
  return server;
};
