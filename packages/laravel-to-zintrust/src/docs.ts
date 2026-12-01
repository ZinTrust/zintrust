import type { ArtifactKind } from './types.js';

/** Single source of truth for doc slugs used by mapping output and by the docs MCP mirror. */
export const DOC_SLUGS: readonly string[] = Object.freeze([
  'getting-started',
  'installation',
  'models',
  'orm-advanced-relationships',
  'migrations',
  'routing',
  'controllers',
  'middleware',
  'validation',
  'request-typing-and-validation',
  'queue',
  'queue-prevention-mechanisms',
  'scheduling',
  'notification',
  'mail',
  'broadcast',
  'storage',
  'authentication',
  'bulletproof-auth',
  'plug-and-play-auth-login',
  'events',
  'cache',
  'configuration',
  'cli-reference',
  'plugins',
]);

export interface MappingInfo {
  explanation: string;
  slugs: readonly string[];
}

export const MAPPINGS: Readonly<Record<ArtifactKind, MappingInfo>> = Object.freeze({
  model: {
    explanation: 'Eloquent model becomes a Model.define(...) module with fillable, hidden, casts and timestamps.',
    slugs: ['models'],
  },
  relationship: {
    explanation: 'Eloquent relation helper becomes an IModel relationship method on the model methods object.',
    slugs: ['models', 'orm-advanced-relationships'],
  },
  migration: {
    explanation: 'Schema::create/table becomes a TypeScript migration in database/migrations using ZinTrust column helpers.',
    slugs: ['migrations'],
  },
  route: {
    explanation: 'Route facade call becomes Router.get/post/... in routes/api.ts with named middleware keys.',
    slugs: ['routing'],
  },
  controller: {
    explanation: 'Controller class becomes a factory function returning Object.freeze({...}) with Web Request/Response handlers.',
    slugs: ['controllers'],
  },
  middleware: {
    explanation: 'Middleware alias becomes a named key registered in config/middleware.ts.',
    slugs: ['middleware'],
  },
  formRequest: {
    explanation: 'FormRequest rules become Schema.create() + Validator, with 422 errors and getValidatedBody(req).',
    slugs: ['validation', 'request-typing-and-validation'],
  },
  job: {
    explanation: 'ShouldQueue job becomes Queue.enqueue plus an app/Workers handler; duplication/overlap rules need manual review.',
    slugs: ['queue', 'queue-prevention-mechanisms'],
  },
  schedule: {
    explanation: 'Kernel::schedule entry becomes an app/Schedules definition using the built-in scheduler.',
    slugs: ['scheduling'],
  },
  policy: {
    explanation: 'Policy/gate becomes service-level authorization plus a middleware key; decisions need manual review.',
    slugs: ['authentication', 'middleware'],
  },
  event: {
    explanation: 'Event class becomes a typed event payload used with the event/broadcast primitives.',
    slugs: ['events', 'broadcast'],
  },
  listener: {
    explanation: 'Listener becomes a registered handler function; queue side effects need manual review.',
    slugs: ['events', 'queue'],
  },
  notification: {
    explanation: 'Notification becomes Notification.send with a reviewed channel mapping.',
    slugs: ['notification'],
  },
  mail: {
    explanation: 'Mailable becomes Mail.send plus a mail template.',
    slugs: ['mail'],
  },
  broadcast: {
    explanation: 'Broadcast event becomes Broadcast.publish or publishLater.',
    slugs: ['broadcast'],
  },
  provider: {
    explanation: 'Service provider becomes config and plugin registration; bindings need manual review.',
    slugs: ['configuration', 'plugins'],
  },
  config: {
    explanation: 'Laravel config entry becomes config/*.ts using Env accessors; secrets stay out of source.',
    slugs: ['configuration', 'cli-reference'],
  },
  auth: {
    explanation: 'Auth setup becomes JwtManager/LoginFlow plus auth/jwt/bulletproof middleware; provider specifics need manual review.',
    slugs: ['authentication', 'bulletproof-auth', 'plug-and-play-auth-login'],
  },
});

export const docUrl = (slug: string): string => `https://zintrust.com/${slug}`;

export const CLI_COMMANDS: Readonly<Record<string, string>> = Object.freeze({
  'start node': 'zin s',
  'start workers': 'zin s --wg',
  'list routes': 'zin routes --json',
  'list schedule': 'zin schedule:list --json',
  'run qa': 'zin qa',
  'add postgres': 'zin add db:postgres',
  'add sqlite': 'zin add db:sqlite',
  'add redis queue': 'zin add driver:queue-redis',
  'add redis cache': 'zin plugin install driver:cache-redis',
  'add s3 storage': 'zin add driver:storage-s3',
  'add r2 storage': 'zin add driver:storage-r2',
  'add mail smtp': 'zin add driver:mail-smtp',
  'migrate data to d1': 'zin migrate-to-d1',
});
