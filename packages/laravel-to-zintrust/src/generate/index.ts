import { existsSync, readFileSync } from 'node:fs';
import type { Manifest, ManifestItem } from '../types.js';
import { preflightTarget, safeTargetPath, writeGenerated, type WriteResult } from './target.js';
import { renderController, renderJob, renderRoutes, renderSchedule, renderWorker } from './render-apps.js';
import { renderMigration, renderModel } from './render.js';

export interface GenerationResult {
  written: string[];
  skipped: string[];
  needsReview: Array<{ file: string; mapping: string; warnings: string[] }>;
  errors: string[];
}

const emptyResult = (): GenerationResult => ({ written: [], skipped: [], needsReview: [], errors: [] });

const itemsOf = (manifest: Manifest, kind: string): ManifestItem[] =>
  manifest.items.filter((item) => item.kind === kind);

const findItem = (manifest: Manifest, itemId: string): ManifestItem | undefined =>
  manifest.items.find((item) => item.id === itemId);

const emit = (
  result: GenerationResult,
  root: string,
  relative: string,
  content: string,
  overwrite: boolean,
  item?: ManifestItem
): void => {
  const outcome: WriteResult = writeGenerated(root, relative, content, overwrite);
  if (outcome.status === 'skipped') {
    result.skipped.push(`${relative}: ${outcome.reason ?? 'exists'}`);
    return;
  }
  result.written.push(relative);
  if (item !== undefined) {
    result.needsReview.push({ file: relative, mapping: item.mapping, warnings: item.warnings });
  }
};

export const generatedPathFor = (item: ManifestItem): string => {
  if (item.kind !== 'migration' && item.kind !== 'schedule') return item.target.path;
  const base = item.target.path.replace(/\.ts$/, '');
  return item.source.symbol === undefined ? `${base}.ts` : `${base}_${item.source.symbol.replace(/[^a-zA-Z0-9_-]/g, '_')}.ts`;
};

export const createMigrationPlan = (manifest: Manifest): string[] => {
  const order = ['config', 'model', 'migration', 'controller', 'route', 'job', 'schedule', 'auth', 'policy'];
  return order.flatMap((kind) => itemsOf(manifest, kind).map((item) => item.id));
};

export const generateModel = (
  manifest: Manifest,
  itemId: string,
  targetPath: string,
  overwrite: boolean
): GenerationResult => {
  const result = emptyResult();
  const root = preflightTarget(targetPath, manifest.source.root).root;
  const item = findItem(manifest, itemId);
  if (item === undefined || item.kind !== 'model') {
    result.errors.push(`Unknown model item: ${itemId}`);
    return result;
  }
  emit(result, root, item.target.path, renderModel(item, manifest.items), overwrite, item);
  return result;
};

export const generateMigration = (
  manifest: Manifest,
  itemId: string,
  targetPath: string,
  overwrite: boolean
): GenerationResult => {
  const result = emptyResult();
  const root = preflightTarget(targetPath, manifest.source.root).root;
  const item = findItem(manifest, itemId);
  if (item === undefined || item.kind !== 'migration') {
    result.errors.push(`Unknown migration item: ${itemId}`);
    return result;
  }
  emit(result, root, generatedPathFor(item), renderMigration(item), overwrite, item);
  return result;
};

const controllerMethods = (manifest: Manifest, item: ManifestItem): string[] => {
  const routes = itemsOf(manifest, 'route').filter((route) => {
    const uri = String((route.details as Record<string, unknown> | undefined)?.uri ?? '');
    const segment = uri.split('/').filter((part) => part !== '')[0]?.replace(/s$/, '') ?? '';
    return (item.target.symbol ?? '').toLowerCase().includes(segment.toLowerCase());
  });
  const verbs = routes.map((route) => {
    const verb = String((route.details as Record<string, unknown> | undefined)?.verb ?? 'GET');
    if (verb === 'POST') return 'store';
    if (verb === 'PUT' || verb === 'PATCH') return 'update';
    if (verb === 'DELETE') return 'destroy';
    return String((route.details as Record<string, unknown> | undefined)?.uri ?? '').includes('{') ? 'show' : 'index';
  });
  return [...new Set(verbs)];
};

export const generateRoutesAndControllers = (
  manifest: Manifest,
  targetPath: string,
  overwrite: boolean
): GenerationResult => {
  const result = emptyResult();
  const root = preflightTarget(targetPath, manifest.source.root).root;
  const controllers = itemsOf(manifest, 'controller');
  for (const item of controllers) {
    emit(result, root, item.target.path, renderController(item, controllerMethods(manifest, item)), overwrite, item);
  }
  emit(result, root, 'routes/laravel.ts', renderRoutes(itemsOf(manifest, 'route'), controllers), overwrite);
  result.written.push(...patchApiRoutes(root));
  return result;
};

const insertionPoint = (text: string, marker: string): number | undefined => {
  const start = text.indexOf(marker);
  if (start < 0) return undefined;
  const open = text.indexOf('{', start);
  if (open < 0) return undefined;
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === '{') depth += 1;
    if (text[index] === '}') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return undefined;
};

const patchApiRoutes = (root: string): string[] => {
  const file = safeTargetPath(root, 'routes/api.ts');
  const original = readFileSync(file, 'utf8');
  if (original.includes('registerLaravelRoutes')) return [];
  const marker = 'export function registerRoutes(router: IRouter): void {';
  const point = insertionPoint(original, marker);
  if (point === undefined) return ['routes/api.ts: NEEDS REVIEW — add registerLaravelRoutes(router) manually'];
  const importLine = "import { registerLaravelRoutes } from './laravel';\n";
  const withImport = `${importLine}${original}`;
  const insertAt = point + importLine.length;
  const call = '  registerLaravelRoutes(router); // zin-migrate-laravel\n';
  const patched = `${withImport.slice(0, insertAt)}\n${call}${withImport.slice(insertAt)}`;
  writeGenerated(root, 'routes/api.ts', patched, true);
  return ['routes/api.ts'];
};

export const generateJobsAndWorkers = (
  manifest: Manifest,
  targetPath: string,
  overwrite: boolean
): GenerationResult => {
  const result = emptyResult();
  const root = preflightTarget(targetPath, manifest.source.root).root;
  for (const item of itemsOf(manifest, 'job')) {
    emit(result, root, item.target.path, renderJob(item), overwrite, item);
    const workerName = `app/Workers/${(item.target.symbol ?? 'Job').replace(/Job$/, '')}Worker.ts`;
    emit(result, root, workerName, renderWorker(item), overwrite, item);
  }
  return result;
};

export const generateSchedules = (
  manifest: Manifest,
  targetPath: string,
  overwrite: boolean
): GenerationResult => {
  const result = emptyResult();
  const root = preflightTarget(targetPath, manifest.source.root).root;
  for (const item of itemsOf(manifest, 'schedule')) {
    emit(result, root, generatedPathFor(item), renderSchedule(item), overwrite, item);
  }
  if (itemsOf(manifest, 'schedule').length > 0 && !existsSync(safeTargetPath(root, 'app/Schedules/index.ts'))) {
    emit(result, root, 'app/Schedules/index.ts', '// Generated schedules are exported from their own modules.\n', false);
  }
  return result;
};
