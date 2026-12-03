/**
 * Runtime adapter for Cloudflare Workers
 */
import { appConfig } from '@/config';
import { isUndefinedOrNull } from '@/helper';
import { toSafeString } from '@helper/index';
import { Cloudflare } from '@config/cloudflare';
import { Env, getProcessLike } from '@config/env';
import { Logger } from '@config/logger';
import type { IncomingMessage, ServerResponse } from '@node-singletons/http';
import type {
  AdapterConfig,
  PlatformRequest,
  PlatformResponse,
  RuntimeAdapter,
} from '@runtime/RuntimeAdapter';
import { createMockHttpObjects, ErrorResponse, HttpResponse } from '@runtime/RuntimeAdapter';
import { StartupErrorLogging } from '@runtime/StartupErrorLogging';

/**
 * Cloudflare Workers adapter for Cloudflare's edge compute platform
 * Uses fetch API and handles D1 database, KV storage bindings
 * Sealed namespace for immutability
 */
// Null body status codes per Fetch spec: hoisted to module scope so it is not
// re-allocated for every response.
const NULL_BODY_STATUS_CODES = new Set([101, 204, 205, 304]);

/**
 * A single source function per isolate keeps Env's identity-keyed cache
 * effective. The function reads current bindings at call time instead of
 * closing over the first request's env snapshot.
 */
let cachedEnvSource: (() => Record<string, unknown>) | undefined;

const resolveWorkersEnvSource = (): Record<string, unknown> => {
  const workersEnv = Cloudflare.getWorkersEnv() ?? {};
  const processEnv = getProcessLike()?.env;
  if (processEnv === undefined) return workersEnv;
  return { ...processEnv, ...workersEnv };
};

export const CloudflareAdapter = Object.freeze({
  /**
   * Create a new Cloudflare adapter instance
   */
  create(config: AdapterConfig): RuntimeAdapter {
    // Register the source only once per isolate. setSource() invalidates the
    // env cache, so repeating it on every request would defeat the cache even
    // though the source function already reads current bindings at call time.
    if (Cloudflare.getWorkersEnv() !== null && cachedEnvSource === undefined) {
      cachedEnvSource = resolveWorkersEnvSource;
      Env.setSource(cachedEnvSource);
    }
    const logger = config.logger ?? createDefaultLogger();

    return {
      platform: 'cloudflare',

      async handle(event: unknown): Promise<PlatformResponse> {
        return handleCloudflareRequest(this, config, logger, event);
      },

      parseRequest(event: CloudflareRequest): PlatformRequest {
        return parseCloudflareRequest(event);
      },

      formatResponse(response: PlatformResponse): Response {
        return formatCloudflareResponse(response);
      },

      getLogger(): {
        debug(msg: string, data?: unknown): void;
        info(msg: string, data?: unknown): void;
        warn(msg: string, data?: unknown): void;
        error(msg: string, err?: Error): void;
      } {
        return (
          logger ?? {
            debug: (msg: string) => Logger.debug(`[Cloudflare] ${msg}`),
            info: (msg: string) => Logger.info(`[Cloudflare] ${msg}`),
            warn: (msg: string) => Logger.warn(`[Cloudflare] ${msg}`),
            error: (msg: string, err?: Error) => Logger.error(`[Cloudflare] ${msg}`, err?.message),
          }
        );
      },

      supportsPersistentConnections(): boolean {
        // Cloudflare Workers isolates don't support persistent connections
        return false;
      },

      getEnvironment(): {
        nodeEnv: NodeJS.ProcessEnv['NODE_ENV'];
        runtime: string;
        dbConnection: string;
        dbHost?: string;
        dbPort?: number;
        [key: string]: unknown;
      } {
        return getCloudflareEnvironment();
      },
    };
  },

  /**
   * Get D1 database binding
   * Usage: adapter.getD1Database()
   */
  getD1Database(): unknown {
    // @ts-ignore - Cloudflare Workers environment
    return globalThis.env?.DB ?? null;
  },

  /**
   * Get KV namespace binding for secrets/configuration
   * Usage: adapter.getKV('NAMESPACE_NAME')
   */
  getKV(namespace: string): unknown {
    // @ts-ignore - Cloudflare Workers environment
    return globalThis.env?.[namespace] ?? null;
  },
});

/**
 * Read the Cloudflare request body in a content-type aware way.
 *
 * Multipart bodies are read as a binary Buffer (via arrayBuffer) so uploaded
 * files are not corrupted by text decoding. All other bodies are read as text,
 * preserving the previous behavior for JSON / urlencoded / text payloads.
 */
async function readCloudflareRequestBody(
  request: CloudflareRequest,
  platformRequest: PlatformRequest
): Promise<Buffer | string | null> {
  if (request.method === 'GET' || request.method === 'HEAD') return null;

  const rawContentType = platformRequest.headers['content-type'];
  const contentType = Array.isArray(rawContentType)
    ? (rawContentType[0] ?? '')
    : (rawContentType ?? '');

  if (contentType.toLowerCase().includes('multipart/form-data')) {
    const arrayBuffer = await request.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  return request.text();
}

/**
 * Handle Cloudflare request
 */
async function handleCloudflareRequest(
  adapter: RuntimeAdapter,
  config: AdapterConfig,
  logger: AdapterConfig['logger'],
  event: unknown
): Promise<PlatformResponse> {
  try {
    const request = event as CloudflareRequest;

    // Parse incoming request
    const platformRequest = adapter.parseRequest(request);

    // Read request body. Multipart bodies may contain binary bytes, so read them
    // as an ArrayBuffer and keep a binary Buffer — converting to text first would
    // corrupt uploaded files. Other content types remain text for downstream parsing.
    const body = await readCloudflareRequestBody(request, platformRequest);
    platformRequest.body = body;

    // Create mock Node.js request/response objects
    const { req, res, responseData } = createMockHttpObjects(platformRequest);

    // Set request timeout
    const timeout = config.timeout ?? 30000;
    const timeoutHandle = setTimeout(() => {
      responseData.statusCode = 504;
      responseData.body = JSON.stringify({
        error: 'Gateway Timeout',
        statusCode: 504,
      });
    }, timeout);

    try {
      // Process request through ZinTrust handler
      await config.handler(
        req as unknown as IncomingMessage,
        res as unknown as ServerResponse,
        body
      );
    } finally {
      clearTimeout(timeoutHandle);
    }

    // Format response for Cloudflare
    const response = HttpResponse.create();
    response.setStatus(responseData.statusCode);
    response.setHeaders(responseData.headers);
    response.setBody(responseData.body);

    logger?.debug('Cloudflare request processed', {
      statusCode: response.statusCode,
      path: platformRequest.path,
    });

    return response.toResponse();
  } catch (error) {
    const err = error as Error;
    Logger.error('Cloudflare handler error', err);
    StartupErrorLogging.logDetails(err, {
      errors: 'Cloudflare startup configuration errors:',
      warnings: 'Cloudflare startup configuration warnings:',
      report: 'Cloudflare startup health report:',
    });
    if (typeof err?.stack === 'string' && err.stack.trim() !== '') {
      Logger.error('Cloudflare handler stack', err.stack);
    }
    const errorResponse = ErrorResponse.create(
      500,
      'Internal Server Error',
      appConfig.isDevelopment() ? { message: (error as Error).message } : undefined
    );
    return errorResponse.toResponse();
  }
}

function parseCloudflareRequest(event: CloudflareRequest): PlatformRequest {
  const url = new URL(event.url);
  const headers: Record<string, string | string[]> = {};

  // Convert Headers object to Record
  event.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });

  // Build query object manually to ensure it works
  const query: Record<string, string | string[]> = {};
  for (const [key, value] of url.searchParams.entries()) {
    if (isUndefinedOrNull(query[key])) {
      query[key] = value;
    } else if (Array.isArray(query[key])) {
      query[key].push(value);
    } else {
      query[key] = [query[key], value];
    }
  }

  return {
    method: event.method.toUpperCase(),
    path: url.pathname,
    headers,
    query,
    remoteAddr: headers['cf-connecting-ip']?.toString() || '0.0.0.0',
    signal: event.signal,
  };
}

/**
 * Format Cloudflare response
 */
function formatCloudflareResponse(response: PlatformResponse): Response {
  // Convert to Cloudflare Response format
  const headers = new Headers();
  for (const [key, value] of Object.entries(response.headers)) {
    if (Array.isArray(value)) {
      value.forEach((v) => headers.append(key, v));
    } else {
      headers.set(key, value);
    }
  }

  let body: string | ReadableStream<Uint8Array> | null = null;
  if (
    !NULL_BODY_STATUS_CODES.has(response.statusCode) &&
    response.body !== null &&
    response.body !== undefined
  ) {
    if (typeof response.body === 'string') {
      body = response.body;
    } else if (
      typeof ReadableStream !== 'undefined' &&
      (response.body instanceof ReadableStream ||
        response.body?.constructor?.name === 'ReadableStream')
    ) {
      body = response.body as unknown as ReadableStream;
    } else if (response.body instanceof Uint8Array) {
      body = new TextDecoder().decode(response.body);
    } else {
      body = toSafeString(response.body);
    }
  }

  return new Response(body, {
    status: response.statusCode,
    headers,
  });
}

/**
 * Get Cloudflare environment
 */
function getCloudflareEnvironment(): {
  nodeEnv: NodeJS.ProcessEnv['NODE_ENV'];
  runtime: string;
  dbConnection: string;
  dbHost?: string;
  dbPort?: number;
  [key: string]: unknown;
} {
  // @ts-ignore - Cloudflare Workers environment
  const env = globalThis.env ?? {};
  return {
    nodeEnv: env.ENVIRONMENT ?? 'production',
    runtime: 'cloudflare',
    dbConnection: env.DB_CONNECTION ?? 'd1', // D1 is Cloudflare's database
    dbHost: undefined, // D1 uses bindings, not host
    dbPort: undefined,
  };
}

/**
 * Cloudflare Worker Request type

 * Extends standard Web API Request with Cloudflare-specific properties
 */
export interface CloudflareRequest extends Request {
  url: string;
  method: string;
  headers: Headers;
  body: ReadableStream<Uint8Array>;
  cf?: {
    colo?: string;
    country?: string;
    clientTcpRtt?: number;
    latitude?: string;
    longitude?: string;
    postalCode?: string;
    requestPriority?: string;
  };
}

function createDefaultLogger(): AdapterConfig['logger'] {
  return {
    debug: (msg: string, data?: unknown) =>
      Logger.debug(
        `[Cloudflare] ${msg}`,
        data !== undefined && data !== null ? JSON.stringify(data) : ''
      ),
    info: (msg: string, data?: unknown) =>
      Logger.info(
        `[Cloudflare] ${msg}`,
        data !== undefined && data !== null ? JSON.stringify(data) : ''
      ),
    warn: (msg: string, data?: unknown) =>
      Logger.warn(
        `[Cloudflare] ${msg}`,
        data !== undefined && data !== null ? JSON.stringify(data) : ''
      ),
    error: (msg: string, err?: Error) => Logger.error(`[Cloudflare] ${msg}`, err?.message),
  };
}
