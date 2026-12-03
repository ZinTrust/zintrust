import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';
import { analyzeProject } from '../src/index.js';
import {
  createMigrationPlan,
  generateJobsAndWorkers,
  generateMigration,
  generateModel,
  generateRoutesAndControllers,
  generateSchedules,
} from '../src/generate/index.js';
import { zinUri } from '../src/uri.js';
import type { Manifest } from '../src/types.js';

type GeneratedUserController = {
  create: () => {
    show: (
      req: { getParams: () => Record<string, string> },
      res: { json: (payload: unknown) => void }
    ) => Promise<void>;
  };
};

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, 'fixtures', 'laravel-6');
const targets: string[] = [];

const makeTarget = (): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'l2z-target-'));
  targets.push(root);
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { '@zintrust/core': '*' } }));
  mkdirSync(path.join(root, 'config'));
  mkdirSync(path.join(root, 'routes'));
  writeFileSync(
    path.join(root, 'routes', 'api.ts'),
    [
      "import type { IRouter } from '@zintrust/core';",
      '',
      'export function registerRoutes(router: IRouter): void {',
      '  Router.get(router, "/health", health);',
      '}',
    ].join('\n')
  );
  return root;
};

afterEach(() => {
  while (targets.length > 0) {
    const root = targets.pop();
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  }
});

describe('M2 generator', () => {
  it('creates an ordered plan without writing', () => {
    const plan = createMigrationPlan(analyzeProject(fixture));
    expect(plan.indexOf('model:app/User.php:User')).toBeLessThan(plan.indexOf('migration:users:database/migrations/2019_01_01_000000_create_tables.php:11'));
    expect(plan.indexOf('model:app/User.php:User')).toBeLessThan(plan.indexOf('route:GET:/users:routes/api.php:5'));
  });

  it('generates a model with review markers and no classes', () => {
    const root = makeTarget();
    const manifest = analyzeProject(fixture);
    const result = generateModel(manifest, 'model:app/User.php:User', root, false);
    expect(result.written).toContain('app/Models/User.ts');
    const content = readFileSync(path.join(root, 'app/Models/User.ts'), 'utf8');
    expect(content).toContain('NEEDS REVIEW');
    expect(content).toContain('Model.define');
    expect(content).toContain("import { Post } from './Post';");
    expect(content).toMatch(/\w+\(model: IModel\): unknown \{/);
    expect(content).not.toMatch(/\{\s*,|;\s*,/);
    expect(content).not.toContain('class ');
    expect(content).not.toContain('console.');
    expect(generateModel(manifest, 'model:app/User.php:User', root, false).skipped).toHaveLength(1);
    expect(generateModel(manifest, 'model:app/User.php:User', root, true).written).toContain('app/Models/User.ts');
  });

  it('generates a migration using the public database exports', () => {
    const root = makeTarget();
    const manifest = analyzeProject(fixture);
    const id = manifest.items.find((item) => item.kind === 'migration' && item.source.symbol === 'users')?.id ?? '';
    const result = generateMigration(manifest, id, root, false);
    expect(result.written).toHaveLength(1);
    const content = readFileSync(path.join(root, result.written[0] ?? ''), 'utf8');
    expect(content).toContain("from '@zintrust/core/database'");
    expect(content).toContain("await schema.create('users'");
    expect(content).toContain("table.string('email').unique()");
    expect(content).toContain('NEEDS REVIEW');
  });

  it('generates controllers, routes and registers them in routes/api.ts', () => {
    const root = makeTarget();
    const manifest = analyzeProject(fixture);
    const result = generateRoutesAndControllers(manifest, root, false);
    expect(result.written).toContain('app/Controllers/UserController.ts');
    expect(result.written).toContain('routes/laravel.ts');
    expect(result.written).toContain('routes/api.ts');
    const routes = readFileSync(path.join(root, 'routes/laravel.ts'), 'utf8');
    expect(routes).toContain('registerLaravelRoutes');
    expect(routes).toContain("Router.get<MiddlewareKey>(router, '/users'");
    expect(routes).toContain("'/users/:id'");
    const api = readFileSync(path.join(root, 'routes/api.ts'), 'utf8');
    expect(api).toContain("from './laravel'");
    expect(api).toContain('registerLaravelRoutes(router)');
  });

  it('passes custom route parameters through the generated show handler', async () => {
    const root = makeTarget();
    const manifest = analyzeProject(fixture);
    const slugManifest: Manifest = {
      ...manifest,
      items: manifest.items.map((item) =>
        item.kind === 'route' && item.details?.uri === '/users/{id}'
          ? { ...item, details: { ...item.details, uri: '/users/{slug}' } }
          : item
      ),
    };

    generateRoutesAndControllers(slugManifest, root, false);
    const routes = readFileSync(path.join(root, 'routes/laravel.ts'), 'utf8');
    expect(routes).toContain(
      "Router.get<MiddlewareKey>(router, '/users/:slug', userController.show)"
    );

    const controllerSource = readFileSync(
      path.join(root, 'app/Controllers/UserController.ts'),
      'utf8'
    );
    const compiled = transpileModule(controllerSource, {
      compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
    });
    const generatedExports: { UserController?: GeneratedUserController } = {};
    runInNewContext(compiled.outputText, {
      exports: generatedExports,
      require: () => ({}),
    });

    const controller = generatedExports.UserController;
    expect(controller).toBeDefined();
    if (controller === undefined) return;
    const responses: unknown[] = [];
    await controller
      .create()
      .show(
        { getParams: () => ({ slug: 'alice' }) },
        { json: (payload) => responses.push(payload) }
      );
    expect(responses).toEqual([{ data: { slug: 'alice' } }]);
  });

  it('generates jobs, workers and schedules', () => {
    const root = makeTarget();
    const manifest = analyzeProject(fixture);
    const jobs = generateJobsAndWorkers(manifest, root, false);
    expect(jobs.written).toContain('app/Jobs/SendWelcomeEmail.ts');
    expect(jobs.written).toContain('app/Workers/SendWelcomeEmailWorker.ts');
    const schedules = generateSchedules(manifest, root, false);
    expect(schedules.written.some((entry) => entry.startsWith('app/Schedules/'))).toBe(true);
    const scheduleFile = schedules.written.find((entry) => entry.startsWith('app/Schedules/'));
    if (scheduleFile !== undefined) {
      const content = readFileSync(path.join(root, scheduleFile), 'utf8');
      expect(content).toContain("from '@zintrust/core/scheduler'");
    }
  });

  it('converts optional Laravel parameters without a polynomial expression', () => {
    expect(zinUri('/users/{id?}')).toBe('/users/:id');
    const attack = `{{${'{{>'.repeat(2000)}`;
    expect(zinUri(attack)).toBe(attack);
  });

  it('rejects targets that are not zin apps', () => {
    const notAnApp = mkdtempSync(path.join(tmpdir(), 'l2z-notapp-'));
    targets.push(notAnApp);
    expect(() => generateModel(analyzeProject(fixture), 'model:app/User.php:User', notAnApp, false)).toThrow(/zin app/);
  });

  it('does not generate into a source fixture', () => {
    expect(() => generateModel(analyzeProject(fixture), 'model:app/User.php:User', fixture, false)).toThrow(/must not overlap/);
    expect(existsSync(path.join(fixture, 'app/Models/User.ts'))).toBe(false);
  });
});
