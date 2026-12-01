import { identifierName, kindOf, nodeList, snippetOf, staticCallName, stringValue, walk } from '../php/ast.js';
import { makeItem } from '../item.js';
import type { ManifestItem, ParsedSource } from '../types.js';

const HTTP_METHODS: readonly string[] = ['get', 'post', 'put', 'patch', 'delete', 'options', 'any'];
const RESOURCE_METHODS: readonly string[] = ['resource', 'apiResource'];

const arrayOptions = (node: unknown): Record<string, string[]> => {
  const array = kindOf(node, 'array');
  if (array === undefined) return {};
  const options: Record<string, string[]> = {};
  for (const item of nodeList(array.items)) {
    const entry = kindOf(item, 'entry');
    if (entry === undefined) continue;
    const key = stringValue(entry.key) ?? identifierName(entry.key);
    if (key === undefined) continue;
    const valueNode = entry.value;
    const inner = kindOf(valueNode, 'array');
    if (inner !== undefined) {
      options[key] = nodeList(inner.items).flatMap((child) => {
        const actual = kindOf(child, 'entry')?.value ?? child;
        const text = identifierName(actual);
        return text === undefined ? [] : [text];
      });
      continue;
    }
    const text = identifierName(valueNode);
    if (text !== undefined) options[key] = [text];
  }
  return options;
};

const stringsIn = (node: unknown): string[] => {
  const array = kindOf(node, 'array');
  if (array === undefined) {
    const text = stringValue(node) ?? identifierName(node);
    return text === undefined ? [] : [text];
  }
  return nodeList(array.items).flatMap((item) => {
    const actual = kindOf(item, 'entry')?.value ?? item;
    const text = stringValue(actual) ?? identifierName(actual);
    return text === undefined ? [] : [text];
  });
};

const middlewareByOffset = (ast: ParsedSource['ast']): Map<number, string[]> => {
  const result = new Map<number, string[]>();
  walk(ast, (node) => {
    if (node.kind !== 'call') return;
    const lookup = kindOf(node.what, 'propertylookup');
    if (identifierName(lookup?.offset) !== 'middleware') return;
    const inner = kindOf(lookup?.what, 'call');
    const offset = inner?.loc?.start.offset;
    if (offset === undefined) return;
    result.set(
      offset,
      nodeList(node.arguments).flatMap((arg) => {
        const named = arrayOptions(arg).middleware;
        return named === undefined ? stringsIn(arg) : named;
      })
    );
  });
  return result;
};

type RouteCall = { class: string; method: string };

const makeRouteItem = (
  parsed: ParsedSource,
  node: ParsedSource['ast'],
  call: RouteCall,
  args: ParsedSource['ast'][],
  middleware: string[]
): ManifestItem => {
  const first = args[0];
  const uri = stringValue(first) ?? identifierName(first) ?? '/';
  const line = node.loc?.start.line ?? 0;
  const verb = call.method.toUpperCase();
  const resource = RESOURCE_METHODS.includes(call.method);
  return makeItem({
    id: `route:${verb}:${uri}:${parsed.file}:${line}`,
    kind: 'route',
    legacyPath: parsed.file,
    file: parsed.file,
    symbol: `${verb} ${uri}`,
    snippet: snippetOf(node, parsed.source),
    targetPath: 'routes/api.ts',
    targetSymbol: `${verb.toLowerCase()}${uri.replace(/[^a-zA-Z0-9]/g, '_')}`,
    confidence: 'high',
    warnings: resource ? ['Resource expands to several routes; review actions'] : [],
    details: { verb, uri, middleware, resource },
  });
};

export const extractRoutes = (parsed: ParsedSource): ManifestItem[] => {
  const items: ManifestItem[] = [];
  const chained = middlewareByOffset(parsed.ast);
  walk(parsed.ast, (node) => {
    if (node.kind !== 'call') return;
    const call = staticCallName(node);
    if (call === undefined || call.class !== 'Route') return;
    if (!HTTP_METHODS.includes(call.method) && !RESOURCE_METHODS.includes(call.method)) return;
    const args = nodeList(node.arguments);
    const options = arrayOptions(args[args.length - 1]);
    const offset = node.loc?.start.offset ?? -1;
    const middleware = [...(chained.get(offset) ?? []), ...(options.middleware ?? [])];
    items.push(makeRouteItem(parsed, node, call, args, middleware));
  });
  return items;
};
