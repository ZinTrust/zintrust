import { identifierName, isNode, kindOf, nodeList, snippetOf, staticCallName, stringValue, walk } from '../php/ast.js';
import { makeItem, normalizeTargetPath } from '../item.js';
import type { ManifestItem, ParsedSource } from '../types.js';

const COLUMN_TYPES: readonly string[] = Object.freeze([
  'id',
  'string',
  'integer',
  'bigInteger',
  'unsignedBigInteger',
  'foreignId',
  'boolean',
  'text',
  'longText',
  'timestamp',
  'timestamps',
  'uuid',
  'json',
  'decimal',
  'float',
  'double',
  'date',
  'dateTime',
  'char',
  'enum',
  'softDeletes',
  'rememberToken',
]);

const index = (column: ReturnType<typeof kindOf>, name: string): string | undefined => {
  let found: string | undefined;
  walk(column ?? { kind: 'none' }, (node) => {
    if (node.kind !== 'call') return;
    const lookup = kindOf(node.what, 'propertylookup');
    if (lookup === undefined) return;
    const method = identifierName(lookup.offset);
    if (method === 'unique' || method === 'index' || method === 'primary') found = method;
  });
  return found === undefined ? undefined : `${name}:${found}`;
};

const columnsOf = (closure: ReturnType<typeof kindOf>): Array<Record<string, unknown>> => {
  const columns: Array<Record<string, unknown>> = [];
  if (closure === undefined) return columns;
  walk(closure, (node) => {
    if (node.kind !== 'call') return;
    const lookup = kindOf(node.what, 'propertylookup');
    if (lookup === undefined || identifierName(lookup.offset) === undefined) return;
    const type = identifierName(lookup.offset) ?? '';
    if (!COLUMN_TYPES.includes(type)) return;
    const first = nodeList(node.arguments)[0];
    columns.push({
      type,
      name: stringValue(first) ?? type,
      index: index(node, type),
    });
  });
  return columns;
};

export const extractMigrations = (parsed: ParsedSource): ManifestItem[] => {
  const items: ManifestItem[] = [];
  walk(parsed.ast, (node) => {
    if (node.kind !== 'call') return;
    const call = staticCallName(node);
    if (call === undefined || call.class !== 'Schema') return;
    if (call.method !== 'create' && call.method !== 'table') return;
    const args = nodeList(node.arguments);
    const table = stringValue(args[0]) ?? 'unknown';
    const closure = kindOf(args[1], 'closure');
    const line = node.loc?.start.line ?? 0;
    items.push(
      makeItem({
        id: `migration:${table}:${parsed.file}:${line}`,
        kind: 'migration',
        legacyPath: parsed.file,
        file: parsed.file,
        symbol: table,
        snippet: snippetOf(node, parsed.source),
        targetPath: normalizeTargetPath(parsed.file),
        targetSymbol: table,
        confidence: closure === undefined ? 'medium' : 'high',
        warnings: closure === undefined ? ['Schema call has no closure; inspect manually'] : [],
        details: {
          operation: call.method,
          table,
          columns: columnsOf(closure),
          anonymousClass: isNode(parsed.ast) && parsed.file.includes('migrations/'),
        },
      })
    );
  });
  return items;
};
