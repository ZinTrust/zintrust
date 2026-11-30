import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { extractByPath } from './extract/files.js';
import { extractJobs } from './extract/jobs.js';
import { extractMigrations } from './extract/migrations.js';
import { extractModels } from './extract/models.js';
import { extractRoutes } from './extract/routes.js';
import { extractSchedules } from './extract/schedules.js';
import { findUnsupported } from './extract/unsupported.js';
import { parsePhp } from './php/parse.js';
import { scanPhpFiles } from './scan.js';
import type { Manifest, ManifestItem, ManualDecision, ParsedSource } from './types.js';
import { detectLaravelVersion } from './version.js';

export interface AnalyzeOptions {
  include?: string[];
  exclude?: string[];
}

const mergeItems = (groups: ManifestItem[][][]): ManifestItem[] => {
  const seen = new Set<string>();
  const items: ManifestItem[] = [];
  for (const group of groups) {
    for (const batch of group) {
      for (const item of batch) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        items.push(item);
      }
    }
  }
  return items;
};

const makeManifestId = (root: string, files: ReadonlyArray<{ rel: string }>): string => {
  const basis = `${root}\n${files.map((file) => file.rel).join('\n')}`;
  return createHash('sha256').update(basis).digest('hex').slice(0, 12);
};

const makeSummary = (items: ManifestItem[], extra: Record<string, number>): Record<string, number> => {
  const summary: Record<string, number> = { ...extra };
  for (const item of items) summary[item.kind] = (summary[item.kind] ?? 0) + 1;
  return summary;
};

/** Deterministic, read-only inventory of a Laravel repository. Never writes to the source. */
export const analyzeProject = (repoPath: string, options: AnalyzeOptions = {}): Manifest => {
  const version = detectLaravelVersion(repoPath);
  const scanned = scanPhpFiles(repoPath, options.include, options.exclude);
  const parsedFiles: ParsedSource[] = [];
  const parseWarnings = [...scanned.warnings];
  const parseFailures: ManualDecision[] = [];
  for (const file of scanned.files) {
    try {
      const outcome = parsePhp(file.source, version.phpMin, file.rel);
      if (outcome.warning !== undefined) parseWarnings.push(outcome.warning);
      parsedFiles.push({ file: file.rel, source: file.source, ast: outcome.ast, warning: outcome.warning });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      parseFailures.push({
        id: `parse:${file.rel}`,
        reason: 'PHP parse failed; the file needs manual review',
        file: file.rel,
        detail,
      });
    }
  }
  const items = mergeItems([
    parsedFiles.map(extractModels),
    parsedFiles.map(extractMigrations),
    parsedFiles.map(extractRoutes),
    parsedFiles.map(extractJobs),
    parsedFiles.map(extractSchedules),
    parsedFiles.map(extractByPath),
  ]);
  const decisions = [...parseFailures, ...findUnsupported(realpathSync(repoPath), parsedFiles)];
  return {
    manifestId: makeManifestId(realpathSync(repoPath), scanned.files),
    source: {
      root: realpathSync(repoPath),
      frameworkVersion: version.version,
      major: version.major,
      profile: version.profile,
      phpMin: version.phpMin,
      skeleton: version.skeleton,
      evidence: version.evidence,
    },
    summary: makeSummary(items, {
      files: parsedFiles.length,
      unsupported: decisions.length,
      parseWarnings: parseWarnings.length,
    }),
    items,
    manualDecisions: decisions,
    parseWarnings,
  };
};
