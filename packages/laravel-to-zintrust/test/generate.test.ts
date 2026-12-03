import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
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
import { renderRoutes } from '../src/generate/render-apps.js';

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

  it('imports same-named controllers from their actual paths with unique aliases', () => {
    const manifest = analyzeProject(fixture);
    const controller = manifest.items.find((item) => item.kind === 'controller');
    expect(controller).toBeDefined();
    if (controller === undefined) return;
    const controllers = [
      { ...controller, target: { ...controller.target, path: 'app/Controllers/Admin/UserController.ts' } },
      { ...controller, target: { ...controller.target, path: 'app/Controllers/Api/UserController.ts' } },
    ];
    const routes = renderRoutes(manifest.items.filter((item) => item.kind === 'route'), controllers);
    expect(routes).toContain("import { UserController } from '../app/Controllers/Admin/UserController';");
    expect(routes).toContain("import { UserController as UserController_2 } from '../app/Controllers/Api/UserController';");
    expect(routes).toContain('const userController = UserController.create();');
    expect(routes).toContain('const userController_2 = UserController_2.create();');
    expect(routes).toContain("'/users/:id', userController.show");
  });

  it('uses the controller show method for routes with non-id parameters', () => {
    const root = makeTarget();
    const manifest = analyzeProject(fixture);
    const controller = manifest.items.find((item) => item.kind === 'controller');
    const route = manifest.items.find(
      (item) => item.kind === 'route' && item.details?.uri === '/users/{id}'
    );
    expect(controller).toBeDefined();
    expect(route).toBeDefined();
    if (controller === undefined || route === undefined) return;

    generateRoutesAndControllers(
      {
        ...manifest,
        items: [
          controller,
          { ...route, details: { ...route.details, uri: '/users/{slug}' } },
        ],
      },
      root,
      false
    );

    const controllerSource = readFileSync(path.join(root, controller.target.path), 'utf8');
    const routesSource = readFileSync(path.join(root, 'routes/laravel.ts'), 'utf8');
    expect(controllerSource).toContain('create: () => Object.freeze({ show })');
    expect(routesSource).toContain("'/users/:slug', userController.show");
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
    const unmatched = '{'.repeat(200_000);
    expect(zinUri(unmatched)).toBe(unmatched);
    expect(zinUri('/{bad?x/{good}/{}')).toBe('/{bad?x/:good/{}');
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
