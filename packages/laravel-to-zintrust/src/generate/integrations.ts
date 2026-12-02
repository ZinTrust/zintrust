import { emittedFile, reviewHeader } from './header.js';
import { preflightTarget, writeGenerated } from './target.js';
import type { ArtifactKind, Manifest } from '../types.js';
import type { GenerationResult } from './index.js';

type Kind = Extract<ArtifactKind, 'policy' | 'event' | 'listener' | 'notification' | 'mail' | 'broadcast'>;

const STUBS: Readonly<Record<Kind, { imports: string[]; body: (name: string) => string }>> = Object.freeze({
  policy: {
    imports: ["import { ErrorFactory } from '@zintrust/core';"],
    body: (name) =>
      [
        `export const ${name}Policy = Object.freeze({`,
        '  authorize(): boolean {',
        "    throw ErrorFactory.createForbiddenError('Policy check needs manual implementation');",
        '  },',
        '});',
      ].join('\n'),
  },
  event: {
    imports: [],
    body: (name) =>
      [
        `export const ${name}Event = Object.freeze({`,
        '  create(payload: Record<string, unknown>): Readonly<{ name: string; payload: Record<string, unknown> }> {',
        `    return Object.freeze({ name: ${JSON.stringify(name)}, payload });`,
        '  },',
        '});',
      ].join('\n'),
  },
  listener: {
    imports: ["import { Logger } from '@zintrust/core';"],
    body: (name) =>
      [
        `export const ${name}Listener = Object.freeze({`,
        '  handle(payload: unknown): void {',
        '    Logger.debug(\'listener payload\', { payload });',
        '  },',
        '});',
      ].join('\n'),
  },
  notification: {
    imports: ["import { Notification } from '@zintrust/core';"],
    body: (name) =>
      [
        `export const ${name}Notification = Object.freeze({`,
        '  async send(to: string, message: string): Promise<void> {',
        '    await Notification.send(to, message);',
        '  },',
        '});',
      ].join('\n'),
  },
  mail: {
    imports: ["import { Mail } from '@zintrust/core';"],
    body: (name) =>
      [
        `export const ${name}Mail = Object.freeze({`,
        '  async send(to: string, subject: string, text: string): Promise<void> {',
        '    await Mail.send({ to, subject, text });',
        '  },',
        '});',
      ].join('\n'),
  },
  broadcast: {
    imports: ["import { Broadcast } from '@zintrust/core';"],
    body: (name) =>
      [
        `export const ${name}Broadcast = Object.freeze({`,
        '  publish(channel: string, payload: unknown): void {',
        '    Broadcast.publish(channel, payload);',
        '  },',
        '});',
      ].join('\n'),
  },
});

const DIRECTORIES: Readonly<Record<Kind, string>> = Object.freeze({
  policy: 'app/Policies',
  event: 'app/Events',
  listener: 'app/Listeners',
  notification: 'app/Notifications',
  mail: 'app/Mail',
  broadcast: 'app/Broadcast',
});

const supported = (kind: string): kind is Kind => kind in STUBS;

/** Generate review stubs for Laravel artifacts that cannot be translated mechanically. */
export const generateIntegrations = (
  manifest: Manifest,
  targetPath: string,
  overwrite: boolean
): GenerationResult => {
  const root = preflightTarget(targetPath, manifest.source.root).root;
  const result: GenerationResult = { written: [], skipped: [], needsReview: [], errors: [] };
  for (const item of manifest.items) {
    if (!supported(item.kind)) continue;
    const name = (item.target.symbol ?? 'Integration').replace(/[^A-Za-z0-9_]/g, '');
    const stub = STUBS[item.kind];
    const relative = `${DIRECTORIES[item.kind]}/${name}.ts`;
    const body = [...stub.imports, '', stub.body(name)].join('\n');
    const content = emittedFile(reviewHeader({ item, target: relative }), body);
    const outcome = writeGenerated(root, relative, content, overwrite);
    if (outcome.status === 'skipped') {
      result.skipped.push(relative);
      continue;
    }
    result.written.push(relative);
    result.needsReview.push({ file: relative, mapping: item.mapping, warnings: item.warnings });
  }
  for (const decision of manifest.manualDecisions) {
    result.needsReview.push({
      file: decision.file ?? decision.id,
      mapping: decision.reason,
      warnings: [decision.detail],
    });
  }
  return result;
};
