import {
  identifierName,
  isNode,
  kindOf,
  nodeList,
  snippetOf,
  staticCallName,
  stringValue,
  walk,
  type PhpNode,
} from '../php/ast.js';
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

const MODIFIERS = new Set(['unique', 'index', 'primary']);

const methodNameOf = (node: PhpNode): string | undefined => {
  const lookup = kindOf(node.what, 'propertylookup');
  if (lookup === undefined) return undefined;
  return identifierName(lookup.offset);
};

/** Walk a fluent chain (`string(...)->nullable()->unique()`) back to the column call. */
const baseColumnCall = (value: unknown): PhpNode | undefined => {
  let current: unknown = value;
  const seen = new Set<unknown>();
  while (isNode(current) && !seen.has(current)) {
    seen.add(current);
    if (current.kind !== 'call') return undefined;
    const method = methodNameOf(current);
    if (method !== undefined && COLUMN_TYPES.includes(method)) return current;
    current = kindOf(current.what, 'propertylookup')?.what;
  }
  return undefined;
};

const columnsOf = (closure: ReturnType<typeof kindOf>): Array<Record<string, unknown>> => {
  const columns: Array<Record<string, unknown>> = [];
  const recorded = new Map<PhpNode, Record<string, unknown>>();
  if (closure === undefined) return columns;
  const record = (node: PhpNode, modifier?: string): void => {
    const type = methodNameOf(node) ?? '';
    const existing = recorded.get(node);
    if (existing !== undefined) {
      if (modifier !== undefined) existing.index = `${type}:${modifier}`;
      return;
    }
    const first = nodeList(node.arguments)[0];
    const column: Record<string, unknown> = {
      type,
      name: stringValue(first) ?? type,
    };
    if (modifier !== undefined) column.index = `${type}:${modifier}`;
    recorded.set(node, column);
    columns.push(column);
  };
  walk(closure, (node) => {
    if (node.kind !== 'call') return;
    const method = methodNameOf(node);
    if (method === undefined) return;
    if (COLUMN_TYPES.includes(method)) {
      record(node);
      return;
    }
    if (!MODIFIERS.has(method)) return;
    const base = baseColumnCall(kindOf(node.what, 'propertylookup')?.what);
    if (base !== undefined) record(base, method);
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
