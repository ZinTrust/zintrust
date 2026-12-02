import { describe, expect, it, vi } from 'vitest';

describe('patch coverage: TokenRevocation database + driver normalization', () => {
  it('normalizes unknown driver to default (database) and covers database branches', async () => {
    vi.resetModules();

    const loggerDebug = vi.fn();

    vi.doMock('@config/logger', () => ({
      Logger: {
        debug: loggerDebug,
      },
    }));

    const dbState = {
      firstCalls: 0,
      upsertCalls: 0,
      deleteCalls: 0,
      cleanupDeleteCalls: 0,
    };
    const written: Array<Record<string, unknown>> = [];

    const makeDb = () => {
      const builder: any = {
        _field: '',
        _value: undefined as unknown,
        where(field: string, _op: string, value: unknown) {
          builder._field = field;
          builder._value = value;
          return builder;
        },
        async first() {
          dbState.firstCalls += 1;
          if (builder._value === 'id3') return { jti: 'id3', expires_at_ms: 'abc' };
          if (builder._value === 'id4') return { jti: 'id4', expires_at_ms: Date.now() - 1 };

          // otherwise: treat as not found
          return null;
        },
        async upsert(payload: Record<string, unknown>) {
          dbState.upsertCalls += 1;
          written.push(payload);
          return 1;
        },
        async delete() {
          if (builder._field === 'expires_at_ms') dbState.cleanupDeleteCalls += 1;
          else dbState.deleteCalls += 1;
          return 1;
        },
      };

      return {
        table(_name: string) {
          return builder;
        },
      };
    };

    vi.doMock('@orm/Database', () => ({
      useDatabase: () => makeDb(),
    }));

    vi.doMock('@security/JwtManager', () => ({
      JwtManager: {
        create: () => ({
          decode: (token: string) => {
            if (token === 'raw-secret') return { exp: Math.floor(Date.now() / 1000) + 10 };
            if (token === 't1') return { exp: Math.floor(Date.now() / 1000) + 10, jti: 'id1' };
            if (token === 't2') return { exp: Math.floor(Date.now() / 1000) + 10, jti: 'id2' };
            if (token === 't3') return { exp: Math.floor(Date.now() / 1000) + 10, jti: 'id3' };
            if (token === 't4') return { exp: Math.floor(Date.now() / 1000) + 10, jti: 'id4' };
            return { exp: Math.floor(Date.now() / 1000) + 10, jti: token };
          },
        }),
      },
    }));

    const prev = process.env['JWT_REVOCATION_DRIVER'];
    process.env['JWT_REVOCATION_DRIVER'] = 'weird-driver';

    try {
      const { TokenRevocation } = await import('../../../src/index');
      TokenRevocation._resetForTests();

      // revoke: update existing
      await expect(TokenRevocation.revoke('Bearer t1')).resolves.toBe('t1');
      await expect(TokenRevocation.revoke('Bearer t2')).resolves.toBe('t2');
      await expect(TokenRevocation.revoke('Bearer raw-secret')).resolves.toBe('raw-secret');

      // isRevoked: non-finite => true
      await expect(TokenRevocation.isRevoked('t3')).resolves.toBe(true);
      // isRevoked: expired => delete and false
      await expect(TokenRevocation.isRevoked('t4')).resolves.toBe(false);

      await TokenRevocation.cleanupExpired();

      expect(dbState.upsertCalls).toBe(3);
      expect(written[2]?.['jti']).toMatch(/^[a-f0-9]{64}$/);
      expect(written[2]?.['jti']).not.toBe('raw-secret');
      expect(dbState.deleteCalls).toBeGreaterThan(0);
      expect(dbState.cleanupDeleteCalls).toBeGreaterThan(0);
    } finally {
      if (prev === undefined) delete process.env['JWT_REVOCATION_DRIVER'];
      else process.env['JWT_REVOCATION_DRIVER'] = prev;
    }
  });

  it('retries database inserts with a generated uuid id when auth revocation tables require it', async () => {
    vi.resetModules();

    vi.doMock('@config/logger', () => ({
      Logger: {
        debug: vi.fn(),
      },
    }));

    const upserted: Array<Record<string, unknown>> = [];
    const builder: any = {
      where: vi.fn().mockReturnThis(),
      upsert: vi.fn(async (payload: Record<string, unknown>) => {
        upserted.push(payload);
        if (upserted.length === 1) {
          throw new Error('null value in column "id" violates not-null constraint');
        }
        return 1;
      }),
      delete: vi.fn(async () => 1),
    };

    vi.doMock('@orm/Database', () => ({
      useDatabase: () => ({
        table: () => builder,
      }),
    }));

    vi.doMock('@common/utility', () => ({
      generateUuid: () => 'revocation-uuid',
    }));

    vi.doMock('@security/JwtManager', () => ({
      JwtManager: {
        create: () => ({
          decode: () => ({ exp: Math.floor(Date.now() / 1000) + 10, jti: 'uuid-jti', sub: 'u1' }),
        }),
      },
    }));

    const prev = process.env['JWT_REVOCATION_DRIVER'];
    process.env['JWT_REVOCATION_DRIVER'] = 'database';

    try {
      const { TokenRevocation } = await import('../../../src/security/TokenRevocation');
      TokenRevocation._resetForTests();

      await expect(TokenRevocation.revoke('Bearer t-uuid')).resolves.toBe('t-uuid');
      expect(TokenRevocation.getDriver()).toBe('database');
      expect(upserted).toHaveLength(2);
      expect(upserted[1]).toMatchObject({
        id: 'revocation-uuid',
        jti: 'uuid-jti',
        sub: 'u1',
        user_id: 'u1',
      });
    } finally {
      if (prev === undefined) delete process.env['JWT_REVOCATION_DRIVER'];
      else process.env['JWT_REVOCATION_DRIVER'] = prev;
    }
  });

  it('surfaces database revocation write failures', async () => {
    vi.resetModules();

    vi.doMock('@orm/DatabaseRuntimeRegistration', () => ({
      registerDatabasesFromRuntimeConfig: vi.fn(),
    }));
    vi.doMock('@orm/Database', () => ({
      useDatabase: () => ({
        table: () => ({
          upsert: vi.fn(async () => {
            throw new Error('database unavailable');
          }),
        }),
      }),
    }));
    vi.doMock('@security/JwtManager', () => ({
      JwtManager: {
        create: () => ({
          decode: () => ({ exp: Math.floor(Date.now() / 1000) + 10, jti: 'write-failure' }),
        }),
      },
    }));
    vi.doMock('@config/logger', () => ({ Logger: { debug: vi.fn(), warn: vi.fn() } }));

    const previousDriver = process.env['JWT_REVOCATION_DRIVER'];
    process.env['JWT_REVOCATION_DRIVER'] = 'database';
    try {
      const { TokenRevocation } = await import('../../../src/security/TokenRevocation');
      TokenRevocation._resetForTests();
      await expect(TokenRevocation.revoke('Bearer token')).rejects.toThrow('database unavailable');
    } finally {
      if (previousDriver === undefined) delete process.env['JWT_REVOCATION_DRIVER'];
      else process.env['JWT_REVOCATION_DRIVER'] = previousDriver;
    }
  });
});
