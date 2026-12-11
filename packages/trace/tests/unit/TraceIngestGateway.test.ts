import { ErrorFactory } from '@zintrust/core';
import { describe, expect, it, vi } from 'vitest';

import type { IRequest } from '@/http/Request';
import type { IResponse } from '@/http/Response';
import { Router } from '@/routes/Router';
import { SignedRequest } from '@/security/SignedRequest';
import { TraceIngestGateway } from '../../src/ingest/TraceIngestGateway';
import type { ITraceEntry } from '../../src/types';

type JsonRecord = Record<string, unknown>;

const BASE_PATH = '/zin/trace/write';

const createRequest = (
  path: string,
  body: JsonRecord,
  headers: Record<string, string>,
  rawBody?: string
): IRequest => {
  const request = {
    body,
    context: { rawBodyText: rawBody ?? JSON.stringify(body) },
    getBody: () => body,
    getHeaders: () => headers,
    getMethod: () => 'POST',
    getPath: () => path,
    getHeader: (name: string) => headers[name.toLowerCase()] ?? headers[name],
  };

  return request as unknown as IRequest;
};

const createResponse = (): {
  response: IResponse;
  state: { statusCode: number; body: unknown };
} => {
  const state = { statusCode: 200, body: undefined as unknown };

  const response = {
    status(code: number) {
      state.statusCode = code;
      return response;
    },
    setStatus(code: number) {
      state.statusCode = code;
      return response;
    },
    json(data: unknown) {
      state.body = data;
    },
    text(data: string) {
      state.body = data;
    },
    html(data: string) {
      state.body = data;
    },
    send(data: unknown) {
      state.body = data;
    },
    setHeader() {
      return response;
    },
    getHeader() {
      return undefined;
    },
    getStatus() {
      return state.statusCode;
    },
    statusCode: 200,
    redirect() {
      return undefined;
    },
    getRaw() {
      return {} as never;
    },
    locals: {},
  };

  return { response: response as unknown as IResponse, state };
};

const signBody = async (
  path: string,
  body: JsonRecord,
  keyId: string,
  secret: string,
  nonce: string
): Promise<Record<string, string>> => {
  return SignedRequest.createHeaders({
    method: 'POST',
    url: new URL(path, 'http://localhost'),
    body: JSON.stringify(body),
    keyId,
    secret,
    nonce,
    timestampMs: 1_700_000_000_000,
  });
};

const getRouteHandler = (path: string) => {
  const router = Router.createRouter();
  const storage = {
    writeEntry: vi.fn(async () => undefined),
    updateEntry: vi.fn(async () => undefined),
    markFamilyStale: vi.fn(async () => undefined),
    queryEntries: vi.fn(),
    getEntry: vi.fn(),
    getBatch: vi.fn(),
    queryBatchEntries: vi.fn(),
    prune: vi.fn(),
    clear: vi.fn(),
    getMonitoring: vi.fn(),
    addMonitoring: vi.fn(),
    removeMonitoring: vi.fn(),
    stats: vi.fn(),
  };

  TraceIngestGateway.create({
    basePath: BASE_PATH,
    keyId: 'trace-key',
    secret: 'trace-secret',
    signingWindowMs: 600000000000,
    storage: storage as never,
  }).registerRoutes(router as never);

  const route = router.routes.find((item) => item.method === 'POST' && item.path === path);
  if (!route) {
    throw ErrorFactory.createConfigError('Trace ingest route not registered.', { path });
  }

  return { handler: route.handler, route, storage };
};

describe('TraceIngestGateway', () => {
  it('accepts signed trace write requests and persists the entry', async () => {
    const entry: ITraceEntry = {
      uuid: 'uuid-1',
      batchId: 'batch-1',
      type: 'log',
      content: { message: 'hello trace proxy' },
      tags: ['service-a'],
      isLatest: true,
      createdAt: 1,
    };

    const body = { entry };
    const headers = await signBody(BASE_PATH, body, 'trace-key', 'trace-secret', 'nonce-1');
    const req = createRequest(BASE_PATH, body, headers);
    const { response, state } = createResponse();
    const { handler, storage } = getRouteHandler(BASE_PATH);

    await handler(req, response);

    expect(storage.writeEntry).toHaveBeenCalledWith(entry);
    expect(state.statusCode).toBe(200);
    expect(state.body).toEqual({ ok: true });
  });

  it('persists the signed raw payload instead of a sanitized request body', async () => {
    const html = '<html><body><table><tr><td>Top up</td></tr></table></body></html>';
    const entry: ITraceEntry = {
      uuid: 'uuid-mail-1',
      batchId: 'batch-mail-1',
      type: 'mail',
      content: {
        to: 'user@example.com',
        subject: 'Top up',
        html,
        hostname: 'host',
      },
      tags: [],
      isLatest: true,
      createdAt: 3,
    };

    const signedBody = { entry };
    // Simulate a global sanitizeBody middleware having stripped the tags.
    const sanitizedBody = {
      entry: { ...entry, content: { ...entry.content, html: 'Top up' } },
    };

    const headers = await signBody(BASE_PATH, signedBody, 'trace-key', 'trace-secret', 'nonce-raw');
    const req = createRequest(BASE_PATH, sanitizedBody, headers, JSON.stringify(signedBody));
    const { response, state } = createResponse();
    const { handler, storage } = getRouteHandler(BASE_PATH);

    await handler(req, response);

    expect(storage.writeEntry).toHaveBeenCalledWith(entry);
    expect(state.statusCode).toBe(200);
  });

  it('rejects invalid signatures', async () => {
    const body = {
      entry: {
        uuid: 'uuid-2',
        batchId: 'batch-2',
        type: 'log',
        content: { message: 'bad sig' },
        tags: [],
        isLatest: true,
        createdAt: 2,
      },
    };

    const headers = await signBody(BASE_PATH, body, 'trace-key', 'trace-secret', 'nonce-bad');
    headers['x-zt-signature'] = '0'.repeat(64);

    const req = createRequest(BASE_PATH, body, headers);
    const { response, state } = createResponse();
    const { handler, storage } = getRouteHandler(BASE_PATH);

    await handler(req, response);

    expect(storage.writeEntry).not.toHaveBeenCalled();
    expect(state.statusCode).toBe(403);
    expect(state.body).toMatchObject({
      ok: false,
      error: { code: 'INVALID_SIGNATURE' },
    });
  });

  it('accepts signed update requests and persists the patch', async () => {
    const body = {
      uuid: 'uuid-3',
      patch: {
        content: { message: 'updated trace body' },
        isLatest: false,
      },
    };

    const path = `${BASE_PATH}/update`;
    const headers = await signBody(path, body, 'trace-key', 'trace-secret', 'nonce-update');
    const req = createRequest(path, body, headers);
    const { response, state } = createResponse();
    const { handler, storage } = getRouteHandler(path);

    await handler(req, response);

    expect(storage.updateEntry).toHaveBeenCalledWith('uuid-3', body.patch);
    expect(state.statusCode).toBe(200);
    expect(state.body).toEqual({ ok: true });
  });

  it('accepts signed mark-family-stale requests', async () => {
    const body = {
      familyHash: 'family-1',
      exceptUuid: 'uuid-4',
    };

    const path = `${BASE_PATH}/mark-family-stale`;
    const headers = await signBody(path, body, 'trace-key', 'trace-secret', 'nonce-family');
    const req = createRequest(path, body, headers);
    const { response, state } = createResponse();
    const { handler, storage } = getRouteHandler(path);

    await handler(req, response);

    expect(storage.markFamilyStale).toHaveBeenCalledWith('family-1', 'uuid-4');
    expect(state.statusCode).toBe(200);
    expect(state.body).toEqual({ ok: true });
  });

  it('returns a validation error when update uuid is missing', async () => {
    const body = {
      uuid: '   ',
      patch: {
        content: { message: 'missing uuid' },
      },
    };

    const path = `${BASE_PATH}/update`;
    const headers = await signBody(path, body, 'trace-key', 'trace-secret', 'nonce-update-missing');
    const req = createRequest(path, body, headers);
    const { response, state } = createResponse();
    const { handler, storage } = getRouteHandler(path);

    await handler(req, response);

    expect(storage.updateEntry).not.toHaveBeenCalled();
    expect(state.statusCode).toBe(400);
    expect(state.body).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_ERROR', message: 'uuid is required' },
    });
  });

  it('returns a validation error when familyHash is missing', async () => {
    const body = {
      familyHash: ' ',
      exceptUuid: 'uuid-5',
    };

    const path = `${BASE_PATH}/mark-family-stale`;
    const headers = await signBody(path, body, 'trace-key', 'trace-secret', 'nonce-family-missing');
    const req = createRequest(path, body, headers);
    const { response, state } = createResponse();
    const { handler, storage } = getRouteHandler(path);

    await handler(req, response);

    expect(storage.markFamilyStale).not.toHaveBeenCalled();
    expect(state.statusCode).toBe(400);
    expect(state.body).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_ERROR', message: 'familyHash is required' },
    });
  });

  it('builds proxy rate-limit middleware from first-class env vars', () => {
    vi.stubEnv('TRACE_PROXY_MIDDLEWARE', 'auth,admin,rateLimit:5:1');
    vi.stubEnv('TRACE_PROXY_RATE_LIMIT_MAX', '100000');
    vi.stubEnv('TRACE_PROXY_RATE_LIMIT_WINDOW_MINUTES', '1');

    const router = Router.createRouter();
    const storage = {
      writeEntry: vi.fn(async () => undefined),
      updateEntry: vi.fn(async () => undefined),
      markFamilyStale: vi.fn(async () => undefined),
      queryEntries: vi.fn(),
      getEntry: vi.fn(),
      getBatch: vi.fn(),
      queryBatchEntries: vi.fn(),
      prune: vi.fn(),
      clear: vi.fn(),
      getMonitoring: vi.fn(),
      addMonitoring: vi.fn(),
      removeMonitoring: vi.fn(),
      stats: vi.fn(),
    };

    TraceIngestGateway.create({
      basePath: BASE_PATH,
      keyId: 'trace-key',
      secret: 'trace-secret',
      signingWindowMs: 600000000000,
      storage: storage as never,
    }).registerRoutes(router as never);

    const route = router.routes.find(
      (item: any) => item.method === 'POST' && item.path === BASE_PATH
    );

    expect(route?.middleware).toEqual(['auth', 'admin', 'rateLimit:100000:1']);

    vi.unstubAllEnvs();
  });
});
