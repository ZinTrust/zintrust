import { identifierName, kindOf, nodeList, snippetOf } from '../php/ast.js';
import { makeItem, normalizeTargetPath } from '../item.js';
import type { ManifestItem, ParsedSource } from '../types.js';

const shortName = (value: string | undefined): string | undefined => {
  if (value === undefined) return undefined;
  const parts = value.split('\\');
  return parts[parts.length - 1];
};

const implementsList = (node: ReturnType<typeof kindOf>): string[] =>
  nodeList(node?.implements).flatMap((item) => {
    const name = shortName(identifierName(item));
    return name === undefined ? [] : [name];
  });

const bodyOf = (node: ReturnType<typeof kindOf>): unknown => {
  const members = nodeList(node?.body);
  for (const member of members) {
    const statement = kindOf(member, 'propertystatement');
    if (statement === undefined) continue;
    for (const prop of nodeList(statement.properties)) {
      if (identifierName(prop.name) === 'tries' || identifierName(prop.name) === 'timeout') {
        return prop.value;
      }
    }
  }
  return undefined;
};

export const extractJobs = (parsed: ParsedSource): ManifestItem[] => {
  const items: ManifestItem[] = [];
  for (const classNode of nodeList(parsed.ast.children)) {
    if (classNode.kind !== 'class') continue;
    const interfaces = implementsList(classNode);
    if (!interfaces.includes('ShouldQueue')) continue;
    const name = identifierName(classNode.name) ?? 'UnknownJob';
    const warnings: string[] = [];
    if (interfaces.includes('ShouldBeUnique')) warnings.push('ShouldBeUnique needs manual uniqueness mapping');
    if (interfaces.includes('ShouldBeUniqueUntilProcessing')) {
      warnings.push('ShouldBeUniqueUntilProcessing needs manual uniqueness mapping');
    }
    items.push(
      makeItem({
        id: `job:${name}`,
        kind: 'job',
        legacyPath: parsed.file,
        file: parsed.file,
        symbol: name,
        snippet: snippetOf(classNode, parsed.source),
        targetPath: normalizeTargetPath(parsed.file),
        targetSymbol: name,
        confidence: 'medium',
        warnings,
        details: {
          interfaces,
          tries: identifierName(bodyOf(classNode)) ?? undefined,
          queueHints: interfaces.filter((item) => item !== 'ShouldQueue'),
        },
      })
    );
  }
  return items;
};
