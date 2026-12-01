import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeProject, detectLaravelVersion } from '../src/index.js';

const configured = (process.env.ZINTRUST_REAL_APPS ?? '')
  .split(',')
  .map((entry) => entry.trim())
  .filter((entry) => entry !== '');
const realApps = configured.filter((entry) => existsSync(entry));

describe.skipIf(realApps.length === 0)('Real Laravel applications', () => {
  for (const app of realApps) {
    it(`produces a deterministic inventory for ${app}`, () => {
      const info = detectLaravelVersion(app);
      expect(info.major).toBeGreaterThan(0);
      expect(info.profile).not.toBe('unknown');
      const first = analyzeProject(app);
      const second = analyzeProject(app);
      expect(first.manifestId).toBe(second.manifestId);
      expect(first.summary.files).toBeGreaterThan(0);
      expect(first.items.length).toBeGreaterThan(0);
      const failures = first.manualDecisions.filter((decision) => decision.id.startsWith('parse:'));
      expect(failures).toEqual([]);
    });
  }
});
