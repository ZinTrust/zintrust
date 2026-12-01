import { identifierName, kindOf, nodeList, snippetOf, type PhpNode } from '../php/ast.js';
import { artifactId, makeItem, normalizeTargetPath } from '../item.js';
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

const propertyValue = (classNode: PhpNode, name: string): unknown => {
  for (const member of nodeList(classNode.body)) {
    const statement = kindOf(member, 'propertystatement');
    if (statement === undefined) continue;
    for (const prop of nodeList(statement.properties)) {
      if (identifierName(prop.name) === name) return prop.value;
    }
  }
  return undefined;
};

const numericLiteral = (value: unknown): number | undefined => {
  const node = kindOf(value, 'number');
  if (node === undefined) return undefined;
  const raw = node.value;
  let parsed = Number.NaN;
  if (typeof raw === 'number') parsed = raw;
  else if (typeof raw === 'string') parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const classNodes = (parsed: ParsedSource): PhpNode[] =>
  nodeList(parsed.ast.children).flatMap((child) =>
    child.kind === 'namespace' ? nodeList(child.children) : [child]
  );

export const extractJobs = (parsed: ParsedSource): ManifestItem[] => {
  const items: ManifestItem[] = [];
  for (const classNode of classNodes(parsed)) {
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
        id: artifactId('job', parsed.file, name),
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
          tries: numericLiteral(propertyValue(classNode, 'tries')),
          timeout: numericLiteral(propertyValue(classNode, 'timeout')),
          queueHints: interfaces.filter((item) => item !== 'ShouldQueue'),
        },
      })
    );
  }
  return items;
};
