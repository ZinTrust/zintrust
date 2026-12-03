import type { ManifestItem } from '../types.js';
import { emittedFile, reviewHeader } from './header.js';
import { uriHasParameters, zinUri } from '../uri.js';

const toIdent = (value: string): string => {
  const cleaned = value.replace(/[^A-Za-z0-9_]/g, '_');
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `_${cleaned}`;
};

const literal = (value: string): string => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const middlewareMap: Readonly<Record<string, string>> = Object.freeze({
  auth: 'auth',
  jwt: 'jwt',
  csrf: 'csrf',
  throttle: 'rateLimit',
  verified: 'auth',
  sanctuary: 'auth',
  'auth:api': 'auth',
  'auth.basic': 'auth',
  sanitizebody: 'sanitizeBody',
});

const allMiddleware = (item: ManifestItem): string[] => {
  const details = record(item.details);
  const middleware = Array.isArray(details.middleware) ? details.middleware : [];
  return middleware.filter((entry): entry is string => typeof entry === 'string');
};

const handler = (name: string): string => {
  if (name === 'index') {
    return `async function index(_req: IRequest, res: IResponse): Promise<void> {\n  Logger.debug(${literal(`${name} handler`)});\n  res.json({ data: [] });\n}`;
  }
  if (name === 'show') {
    return [
      'async function show(req: IRequest, res: IResponse): Promise<void> {',
      '  const params = req.getParams();',
      "  if (Object.keys(params).length === 0 || Object.values(params).some((value) => value === '')) {",
      "    throw ErrorFactory.createNotFoundError('Resource not found');",
      '  }',
      '  res.json({ data: params });',
      '}',
    ].join('\n');
  }
  const status = name === 'store' ? 201 : 200;
  return [
    `async function ${name}(req: IRequest, res: IResponse): Promise<void> {`,
    `  Logger.info(${literal(`${name} handler`)});`,
    `  res.setStatus(${status}).json({ data: req.body });`,
    '}',
  ].join('\n');
};

export const renderController = (item: ManifestItem, methods: string[]): string => {
  const names = methods.length === 0 ? ['index', 'store', 'show', 'update', 'destroy'] : methods;
  const safe = [...new Set(names.map(toIdent))];
  const body = [
    "import { ErrorFactory, Logger, type IRequest, type IResponse } from '@zintrust/core';",
    '',
    ...safe.map(handler),
    '',
    `export const ${toIdent(item.target.symbol ?? 'Controller')} = Object.freeze({`,
    `  create: () => Object.freeze({ ${safe.join(', ')} }),`,
    '});',
  ].join('\n');
  return emittedFile(reviewHeader({ item, target: item.target.path }), body);
};

const methodFor = (item: ManifestItem): string => {
  const verb = String(record(item.details).verb ?? 'GET');
  const uri = String(record(item.details).uri ?? '');
  if (verb === 'POST') return 'store';
  if (verb === 'PUT' || verb === 'PATCH') return 'update';
  if (verb === 'DELETE') return 'destroy';
  if (uriHasParameters(uri)) return 'show';
  return 'index';
};

const controllerVar = (item: ManifestItem): string => {
  const name = toIdent(item.target.symbol ?? 'Controller');
  return `${name.charAt(0).toLowerCase()}${name.slice(1)}`;
};

const controllerFor = (uri: string, controllers: ManifestItem[]): ManifestItem | undefined => {
  const segment = uri.split('/').filter((part) => part !== '')[0]?.replace(/s$/, '') ?? '';
  return controllers.find((item) =>
    (item.target.symbol ?? '').toLowerCase().includes(segment.toLowerCase())
  );
};

const routeLine = (item: ManifestItem, controllers: ManifestItem[]): string => {
  const details = record(item.details);
  const verb = String(details.verb ?? 'GET').toLowerCase();
  const uri = zinUri(String(details.uri ?? '/'));
  const unknown = allMiddleware(item).filter((entry) => middlewareMap[entry] === undefined);
  const mapped = allMiddleware(item)
    .map((entry) => middlewareMap[entry])
    .filter((entry): entry is string => entry !== undefined);
  const method = methodFor(item);
  const controller = controllerFor(String(details.uri ?? ''), controllers);
  const handlerRef = controller === undefined ? `inline${toIdent(method + uri)}` : `${controllerVar(controller)}.${method}`;
  const options = mapped.length === 0 ? '' : `, { middleware: [${mapped.map(literal).join(', ')}] }`;
  const comments = unknown.map((entry) => `  // NEEDS REVIEW: no ZinTrust middleware key for ${literal(entry)}`).join('\n');
  return `${comments === '' ? '' : `${comments}\n`}  Router.${verb}<MiddlewareKey>(router, ${literal(uri)}, ${handlerRef}${options});`;
};

export const renderRoutes = (routes: ManifestItem[], controllers: ManifestItem[]): string => {
  const controllerImports = [...new Set(controllers.map((item) => toIdent(item.target.symbol ?? 'Controller')))];
  const controllerVars = controllers.map(
    (item) => `  const ${controllerVar(item)} = ${toIdent(item.target.symbol ?? 'Controller')}.create();`
  );
  const inlineHandlers = routes
    .filter((item) => controllerFor(String(record(item.details).uri ?? ''), controllers) === undefined)
    .map((item) => {
      const name = `inline${toIdent(methodFor(item) + String(record(item.details).uri ?? ''))}`;
      return `async function ${name}(_req: IRequest, res: IResponse): Promise<void> {\n  res.json({ data: [] });\n}`;
    });
  const body = [
    "import type { IRouter, IRequest, IResponse, MiddlewareKey } from '@zintrust/core';",
    "import { Router } from '@zintrust/core';",
    ...controllerImports.map((name) => `import { ${name} } from '../app/Controllers/${name}';`),
    '',
    ...inlineHandlers,
    '',
    'export function registerLaravelRoutes(router: IRouter): void {',
    ...controllerVars,
    ...routes.map((item) => routeLine(item, controllers)),
    '}',
  ].join('\n');
  const item: ManifestItem = {
    id: 'routes:api',
    kind: 'route',
    legacyPath: 'routes/api.php',
    source: { file: 'routes/api.php' },
    target: { path: 'routes/laravel.ts' },
    mapping: 'Laravel routes become Router calls in routes/laravel.ts with named middleware keys',
    confidence: 'medium',
    warnings: [],
    docs: [],
  };
  return emittedFile(reviewHeader({ item, target: 'routes/laravel.ts' }), body);
};

export const renderJob = (item: ManifestItem): string => {
  const name = toIdent((item.target.symbol ?? 'Job').replace(/Job$/, ''));
  const queue = name.charAt(0).toLowerCase() + name.slice(1);
  const body = [
    "import { Queue } from '@zintrust/core';",
    '',
    `export const ${name}Job = Object.freeze({`,
    `  enqueue(payload: Record<string, unknown>): Promise<string> {`,
    `    return Queue.enqueue(${literal(queue)}, payload);`,
    '  },',
    '});',
  ].join('\n');
  return emittedFile(reviewHeader({ item, target: item.target.path }), body);
};

export const renderWorker = (item: ManifestItem): string => {
  const name = toIdent((item.target.symbol ?? 'Job').replace(/Job$/, ''));
  const queue = name.charAt(0).toLowerCase() + name.slice(1);
  const workerName = `${queue}Worker.ts`;
  const body = [
    "import { Logger } from '@zintrust/core';",
    '',
    'export const workerDefinition = Object.freeze({',
    `  name: ${literal(queue)},`,
    `  queueName: ${literal(queue)},`,
    "  version: '1.0.0',",
    '  autoStart: true,',
    '  activeStatus: true,',
    '  concurrency: 1,',
    `  processorSpec: ${literal(`app/Workers/${workerName}`)},`,
    '});',
    '',
    'export async function ZinTrustProcessor(payload: unknown): Promise<void> {',
    `  Logger.info(${literal(`${queue} processed`)}, { payload });`,
    '}',
    '',
    'export default ZinTrustProcessor;',
  ].join('\n');
  return emittedFile(
    reviewHeader({ item, target: `app/Workers/${workerName}` }),
    body
  );
};

const intervalFor = (frequency: string): number => {
  if (frequency.includes('minute')) return 60_000;
  if (frequency.includes('hour')) return 3_600_000;
  return 86_400_000;
};

export const renderSchedule = (item: ManifestItem): string => {
  const details = record(item.details);
  const expression = String(details.expression ?? 'task');
  const name = toIdent((item.target.symbol ?? 'Schedule').replace(/[^A-Za-z0-9]+/g, '_'));
  const frequency = Array.isArray(details.frequency) ? String(details.frequency[0] ?? 'daily') : 'daily';
  const interval = intervalFor(frequency);
  const body = [
    "import { Logger } from '@zintrust/core';",
    "import { Schedule } from '@zintrust/core/scheduler';",
    '',
    `const ${name}Schedule = Schedule.define(${literal(expression)}, async () => {`,
    `  Logger.info(${literal(`Running ${expression}`)});`,
    '})',
    `  .intervalMs(${interval})`,
    '  .build();',
    '',
    `export default ${name}Schedule;`,
  ].join('\n');
  return emittedFile(reviewHeader({ item, target: item.target.path }), body);
};
