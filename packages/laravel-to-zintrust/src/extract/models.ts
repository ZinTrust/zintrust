import { identifierName, isNode, kindOf, nodeList, snippetOf, walk } from '../php/ast.js';
import { artifactId, makeItem, normalizeTargetPath } from '../item.js';
import type { ManifestItem, ParsedSource } from '../types.js';

const BASES: readonly string[] = ['Model', 'Authenticatable', 'Pivot', 'MorphPivot'];
const RELATIONS: readonly string[] = [
  'hasOne',
  'hasMany',
  'belongsTo',
  'belongsToMany',
  'morphOne',
  'morphMany',
  'morphTo',
  'hasOneThrough',
  'hasManyThrough',
];

const shortName = (value: string | undefined): string | undefined => {
  if (value === undefined) return undefined;
  const parts = value.split('\\');
  return parts[parts.length - 1];
};

const usesTrait = (body: unknown, traitName: string): boolean =>
  nodeList(body).some((child) => {
    const trait = kindOf(child, 'traituse');
    if (trait === undefined) return false;
    return nodeList(trait.traits).some((item) => shortName(identifierName(item)) === traitName);
  });

const isEloquentClass = (node: ReturnType<typeof kindOf>): boolean => {
  if (node === undefined) return false;
  const base = shortName(identifierName(node.extends));
  if (base !== undefined && BASES.includes(base)) return true;
  return usesTrait(node.body, 'SoftDeletes');
};

const literalList = (value: unknown): string[] => {
  const array = kindOf(value, 'array');
  if (array === undefined) return [];
  return nodeList(array.items).flatMap((item) => {
    const actual = kindOf(item, 'entry')?.value ?? item;
    const text = identifierName(actual);
    return text === undefined ? [] : [text];
  });
};

const literalMap = (value: unknown): Record<string, string> => {
  const array = kindOf(value, 'array');
  if (array === undefined) return {};
  const result: Record<string, string> = {};
  for (const item of nodeList(array.items)) {
    const entry = kindOf(item, 'entry');
    if (entry === undefined) continue;
    const key = identifierName(entry.key);
    const val = identifierName(entry.value);
    if (key !== undefined && val !== undefined) result[key] = val;
  }
  return result;
};

const propertyOf = (body: unknown, name: string): unknown => {
  for (const child of nodeList(body)) {
    const statement = kindOf(child, 'propertystatement');
    if (statement === undefined) continue;
    for (const prop of nodeList(statement.properties)) {
      if (identifierName(prop.name) === name) return prop.value;
    }
  }
  return undefined;
};

const relationCalls = (body: unknown): Array<{ method: string; helper: string; related: string }> => {
  const found: Array<{ method: string; helper: string; related: string }> = [];
  for (const method of nodeList(body).filter((child) => child.kind === 'method')) {
    const methodName = identifierName(method.name) ?? 'unknown';
    walk(method, (node) => {
      if (node.kind !== 'call') return;
      const lookup = kindOf(node.what, 'propertylookup');
      if (lookup === undefined) return;
      const relation = identifierName(lookup.offset);
      if (relation === undefined || !RELATIONS.includes(relation)) return;
      const first = nodeList(node.arguments)[0];
      const staticLookup = kindOf(first, 'staticlookup');
      const related = shortName(
        staticLookup === undefined ? identifierName(first) : identifierName(staticLookup.what)
      );
      found.push({ method: methodName, helper: relation, related: related ?? 'unknown' });
    });
  }
  return found;
};

export const extractModels = (parsed: ParsedSource): ManifestItem[] => {
  const items: ManifestItem[] = [];
  for (const classNode of nodeList(parsed.ast.children).flatMap((child) =>
    child.kind === 'namespace' ? nodeList(child.children) : [child]
  )) {
    if (classNode.kind !== 'class' || !isEloquentClass(classNode)) continue;
    const name = identifierName(classNode.name) ?? 'UnknownModel';
    const legacyPath = parsed.file;
    const sourceSnippet = snippetOf(classNode, parsed.source);
    items.push(
      makeItem({
        id: artifactId('model', legacyPath, name),
        kind: 'model',
        legacyPath,
        legacyNote: legacyPath.startsWith('app/User.php') ? 'Laravel 6/7 default location' : undefined,
        file: legacyPath,
        symbol: name,
        snippet: sourceSnippet,
        targetPath: normalizeTargetPath(legacyPath),
        targetSymbol: name,
        confidence: 'high',
        details: {
          table: identifierName(propertyOf(classNode.body, 'table')) ?? name.toLowerCase(),
          fillable: literalList(propertyOf(classNode.body, 'fillable')),
          hidden: literalList(propertyOf(classNode.body, 'hidden')),
          casts: literalMap(propertyOf(classNode.body, 'casts')),
          timestamps: propertyOf(classNode.body, 'timestamps') !== undefined,
          softDeletes: usesTrait(classNode.body, 'SoftDeletes'),
        },
      })
    );
    for (const relation of relationCalls(classNode.body)) {
      items.push(
        makeItem({
          id: artifactId('relationship', legacyPath, `${name}::${relation.method}`),
          kind: 'relationship',
          legacyPath,
          file: legacyPath,
          symbol: `${name}::${relation.method}`,
          targetPath: normalizeTargetPath(legacyPath),
          targetSymbol: relation.method,
          confidence: 'high',
          details: { relation: relation.helper, method: relation.method, related: relation.related },
        })
      );
    }
  }
  return items;
};

export const isModelFile = (parsed: ParsedSource): boolean => {
  let found = false;
  walk(parsed.ast, (node) => {
    if (isNode(node) && node.kind === 'class' && isEloquentClass(node)) found = true;
  });
  return found;
};
