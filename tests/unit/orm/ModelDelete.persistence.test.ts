import { resetDatabase, useDatabase } from '@orm/Database';
import { Model } from '@orm/Model';
import { beforeEach, describe, expect, it } from 'vitest';

let HAS_NATIVE_SQLITE = true;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const DB = require('better-sqlite3');
  const conn = new DB(':memory:');
  conn.close();
} catch {
  HAS_NATIVE_SQLITE = false;
}

const sqliteDescribe = HAS_NATIVE_SQLITE ? describe : describe.skip;

sqliteDescribe('Model instance delete persistence', () => {
  beforeEach(async () => {
    await resetDatabase();
    useDatabase({ driver: 'sqlite', database: ':memory:' }, 'default');
    await useDatabase().query(
      'CREATE TABLE probe_rows (id TEXT PRIMARY KEY, name TEXT, deleted_at TEXT)',
      []
    );
    await useDatabase().query("INSERT INTO probe_rows (id, name) VALUES ('row-1', 'kept')", []);
  });

  it('delete() removes the hydrated row and marks the instance non-existent', async () => {
    const Probe = Model.define({ table: 'probe_rows', fillable: ['id', 'name'], hidden: [] });
    const row = Probe.hydrate({ id: 'row-1', name: 'kept' });

    await expect(row.delete()).resolves.toBe(true);
    expect(row.exists()).toBe(false);
    expect(await Probe.all()).toHaveLength(0);
  });

  it('delete() without a primary key returns false and leaves the table untouched', async () => {
    const Probe = Model.define({ table: 'probe_rows', fillable: ['id', 'name'], hidden: [] });
    const row = Probe.hydrate({ name: 'kept' });

    await expect(row.delete()).resolves.toBe(false);
    expect(await Probe.all()).toHaveLength(1);
  });

  it('soft delete flags the row, excludes it from all(), and restore() brings it back', async () => {
    const Soft = Model.define({
      table: 'probe_rows',
      fillable: ['id', 'name'],
      hidden: [],
      softDeletes: true,
    });
    const row = Soft.hydrate({ id: 'row-1', name: 'kept', deleted_at: null });

    await expect(row.delete()).resolves.toBe(true);
    expect(row.exists()).toBe(true);
    expect(row.isDeleted()).toBe(true);
    expect(await Soft.all()).toHaveLength(0);
    expect(await Soft.withTrashed().get()).toHaveLength(1);

    await expect(row.restore()).resolves.toBe(true);
    expect(row.isDeleted()).toBe(false);
    expect(await Soft.all()).toHaveLength(1);
  });

  it('forceDelete() permanently removes a soft-deleted row', async () => {
    const Soft = Model.define({
      table: 'probe_rows',
      fillable: ['id', 'name'],
      hidden: [],
      softDeletes: true,
    });
    const row = Soft.hydrate({ id: 'row-1', name: 'kept', deleted_at: null });

    await row.delete();
    await expect(row.forceDelete()).resolves.toBe(true);
    expect(row.exists()).toBe(false);
    expect(await Soft.withTrashed().get()).toHaveLength(0);
  });

  it('model-level where().delete() remains the guarded alternative', async () => {
    const Probe = Model.define({ table: 'probe_rows', fillable: ['id', 'name'], hidden: [] });

    await Probe.where('id', '=', 'row-1').delete();
    expect(await Probe.all()).toHaveLength(0);
    await expect(Probe.query().delete()).rejects.toThrow(/WHERE/);
  });
});
