import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';

import { QueryBuilder } from '@orm/QueryBuilder';

const require = createRequire(import.meta.url);
const sqlite = (() => {
  try {
    return require('node:sqlite') as typeof import('node:sqlite');
  } catch {
    return null;
  }
})();

describe.skipIf(sqlite === null)('QueryBuilder upsert on SQLite', () => {
  it('preserves auto-generated and manual ids on actual SQLite conflicts', async () => {
    const database = new sqlite!.DatabaseSync(':memory:');
    database.exec(`
      CREATE TABLE auto_ids (id INTEGER PRIMARY KEY AUTOINCREMENT, jti TEXT UNIQUE, sub TEXT);
      CREATE TABLE uuid_ids (id TEXT PRIMARY KEY NOT NULL, jti TEXT UNIQUE, sub TEXT);
    `);
    const db = {
      getType: () => 'sqlite',
      execute: async (sql: string, params: unknown[]) => {
        const result = database.prepare(sql).run(...(params as string[]));
        return { rowCount: Number(result.changes), rows: [], lastInsertId: result.lastInsertRowid };
      },
    } as any;

    try {
      await QueryBuilder.create('auto_ids', db).upsert({ jti: 'auto', sub: 'first' }, ['jti']);
      await QueryBuilder.create('auto_ids', db).upsert({ jti: 'auto', sub: 'second' }, ['jti']);
      expect(database.prepare('SELECT * FROM auto_ids').all()).toMatchObject([
        { id: 1, jti: 'auto', sub: 'second' },
      ]);

      await expect(
        QueryBuilder.create('uuid_ids', db).upsert({ jti: 'uuid', sub: 'first' }, ['jti'])
      ).rejects.toThrow(/NOT NULL/);
      await QueryBuilder.create('uuid_ids', db).upsert(
        { id: 'original-uuid', jti: 'uuid', sub: 'first' },
        ['jti']
      );
      await QueryBuilder.create('uuid_ids', db).upsert(
        { id: 'replacement-uuid', jti: 'uuid', sub: 'second' },
        ['jti']
      );
      expect(database.prepare('SELECT * FROM uuid_ids').all()).toMatchObject([
        { id: 'original-uuid', jti: 'uuid', sub: 'second' },
      ]);
    } finally {
      database.close();
    }
  });

  it('serializes competing connections on the same unique key without changing the id', async () => {
    const filename = join(process.cwd(), `.auth-upsert-${randomUUID()}.sqlite`);
    const database = new sqlite!.DatabaseSync(filename);
    let sql = '';
    const db = {
      getType: () => 'sqlite',
      execute: async (query: string) => {
        sql = query;
        return { rowCount: 1, rows: [], lastInsertId: null };
      },
    } as any;
    try {
      database.exec(`
        CREATE TABLE auth (id TEXT PRIMARY KEY NOT NULL, jti TEXT UNIQUE, sub TEXT);
        INSERT INTO auth VALUES ('original', 'shared', 'initial');
      `);
      await QueryBuilder.create('auth', db).upsert(
        { id: 'candidate', jti: 'shared', sub: 'updated' },
        ['jti']
      );
      const gate = new SharedArrayBuffer(4);
      const workerCode = `
        const { workerData, parentPort } = require('node:worker_threads');
        const { DatabaseSync } = require('node:sqlite');
        const db = new DatabaseSync(workerData.filename);
        db.exec('PRAGMA busy_timeout = 5000');
        parentPort.postMessage('ready');
        Atomics.wait(new Int32Array(workerData.gate), 0, 0);
        try {
          db.prepare(workerData.sql).run(workerData.id, 'shared', workerData.id);
          parentPort.postMessage('done');
        } catch (error) {
          parentPort.postMessage({ error: String(error) });
        } finally { db.close(); }
      `;
      const workers = ['first', 'second'].map(
        (id) => new Worker(workerCode, { eval: true, workerData: { filename, sql, id, gate } })
      );
      const completed = workers.map(
        (worker) =>
          new Promise<void>((resolve, reject) => {
            worker.on('message', (message: unknown) => {
              if (message === 'done') resolve();
              if (typeof message === 'object' && message !== null && 'error' in message) {
                reject(new Error(String(message.error)));
              }
            });
            worker.on('error', reject);
          })
      );
      await Promise.all(
        workers.map(
          (worker) =>
            new Promise<void>((resolve) => {
              worker.once('message', () => resolve());
            })
        )
      );
      Atomics.store(new Int32Array(gate), 0, 1);
      Atomics.notify(new Int32Array(gate), 0);
      await Promise.all(completed);
      expect(database.prepare('SELECT id, jti, sub FROM auth').all()).toMatchObject([
        { id: 'original', jti: 'shared', sub: expect.stringMatching(/^(first|second)$/) },
      ]);
    } finally {
      database.close();
      rmSync(filename, { force: true });
      rmSync(`${filename}-journal`, { force: true });
    }
  });
});
