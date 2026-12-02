import { emittedFile, reviewHeader } from './header.js';
import { preflightTarget, writeGenerated } from './target.js';
import type { GenerationResult } from './index.js';
import { makeItem } from '../item.js';
import type { Manifest, ManifestItem } from '../types.js';

const AUTH_PACKAGES: readonly string[] = Object.freeze([
  'laravel/passport',
  'laravel/sanctum',
  'laravel/fortify',
  'pragmarx/google2fa',
]);

const SETUP_PATH = 'app/Auth/AuthSetup.ts';

const setupItem = (): ManifestItem =>
  makeItem({
    id: 'auth:setup',
    kind: 'auth',
    legacyPath: 'config/auth.php',
    file: 'config/auth.php',
    symbol: 'AuthSetup',
    targetPath: SETUP_PATH,
    targetSymbol: 'AuthSetup',
    confidence: 'low',
    warnings: [
      'JWT/bulletproof primitives are a starting point; provider-specific flows need a human decision',
    ],
  });

const renderSetup = (): string => {
  const body = [
    "import { ErrorFactory, JwtManager, Logger } from '@zintrust/core';",
    '',
    'export const authMiddlewareKeys = Object.freeze({',
    "  bearer: 'jwt',",
    "  bulletproof: 'bulletproof',",
    '});',
    '',
    'export const AuthSetup = Object.freeze({',
    '  async issueAccessToken(userId: string, ttlSeconds = 3600): Promise<string> {',
    "    if (userId.trim() === '') throw ErrorFactory.createUnauthorizedError('User id is required');",
    '    const token = await JwtManager.signAccessToken({ sub: userId }, ttlSeconds);',
    "    Logger.debug('Access token issued');",
    '    return token;',
    '  },',
    '});',
    '',
    'export default AuthSetup;',
  ].join('\n');
  return emittedFile(reviewHeader({ item: setupItem(), target: SETUP_PATH }), body);
};

const renderPolicy = (item: ManifestItem): string => {
  const name = (item.target.symbol ?? 'Policy').replace(/[^A-Za-z0-9_]/g, '');
  const body = [
    "import { ErrorFactory } from '@zintrust/core';",
    '',
    `export const ${name} = Object.freeze({`,
    '  authorize(): boolean {',
    "    throw ErrorFactory.createForbiddenError('Policy check needs manual implementation');",
    '  },',
    '});',
  ].join('\n');
  return emittedFile(reviewHeader({ item, target: item.target.path }), body);
};

const authDecisionIds = (manifest: Manifest): string[] =>
  manifest.manualDecisions
    .filter((decision) => AUTH_PACKAGES.some((pkg) => decision.id === `package:${pkg}`))
    .map((decision) => decision.id);

const hasAuthSignal = (manifest: Manifest): boolean =>
  manifest.items.some(
    (item) => item.kind === 'auth' || item.legacyPath === 'config/auth.php'
  ) || authDecisionIds(manifest).length > 0;

/** Generate JWT/bulletproof setup and policy review stubs, with explicit auth-package decisions. */
export const generateAuthAndPolicies = (
  manifest: Manifest,
  targetPath: string,
  overwrite: boolean
): GenerationResult => {
  const result: GenerationResult = { written: [], skipped: [], needsReview: [], errors: [] };
  const root = preflightTarget(targetPath, manifest.source.root).root;
  if (hasAuthSignal(manifest)) {
    const outcome = writeGenerated(root, SETUP_PATH, renderSetup(), overwrite);
    if (outcome.status === 'skipped') result.skipped.push(SETUP_PATH);
    else result.written.push(SETUP_PATH);
    result.needsReview.push({
      file: SETUP_PATH,
      mapping: setupItem().mapping,
      warnings: setupItem().warnings,
    });
  }
  for (const item of manifest.items.filter((entry) => entry.kind === 'policy')) {
    const outcome = writeGenerated(root, item.target.path, renderPolicy(item), overwrite);
    if (outcome.status === 'skipped') {
      result.skipped.push(item.target.path);
      continue;
    }
    result.written.push(item.target.path);
    result.needsReview.push({ file: item.target.path, mapping: item.mapping, warnings: item.warnings });
  }
  for (const id of authDecisionIds(manifest)) {
    const decision = manifest.manualDecisions.find((entry) => entry.id === id);
    if (decision === undefined) continue;
    const resolution = manifest.reviews?.[id] ?? decision.resolution;
    result.needsReview.push({
      file: id,
      mapping: decision.reason,
      warnings: [decision.detail, resolution === undefined ? 'NEEDS REVIEW: unresolved auth decision' : `Resolved: ${resolution}`],
    });
  }
  return result;
};
