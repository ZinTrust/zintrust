import { ConnectionManager } from '@orm/ConnectionManager';
import type { IDatabaseAdapter } from '@orm/DatabaseAdapter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@config/logger', () => ({
  Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const registerControlledStub = async () => {
  const { DatabaseAdapterRegistry } = await import('@orm/DatabaseAdapterRegistry');
  const previous = DatabaseAdapterRegistry.get('sqlite');
  const adapters: IDatabaseAdapter[] = [];
  const factory = vi.fn(() => {
    let connected = false;
    const adapter: IDatabaseAdapter = {
      connect: vi.fn(async () => {
        connected = true;
      }),
      disconnect: vi.fn(async () => {
        connected = false;
      }),
      ping: vi.fn(async () => undefined),
      isConnected: () => connected,
      getType: () => 'sqlite',
      getPlaceholder: () => '?',
      query: async () => ({ rows: [], rowCount: 0 }),
      queryOne: async () => null,
      rawQuery: async () => [],
      transaction: async (callback) => callback(adapter),
    };
    adapters.push(adapter);
    return adapter;
  });
  DatabaseAdapterRegistry.register('sqlite', factory);
  return {
    factory,
    adapters,
    restore: () => {
      if (previous !== undefined) DatabaseAdapterRegistry.register('sqlite', previous);
    },
  };
};

const registerSqliteStub = async (): Promise<() => void> => {
  const { DatabaseAdapterRegistry } = await import('@/orm/DatabaseAdapterRegistry');
  const { SQLiteAdapter } = await import('@/orm/adapters/SQLiteAdapter');

  const prevFactory = DatabaseAdapterRegistry.get('sqlite');
  let connected = false;

  DatabaseAdapterRegistry.register('sqlite', () => ({
    connect: async () => {
      connected = true;
    },
    disconnect: async () => {
      connected = false;
    },
    query: async () => ({ rows: [], rowCount: 0 }),
    queryOne: async () => null,
    ping: async () => undefined,
    transaction: async <T>(fn: (adapter: any) => Promise<T>) => fn({} as any),
    rawQuery: async () => [],
    getType: () => 'sqlite',
    isConnected: () => connected,
    getPlaceholder: () => '?',
  }));

  return () => {
    if (prevFactory) {
      DatabaseAdapterRegistry.register('sqlite', prevFactory);
    } else {
      DatabaseAdapterRegistry.register('sqlite', SQLiteAdapter.create);
    }
  };
};

describe('ConnectionManager (extra tests)', () => {
  beforeEach(async () => {
    // Ensure any existing instance is shut down
    await ConnectionManager.shutdownIfInitialized();
  });

  afterEach(async () => {
    await ConnectionManager.shutdownIfInitialized();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('creates, releases and reuses a connection and reports pool stats', async () => {
    const restore = await registerSqliteStub();
    const cfg = { adapter: 'sqlite', database: 'testdb', maxConnections: 2 } as const;

    try {
      // initialize instance
      const instance = ConnectionManager.getInstance(cfg);

      const conn = await instance.getConnection('default');
      expect(conn).toBeDefined();
      expect(conn.getType()).toBe('sqlite');

      const stats1 = instance.getPoolStats();
      expect(stats1.total).toBe(1);
      expect(stats1.active).toBe(1);
      expect(stats1.idle).toBe(0);

      // release connection back to pool
      await instance.releaseConnection('default');
      const stats2 = instance.getPoolStats();
      expect(stats2.total).toBe(1);
      expect(stats2.active).toBe(0);
      expect(stats2.idle).toBe(1);

      // get connection again (should reuse existing healthy connection)
      const conn2 = await instance.getConnection('default');
      expect(conn2).toBe(conn);

      // enable rds proxy mutates config safely
      await instance.enableRdsProxy('rds-proxy.local');

      // aurora data api connection exposes execute that throws config error
      const a = await instance.getAuroraDataApiConnection();
      await expect(a.execute('SELECT 1')).rejects.toThrow(
        /Aurora Data API requires AURORA_RESOURCE_ARN and AURORA_SECRET_ARN env vars/
      );

      // close everything
      await instance.closeAll();
      const stats3 = instance.getPoolStats();
      expect(stats3.total).toBe(0);
    } finally {
      restore();
    }
  });

  it('returns an instance after shutdownIfInitialized if previously initialized', async () => {
    await ConnectionManager.shutdownIfInitialized();
    expect(() => ConnectionManager.getInstance()).toThrow(
      'ConnectionManager not initialized. Call getInstance(config) first.'
    );

    const restore = await registerSqliteStub();
    try {
      const inst = ConnectionManager.getInstance({
        adapter: 'sqlite',
        database: 'testdb',
      });
      expect(inst).toBeDefined();
      expect(typeof inst.getConnection).toBe('function');
    } finally {
      restore();
    }
  });

  it('coalesces same-id creates and reserves capacity across concurrent different ids', async () => {
    const stub = await registerControlledStub();
    try {
      const manager = ConnectionManager.getInstance({
        adapter: 'sqlite',
        database: 'testdb',
        maxConnections: 1,
      });
      const first = manager.getConnection('first');
      const duplicate = manager.getConnection('first');
      const second = manager.getConnection('second');
      const connection = await first;
      expect(await duplicate).toBe(connection);
      expect(stub.factory).toHaveBeenCalledTimes(1);
      expect(manager.getPoolStats()).toMatchObject({ total: 1, queued: 1 });
      await manager.releaseConnection('first');
      expect(await second).toBe(connection);
      await manager.releaseConnection('second');
      expect(manager.getPoolStats()).toMatchObject({ total: 1, active: 0, queued: 0 });
      expect(stub.factory).toHaveBeenCalledTimes(1);
      await Promise.all([manager.closeAll(), manager.closeAll()]);
      expect(connection.disconnect).toHaveBeenCalledTimes(1);
    } finally {
      stub.restore();
    }
  });

  it('checks hot connections on a health clock and tolerates one transient ping failure', async () => {
    vi.useFakeTimers();
    vi.stubEnv('HEALTH_CHECK_INTERVAL_MS', '100');
    const stub = await registerControlledStub();
    try {
      const manager = ConnectionManager.getInstance({ adapter: 'sqlite', database: 'testdb' });
      const connection = await manager.getConnection();
      await vi.advanceTimersByTimeAsync(60);
      expect(await manager.getConnection()).toBe(connection);
      expect(connection.ping).not.toHaveBeenCalled();
      vi.mocked(connection.ping).mockRejectedValueOnce(new Error('transient'));
      await vi.advanceTimersByTimeAsync(50);
      expect(await manager.getConnection()).toBe(connection);
      expect(connection.ping).toHaveBeenCalledTimes(2);
      expect(connection.disconnect).not.toHaveBeenCalled();
      vi.mocked(connection.ping).mockRejectedValue(new Error('broken'));
      await vi.advanceTimersByTimeAsync(101);
      expect(await manager.getConnection()).not.toBe(connection);
      expect(connection.disconnect).toHaveBeenCalledTimes(1);
    } finally {
      stub.restore();
    }
  });

  it('uses the configured wait timeout and rejects queued requests on shutdown', async () => {
    vi.useFakeTimers();
    vi.stubEnv('DB_POOL_WAIT_TIMEOUT_MS', '25');
    const stub = await registerControlledStub();
    try {
      const manager = ConnectionManager.getInstance({
        adapter: 'sqlite',
        database: 'testdb',
        maxConnections: 1,
      });
      await manager.getConnection('first');
      const timedOut = expect(manager.getConnection('second')).rejects.toThrow(/timeout/);
      await vi.advanceTimersByTimeAsync(26);
      await timedOut;
      const shuttingDown = expect(manager.getConnection('third')).rejects.toThrow(/shutting down/);
      await vi.advanceTimersByTimeAsync(0);
      await manager.closeAll();
      await shuttingDown;
      expect(manager.getPoolStats()).toEqual({ total: 0, active: 0, idle: 0, queued: 0 });
    } finally {
      stub.restore();
    }
  });

  it('notifies queued requests when a reserved create fails', async () => {
    const stub = await registerControlledStub();
    const originalFactory = stub.factory.getMockImplementation();
    let fail: ((reason: Error) => void) | undefined;
    stub.factory.mockImplementationOnce(() => {
      const adapter = originalFactory!();
      vi.mocked(adapter.connect).mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            fail = reject;
          })
      );
      return adapter;
    });
    try {
      const manager = ConnectionManager.getInstance({
        adapter: 'sqlite',
        database: 'testdb',
        maxConnections: 1,
      });
      const failed = expect(manager.getConnection('first')).rejects.toThrow('connect failed');
      const waiting = manager.getConnection('second');
      await new Promise((resolve) => setImmediate(resolve));
      expect(manager.getPoolStats().queued).toBe(1);
      fail?.(new Error('connect failed'));
      await failed;
      expect(await waiting).toBe(stub.adapters[1]);
      expect(manager.getPoolStats()).toMatchObject({ total: 1, queued: 0 });
    } finally {
      stub.restore();
    }
  });

  it.each(
    ['HEALTH_CHECK_INTERVAL_MS', 'DB_POOL_WAIT_TIMEOUT_MS'].flatMap((key) =>
      ['0', '-1', 'Infinity', '-Infinity', 'NaN', '1.5', 'invalid'].map((value) => ({
        key,
        value,
      }))
    )
  )('rejects invalid $key=$value before creating pool timers', ({ key, value }) => {
    vi.useFakeTimers();
    vi.stubEnv(key, value);
    expect(() =>
      ConnectionManager.getInstance({
        adapter: 'sqlite',
        database: 'testdb',
      })
    ).toThrow(
      expect.objectContaining({
        code: 'CONFIG_ERROR',
        message: `${key} must be a positive integer`,
      })
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it('closes a connection that finishes creating during shutdown without publishing it', async () => {
    const stub = await registerControlledStub();
    const originalFactory = stub.factory.getMockImplementation();
    let finishConnect: (() => void) | undefined;
    stub.factory.mockImplementationOnce(() => {
      const adapter = originalFactory!();
      vi.mocked(adapter.connect).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishConnect = resolve;
          })
      );
      return adapter;
    });
    try {
      const manager = ConnectionManager.getInstance({
        adapter: 'sqlite',
        database: 'testdb',
        maxConnections: 1,
      });
      const creating = expect(manager.getConnection()).rejects.toThrow(/shutting down/);
      await new Promise((resolve) => setImmediate(resolve));
      const shutdown = manager.closeAll();
      finishConnect?.();
      await shutdown;
      await creating;
      expect(stub.adapters[0]?.disconnect).toHaveBeenCalledTimes(1);
      expect(manager.getPoolStats().total).toBe(0);
      expect(await manager.getConnection()).toBe(stub.adapters[1]);
    } finally {
      stub.restore();
    }
  });
});
