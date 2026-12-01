import { docUrl, MAPPINGS } from './docs.js';
import type { ArtifactKind, Confidence, ManifestItem } from './types.js';

export interface ItemInput {
  id: string;
  kind: ArtifactKind;
  legacyPath: string;
  legacyNote?: string;
  file: string;
  symbol?: string;
  snippet?: string;
  targetPath: string;
  targetSymbol?: string;
  confidence: Confidence;
  warnings?: string[];
  details?: Record<string, unknown>;
}

/**
 * Ids include the source path so same-named siblings stay distinct, while a
 * semantic extract and a path extract of the same file still share one id.
 */
export const artifactId = (kind: string, file: string, symbol: string): string =>
  `${kind}:${file}:${symbol}`;

export const makeItem = (input: ItemInput): ManifestItem => {
  const mapping = MAPPINGS[input.kind];
  return {
    id: input.id,
    kind: input.kind,
    legacyPath: input.legacyPath,
    legacyNote: input.legacyNote,
    source: { file: input.file, symbol: input.symbol, snippet: input.snippet },
    target: { path: input.targetPath, symbol: input.targetSymbol },
    mapping: mapping.explanation,
    confidence: input.confidence,
    warnings: input.warnings ?? [],
    docs: mapping.slugs.map(docUrl),
    details: input.details,
  };
};

export const normalizeTargetPath = (relative: string): string => {
  if (relative.startsWith('app/User.php')) return 'app/Models/User.ts';
  if (/^app\/[^/]+\.php$/.test(relative)) {
    return `app/Models/${relative.slice('app/'.length).replace(/\.php$/, '.ts')}`;
  }
  if (relative.startsWith('app/Http/Controllers/')) {
    return `app/Controllers/${relative.slice('app/Http/Controllers/'.length).replace(/\.php$/, '.ts')}`;
  }
  if (relative.startsWith('app/Models/')) {
    return `app/Models/${relative.slice('app/Models/'.length).replace(/\.php$/, '.ts')}`;
  }
  if (relative.startsWith('app/') && relative.endsWith('.php')) {
    return `app/${relative.slice('app/'.length).replace(/\.php$/, '.ts')}`;
  }
  if (relative.startsWith('routes/') && relative.endsWith('.php')) {
    return `routes/api.ts`;
  }
  if (relative.startsWith('database/migrations/') && relative.endsWith('.php')) {
    return relative.replace(/\.php$/, '.ts');
  }
  if (relative.startsWith('config/') && relative.endsWith('.php')) {
    return `config/${relative.slice('config/'.length).replace(/\.php$/, '.ts')}`;
  }
  return relative.replace(/\.php$/, '.ts');
};
