import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('SonarQube quality gate enforcement', () => {
  it.each([
    { apiStatus: 'OK', actionStatus: 'PASSED', exitCode: 0 },
    { apiStatus: 'ERROR', actionStatus: 'PASSED', exitCode: 1 },
    { apiStatus: 'WARN', actionStatus: 'PASSED', exitCode: 1 },
    { apiStatus: null, actionStatus: 'PASSED', exitCode: 0 },
    { apiStatus: null, actionStatus: 'FAILED', exitCode: 1 },
    { apiStatus: null, actionStatus: '', exitCode: 1 },
  ])('enforces API status $apiStatus and action status $actionStatus', (testCase) => {
    const workflow = readFileSync('.github/workflows/sonarqube.yml', 'utf8');
    const step = workflow.split('      - name: Enforce quality gate\n')[1];
    expect(step).toBeDefined();
    const script = step
      .split('        run: |\n')[1]
      .split('\n')
      .filter((line) => line.startsWith('          '))
      .map((line) => line.slice(10))
      .join('\n')
      .replace('${{ steps.quality_gate.outputs.quality-gate-status }}', testCase.actionStatus);

    const directory = mkdtempSync(path.join(tmpdir(), 'sonarqube-gate-'));
    try {
      if (testCase.apiStatus !== null) {
        writeFileSync(
          path.join(directory, 'quality-gate.json'),
          JSON.stringify({ projectStatus: { status: testCase.apiStatus } })
        );
      }
      const result = spawnSync('bash', ['-e', '-c', script], { cwd: directory, encoding: 'utf8' });
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(testCase.exitCode);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
