export interface PhpPosition {
  line: number;
  column: number;
  offset: number;
}

export interface PhpLocation {
  start: PhpPosition;
  end: PhpPosition;
}

/** Structural view of a php-parser AST node. Only fields used by the analyzer are declared. */
export interface PhpNode {
  kind: string;
  loc?: PhpLocation;
  name?: unknown;
  value?: unknown;
  raw?: unknown;
  body?: unknown;
  children?: unknown;
  expression?: unknown;
  expr?: unknown;
  what?: unknown;
  offset?: unknown;
  arguments?: unknown;
  items?: unknown;
  properties?: unknown;
  extends?: unknown;
  implements?: unknown;
  attrGroups?: unknown;
  traits?: unknown;
  left?: unknown;
  right?: unknown;
  key?: unknown;
  isAnonymous?: boolean;
}

export const isNode = (value: unknown): value is PhpNode => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return typeof (value as { kind?: unknown }).kind === 'string';
};

export const nodeList = (value: unknown): PhpNode[] => {
  if (Array.isArray(value)) return value.filter(isNode);
  return [];
};

export const kindOf = (value: unknown, kind: string): PhpNode | undefined => {
  if (isNode(value) && value.kind === kind) return value;
  return undefined;
};

export const identifierName = (value: unknown): string | undefined => {
  if (typeof value === 'string') return value;
  const node = kindOf(value, 'identifier');
  if (node !== undefined) return typeof node.name === 'string' ? node.name : undefined;
  const nameNode = kindOf(value, 'name');
  if (nameNode !== undefined) return typeof nameNode.name === 'string' ? nameNode.name : undefined;
  const stringNode = kindOf(value, 'string');
  if (stringNode !== undefined) {
    return typeof stringNode.value === 'string' ? stringNode.value : undefined;
  }
  return undefined;
};

export const stringValue = (value: unknown): string | undefined => {
  const node = kindOf(value, 'string');
  if (node === undefined) return undefined;
  return typeof node.value === 'string' ? node.value : undefined;
};

export const staticCallName = (node: PhpNode): { class: string; method: string } | undefined => {
  const target = kindOf(node, 'call')?.what ?? node;
  const lookup = kindOf(target, 'staticlookup');
  if (lookup === undefined) return undefined;
  const className = identifierName(lookup.what);
  const method = identifierName(lookup.offset);
  if (className === undefined || method === undefined) return undefined;
  return { class: className, method };
};

export const methodName = (node: PhpNode): string | undefined => {
  const lookup = kindOf(node.what, 'propertylookup');
  if (lookup === undefined) return undefined;
  return identifierName(lookup.offset);
};

export const walk = (node: PhpNode, visit: (visited: PhpNode) => void): void => {
  visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'loc') continue;
    if (isNode(value)) {
      walk(value, visit);
      continue;
    }
    if (Array.isArray(value)) {
      for (const child of value) {
        if (isNode(child)) walk(child, visit);
      }
    }
  }
};

export const snippetOf = (node: PhpNode, source: string): string => {
  const location = node.loc;
  if (location === undefined) return '';
  const lines = source.split('\n');
  const from = Math.max(0, location.start.line - 1);
  const to = Math.min(lines.length, location.end.line);
  return lines.slice(from, to).join('\n').slice(0, 600);
};
