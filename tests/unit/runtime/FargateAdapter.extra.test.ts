import { describe, expect, it, vi } from 'vitest';

import type { IncomingMessage } from '@node-singletons/http';
import { createServer, request } from 'node:http';

async function importAdapter() {
  return import('@/runtime/adapters/FargateAdapter');
}

describe('FargateAdapter - helpers', () => {
  it('flushes an actual HTTP 413 response without resetting an oversized request socket', async () => {
    const { handleFargateRequest } = await importAdapter();
    const handler = vi.fn(async () => undefined);
    const logger = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
    const server = createServer((req, res) => {
      void handleFargateRequest({ handler, maxBodySize: 3 }, logger, req, res);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('No HTTP address');
      const response = await new Promise<{ statusCode?: number; body: string }>(
        (resolve, reject) => {
          const req = request(
            { hostname: '127.0.0.1', port: address.port, method: 'POST', agent: false },
            (res) => {
              const chunks: Buffer[] = [];
              res.on('data', (chunk: Buffer) => chunks.push(chunk));
              res.on('error', reject);
              res.on('end', () => {
                req.end();
                resolve({
                  statusCode: res.statusCode,
                  body: Buffer.concat(chunks).toString('utf8'),
                });
              });
            }
          );
          req.on('error', reject);
          req.write('ab');
          req.write('cd');
          req.write('discard this extra body');
          // Deliberately do not end the upload until the rejection response arrives.
        }
      );

      expect(response).toEqual({ statusCode: 413, body: 'Payload Too Large' });
      expect(handler).not.toHaveBeenCalled();
      expect(logger.error).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      );
    }
  });

  it('readIncomingMessageBody collects chunks and returns Buffer', async () => {
    const { readIncomingMessageBody } = await importAdapter();

    const req = {
      on: (ev: string, cb: (...args: unknown[]) => void) => {
        if (ev === 'data') {
          // simulate two chunks
          setTimeout(() => cb(Buffer.from('he')));
          setTimeout(() => cb(Buffer.from('llo')));
        }
        if (ev === 'end') {
          setTimeout(() => cb());
        }
      },
    } as unknown as IncomingMessage;

    const res = await readIncomingMessageBody(req);
    expect(res).toBeInstanceOf(Buffer);
    expect(res?.toString('utf-8')).toBe('hello');
  });

  it('readIncomingMessageBody rejects on error', async () => {
    const { readIncomingMessageBody } = await importAdapter();

    const req = {
      on: (ev: string, cb: (...args: unknown[]) => void) => {
        if (ev === 'error') {
          setTimeout(() => cb(new Error('boom')));
        }
      },
    } as unknown as IncomingMessage;

    await expect(readIncomingMessageBody(req)).rejects.toThrow('boom');
  });

  it('rejects oversized bodies and drains without retaining later chunks', async () => {
    const { readIncomingMessageBody } = await importAdapter();
    const handlers: Record<string, (...args: unknown[]) => void> = {};
    const resume = vi.fn();
    const req = {
      on: (event: string, callback: (...args: unknown[]) => void) => {
        handlers[event] = callback;
      },
      resume,
    } as unknown as IncomingMessage;

    const result = readIncomingMessageBody(req, 2);
    handlers['data']?.(Buffer.from('abc'));
    handlers['data']?.(Buffer.from('ignored'));

    await expect(result).rejects.toMatchObject({ statusCode: 413, code: 'BODY_TOO_LARGE' });
    expect(resume).toHaveBeenCalledOnce();
  });

  it('normalizeError returns Error instance for string and non-error', async () => {
    const { normalizeError } = await importAdapter();

    const e1 = normalizeError(new Error('ok'));
    expect(e1).toBeInstanceOf(Error);
    expect(e1.message).toBe('ok');

    const e2 = normalizeError('simple');
    expect(e2).toBeInstanceOf(Error);
    expect(e2.message).toContain('simple');

    const e3 = normalizeError({ a: 1 } as any);
    expect(e3).toBeInstanceOf(Error);
    expect(e3.message).toContain('Unknown error');
  });

  it('stopFargateServer rejects and logs when close returns error', async () => {
    const { stopFargateServer } = await importAdapter();

    const err = new Error('close-fail');
    const fakeServer = {
      close: (cb: (err?: Error) => void) => cb(err),
    };

    const logger = { error: vi.fn() } as any;

    await expect(stopFargateServer({ server: fakeServer as any }, logger)).rejects.toThrow(
      'close-fail'
    );
    expect(logger.error).toHaveBeenCalledWith('Error closing server', err);
  });
});
