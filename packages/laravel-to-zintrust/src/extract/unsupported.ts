import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isNode } from '../php/ast.js';
import type { ManualDecision, ParsedSource } from '../types.js';

const TRACKED_PACKAGES: ReadonlyArray<{ package: string; reason: string }> = Object.freeze([
  { package: 'laravel/passport', reason: 'Passport OAuth server has no direct ZinTrust counterpart' },
  { package: 'laravel/sanctum', reason: 'Sanctum tokens map to JwtManager but semantics need review' },
  { package: 'laravel/fortify', reason: 'Fortify auth scaffolding needs manual feature mapping' },
  { package: 'pragmarx/google2fa', reason: '2FA needs manual MFA flow mapping' },
  { package: 'laravel/horizon', reason: 'Horizon dashboards map only to best-effort queue monitoring' },
  { package: 'laravel/pulse', reason: 'Pulse metrics need a best-effort monitoring adapter and manual review' },
  { package: 'laravel/telescope', reason: 'Telescope tracing has no direct ZinTrust dashboard counterpart' },
  { package: 'beyondcode/laravel-websockets', reason: 'Websocket server needs manual transport decision' },
  { package: 'laravel/ai', reason: 'Laravel AI SDK has no ZinTrust counterpart yet' },
]);

const VECTOR_MARKERS: readonly string[] = Object.freeze([
  'vectorSearch',
  'similaritySearch',
  'embedding',
]);

const ATTRIBUTE_NAMES: readonly string[] = Object.freeze([
  'Middleware',
  'Authorize',
  'Tries',
  'Backoff',
  'Timeout',
  'FailOnTimeout',
]);

const readComposerRequirements = (root: string): Record<string, string> => {
  const file = path.join(root, 'composer.json');
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown as { require?: Record<string, string> };
    return parsed.require ?? {};
  } catch {
    return {};
  }
};

export const findUnsupported = (root: string, parsedFiles: ParsedSource[]): ManualDecision[] => {
  const decisions: ManualDecision[] = [];
  const requirements = readComposerRequirements(root);
  for (const entry of TRACKED_PACKAGES) {
    const constraint = requirements[entry.package];
    if (constraint === undefined) continue;
    decisions.push({
      id: `package:${entry.package}`,
      reason: entry.reason,
      detail: `${entry.package} ${constraint}`,
    });
  }
  for (const parsed of parsedFiles) {
    const seen = new Set<string>();
    const visit = (node: unknown): void => {
      if (!isNode(node)) return;
      if (node.kind === 'attribute' && typeof node.name === 'string') {
        const short = node.name.split('\\').pop() ?? node.name;
        if (ATTRIBUTE_NAMES.includes(short) && !seen.has(short)) {
          seen.add(short);
          decisions.push({
            id: `attribute:${short}:${parsed.file}`,
            reason: `Laravel 13 attribute #[${short}] has no automatic ZinTrust mapping`,
            file: parsed.file,
            detail: `#[${short}]`,
          });
        }
      }
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) {
          for (const child of value) visit(child);
        } else {
          visit(value);
        }
      }
    };
    visit(parsed.ast);
    for (const marker of VECTOR_MARKERS) {
      const pattern = new RegExp(`\\b${marker}\\s*\\(`, 'i');
      if (pattern.test(parsed.source)) {
        decisions.push({
          id: `vector-search:${parsed.file}`,
          reason: `Laravel AI/vector construct ${marker} has no ZinTrust counterpart yet`,
          file: parsed.file,
          detail: marker,
        });
      }
    }
  }
  return decisions;
};
