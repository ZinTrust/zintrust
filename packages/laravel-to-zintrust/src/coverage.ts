import { migrationStatus } from './status.js';
import type { Manifest } from './types.js';

const COVERAGE_GATE_PERCENT = 80;

const percent = (part: number, total: number): number =>
  total === 0 ? 100 : Math.round((part / total) * 100);

export interface MappingCoverage {
  profile: string;
  major: number;
  total: number;
  mapped: number;
  manual: number;
  percent: number;
  gate: boolean;
}

/** Share of inventoried artifacts with a mechanical Laravel → ZinTrust mapping. */
export const mappingCoverage = (manifest: Manifest): MappingCoverage => {
  const mapped = manifest.items.filter(
    (item) => item.mapping.trim() !== '' && (item.target.path?.trim() ?? '') !== ''
  ).length;
  const manual = manifest.manualDecisions.length;
  const total = mapped + manual;
  return {
    profile: manifest.source.profile,
    major: manifest.source.major,
    total,
    mapped,
    manual,
    percent: percent(mapped, total),
    gate: percent(mapped, total) >= COVERAGE_GATE_PERCENT,
  };
};

export interface ProfileGenerationCoverage {
  profile: string;
  manifests: number;
  total: number;
  generated: number;
  percent: number;
  gate: boolean;
}

/** Aggregate generation coverage by Laravel profile so gaps are visible per version. */
export const generationCoverageByProfile = (
  entries: ReadonlyArray<{ manifest: Manifest; targetPath: string }>
): ProfileGenerationCoverage[] => {
  const byProfile = new Map<string, { manifests: number; total: number; generated: number }>();
  for (const entry of entries) {
    const status = migrationStatus(entry.manifest, entry.targetPath);
    const current = byProfile.get(entry.manifest.source.profile) ?? { manifests: 0, total: 0, generated: 0 };
    current.manifests += 1;
    current.total += status.total;
    current.generated += status.generated;
    byProfile.set(entry.manifest.source.profile, current);
  }
  return [...byProfile.entries()]
    .map(([profile, values]) => ({
      profile,
      ...values,
      percent: percent(values.generated, values.total),
      gate: percent(values.generated, values.total) >= COVERAGE_GATE_PERCENT,
    }))
    .sort((left, right) => left.profile.localeCompare(right.profile));
};
