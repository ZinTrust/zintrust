import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { inspectRuntime } from '../src/index.js';

const makeFakeRepo = (withArtisan: boolean): { root: string; bin: string } => {
  const root = mkdtempSync(path.join(tmpdir(), 'l2z-runtime-'));
  const bin = path.join(root, 'bin');
  mkdirSync(bin);
  if (withArtisan) {
    writeFileSync(path.join(root, 'artisan'), '<?php // fake');
    mkdirSync(path.join(root, 'vendor'));
  }
  writeFileSync(
    path.join(bin, 'php'),
    '#!/bin/sh\nif [ "$1" = "artisan" ] && [ "$2" = "route:list" ]; then\n  echo \'{"method":"GET","password":"do-not-leak"}\'\nelse\n  echo "backup:run daily"\nfi\n',
    { mode: 0o755 }
  );
  chmodSync(path.join(bin, 'php'), 0o755);
  return { root, bin };
};

describe('M1 optional artisan introspection', () => {
  it('reads artisan output and redacts secret-looking values', () => {
    const { root, bin } = makeFakeRepo(true);
    const originalPath = process.env.PATH ?? '';
    try {
      process.env.PATH = `${bin}:${originalPath}`;
      const info = inspectRuntime(root);
      expect(info.available).toBe(true);
      expect(info.routes).toContain('[redacted]');
      expect(info.routes).not.toContain('do-not-leak');
      expect(info.schedule).toContain('backup:run daily');
    } finally {
      process.env.PATH = originalPath;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('falls back silently when artisan or vendor is missing', () => {
    const { root } = makeFakeRepo(false);
    try {
      const info = inspectRuntime(root);
      expect(info.available).toBe(false);
      expect(info.reason).toContain('static analysis only');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
