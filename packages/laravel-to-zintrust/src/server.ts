import { McpServer } from '@modelcontextprotocol/server';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { analyzeProject } from './analyze.js';
import { listManifests, loadManifest, saveManifest } from './checkpoint.js';
import { CLI_COMMANDS, DOC_SLUGS, docUrl, MAPPINGS } from './docs.js';
import { inspectRuntime } from './runtime.js';
import type { ArtifactKind, Manifest } from './types.js';
import { detectLaravelVersion } from './version.js';

const MAX_DOC_CHARS = 50000;
const manifests = new Map<string, Manifest>();
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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
  const server = new McpServer({ name: 'laravel-to-zintrust', version: '0.1.0' });
  registerAnalyzeTools(server);
  registerLookupTools(server);
  registerCheckpointTools(server);
  registerDocTools(server);
  return server;
};
