/**
 * Application Bootstrap
 * Entry point for running the ZinTrust server
 * Sealed namespace for immutability
 */

import type { ISchedule } from '@/scheduler/types';
import { Application } from '@boot/Application';
import { Server } from '@boot/Server';
import { appConfig } from '@config/app';
import { Cloudflare } from '@config/cloudflare';
import { Env } from '@config/env';
import { Logger } from '@config/logger';
import { shutdownRedisConnections } from '@config/workers';
import { ErrorFactory } from '@exceptions/ZintrustError';
import { ShutdownTrace } from '@helper/ShutdownTrace';
import { ProjectRuntime } from '@runtime/ProjectRuntime';
import { StartupErrorLogging } from '@runtime/StartupErrorLogging';
import { WorkerProjectAutoImports } from '@runtime/WorkerProjectAutoImports';
import { loadWorkersModule } from '@runtime/WorkersModule';

let appInstance: ReturnType<typeof Application.create> | undefined;
let serverInstance: ReturnType<typeof Server.create> | undefined;
let isShuttingDown = false;
let shutdownHandlersRegistered = false;

const shouldSkipProjectPluginAutoImports = (): boolean => {
  return appConfig.cloudflareWorker === true || Cloudflare.getWorkersEnv() !== null;
};

type PluginAutoImportsApi = (typeof import('@runtime/PluginAutoImports'))['PluginAutoImports'];

/**
 * Opt-in overlap of project plugin imports with runtime-hook loading.
 * Those imports register drivers boot consumes, so they still finish before
 * `app.boot()` even when this flag is on. Official `base` imports stay eager.
 */
const isPluginAutoImportDeferralEnabled = (): boolean =>
  Env.getBool('ZINTRUST_DEFER_PLUGIN_AUTO_IMPORTS', false);

const importProjectPlugins = async (plugins: PluginAutoImportsApi): Promise<void> => {
  if (shouldSkipProjectPluginAutoImports()) return;

  const projectImports = await plugins.tryImportProjectAutoImports();
  if (!projectImports.ok && projectImports.reason !== 'not-found') {
    Logger.warn('Project plugin auto-import advisory', {
      reason: projectImports.reason,
      details: projectImports.errorMessage,
    });
  }
};

const logBootstrapErrorDetails = (error: unknown): void => {
  StartupErrorLogging.logDetails(error, {
    errors: 'Startup configuration errors:',
    warnings: 'Startup configuration warnings:',
    report: 'Startup health report:',
  });
};

const startSchedulesIfNeeded = async (
  application: ReturnType<typeof Application.create>
): Promise<void> => {
  try {
    if (Env.getBool('SCHEDULES_ENABLED', false) === false) return;
    const runtime = appConfig.detectRuntime();
    if (runtime !== 'nodejs' && runtime !== 'fargate') return;
    const { SchedulerRuntime } = await import('@scheduler/SchedulerRuntime');
    const coreSchedules = await import('@schedules/index');
    let appSchedules: Record<string, unknown> = {};
    try {
      const appSchedulesModuleId = '@app/' + 'Schedules';
      appSchedules = (await import(appSchedulesModuleId)) as unknown as Record<string, unknown>;
    } catch {
      /* v8 ignore next */
      appSchedules = {};
    }

    const isSchedule = (value: unknown): value is { name: string } => {
      if (value === null || value === undefined || typeof value !== 'object') return false;
      return (
        'name' in value &&
        typeof (value as { name?: unknown }).name === 'string' &&
        (value as { name: string }).name.trim().length > 0
      );
    };

    const coreScheduleEntries = Object.values(coreSchedules).filter(
      isSchedule
    ) as unknown as ISchedule[];
    const appScheduleEntries = Object.values(appSchedules).filter(
      isSchedule
    ) as unknown as ISchedule[];

    SchedulerRuntime.registerMany(coreScheduleEntries, 'core');
    SchedulerRuntime.registerMany(appScheduleEntries, 'app');

    SchedulerRuntime.start();

    // Add shutdown hook to stop schedules gracefully
    const shutdownManager = application.getContainer().get('shutdownManager');
    if (
      (typeof shutdownManager === 'object' || typeof shutdownManager === 'function') &&
      shutdownManager !== null &&
      'add' in shutdownManager &&
      typeof (shutdownManager as { add?: unknown }).add === 'function'
    ) {
      (shutdownManager as { add: (fn: () => Promise<void> | void) => void }).add(async () => {
        const scheduleTimeoutMs = Env.getInt('SCHEDULE_SHUTDOWN_TIMEOUT_MS', 30000);
        await SchedulerRuntime.stop(scheduleTimeoutMs);
      });
    }
  } catch (err) {
    Logger.warn('Failed to start schedules:', err as Error);
  }
};

const withTimeout = async <T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> => {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise;

  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = globalThis.setTimeout(() => {
        reject(ErrorFactory.createGeneralError(label, { timeoutMs }));
      }, timeoutMs);
    });

    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutId !== undefined) globalThis.clearTimeout(timeoutId);
  }
};

const shutdownWorkersIfNeeded = async (
  signal: string,
  remainingMs: () => number
): Promise<void> => {
  const shutdownWorkers = Env.getBool('SHUTDOWN_WORKER', true);
  if (!shutdownWorkers) {
    return;
  }
  if (
    appConfig.worker !== true ||
    (appConfig.detectRuntime() !== 'nodejs' && appConfig.detectRuntime() !== 'lambda') ||
    appConfig.dockerWorker === true
  ) {
    return;
  }

  try {
    ShutdownTrace.log('bootstrap.graceful-shutdown.worker-shutdown.start', {
      signal,
      remainingMs: remainingMs(),
    });
    const workers = await loadWorkersModule();
    const workerBudgetMs = Math.min(15000, remainingMs());
    await withTimeout(
      workers.WorkerShutdown.shutdown({
        signal,
        timeout: workerBudgetMs,
        forceExit: false,
      }),
      workerBudgetMs,
      'Worker shutdown timed out'
    );
    ShutdownTrace.logHandles('bootstrap.graceful-shutdown.worker-shutdown.complete', {
      workerBudgetMs,
      remainingMs: remainingMs(),
    });
  } catch (error) {
    Logger.warn('Worker shutdown failed (continuing with app shutdown)', error as Error);
    ShutdownTrace.logHandles('bootstrap.graceful-shutdown.worker-shutdown.failed', {
      remainingMs: remainingMs(),
    });
  }
};

const shutdownServerIfNeeded = async (remainingMs: () => number): Promise<void> => {
  if (serverInstance === undefined) return;

  ShutdownTrace.log('bootstrap.graceful-shutdown.server-close.start', {
    remainingMs: remainingMs(),
  });
  await serverInstance.close();
  ShutdownTrace.logHandles('bootstrap.graceful-shutdown.server-close.complete', {
    remainingMs: remainingMs(),
  });
};

const shutdownAppIfNeeded = async (remainingMs: () => number): Promise<void> => {
  if (appInstance === undefined) return;

  try {
    const appBudgetMs = Math.min(5000, remainingMs());
    ShutdownTrace.log('bootstrap.graceful-shutdown.app-shutdown.start', {
      appBudgetMs,
      remainingMs: remainingMs(),
    });
    await withTimeout(appInstance.shutdown(), appBudgetMs, 'App shutdown timed out');
    ShutdownTrace.logHandles('bootstrap.graceful-shutdown.app-shutdown.complete', {
      appBudgetMs,
      remainingMs: remainingMs(),
    });
  } catch (error) {
    Logger.warn('App shutdown failed or timed out, forcing exit', error as Error);
    ShutdownTrace.logHandles('bootstrap.graceful-shutdown.app-shutdown.failed', {
      remainingMs: remainingMs(),
    });
  }
};

const shutdownTrackedRedis = async (remainingMs: () => number): Promise<void> => {
  try {
    const redisBudgetMs = Math.max(250, Math.min(3000, remainingMs()));
    ShutdownTrace.log('bootstrap.graceful-shutdown.redis-shutdown.start', {
      redisBudgetMs,
      remainingMs: remainingMs(),
    });
    await withTimeout(
      shutdownRedisConnections(),
      redisBudgetMs,
      'Redis connection shutdown timed out'
    );
    ShutdownTrace.logHandles('bootstrap.graceful-shutdown.redis-shutdown.complete', {
      redisBudgetMs,
      remainingMs: remainingMs(),
    });
  } catch (error) {
    Logger.warn('Redis connection shutdown failed (continuing with app shutdown)', error as Error);
    ShutdownTrace.logHandles('bootstrap.graceful-shutdown.redis-shutdown.failed', {
      remainingMs: remainingMs(),
    });
  }
};

const runGracefulShutdownPhases = async (
  signal: string,
  remainingMs: () => number
): Promise<void> => {
  await shutdownWorkersIfNeeded(signal, remainingMs);
  await shutdownServerIfNeeded(remainingMs);
  await shutdownAppIfNeeded(remainingMs);
  await shutdownTrackedRedis(remainingMs);

  Logger.info('✅ Application shut down successfully');
  ShutdownTrace.logHandles('bootstrap.graceful-shutdown.complete', {
    remainingMs: remainingMs(),
  });
};

const gracefulShutdown = async (signal: string): Promise<void> => {
  if (isShuttingDown) return;
  isShuttingDown = true;

  const shutdownBudgetMs = Env.getInt('SHUTDOWN_TIMEOUT', 10000);
  const minForceExitMs = shutdownBudgetMs + 250;
  const forceExitMs = Math.max(Env.getInt('SHUTDOWN_FORCE_EXIT_MS', 10000), minForceExitMs);
  const deadlineMs = Date.now() + shutdownBudgetMs;
  const remainingMs = (): number => Math.max(0, deadlineMs - Date.now());
  Logger.info(`${signal} received, shutting down gracefully...`);
  ShutdownTrace.logHandles('bootstrap.graceful-shutdown.received', {
    signal,
    shutdownBudgetMs,
    forceExitMs,
    workerEnabled: appConfig.worker,
  });

  try {
    const forceExitTimer = globalThis.setTimeout(() => {
      process.exit(0);
    }, forceExitMs);

    // Best-effort: don't keep the process alive just for this timer
    (forceExitTimer as unknown as { unref?: () => void }).unref?.();

    await withTimeout(
      runGracefulShutdownPhases(signal, remainingMs),
      shutdownBudgetMs,
      'Graceful shutdown timed out'
    );

    globalThis.clearTimeout(forceExitTimer);

    process.exit(0);
  } catch (error: unknown) {
    Logger.error('Graceful shutdown failed:', error as Error);
    ShutdownTrace.logHandles('bootstrap.graceful-shutdown.error', {
      error: error instanceof Error ? error.message : String(error),
    });
    process.exit(1);
  }
};

async function useWorkerStarter(): Promise<void> {
  // Check if workers are enabled in this environment
  if (!appConfig.worker || appConfig.dockerWorker === true) {
    Logger.info(
      'Workers disabled in this runtime (WORKER_ENABLED=false && DOCKER_WORKER=true), skipping worker management initialization'
    );
    return;
  }

  // Initialize worker management system
  let workerInit: { autoStartPersistedWorkers?: () => Promise<void> } | null = null;
  try {
    const projectWorkerEntrypoint =
      await WorkerProjectAutoImports.tryImportProjectWorkerEntrypoint();
    if (!projectWorkerEntrypoint.ok && projectWorkerEntrypoint.reason === 'import-failed') {
      Logger.warn(
        `Project worker entrypoint import failed: ${projectWorkerEntrypoint.errorMessage ?? 'Unknown error'}`
      );
    }

    const workers = await loadWorkersModule();
    if (workers?.WorkerInit !== undefined) {
      workerInit = workers.WorkerInit;
      await workers.WorkerInit.initialize({
        enableResourceMonitoring: true,
        enableHealthMonitoring: true,
        enableAutoScaling: false, // Disabled by default, enable via config
        registerShutdownHandlers: true,
        resourceMonitoringInterval: 60000,
      });
      Logger.info('Worker management system initialized');
    }
  } catch {
    // Logger.warn('Worker management system initialization failed (non-fatal)', error as Error);
    // Non-fatal - application can still run without worker management
  }
  if (workerInit?.autoStartPersistedWorkers) {
    await workerInit.autoStartPersistedWorkers();
  }
}
/**
 * Bootstrap implementation
 */
const BootstrapFunctions = Object.freeze({
  /**
   * Bootstrap and start the server
   */
  async start(): Promise<void> {
    try {
      // Ensure project-installed adapters/drivers are registered for web server.
      // (This is driven by src/zintrust.plugins.ts generated by `zin plugin install`.)
      let deferredProjectPlugins: Promise<void> | undefined;
      try {
        const { PluginAutoImports } = await import('@runtime/PluginAutoImports');
        const officialImports = await PluginAutoImports.tryImportRuntimeAutoImports('base');
        if (!officialImports.ok) {
          Logger.warn('Official plugin auto-import advisory', {
            reason: officialImports.reason,
            details: officialImports.errorMessage,
          });
        }

        if (isPluginAutoImportDeferralEnabled()) {
          // Overlap registration with the runtime hook load below. Boot still
          // waits: project plugins register the drivers health checks use.
          deferredProjectPlugins = importProjectPlugins(PluginAutoImports).catch(
            (error: unknown) => {
              Logger.warn('Deferred project plugin auto-import failed', error as Error);
            }
          );
        } else {
          await importProjectPlugins(PluginAutoImports);
        }
      } catch (error) {
        // best-effort; run without plugins if loader fails (e.g. non-Node runtime)
        Logger.warn('Plugin auto-imports loader skipped:', error as Error);
      }

      try {
        await ProjectRuntime.tryLoadNodeRuntime();
      } catch (error) {
        Logger.warn('Project runtime hook loader skipped:', error as Error);
      }

      if (deferredProjectPlugins !== undefined) {
        await deferredProjectPlugins;
      }

      // Create application instance
      // if (Env.ZINTRUST_PROJECT_ROOT) {
      // }
      const app = Application.create(Env.ZINTRUST_PROJECT_ROOT || undefined);
      appInstance = app;

      // Boot application
      await app.boot();

      // Get port and host from environment
      const port = Env.getInt('PORT', 7777);
      const host = Env.get('HOST', 'localhost');

      // Create and start server
      const server = Server.create(app, port, host);
      serverInstance = server;

      // Start listening
      await server.listen();

      Logger.info(`Server running at http://${host}:${port}`);
      Logger.info(`ZinTrust documentation at http://${host}:${port}/zintrust-doc`);

      // Start schedules for long-running runtimes (Node.js / Fargate)
      await startSchedulesIfNeeded(app);

      if (
        appConfig.worker === true &&
        appConfig.dockerWorker === false &&
        (appConfig.detectRuntime() === 'nodejs' || appConfig.detectRuntime() === 'lambda')
      ) {
        await useWorkerStarter();
      }
    } catch (error) {
      try {
        Logger.error('Failed to bootstrap application:', error as Error);
      } catch {
        // best-effort logging
      }
      logBootstrapErrorDetails(error);

      process.exit(1);
    }
  },

  /**
   * Handle graceful shutdown
   */
  setupShutdownHandler(): void {
    if (shutdownHandlersRegistered) return;
    shutdownHandlersRegistered = true;

    process.on('SIGTERM', async () => {
      await gracefulShutdown('SIGTERM');
    });

    process.on('SIGINT', async () => {
      await gracefulShutdown('SIGINT');
    });

    process.on('SIGUSR2', async () => {
      await gracefulShutdown('SIGUSR2');
    });
  },
});

const startBootstrap = async (): Promise<void> => {
  try {
    await BootstrapFunctions.start();
    BootstrapFunctions.setupShutdownHandler();
  } catch (error) {
    try {
      Logger.error('Failed to bootstrap application:', error as Error);
    } catch {
      // best-effort logging
    }

    process.exit(1);
  }
};

// Run bootstrap without parse-time top-level await so Worker bundles can load this module.
export const bootstrapReady = startBootstrap();
