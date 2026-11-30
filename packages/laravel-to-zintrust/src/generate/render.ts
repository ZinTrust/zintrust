import { emittedFile, reviewHeader } from './header.js';
import type { ManifestItem } from '../types.js';

const toIdent = (value: string): string => {
  const cleaned = value.replace(/[^A-Za-z0-9_]/g, '_');
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `_${cleaned}`;
};

const literal = (value: string): string => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const objects = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null) : [];

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const RELATIONS: readonly string[] = Object.freeze([
  'hasOne',
  'hasMany',
  'belongsTo',
  'belongsToMany',
  'morphOne',
  'morphMany',
  'morphTo',
  'hasOneThrough',
  'hasManyThrough',
]);

const NEEDS_EXTRA_ARGS: ReadonlySet<string> = new Set([
  'morphOne',
  'morphMany',
  'morphTo',
  'hasOneThrough',
  'hasManyThrough',
]);

const modelMethods = (relationships: ManifestItem[], modelNames: Set<string>): string => {
  const notes: string[] = [];
  const methods: string[] = [];
  for (const relation of relationships) {
    const details = record(relation.details);
    const helper = typeof details.relation === 'string' ? details.relation : '';
    const related = typeof details.related === 'string' ? details.related : '';
    if (!RELATIONS.includes(helper)) {
      notes.push(`  // NEEDS REVIEW: unsupported relation ${literal(helper)}`);
      continue;
    }
    if (NEEDS_EXTRA_ARGS.has(helper)) {
      notes.push(`  // NEEDS REVIEW: ${literal(helper)} needs extra arguments; map by hand`);
      continue;
    }
    if (!modelNames.has(related)) {
      notes.push(`  // NEEDS REVIEW: related model ${literal(related)} is not in the manifest`);
      continue;
    }
    const method = toIdent(String(record(relation.details).method ?? relation.target.symbol ?? 'relation'));
    methods.push(
      [
        `  ${method}(model: IModel): unknown {`,
        `    return model.${helper}(${toIdent(related)});`,
        '  }',
      ].join('\n')
    );
  }
  return [...notes, methods.join(',\n')].filter((block) => block !== '').join('\n');
};

export const renderModel = (item: ManifestItem, models: ManifestItem[]): string => {
  const details = record(item.details);
  const name = toIdent(item.target.symbol ?? 'Model');
  const modelNames = new Set(models.map((model) => toIdent(model.target.symbol ?? '')));
  const relationships = models.filter(
    (model) => model.kind === 'relationship' && model.legacyPath === item.legacyPath
  );
  const relatedImports = relationships.flatMap((relation) => {
    const helper = String(record(relation.details).relation ?? '');
    if (!RELATIONS.includes(helper) || NEEDS_EXTRA_ARGS.has(helper)) return [];
    const related = toIdent(String(record(relation.details).related ?? ''));
    return modelNames.has(related) ? [`import { ${related} } from './${related}';`] : [];
  });
  const casts = Object.entries(record(details.casts))
    .map(([key, value]) => `      ${literal(key)}: ${literal(String(value))},`)
    .join('\n');
  const body = [
    ...new Set(relatedImports),
    "import type { IModel } from '@zintrust/core';",
    "import { Model } from '@zintrust/core';",
    '',
    `export const ${name} = Model.define(`,
    '  {',
    `    table: ${literal(String(details.table ?? name.toLowerCase()))},`,
    `    fillable: ${JSON.stringify(list(details.fillable))},`,
    `    hidden: ${JSON.stringify(list(details.hidden))},`,
    `    timestamps: ${details.timestamps === true},`,
    ...(details.softDeletes === true ? ['    softDeletes: true,'] : []),
    ...(casts === '' ? [] : [`    casts: {\n${casts}\n    },`]),
    '  },',
    '  {',
    modelMethods(relationships, modelNames),
    '  }',
    ');',
    '',
    `export default ${name};`,
  ].join('\n');
  return emittedFile(reviewHeader({ item, target: item.target.path }), body);
};

const COLUMN_METHODS: Readonly<Record<string, string>> = Object.freeze({
  id: 'id',
  string: 'string',
  char: 'string',
  integer: 'integer',
  biginteger: 'bigInteger',
  unsignedbiginteger: 'bigInteger',
  foreignid: 'bigInteger',
  boolean: 'boolean',
  text: 'text',
  longtext: 'text',
  json: 'json',
  uuid: 'uuid',
  date: 'date',
  datetime: 'date',
  timestamp: 'timestamp',
  real: 'real',
  decimal: 'real',
  float: 'real',
  double: 'real',
});

const columnLine = (column: Record<string, unknown>): string => {
  const type = String(column.type ?? '').toLowerCase();
  const method = COLUMN_METHODS[type];
  if (method === undefined) return `      // NEEDS REVIEW: unsupported column type ${literal(String(column.type ?? ''))}`;
  if (type === 'timestamps' || type === 'softdeletes' || type === 'remembertoken') {
    return `      // NEEDS REVIEW: map ${literal(String(column.type))} to an explicit column`;
  }
  const name = literal(String(column.name ?? ''));
  const index = String(column.index ?? '');
  const suffix = index.endsWith(':unique') || index.endsWith(':primary') ? `.${index.split(':')[1]}()` : '';
  const unsigned = type === 'unsignedbiginteger' || type === 'foreignid' ? '.unsigned()' : '';
  return `      table.${method}(${name})${unsigned}${suffix};`;
};

export const renderMigration = (item: ManifestItem): string => {
  const details = record(item.details);
  const table = String(details.table ?? 'unknown');
  const columns = objects(details.columns).map(columnLine);
  const body = [
    "import type { Blueprint, IDatabase } from '@zintrust/core/database';",
    "import { MigrationSchema } from '@zintrust/core/database';",
    '',
    'export const migration = {',
    '  async up(db: IDatabase): Promise<void> {',
    '    const schema = MigrationSchema.create(db);',
    `    await schema.create(${literal(table)}, (table: Blueprint) => {`,
    ...columns,
    '    });',
    '  },',
    '',
    '  async down(db: IDatabase): Promise<void> {',
    '    const schema = MigrationSchema.create(db);',
    `    await schema.dropIfExists(${literal(table)});`,
    '  },',
    '};',
  ].join('\n');
  return emittedFile(reviewHeader({ item, target: item.target.path }), body);
};
