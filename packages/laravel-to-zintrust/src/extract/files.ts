import { identifierName, isNode, kindOf, nodeList } from '../php/ast.js';
import { artifactId, makeItem, normalizeTargetPath } from '../item.js';
import type { ArtifactKind, ManifestItem, ParsedSource } from '../types.js';

const PATH_KINDS: ReadonlyArray<{ prefix: string; kind: ArtifactKind }> = Object.freeze([
  { prefix: 'app/Http/Controllers/', kind: 'controller' },
  { prefix: 'app/Controllers/', kind: 'controller' },
  { prefix: 'app/Http/Middleware/', kind: 'middleware' },
  { prefix: 'app/Middleware/', kind: 'middleware' },
  { prefix: 'app/Http/Requests/', kind: 'formRequest' },
  { prefix: 'app/Policies/', kind: 'policy' },
  { prefix: 'app/Events/', kind: 'event' },
  { prefix: 'app/Listeners/', kind: 'listener' },
  { prefix: 'app/Notifications/', kind: 'notification' },
  { prefix: 'app/Mail/', kind: 'mail' },
  { prefix: 'app/Providers/', kind: 'provider' },
  { prefix: 'app/Jobs/', kind: 'job' },
  { prefix: 'config/', kind: 'config' },
]);

const className = (parsed: ParsedSource): string | undefined => {
  for (const child of nodeList(parsed.ast.children)) {
    const classNode = child.kind === 'namespace' ? nodeList(child.children)[0] : child;
    if (classNode?.kind !== 'class') continue;
    return identifierName(classNode.name) ?? undefined;
  }
  return undefined;
};

export const extractByPath = (parsed: ParsedSource): ManifestItem[] => {
  const match = PATH_KINDS.find((entry) => parsed.file.startsWith(entry.prefix));
  if (match === undefined) return [];
  const name = className(parsed) ?? parsed.file.split('/').pop()?.replace(/\.php$/, '') ?? 'Unknown';
  return [
    makeItem({
      id: artifactId(match.kind, parsed.file, name),
      kind: match.kind,
      legacyPath: parsed.file,
      file: parsed.file,
      symbol: name,
      targetPath: normalizeTargetPath(parsed.file),
      targetSymbol: name,
      confidence: 'low',
      warnings: ['Inventored by path convention; inspect source before generating'],
    }),
  ];
};

export const hasClass = (parsed: ParsedSource): boolean => {
  let found = false;
  for (const child of nodeList(parsed.ast.children)) {
    const node = child.kind === 'namespace' ? nodeList(child.children)[0] : child;
    if (node !== undefined && isNode(node) && kindOf(node, 'class') !== undefined) found = true;
  }
  return found;
};
