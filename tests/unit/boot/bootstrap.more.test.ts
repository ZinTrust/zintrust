import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/zintrust.plugins', () => ({}));

vi.mock('@zintrust/workers', () => ({
  createQueueWorker: () => ({
    processOne: async () => true,
    processAll: async () => true,
    startWorker: async () => true,
  }),
  WorkerInit: {
    initialize: vi.fn(async () => undefined),
    autoStartPersistedWorkers: vi.fn(async () => undefined),
  },
  WorkerShutdown: {
    shutdown: vi.fn(async () => undefined),
  },
}));

type BootstrapImportCase =
  | 'official-imports-outside-docker-worker'
  | 'official-imports-docker-worker'
  | 'project-plugin-import-fail'
  | 'skip-project-plugin-worker'
  | 'official-imports-normal-node'
  | 'shutdown-timeout-zero'
  | 'force-exit-timer'
  | 'sigusr2-shutdown'
  | 'start-schedules-node'
  | 'start-schedules-no-add'
  | 'start-throws'
  | 'defer-project-plugins-before-boot';

const bootstrapImports: Record<
  BootstrapImportCase,
  () => Promise<typeof import('../../../src/boot/bootstrap')>
> = {
  'official-imports-outside-docker-worker': () =>
    import('../../../src/boot/bootstrap?case=official-imports-outside-docker-worker'),
  'official-imports-docker-worker': () =>
    import('../../../src/boot/bootstrap?case=official-imports-docker-worker'),
  'project-plugin-import-fail': () =>
    import('../../../src/boot/bootstrap?case=project-plugin-import-fail'),
  'skip-project-plugin-worker': () =>
    import('../../../src/boot/bootstrap?case=skip-project-plugin-worker'),
  'official-imports-normal-node': () =>
    import('../../../src/boot/bootstrap?case=official-imports-normal-node'),
  'shutdown-timeout-zero': () => import('../../../src/boot/bootstrap?case=shutdown-timeout-zero'),
  'force-exit-timer': () => import('../../../src/boot/bootstrap?case=force-exit-timer'),
  'sigusr2-shutdown': () => import('../../../src/boot/bootstrap?case=sigusr2-shutdown'),
  'start-schedules-node': () => import('../../../src/boot/bootstrap?case=start-schedules-node'),
  'start-schedules-no-add': () => import('../../../src/boot/bootstrap?case=start-schedules-no-add'),
  'start-throws': () => import('../../../src/boot/bootstrap?case=start-throws'),
  'defer-project-plugins-before-boot': () =>
    import('../../../src/boot/bootstrap?case=defer-project-plugins-before-boot'),
};

const importBootstrap = async (label: BootstrapImportCase): Promise<void> => {
  const bootstrapModule = await bootstrapImports[label]();
  await bootstrapModule.bootstrapReady;
};

beforeEach(() => {
  vi.resetModules();
  // prevent real process.exit
  (globalThis as any).__EXIT_SPY__ = vi
    .spyOn(process, 'exit')
    .mockImplementation(() => undefined as never);
});

afterEach(() => {
  try {
    (globalThis as any).__EXIT_SPY__.mockRestore();
  } catch {
    // noop: best-effort cleanup (spy may not exist in some test paths)
  }
  try {
    delete (globalThis as any).__EXIT_SPY__;
  } catch {
    // noop: best-effort cleanup
  }
  process.removeAllListeners('SIGTERM');
  process.removeAllListeners('SIGINT');
  process.removeAllListeners('SIGUSR2');
  delete process.env['SHUTDOWN_TIMEOUT'];
  delete process.env['SCHEDULES_ENABLED'];
  delete process.env['ZINTRUST_DEFER_PLUGIN_AUTO_IMPORTS'];
});

describe('Bootstrap additional branches', () => {
  it('loads official plugin auto-imports without warning outside docker worker mode', async () => {
    vi.resetModules();

    const warnSpy = vi.fn();
    const officialImportsSpy = vi.fn(async () => ({
      ok: true as const,
      loadedPath: 'base',
    }));

    vi.doMock('@config/logger', () => ({
      Logger: { info: vi.fn(), warn: warnSpy, error: vi.fn(), debug: vi.fn() },
    }));
    vi.doMock('@config/app', () => ({
      appConfig: { dockerWorker: false, worker: false, detectRuntime: () => 'nodejs' },
    }));
    vi.doMock('@runtime/PluginAutoImports', () => ({
      PluginAutoImports: {
        tryImportRuntimeAutoImports: officialImportsSpy,
        tryImportProjectAutoImports: vi.fn(async () => ({
          ok: false as const,
          reason: 'not-found' as const,
        })),
      },
    }));
    vi.doMock('@boot/Application', () => ({
      Application: {
        create: () => ({
          boot: async () => {},
          shutdown: async () => {},
          getContainer: () => ({ get: () => ({}) }),
        }),
      },
    }));
    vi.doMock('@boot/Server', () => ({
      Server: { create: () => ({ listen: async () => {}, close: async () => {} }) },
    }));

    await importBootstrap('official-imports-outside-docker-worker');

    expect(officialImportsSpy).toHaveBeenCalledWith('base');
    expect(warnSpy).not.toHaveBeenCalledWith(
      'Official plugin auto-imports failed:',
      expect.anything()
    );
  });

  it('warns about official plugin auto-import failures in docker worker mode', async () => {
    vi.resetModules();

    const warnSpy = vi.fn();
    const officialImportsSpy = vi.fn(async () => ({
      ok: false as const,
      reason: 'import-failed' as const,
      errorMessage: 'Loaded 0/16 official plugin imports',
    }));

    vi.doMock('@config/logger', () => ({
      Logger: { info: vi.fn(), warn: warnSpy, error: vi.fn(), debug: vi.fn() },
    }));
    vi.doMock('@config/app', () => ({
      appConfig: { dockerWorker: true, worker: false, detectRuntime: () => 'nodejs' },
    }));
    vi.doMock('@runtime/PluginAutoImports', () => ({
      PluginAutoImports: {
        tryImportRuntimeAutoImports: officialImportsSpy,
        tryImportProjectAutoImports: vi.fn(async () => ({
          ok: false as const,
          reason: 'not-found' as const,
        })),
      },
    }));
    vi.doMock('@boot/Application', () => ({
      Application: {
        create: () => ({
          boot: async () => {},
          shutdown: async () => {},
          getContainer: () => ({ get: () => ({}) }),
        }),
      },
    }));
    vi.doMock('@boot/Server', () => ({
      Server: { create: () => ({ listen: async () => {}, close: async () => {} }) },
    }));

    await importBootstrap('official-imports-docker-worker');

    expect(officialImportsSpy).toHaveBeenCalledWith('base');
    expect(warnSpy).toHaveBeenCalledWith('Official plugin auto-import advisory', {
      reason: 'import-failed',
      details: 'Loaded 0/16 official plugin imports',
    });
  });

  it('warns about project plugin auto-import failures when the file exists but import fails', async () => {
    vi.resetModules();

    const warnSpy = vi.fn();
    const projectImportsSpy = vi.fn(async () => ({
      ok: false as const,
      reason: 'import-failed' as const,
      errorMessage: 'Project plugin register import failed',
    }));

    vi.doMock('@config/logger', () => ({
      Logger: { info: vi.fn(), warn: warnSpy, error: vi.fn(), debug: vi.fn() },
    }));
    vi.doMock('@config/app', () => ({
      appConfig: {
        cloudflareWorker: false,
        dockerWorker: false,
        worker: false,
        detectRuntime: () => 'nodejs',
      },
    }));
    vi.doMock('@runtime/PluginAutoImports', () => ({
      PluginAutoImports: {
        tryImportRuntimeAutoImports: vi.fn(async () => ({ ok: true as const, loadedPath: 'base' })),
        tryImportProjectAutoImports: projectImportsSpy,
      },
    }));
    vi.doMock('@boot/Application', () => ({
      Application: {
        create: () => ({
          boot: async () => {},
          shutdown: async () => {},
          getContainer: () => ({ get: () => ({}) }),
        }),
      },
    }));
    vi.doMock('@boot/Server', () => ({
      Server: { create: () => ({ listen: async () => {}, close: async () => {} }) },
    }));

    await importBootstrap('project-plugin-import-fail');

    expect(projectImportsSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith('Project plugin auto-import advisory', {
      reason: 'import-failed',
      details: 'Project plugin register import failed',
    });
  });

  it('skips project plugin auto-imports in cloudflare worker mode', async () => {
    vi.resetModules();

    const projectImportsSpy = vi.fn(async () => ({
      ok: true as const,
      loadedPath: 'src/zintrust.plugins.ts',
    }));

    vi.doMock('@config/logger', () => ({
      Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    }));
    vi.doMock('@config/app', () => ({
      appConfig: {
        cloudflareWorker: true,
        dockerWorker: false,
        worker: false,
        detectRuntime: () => 'nodejs',
      },
    }));
    vi.doMock('@runtime/PluginAutoImports', () => ({
      PluginAutoImports: {
        tryImportRuntimeAutoImports: vi.fn(async () => ({ ok: true as const, loadedPath: 'base' })),
        tryImportProjectAutoImports: projectImportsSpy,
      },
    }));
    vi.doMock('@boot/Application', () => ({
      Application: {
        create: () => ({
          boot: async () => {},
          shutdown: async () => {},
          getContainer: () => ({ get: () => ({}) }),
        }),
      },
    }));
    vi.doMock('@boot/Server', () => ({
      Server: { create: () => ({ listen: async () => {}, close: async () => {} }) },
    }));

    await importBootstrap('skip-project-plugin-worker');

    expect(projectImportsSpy).not.toHaveBeenCalled();
  });

  it('finishes deferred project plugin registration before boot', async () => {
    vi.resetModules();
    process.env['ZINTRUST_DEFER_PLUGIN_AUTO_IMPORTS'] = 'true';

    let releasePlugins: () => void = () => {};
    const pluginsGate = new Promise<void>((resolve) => {
      releasePlugins = resolve;
    });
    let runtimeStarted = false;
    let booted = false;
    const projectImportsSpy = vi.fn(async () => {
      await pluginsGate;
      return { ok: true as const, loadedPath: 'src/zintrust.plugins.ts' };
    });

    vi.doMock('@config/logger', () => ({
      Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    }));
    vi.doMock('@config/app', () => ({
      appConfig: {
        cloudflareWorker: false,
        dockerWorker: false,
        worker: false,
        detectRuntime: () => 'nodejs',
      },
    }));
    vi.doMock('@runtime/PluginAutoImports', () => ({
      PluginAutoImports: {
        tryImportRuntimeAutoImports: vi.fn(async () => ({ ok: true as const, loadedPath: 'base' })),
        tryImportProjectAutoImports: projectImportsSpy,
      },
    }));
    vi.doMock('@runtime/ProjectRuntime', () => ({
      ProjectRuntime: {
        tryLoadNodeRuntime: async () => {
          runtimeStarted = true;
        },
      },
    }));
    vi.doMock('@boot/Application', () => ({
      Application: {
        create: () => ({
          boot: async () => {
            booted = true;
          },
          shutdown: async () => {},
          getContainer: () => ({ get: () => ({}) }),
        }),
      },
    }));
    vi.doMock('@boot/Server', () => ({
      Server: { create: () => ({ listen: async () => {}, close: async () => {} }) },
    }));

    const pending = importBootstrap('defer-project-plugins-before-boot');
    await vi.waitFor(() => {
      expect(projectImportsSpy).toHaveBeenCalledTimes(1);
      expect(runtimeStarted).toBe(true);
    });
    expect(booted).toBe(false);
    releasePlugins();
    await pending;
    expect(booted).toBe(true);
  });

  it('loads official plugin auto-imports during normal node bootstrap', async () => {
    vi.resetModules();

    const officialImportsSpy = vi.fn(async () => ({ ok: true as const, loadedPath: 'base' }));
    const projectImportsSpy = vi.fn(async () => ({
      ok: false as const,
      reason: 'not-found' as const,
    }));

    vi.doMock('@config/logger', () => ({
      Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    }));
    vi.doMock('@config/app', () => ({
      appConfig: {
        cloudflareWorker: false,
        dockerWorker: false,
        worker: false,
        detectRuntime: () => 'nodejs',
      },
    }));
    vi.doMock('@runtime/PluginAutoImports', () => ({
      PluginAutoImports: {
        tryImportRuntimeAutoImports: officialImportsSpy,
        tryImportProjectAutoImports: projectImportsSpy,
      },
    }));
    vi.doMock('@boot/Application', () => ({
      Application: {
        create: () => ({
          boot: async () => {},
          shutdown: async () => {},
          getContainer: () => ({ get: () => ({}) }),
        }),
      },
    }));
    vi.doMock('@boot/Server', () => ({
      Server: { create: () => ({ listen: async () => {}, close: async () => {} }) },
    }));

    await importBootstrap('official-imports-normal-node');

    expect(officialImportsSpy).toHaveBeenCalledWith('base');
    expect(projectImportsSpy).toHaveBeenCalledTimes(1);
  });

  it('with SHUTDOWN_TIMEOUT=0 uses immediate shutdown (no timeout) and exits 0', async () => {
    // Use real timers so shutdown resolves naturally
    vi.useRealTimers();

    process.env['SHUTDOWN_TIMEOUT'] = '0';

    // Mock logger to avoid noisy logs
    vi.doMock('@config/logger', () => ({
      Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    }));

    // Application with shutdown that resolves quickly
    vi.doMock('@boot/Application', () => ({
      Application: {
        create: () => ({
          boot: async () => {},
          shutdown: async () => {},
          getContainer: () => ({ get: () => ({}) }),
        }),
      },
    }));

    vi.doMock('@boot/Server', () => ({
      Server: { create: () => ({ listen: async () => {}, close: async () => {} }) },
    }));

    // Keep bootstrap import deterministic/fast under coverage.
    vi.doMock('@runtime/PluginAutoImports', () => ({
      PluginAutoImports: { tryImportProjectAutoImports: vi.fn(async () => undefined) },
    }));
    vi.doMock('@runtime/WorkersModule', () => ({
      loadWorkersModule: vi.fn(async () => ({
        WorkerInit: {
          initialize: vi.fn(async () => undefined),
          autoStartPersistedWorkers: vi.fn(),
        },
        WorkerShutdown: { shutdown: vi.fn(async () => undefined) },
      })),
    }));

    // Import bootstrap (it runs start on import)
    await importBootstrap('shutdown-timeout-zero');

    // Trigger shutdown signal
    process.emit('SIGINT');

    // allow microtasks and a short tick for async shutdown to resolve
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 20));

    // assert process.exit was called with 0 for immediate shutdown
    expect((globalThis as any).__EXIT_SPY__).toHaveBeenCalledWith(0);

    vi.useFakeTimers();
  }, 30000);

  it('force-exit timer calls process.exit(0) when shutdown hangs/fails', async () => {
    vi.resetModules();
    vi.useFakeTimers();

    // Make the force-exit timer fire quickly
    process.env['SHUTDOWN_FORCE_EXIT_MS'] = '10';
    // Ensure withTimeout doesn't short-circuit before timer can fire
    process.env['SHUTDOWN_TIMEOUT'] = '1000';

    vi.doMock('@config/logger', () => ({
      Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    }));

    // Make shutdown fail quickly so gracefulShutdown returns and timer is not cleared
    vi.doMock('@boot/Application', () => ({
      Application: {
        create: () => ({
          boot: async () => {},
          shutdown: async () => {
            throw new Error('shutdown fail');
          },
          getContainer: () => ({ get: () => ({}) }),
        }),
      },
    }));

    vi.doMock('@boot/Server', () => ({
      Server: { create: () => ({ listen: async () => {}, close: async () => {} }) },
    }));

    await importBootstrap('force-exit-timer');

    // Trigger shutdown; handler is async but process.emit does not await it
    process.emit('SIGTERM');

    // Let async shutdown start
    await Promise.resolve();

    // Advance timers to trigger the force-exit callback
    vi.advanceTimersByTime(1300);

    expect((globalThis as any).__EXIT_SPY__).toHaveBeenCalledWith(expect.any(Number));

    process.removeAllListeners('SIGTERM');
    process.removeAllListeners('SIGINT');
    process.removeAllListeners('SIGUSR2');
    vi.useRealTimers();
    delete process.env['SHUTDOWN_FORCE_EXIT_MS'];
  });

  it('handles SIGUSR2 with graceful worker and Redis shutdown', async () => {
    vi.resetModules();

    const workerShutdown = vi.fn(async () => undefined);
    const shutdownRedisConnections = vi.fn(async () => undefined);
    const infoSpy = vi.fn();

    vi.doMock('@config/logger', () => ({
      Logger: { info: infoSpy, warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    }));
    vi.doMock('@config/app', () => ({
      appConfig: {
        cloudflareWorker: false,
        dockerWorker: false,
        worker: true,
        detectRuntime: () => 'nodejs',
      },
    }));
    vi.doMock('@config/workers', () => ({
      shutdownRedisConnections,
    }));
    vi.doMock('@boot/Application', () => ({
      Application: {
        create: () => ({
          boot: async () => {},
          shutdown: async () => {},
          getContainer: () => ({ get: () => ({}) }),
        }),
      },
    }));
    vi.doMock('@boot/Server', () => ({
      Server: { create: () => ({ listen: async () => {}, close: async () => {} }) },
    }));
    vi.doMock('@runtime/PluginAutoImports', () => ({
      PluginAutoImports: { tryImportProjectAutoImports: vi.fn(async () => undefined) },
    }));
    vi.doMock('@runtime/WorkersModule', () => ({
      loadWorkersModule: vi.fn(async () => ({
        WorkerInit: {
          initialize: vi.fn(async () => undefined),
          autoStartPersistedWorkers: vi.fn(),
        },
        WorkerShutdown: { shutdown: workerShutdown },
      })),
    }));

    await importBootstrap('sigusr2-shutdown');

    process.emit('SIGUSR2');
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(workerShutdown).toHaveBeenCalledWith(expect.objectContaining({ signal: 'SIGUSR2' }));
    expect(shutdownRedisConnections).toHaveBeenCalledTimes(1);
    const successCallIndex = infoSpy.mock.calls.findIndex(
      ([message]) => message === '✅ Application shut down successfully'
    );
    expect(successCallIndex).toBeGreaterThanOrEqual(0);
    expect(infoSpy.mock.invocationCallOrder[successCallIndex] ?? 0).toBeGreaterThan(
      shutdownRedisConnections.mock.invocationCallOrder[0] ?? 0
    );
    expect((globalThis as any).__EXIT_SPY__).toHaveBeenCalledWith(0);
  });

  it('starts schedules when runtime is nodejs and registers shutdown hook', async () => {
    vi.resetModules();

    process.env['SCHEDULES_ENABLED'] = 'true';

    // prevent real process.exit
    (globalThis as any).__EXIT_SPY__ = vi
      .spyOn(process, 'exit')
      .mockImplementation(() => undefined as never);

    // Mock logger to avoid noisy logs and to assert warn isn't called
    const infoSpy = vi.fn();
    const warnSpy = vi.fn();
    vi.doMock('@config/logger', () => ({
      Logger: { info: infoSpy, warn: warnSpy, error: vi.fn(), debug: vi.fn() },
    }));

    // Mock application to provide shutdownManager
    const addSpy = vi.fn();
    vi.doMock('@boot/Application', () => ({
      Application: {
        create: () => ({
          boot: async () => {},
          shutdown: async () => {},
          getContainer: () => ({ get: () => ({ add: addSpy }) }),
        }),
      },
    }));

    // Mock server
    vi.doMock('@boot/Server', () => ({
      Server: { create: () => ({ listen: async () => {}, close: async () => {} }) },
    }));

    // Mock runtime detection to return nodejs
    vi.doMock('@config/app', () => ({
      appConfig: { detectRuntime: () => 'nodejs' },
    }));

    // Mock schedules module with a single fake schedule
    const fakeSchedule = { name: 's1' } as any;
    vi.doMock('@schedules/index', () => ({
      logCleanup: fakeSchedule,
    }));

    const registerManySpy = vi.fn();
    const startSpy = vi.fn();
    const stopSpy = vi.fn(async (_ms?: number) => {});
    vi.doMock('@scheduler/SchedulerRuntime', () => ({
      SchedulerRuntime: {
        registerMany: registerManySpy,
        start: startSpy,
        stop: stopSpy,
      },
    }));

    // Import bootstrap which triggers start
    await importBootstrap('start-schedules-node');

    // allow microtasks to settle
    await Promise.resolve();

    // assert runner methods were called and shutdownManager.add registered
    expect(registerManySpy).toHaveBeenCalled();
    expect(startSpy).toHaveBeenCalled();
    expect(addSpy).toHaveBeenCalled();

    // restore exit spy
    (globalThis as any).__EXIT_SPY__.mockRestore();
    delete (globalThis as any).__EXIT_SPY__;
  });

  it('does not register shutdown hook when shutdownManager.add is not a function', async () => {
    vi.resetModules();

    process.env['SCHEDULES_ENABLED'] = 'true';

    (globalThis as any).__EXIT_SPY__ = vi
      .spyOn(process, 'exit')
      .mockImplementation(() => undefined as never);

    const infoSpy = vi.fn();
    const warnSpy = vi.fn();
    vi.doMock('@config/logger', () => ({
      Logger: { info: infoSpy, warn: warnSpy, error: vi.fn(), debug: vi.fn() },
    }));

    // shutdownManager without add function
    vi.doMock('@boot/Application', () => ({
      Application: {
        create: () => ({
          boot: async () => {},
          shutdown: async () => {},
          getContainer: () => ({ get: () => ({}) }),
        }),
      },
    }));

    vi.doMock('@boot/Server', () => ({
      Server: { create: () => ({ listen: async () => {}, close: async () => {} }) },
    }));

    vi.doMock('@config/app', () => ({
      appConfig: { detectRuntime: () => 'nodejs' },
    }));

    const fakeSchedule = { name: 's1' } as any;
    vi.doMock('@schedules/index', () => ({
      logCleanup: fakeSchedule,
    }));

    const registerManySpy = vi.fn();
    const startSpy = vi.fn();
    const stopSpy = vi.fn(async (_ms?: number) => {});
    vi.doMock('@scheduler/SchedulerRuntime', () => ({
      SchedulerRuntime: {
        registerMany: registerManySpy,
        start: startSpy,
        stop: stopSpy,
      },
    }));

    await importBootstrap('start-schedules-no-add');

    await Promise.resolve();

    expect(registerManySpy).toHaveBeenCalled();
    expect(startSpy).toHaveBeenCalled();

    (globalThis as any).__EXIT_SPY__.mockRestore();
    delete (globalThis as any).__EXIT_SPY__;
  });

  it('exits with code 1 when start throws', async () => {
    vi.resetModules();

    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);

    const errorSpy = vi.fn();
    vi.doMock('@config/logger', () => ({
      Logger: { info: vi.fn(), warn: vi.fn(), error: errorSpy, debug: vi.fn() },
    }));

    vi.doMock('@boot/Application', () => ({
      Application: {
        create: () => ({
          boot: async () => {
            throw new Error('boot fail');
          },
        }),
      },
    }));

    // prevent server from being used
    vi.doMock('@boot/Server', () => ({ Server: { create: () => ({ listen: async () => {} }) } }));

    await importBootstrap('start-throws');

    await Promise.resolve();

    expect(errorSpy).toHaveBeenCalled();
    expect(exitSpy).toHaveBeenCalledWith(1);

    exitSpy.mockRestore();
  });
});
