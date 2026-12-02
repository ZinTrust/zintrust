import { emitWarning } from '@node-singletons/process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@node-singletons/process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@node-singletons/process')>()),
  emitWarning: vi.fn(),
}));

vi.mock('@node-singletons/path', () => ({
  join: (...parts: string[]) => parts.join('/'),
}));

type FakeStream = {
  destroyed: boolean;
  on: ReturnType<typeof vi.fn>;
  write: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
};

const makeStream = (): FakeStream => {
  return {
    destroyed: false,
    on: vi.fn(),
    write: vi.fn((_data: string, cb?: (err?: Error | null) => void) => cb?.(null)),
    end: vi.fn((callback?: () => void) => callback?.()),
    destroy: vi.fn(),
  };
};

describe('FileLogWriter (streams coverage)', () => {
  const originalCwd = process.cwd;

  let stream: FakeStream;
  let created = 0;

  const fsMocks = {
    existsSync: vi.fn<(path: string) => boolean>(),
    mkdirSync: vi.fn(),
    appendFileSync: vi.fn(),
    readdirSync: vi.fn(),
    statSync: vi.fn(),
    renameSync: vi.fn(),
    unlinkSync: vi.fn(),
    createWriteStream: vi.fn(),
  };

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();

    created = 0;
    stream = makeStream();

    fsMocks.createWriteStream.mockImplementation(() => {
      created++;
      return stream as any;
    });

    process.cwd = vi.fn(() => '/app');

    fsMocks.existsSync.mockImplementation((p: string) => {
      if (p === '/app') return true;
      if (p === '/app/logs') return true;
      return false;
    });
    fsMocks.readdirSync.mockReturnValue([]);
    fsMocks.statSync.mockReturnValue({ size: 0, mtime: new Date() } as any);

    vi.doMock('@node-singletons/fs', () => fsMocks);

    process.env['LOG_ROTATION_SIZE'] = '0';
    process.env['LOG_ROTATION_DAYS'] = '7';
  });

  afterEach(() => {
    process.cwd = originalCwd;
    delete process.env['LOG_ROTATION_SIZE'];
    delete process.env['LOG_ROTATION_DAYS'];
  });

  it('writes using createWriteStream and batches via nextTick', async () => {
    const { FileLogWriter } = await import('@config/FileLogWriter');

    FileLogWriter.write('line');

    // Let process.nextTick flush pending writes.
    await new Promise((resolve) => setImmediate(resolve));

    expect(created).toBe(1);
    expect(fsMocks.appendFileSync).not.toHaveBeenCalled();
    expect(stream.write).toHaveBeenCalledWith('line\n', expect.any(Function));
  });

  it('recreates stream if destroyed and cleans up cache on error', async () => {
    const { FileLogWriter } = await import('@config/FileLogWriter');

    FileLogWriter.write('a');
    await new Promise((resolve) => setImmediate(resolve));

    // Simulate stream error handler
    const errorHandler = (stream.on as any).mock.calls.find((c: any[]) => c[0] === 'error')?.[1];
    expect(errorHandler).toBeTypeOf('function');
    errorHandler?.();

    // Simulate destroyed stream forces recreation
    stream.destroyed = true;
    FileLogWriter.write('b');
    await new Promise((resolve) => setImmediate(resolve));

    expect(created).toBeGreaterThanOrEqual(2);
  });

  it('flush ends streams and clears buffers', async () => {
    const { FileLogWriter } = await import('@config/FileLogWriter');

    FileLogWriter.write('x');
    await new Promise((resolve) => setImmediate(resolve));

    await FileLogWriter.flush();

    expect(stream.end).toHaveBeenCalled();
  });

  it('bounds queued bytes and waits for both write completion and drain under backpressure', async () => {
    let callback: ((error?: Error | null) => void) | undefined;
    stream.write.mockImplementationOnce((_data: string, done: typeof callback) => {
      callback = done;
      return false;
    });
    const { FileLogWriter } = await import('@config/FileLogWriter');
    expect(FileLogWriter.write('first')).toBe(true);
    await new Promise((resolve) => setImmediate(resolve));
    expect(FileLogWriter.write('second')).toBe(true);
    expect(FileLogWriter.write('x'.repeat(1024 * 1024))).toBe(false);
    expect(FileLogWriter.write('x'.repeat(1024 * 1024))).toBe(false);
    expect(emitWarning).toHaveBeenCalledTimes(1);
    expect(emitWarning).toHaveBeenCalledWith(
      'File logging failed: File log queue capacity exceeded',
      { type: 'ZinTrustFileLogWarning', code: 'ZINTRUST_FILE_LOG_WRITE_FAILED' }
    );
    callback?.(null);
    await new Promise((resolve) => setImmediate(resolve));
    expect(stream.write).toHaveBeenCalledTimes(1);
    expect(FileLogWriter.getStatus().pendingBytes).toBeLessThanOrEqual(1024 * 1024);
    const drain = stream.on.mock.calls.find(([event]) => event === 'drain')?.[1];
    drain();
    await FileLogWriter.flush();
    expect(stream.write).toHaveBeenCalledTimes(2);
    expect(FileLogWriter.getStatus()).toMatchObject({ pendingBytes: 0, droppedWrites: 2 });
    expect(fsMocks.appendFileSync).not.toHaveBeenCalled();
  });

  it('flushes immediately queued writes before closing and exposes asynchronous errors', async () => {
    const { FileLogWriter } = await import('@config/FileLogWriter');
    FileLogWriter.write('queued');
    await FileLogWriter.flush();
    expect(stream.write).toHaveBeenCalledWith('queued\n', expect.any(Function));
    expect(stream.end).toHaveBeenCalledTimes(1);

    stream.write.mockImplementationOnce(() => false);
    FileLogWriter.write('fails');
    await new Promise((resolve) => setImmediate(resolve));
    const onError = stream.on.mock.calls.find(([event]) => event === 'error')?.[1];
    onError(new Error('disk unavailable'));
    await FileLogWriter.flush();
    expect(FileLogWriter.getStatus()).toMatchObject({
      lastError: 'disk unavailable',
      droppedWrites: 1,
      pendingBytes: 0,
    });
    expect(emitWarning).toHaveBeenCalledWith('File logging failed: disk unavailable', {
      type: 'ZinTrustFileLogWarning',
      code: 'ZINTRUST_FILE_LOG_WRITE_FAILED',
    });
    expect(fsMocks.appendFileSync).not.toHaveBeenCalled();
  });

  it('serializes non-Error objects when reporting file logging failures', async () => {
    const { FileLogWriter } = await import('@config/FileLogWriter');

    FileLogWriter.write('fails');
    await new Promise((resolve) => setImmediate(resolve));
    const onError = stream.on.mock.calls.find(([event]) => event === 'error')?.[1];
    expect(onError).toBeTypeOf('function');
    onError({ code: 'EIO', message: 'disk unavailable' });

    expect(FileLogWriter.getStatus().lastError).toBe('{"code":"EIO","message":"disk unavailable"}');
    expect(emitWarning).toHaveBeenCalledWith(
      'File logging failed: {"code":"EIO","message":"disk unavailable"}',
      { type: 'ZinTrustFileLogWarning', code: 'ZINTRUST_FILE_LOG_WRITE_FAILED' }
    );
  });

  it('does not touch the filesystem in Workers', async () => {
    vi.stubGlobal('WebSocketPair', () => undefined);
    try {
      const { FileLogWriter, cleanOnce } = await import('@config/FileLogWriter');
      expect(FileLogWriter.write('workers')).toBe(false);
      expect(FileLogWriter.flush()).toBeUndefined();
      expect(cleanOnce()).toEqual([]);
      expect(fsMocks.createWriteStream).not.toHaveBeenCalled();
      expect(fsMocks.readdirSync).not.toHaveBeenCalled();
      expect(fsMocks.appendFileSync).not.toHaveBeenCalled();
      expect(emitWarning).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('finishes the old stream before size rotation', async () => {
    process.env['LOG_ROTATION_SIZE'] = '10';
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    try {
      const { FileLogWriter } = await import('@config/FileLogWriter');
      FileLogWriter.write('first');
      await new Promise((resolve) => setImmediate(resolve));
      let finish: (() => void) | undefined;
      stream.end.mockImplementationOnce((callback: () => void) => {
        finish = callback;
      });
      clock.mockReturnValue(1_800_000_060_001);
      fsMocks.existsSync.mockReturnValue(true);
      fsMocks.statSync.mockReturnValue({ size: 20, mtime: new Date() });
      FileLogWriter.write('rotated');
      await new Promise((resolve) => setImmediate(resolve));
      expect(stream.end).toHaveBeenCalledTimes(1);
      expect(fsMocks.renameSync).not.toHaveBeenCalled();
      expect(stream.write).toHaveBeenCalledTimes(1);
      finish?.();
      await FileLogWriter.flush();
      expect(fsMocks.renameSync).toHaveBeenCalledTimes(1);
      expect(stream.write).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
    }
  });

  it('does not throw when safe failure reporting itself fails', async () => {
    vi.mocked(emitWarning).mockImplementationOnce(() => {
      throw new Error('warning handler failed');
    });
    const { FileLogWriter } = await import('@config/FileLogWriter');
    expect(() => FileLogWriter.write('x'.repeat(1024 * 1024))).not.toThrow();
    expect(FileLogWriter.getStatus()).toMatchObject({
      droppedWrites: 1,
      lastError: 'File log queue capacity exceeded',
    });
  });
});
