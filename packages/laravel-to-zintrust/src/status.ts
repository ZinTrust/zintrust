import { existsSync } from 'node:fs';
import { createMigrationPlan, generatedPathFor } from './generate/index.js';
import { safeTargetPath } from './generate/target.js';
import type { Manifest, ManifestItem } from './types.js';

export interface CoverageByKind {
  total: number;
  generated: number;
}

export interface MigrationStatus {
  total: number;
  generated: number;
  remaining: string[];
  byKind: Record<string, CoverageByKind>;
  coveragePercent: number;
  coverageGate: boolean;
}

const candidatePaths = (item: ManifestItem): string[] => {
  if (item.kind === 'route') return ['routes/laravel.ts'];
  const paths = [generatedPathFor(item)];
  if (item.kind === 'job') {
    const name = (item.target.symbol ?? 'Job').replace(/Job$/, '');
    paths.push(`app/Workers/${name}Worker.ts`);
  }
  return paths;
};

const isGenerated = (item: ManifestItem, targetPath: string): boolean =>
  candidatePaths(item).every((relative) => {
    try {
      return existsSync(safeTargetPath(targetPath, relative));
    } catch {
      return false;
    }
  });

/** Derive generation progress from the target app, so resume works after a restart. */
export const migrationStatus = (manifest: Manifest, targetPath: string): MigrationStatus => {
  const byKind: Record<string, CoverageByKind> = {};
  const generatedIds = new Set<string>();
  for (const item of manifest.items) {
    const entry = byKind[item.kind] ?? { total: 0, generated: 0 };
    entry.total += 1;
    if (isGenerated(item, targetPath)) {
      entry.generated += 1;
      generatedIds.add(item.id);
    }
    byKind[item.kind] = entry;
  }
  const total = manifest.items.length;
  const generated = generatedIds.size;
  const coveragePercent = total === 0 ? 100 : Math.round((generated / total) * 100);
  return {
    total,
    generated,
    remaining: [
      ...new Set([
        ...createMigrationPlan(manifest),
        ...manifest.items.map((item) => item.id),
      ]),
    ].filter((id) => !generatedIds.has(id)),
    byKind,
    coveragePercent,
    coverageGate: coveragePercent >= 80,
  };
};

export const resumePlan = (manifest: Manifest, targetPath: string): string[] =>
  migrationStatus(manifest, targetPath).remaining;
