import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findUnsupported } from '../src/extract/unsupported.js';
import { parsePhp } from '../src/index.js';

const created: string[] = [];

afterEach(() => {
  while (created.length > 0) {
    const root = created.pop();
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  }
});

describe('M4 unsupported inventory', () => {
  it('flags vector search calls as manual decisions', () => {
    const source = '<?php class Search { public function find($q) { return $this->vectorSearch($q); } }';
    const outcome = parsePhp(source, '8.3', 'app/Search.php');
    const decisions = findUnsupported('/tmp/laravel-unsupported-root', [
      { file: 'app/Search.php', source, ast: outcome.ast },
    ]);
    expect(decisions.map((decision) => decision.id)).toContain('vector-search:app/Search.php');
  });

  it('flags monitoring packages as manual decisions', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'l2z-unsupported-'));
    created.push(root);
    writeFileSync(
      path.join(root, 'composer.json'),
      JSON.stringify({ require: { 'laravel/pulse': '^1.0', 'laravel/telescope': '^5.0' } })
    );
    const ids = findUnsupported(root, []).map((decision) => decision.id);
    expect(ids).toContain('package:laravel/pulse');
    expect(ids).toContain('package:laravel/telescope');
  });
});
