import {
  identifierName,
  kindOf,
  nodeList,
  snippetOf,
  staticCallName,
  stringValue,
  walk,
} from '../php/ast.js';
import { makeItem } from '../item.js';
import type { ManifestItem, ParsedSource } from '../types.js';

const FREQUENCIES: readonly string[] = Object.freeze([
  'everyMinute',
  'everyFiveMinutes',
  'hourly',
  'daily',
  'dailyAt',
  'weekly',
  'monthly',
  'yearly',
  'everyDay',
]);
const SCHEDULE_METHODS: readonly string[] = Object.freeze(['command', 'call', 'job', 'exec']);

const scheduleCalls = (ast: ParsedSource['ast']): Map<number, string[]> => {
  const result = new Map<number, string[]>();
  walk(ast, (node) => {
    if (node.kind !== 'call') return;
    const lookup = kindOf(node.what, 'propertylookup');
    const frequency = identifierName(lookup?.offset);
    if (frequency === undefined || !FREQUENCIES.includes(frequency)) return;
    const inner = kindOf(lookup?.what, 'call');
    const offset = inner?.loc?.start.offset;
    if (offset === undefined) return;
    result.set(offset, [...(result.get(offset) ?? []), frequency]);
  });
  return result;
};

const isScheduleCall = (node: ParsedSource['ast']): string | undefined => {
  const lookup = kindOf(node.what, 'propertylookup');
  const variableMethod = identifierName(lookup?.offset);
  const variable = kindOf(lookup?.what, 'variable');
  const staticInfo = staticCallName(node);
  if (staticInfo?.class === 'Schedule') return staticInfo.method;
  if (identifierName(variable?.name) === 'schedule') return variableMethod;
  return undefined;
};

const recordSchedule = (
  items: ManifestItem[],
  parsed: ParsedSource,
  node: ParsedSource['ast'],
  frequencies: Map<number, string[]>
): void => {
  const method = isScheduleCall(node);
  if (method === undefined || !SCHEDULE_METHODS.includes(method)) return;
  const args = nodeList(node.arguments);
  const expression = stringValue(args[0]) ?? identifierName(args[0]) ?? 'unknown';
  const offset = node.loc?.start.offset ?? -1;
  const line = node.loc?.start.line ?? 0;
  items.push(
    makeItem({
      id: `schedule:${expression}:${parsed.file}:${line}`,
      kind: 'schedule',
      legacyPath: parsed.file,
      file: parsed.file,
      symbol: expression,
      snippet: snippetOf(node, parsed.source),
      targetPath: 'app/Schedules/Schedule.ts',
      targetSymbol: expression.replace(/[^a-zA-Z0-9]/g, '_'),
      confidence: 'medium',
      details: { expression, method, frequency: frequencies.get(offset) ?? ['unspecified'] },
    })
  );
};

export const extractSchedules = (parsed: ParsedSource): ManifestItem[] => {
  const items: ManifestItem[] = [];
  const frequencies = scheduleCalls(parsed.ast);
  walk(parsed.ast, (node) => {
    if (node.kind === 'call') recordSchedule(items, parsed, node, frequencies);
  });
  return items;
};
