import { createRequire } from 'node:module';
import type { PhpNode } from './ast.js';

const require = createRequire(import.meta.url);

interface EngineInstance {
  parseCode(source: string, filename: string): unknown;
}

type EngineFactory = new (options: {
  parser: { extractDoc: boolean; version: number; suppressErrors: boolean };
  ast: { withPositions: boolean };
}) => EngineInstance;

const Engine = require('php-parser') as EngineFactory;
const TOLERANT_VERSION = 805;

export interface ParseOutcome {
  ast: PhpNode;
  warning?: string;
}

export const toParserVersion = (phpVersion: string): number => {
  const parts = phpVersion.split('.');
  const major = Number(parts[0] ?? '0');
  const minor = Number(parts[1] ?? '0');
  const version = major * 100 + minor;
  if (Number.isNaN(version)) return TOLERANT_VERSION;
  return version >= 500 && version <= 900 ? version : TOLERANT_VERSION;
};

const createEngine = (version: number): EngineInstance =>
  new Engine({
    parser: { extractDoc: true, version, suppressErrors: false },
    ast: { withPositions: true },
  });

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Parse with the declared PHP version, then retry at 8.5 when the source uses
 * newer syntax. Nothing is silently skipped: a final failure is thrown.
 */
export const parsePhp = (source: string, phpVersion: string, file: string): ParseOutcome => {
  const version = toParserVersion(phpVersion);
  if (version === TOLERANT_VERSION) {
    const ast = createEngine(version).parseCode(source, file) as PhpNode;
    return { ast };
  }
  try {
    const ast = createEngine(version).parseCode(source, file) as PhpNode;
    return { ast };
  } catch (error) {
    let ast: PhpNode;
    try {
      ast = createEngine(TOLERANT_VERSION).parseCode(source, file) as PhpNode;
    } catch (fallbackError) {
      throw new TypeError(`Cannot parse ${file}: ${errorText(error)}; fallback: ${errorText(fallbackError)}`, {
        cause: fallbackError,
      });
    }
    return { ast, warning: `Parsed ${file} with PHP 8.5 fallback: ${errorText(error)}` };
  }
};
