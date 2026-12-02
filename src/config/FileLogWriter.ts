/* eslint-disable no-await-in-loop -- Backpressure and rollover require ordered stream operations. */
/**
 * FileLogWriter (Node.js only)
 *
 * Provides best-effort file logging with daily + size-based rotation.
 * Uses async write streams to avoid blocking the event loop.
 */

import { ensureDirSafe } from '@common/index';
import { Env } from '@config/env';
import * as fs from '@node-singletons/fs';
import * as path from '@node-singletons/path';
import { emitWarning } from '@node-singletons/process';

const MAX_PENDING_BYTES = 1024 * 1024;
const MAX_PENDING_WRITES = 4096;
const pendingWrites: Array<{ file: string; content: string; bytes: number }> = [];
let pendingBytes = 0;
let droppedWrites = 0;
let lastError: string | undefined;
let activeStream: fs.WriteStream | undefined;
let activeFile: string | undefined;
let running: Promise<void> | undefined;
let flushRequested = false;
let ioStream: fs.WriteStream | undefined;
let completeIO: ((error?: Error | null) => void) | undefined;
let resumeIO: (() => void) | undefined;
let nextErrorReportAt = 0;

// Process warnings bypass Logger; rate limiting also bounds stderr pressure during sink failures.
const formatError = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error === undefined || error === null) return 'File log write failed';
  if (typeof error === 'symbol') return error.description ?? 'File log write failed (symbol)';
  if (typeof error === 'number' || typeof error === 'boolean' || typeof error === 'bigint') {
    return `${error}`;
  }
  if (typeof error === 'function') return 'File log write failed (function)';
  try {
    return JSON.stringify(error) ?? 'File log write failed (object)';
  } catch {
    return 'File log write failed (object)';
  }
};

const reportError = (error: unknown): void => {
  lastError = formatError(error);
  const now = Date.now();
  if (isWorkersRuntime() || now < nextErrorReportAt) return;
  nextErrorReportAt = now + 60_000;
  try {
    emitWarning(`File logging failed: ${lastError}`, {
      type: 'ZinTrustFileLogWarning',
      code: 'ZINTRUST_FILE_LOG_WRITE_FAILED',
    });
  } catch {
    // Failure reporting must never throw into application logging.
  }
};

// Per-process guards so the per-line sync filesystem scans only happen occasionally.
const MAINTENANCE_INTERVAL_MS = 60_000;
let dirEnsuredFor: string | null = null;
let nextCleanupAt = 0;
let nextRotateAt = 0;

const isWorkersRuntime = (): boolean => {
  const g = globalThis as { CF?: unknown; caches?: unknown; WebSocketPair?: unknown };
  return g.CF !== undefined || g.caches !== undefined || g.WebSocketPair !== undefined;
};

const canUseWriteStreams = (): boolean => {
  if (isWorkersRuntime()) return false;
  try {
    // Vitest's ESM module mocks can throw when accessing missing exports.
    // Treat missing createWriteStream as "no stream support".
    return (
      typeof (fs as unknown as { createWriteStream?: unknown }).createWriteStream === 'function'
    );
  } catch {
    return false;
  }
};

const appendFileSafe = (logFile: string, content: string): void => {
  if (isWorkersRuntime()) return;
  try {
    // Some tests/mock environments provide only appendFileSync (no streams).
    fs.appendFileSync(logFile, content);
  } catch (error) {
    reportError(error);
  }
};

const ensureDirSafeBestEffort = (dirPath: string): void => {
  try {
    if (typeof ensureDirSafe === 'function') {
      ensureDirSafe(dirPath);
      return;
    }
  } catch {
    // Fall back below when tests partially mock @common/index.
  }

  try {
    fs.mkdirSync(dirPath, { recursive: true });
  } catch (error) {
    reportError(error);
  }
};

const getCwdSafe = (): string => {
  try {
    if (typeof process === 'undefined' || typeof process.cwd !== 'function') return '';
    return process.cwd();
  } catch {
    return '';
  }
};

const getDateStr = (d: Date): string => d.toISOString().slice(0, 10);

const isAppLogFile = (fileName: string): boolean =>
  fileName.startsWith('app-') && fileName.endsWith('.log');

const parseDateFromLogFilename = (fileName: string): number | null => {
  const match = /^app-(\d{4}-\d{2}-\d{2})(?:-\d+)?\.log$/.exec(fileName);
  if (match?.[1] === undefined) return null;

  const parsed = Date.parse(`${match[1]}T00:00:00.000Z`);
  return Number.isNaN(parsed) ? null : parsed;
};

const isOlderThanCutoffByMtime = (fullPath: string, cutoff: number): boolean => {
  try {
    const stat = fs.statSync(fullPath);
    return stat.mtime.getTime() < cutoff;
  } catch (error) {
    reportError(error);
    return false;
  }
};

const safeUnlink = (fullPath: string): void => {
  try {
    fs.unlinkSync(fullPath);
  } catch (error) {
    reportError(error);
  }
};

const readDirSafe = (dirPath: string): string[] => {
  try {
    const entries = fs.readdirSync(dirPath);
    return Array.isArray(entries) ? entries : [];
  } catch (error) {
    reportError(error);
    return [];
  }
};

const shouldDeleteLogFile = (fileName: string, fullPath: string, cutoff: number): boolean => {
  const parsed = parseDateFromLogFilename(fileName);
  if (parsed !== null) return parsed < cutoff;

  return isOlderThanCutoffByMtime(fullPath, cutoff);
};

const cleanupOldLogs = (logsDir: string, keepDays: number): void => {
  if (keepDays <= 0) return;

  const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
  const files = readDirSafe(logsDir);
  if (files.length === 0) return;

  for (const fileName of files) {
    if (!isAppLogFile(fileName)) continue;

    const fullPath = path.join(logsDir, fileName);
    if (!shouldDeleteLogFile(fileName, fullPath, cutoff)) continue;

    safeUnlink(fullPath);
  }
};

/**
 * Time-gated cleanup so a hot logging path does not rescan the logs directory on every line.
 */
const maybeCleanupOldLogs = (logsDir: string, now: number): void => {
  if (now < nextCleanupAt) return;
  cleanupOldLogs(logsDir, Env.LOG_ROTATION_DAYS);
  nextCleanupAt = now + MAINTENANCE_INTERVAL_MS;
};

type CleanOnceOptions = {
  logsDir?: string;
  keepDays?: number;
  maxTotalSize?: number;
  keepFiles?: number;
};

const listAppLogFiles = (
  logsDir: string,
  order: 'newest-first' | 'oldest-first'
): Array<{ name: string; path: string }> => {
  const files = readDirSafe(logsDir)
    .filter((f) => isAppLogFile(f))
    .map((f) => ({ name: f, path: path.join(logsDir, f) }));

  return files.sort((a, b) => {
    if (a.name === b.name) return 0;
    const newerFirst = a.name < b.name ? 1 : -1;
    return order === 'newest-first' ? newerFirst : -newerFirst;
  });
};

const enforceKeepFilesPolicy = (
  filesNewestFirst: Array<{ name: string; path: string }>,
  keepFiles: number | undefined,
  deleted: string[]
): void => {
  if (typeof keepFiles !== 'number' || keepFiles < 0) return;
  if (filesNewestFirst.length <= keepFiles) return;

  const toDelete = filesNewestFirst.slice(keepFiles);
  for (const f of toDelete) {
    safeUnlink(f.path);
    deleted.push(f.path);
  }
};

const getFileSizesTotal = (
  filesOldestFirst: Array<{ name: string; path: string }>
): { total: number; sizes: Array<{ path: string; size: number }> } => {
  let total = 0;
  const sizes: Array<{ path: string; size: number }> = [];

  for (const file of filesOldestFirst) {
    try {
      const stat = fs.statSync(file.path);
      sizes.push({ path: file.path, size: stat.size });
      total += stat.size;
    } catch (error) {
      reportError(error);
    }
  }

  return { total, sizes };
};

const deleteOldestUntilWithinLimit = (
  sizesOldestFirst: Array<{ path: string; size: number }>,
  maxTotalSize: number,
  deleted: string[],
  initialTotal: number
): void => {
  let total = initialTotal;

  let idx = 0;
  while (total > maxTotalSize && idx < sizesOldestFirst.length) {
    const del = sizesOldestFirst[idx];
    safeUnlink(del.path);
    deleted.push(del.path);
    total -= del.size;
    idx++;
  }
};

const enforceMaxTotalSizePolicy = (
  logsDir: string,
  maxTotalSize: number | undefined,
  deleted: string[]
): void => {
  if (typeof maxTotalSize !== 'number' || maxTotalSize <= 0) return;

  const remainingOldestFirst = listAppLogFiles(logsDir, 'oldest-first');
  const { total, sizes } = getFileSizesTotal(remainingOldestFirst);
  deleteOldestUntilWithinLimit(sizes, maxTotalSize, deleted, total);
};

/**
 * Clean log files with additional retention policies.
 * Returns an array of deleted file paths for auditing/tests.
 */
export const cleanOnce = (options?: CleanOnceOptions): string[] => {
  if (isWorkersRuntime()) return [];
  const cwd = getCwdSafe();
  if (cwd === '') return [];

  const logsDir = options?.logsDir ?? path.join(cwd, 'logs');
  const keepDays = options?.keepDays ?? Env.LOG_ROTATION_DAYS;
  const maxTotalSize = options?.maxTotalSize ?? Env.getInt('LOG_MAX_TOTAL_SIZE', 0);
  const keepFiles = options?.keepFiles ?? Env.getInt('LOG_KEEP_FILES', 0);

  // Step 1: delete by age
  cleanupOldLogs(logsDir, keepDays);

  const deleted: string[] = [];

  // Step 2: enforce keepFiles (keep newest N files)
  const filesNewestFirst = listAppLogFiles(logsDir, 'newest-first');
  enforceKeepFilesPolicy(filesNewestFirst, keepFiles, deleted);

  // Step 3: enforce max total size
  enforceMaxTotalSizePolicy(logsDir, maxTotalSize, deleted);

  return deleted;
};

const rotateIfNeeded = (logFile: string, maxSizeBytes: number): void => {
  if (maxSizeBytes <= 0) return;

  try {
    if (!fs.existsSync(logFile)) return;

    const stat = fs.statSync(logFile);
    if (stat.size <= maxSizeBytes) return;

    const ext = '.log';
    const base = logFile.endsWith(ext) ? logFile.slice(0, -ext.length) : logFile;
    const rotated = `${base}-${Date.now()}${ext}`;
    fs.renameSync(logFile, rotated);
  } catch (error) {
    reportError(error);
  }
};

const closeStream = async (): Promise<void> => {
  const stream = activeStream;
  activeStream = undefined;
  activeFile = undefined;
  if (stream === undefined || stream.destroyed) return;
  await new Promise<void>((resolve) => {
    ioStream = stream;
    completeIO = () => resolve();
    stream.end(resolve);
  });
  completeIO = undefined;
  ioStream = undefined;
};

const getOrCreateStream = (logFile: string): fs.WriteStream => {
  if (activeStream !== undefined && !activeStream.destroyed) return activeStream;
  const stream = fs.createWriteStream(logFile, {
    flags: 'a',
    encoding: 'utf-8',
    highWaterMark: 64 * 1024,
  });
  stream.on('drain', () => resumeIO?.());
  stream.on('error', (error: Error) => {
    reportError(error);
    if (activeStream === stream) {
      activeStream = undefined;
      activeFile = undefined;
    }
    if (ioStream === stream) completeIO?.(error);
  });
  activeStream = stream;
  activeFile = logFile;
  return stream;
};

const writeToStream = async (stream: fs.WriteStream, content: string): Promise<void> => {
  ioStream = stream;
  await new Promise<void>((resolve, reject) => {
    let callbackDone = false;
    let drained = false;
    let submitted = false;
    const finish = (): void => {
      if (submitted && callbackDone && drained) resolve();
    };
    completeIO = (error) => {
      if (error !== null && error !== undefined) {
        reject(error);
        return;
      }
      callbackDone = true;
      finish();
    };
    resumeIO = () => {
      drained = true;
      finish();
    };
    const accepted = stream.write(content, completeIO);
    drained = drained || accepted !== false;
    submitted = true;
    finish();
  });
  completeIO = undefined;
  resumeIO = undefined;
  ioStream = undefined;
};

const drainWrites = async (): Promise<void> => {
  if (isWorkersRuntime()) {
    droppedWrites += pendingWrites.length;
    pendingWrites.length = 0;
    pendingBytes = 0;
    return;
  }
  while (pendingWrites.length > 0) {
    const entry = pendingWrites.shift();
    if (entry === undefined) break;
    try {
      const now = Date.now();
      if (activeFile !== entry.file || now >= nextRotateAt) {
        await closeStream();
        rotateIfNeeded(entry.file, Env.LOG_ROTATION_SIZE);
        nextRotateAt = now + MAINTENANCE_INTERVAL_MS;
      }
      await writeToStream(getOrCreateStream(entry.file), entry.content);
    } catch (error) {
      reportError(error);
      droppedWrites++;
      activeStream?.destroy();
      activeStream = undefined;
      activeFile = undefined;
    } finally {
      completeIO = undefined;
      resumeIO = undefined;
      ioStream = undefined;
      pendingBytes -= entry.bytes;
    }
  }
};

const scheduleWrites = (): void => {
  if (running !== undefined) return;
  running = Promise.resolve()
    .then(async () => {
      do {
        await drainWrites();
        if (flushRequested) await closeStream();
      } while (pendingWrites.length > 0);
      flushRequested = false;
    })
    .finally(() => {
      running = undefined;
      if (pendingWrites.length > 0) scheduleWrites();
    });
};

export const FileLogWriter = Object.freeze({
  write(line: string): boolean {
    if (isWorkersRuntime()) return false;
    const cwd = getCwdSafe();
    if (cwd === '') return false;

    const logsDir = path.join(cwd, 'logs');
    if (dirEnsuredFor !== logsDir) {
      ensureDirSafeBestEffort(logsDir);
      dirEnsuredFor = logsDir;
    }

    const now = Date.now();
    const dateStr = getDateStr(new Date(now));
    const logFile = path.join(logsDir, `app-${dateStr}.log`);

    // In test environments we sometimes mock @node-singletons/fs without stream APIs.
    // Fall back to synchronous append to avoid runtime crashes.
    if (!canUseWriteStreams()) {
      if (now >= nextRotateAt) {
        rotateIfNeeded(logFile, Env.LOG_ROTATION_SIZE);
        nextRotateAt = now + MAINTENANCE_INTERVAL_MS;
      }
      appendFileSafe(logFile, `${line}\n`);
      maybeCleanupOldLogs(logsDir, now);
      return true;
    }

    try {
      // Three bytes per UTF-16 code unit bounds UTF-8 bytes without allocating a second copy.
      const bytes = (line.length + 1) * 3;
      if (pendingBytes + bytes > MAX_PENDING_BYTES || pendingWrites.length >= MAX_PENDING_WRITES) {
        droppedWrites++;
        reportError('File log queue capacity exceeded');
        return false;
      }
      pendingBytes += bytes;
      pendingWrites.push({ file: logFile, content: `${line}\n`, bytes });
      scheduleWrites();
    } catch (error) {
      reportError(error);
      return false;
    }

    maybeCleanupOldLogs(logsDir, now);
    return true;
  },

  // Flush all streams (for graceful shutdown)
  flush(): Promise<void> | void {
    if (isWorkersRuntime()) return;
    flushRequested = true;
    scheduleWrites();
    return running;
  },

  getStatus: () => ({ pendingBytes, droppedWrites, lastError }),
});

export default FileLogWriter;
