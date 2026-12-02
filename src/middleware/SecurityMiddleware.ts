/**
 * Security Middleware
 * Implements standard security headers and CORS protection
 * Zero-dependency implementation replacing helmet/cors
 */

import { Env } from '@config/env';
import { Logger } from '@config/logger';
import { securityConfig } from '@config/security';
import { isNullish, isUndefinedOrNull } from '@helper/index';
import type { IRequest } from '@http/Request';
import type { IResponse } from '@http/Response';
import type { Middleware } from '@middleware/MiddlewareStack';

export interface SecurityOptions {
  /** Master switch for helmet-style headers (HELMET_ENABLED). */
  helmet?: boolean;
  /** X-XSS-Protection header switch (XSS_ENABLED). */
  xss?: boolean;
  hsts?: {
    enabled?: boolean;
    maxAge?: number;
    includeSubDomains?: boolean;
    preload?: boolean;
  };
  frameguard?: {
    action?: 'DENY' | 'SAMEORIGIN';
  };
  cors?: {
    enabled?: boolean;
    origin?: string | string[];
    methods?: string[];
    allowedHeaders?: string[];
    exposedHeaders?: string[];
    credentials?: boolean;
    maxAge?: number;
  };
  csp?: {
    directives?: Record<string, string[]>;
  };
}

const normalizeCorsList = (values: readonly string[] | undefined, fallback: string[]): string[] => {
  const normalized = (values ?? [])
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter((value) => value !== '');

  return normalized.length > 0 ? normalized : fallback;
};

const parseHeaderList = (value: string | undefined): string[] => {
  return String(value ?? '')
    .split(',')
    .map((element) => element.trim())
    .filter((element) => element !== '');
};

const hasWildcard = (values: readonly string[] | string | undefined): boolean => {
  if (typeof values === 'string') return values.trim() === '*';
  return (values ?? []).some((value) => value.trim() === '*');
};

const mergeCorsHeaders = (
  configured: string[] | undefined,
  requested: string[] | undefined
): string[] => {
  const merged = new Map<string, string>();

  for (const header of [...(configured ?? []), ...(requested ?? [])]) {
    const normalized = header.toLowerCase();
    if (normalized === '') continue;
    if (!merged.has(normalized)) {
      merged.set(normalized, header);
    }
  }

  return Array.from(merged.values());
};

const getSecurityCorsConfig = ():
  NonNullable<(typeof securityConfig)['cors']> | Record<string, never> => {
  const config = securityConfig as { cors?: (typeof securityConfig)['cors'] } | undefined;
  return config?.cors ?? {};
};

const resolveCorsOrigin = (): string | string[] => {
  const origins = normalizeCorsList(getSecurityCorsConfig().origins, ['*']);
  return origins.includes('*') ? '*' : origins;
};

const resolveAllowedOrigin = (
  configuredOrigin: string | string[] | undefined,
  requestOrigin: string | undefined,
  credentials: boolean | undefined
): string | undefined => {
  if (configuredOrigin === undefined) return undefined;

  if (typeof configuredOrigin === 'string') {
    if (configuredOrigin.trim() === '*') {
      // Never reflect an arbitrary origin when credentials are enabled.
      return credentials === true ? undefined : '*';
    }
    return configuredOrigin;
  }

  if (hasWildcard(configuredOrigin)) {
    const explicitOrigins = configuredOrigin.filter((value) => value.trim() !== '*');
    if (credentials === true) {
      // Fall back to the explicit allowlist; never echo the wildcard with credentials.
      if (requestOrigin !== undefined && explicitOrigins.includes(requestOrigin)) {
        return requestOrigin;
      }
      return undefined;
    }
    return '*';
  }

  if (requestOrigin === undefined || !configuredOrigin.includes(requestOrigin)) {
    return undefined;
  }

  return requestOrigin;
};

const resolveAllowedMethods = (
  configuredMethods: string[] | undefined,
  requestMethod: string | undefined
): string[] => {
  if (!hasWildcard(configuredMethods)) return configuredMethods ?? [];
  if (requestMethod === undefined || requestMethod.trim() === '') return ['*'];
  return [requestMethod.trim()];
};

const resolveAllowedHeaders = (
  configuredHeaders: string[] | undefined,
  requestedHeaders: string[]
): string[] => {
  if (hasWildcard(configuredHeaders)) {
    return requestedHeaders.length > 0 ? requestedHeaders : ['*'];
  }

  return mergeCorsHeaders(configuredHeaders, requestedHeaders);
};

const resolveExposedHeaders = (configuredHeaders: string[] | undefined): string[] => {
  if (!hasWildcard(configuredHeaders)) return configuredHeaders ?? [];
  return ['*'];
};

const applyCorsHeaders = (
  res: IResponse,
  options: {
    origin?: string;
    methods: string[];
    allowedHeaders: string[];
    exposedHeaders: string[];
    credentials?: boolean;
    maxAge?: number;
  }
): void => {
  if (options.origin !== undefined) {
    res.setHeader('Access-Control-Allow-Origin', options.origin);
  }

  if (options.methods.length > 0) {
    res.setHeader('Access-Control-Allow-Methods', options.methods.join(', '));
  }

  if (options.allowedHeaders.length > 0) {
    res.setHeader('Access-Control-Allow-Headers', options.allowedHeaders.join(', '));
  }

  if (options.exposedHeaders.length > 0) {
    res.setHeader('Access-Control-Expose-Headers', options.exposedHeaders.join(', '));
  }

  if (options.credentials !== undefined) {
    res.setHeader('Access-Control-Allow-Credentials', options.credentials ? 'true' : 'false');
  }

  if (options.maxAge !== undefined) {
    res.setHeader('Access-Control-Max-Age', options.maxAge.toString());
  }
};

const RAW_HSTS_MAX_AGE = Env.get('HSTS_MAX_AGE', '');

const DEFAULT_OPTIONS: SecurityOptions = {
  helmet: securityConfig?.helmet?.enabled ?? true,
  xss: securityConfig?.xss?.enabled ?? true,
  hsts: {
    enabled: securityConfig?.helmet?.hsts?.enabled ?? true,
    // Keep the historical 180-day fallback when HSTS_MAX_AGE is unset;
    // securityConfig's own default is one year.
    maxAge:
      RAW_HSTS_MAX_AGE.trim() === ''
        ? 15552000
        : (securityConfig?.helmet?.hsts?.maxAge ?? 15552000),
    includeSubDomains: securityConfig?.helmet?.hsts?.includeSubDomains ?? true,
    preload: false,
  },
  frameguard: {
    action: 'SAMEORIGIN',
  },
  cors: {
    enabled: (getSecurityCorsConfig() as { enabled?: boolean }).enabled ?? true,
    origin: resolveCorsOrigin(),
    methods: normalizeCorsList(getSecurityCorsConfig().methods, [
      'GET',
      'HEAD',
      'PUT',
      'PATCH',
      'POST',
      'DELETE',
    ]),
    allowedHeaders: normalizeCorsList(getSecurityCorsConfig().allowedHeaders, [
      'Content-Type',
      'Authorization',
      'X-Requested-With',
      'X-CSRF-Token',
    ]),
    exposedHeaders: normalizeCorsList(getSecurityCorsConfig().exposedHeaders, []),
    credentials: getSecurityCorsConfig().credentials,
    maxAge: getSecurityCorsConfig().maxAge,
  },
  csp:
    securityConfig?.helmet?.contentSecurityPolicy === false
      ? undefined
      : {
          directives: {
            'default-src': ["'self'"],
            'script-src': ["'self'", "'unsafe-inline'"],
            'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            'style-src-elem': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            'img-src': ["'self'", 'data:'],
            'font-src': ["'self'", 'https://fonts.gstatic.com'],
          },
        },
};

const mergeSecurityOptions = (options: SecurityOptions): SecurityOptions => {
  return {
    helmet: options.helmet ?? DEFAULT_OPTIONS.helmet,
    xss: options.xss ?? DEFAULT_OPTIONS.xss,
    hsts: { ...DEFAULT_OPTIONS.hsts, ...options.hsts },
    frameguard: { ...DEFAULT_OPTIONS.frameguard, ...options.frameguard },
    cors: { ...DEFAULT_OPTIONS.cors, ...options.cors },
    csp: options.csp ?? DEFAULT_OPTIONS.csp,
  };
};

function applyHsts(res: IResponse, hsts?: SecurityOptions['hsts']): void {
  if (!hsts || hsts.enabled === false) return;

  let headerValue = `max-age=${hsts.maxAge}`;
  if (hsts.includeSubDomains ?? false) headerValue += '; includeSubDomains';
  if (hsts.preload ?? false) headerValue += '; preload';
  res.setHeader('Strict-Transport-Security', headerValue);
}

function applyFrameguard(res: IResponse, frameguard?: SecurityOptions['frameguard']): void {
  if (!frameguard) return;
  res.setHeader('X-Frame-Options', frameguard.action ?? 'SAMEORIGIN');
}

function applyNoSniff(res: IResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function applyReferrerPolicy(res: IResponse): void {
  res.setHeader('Referrer-Policy', 'no-referrer');
}

const resolveRequestCsp = (csp: SecurityOptions['csp'], path: string): SecurityOptions['csp'] => {
  if (path !== '/docs' || !csp?.directives) return csp;

  const directives = { ...csp.directives };
  const hasMatchingOrigin = (sources: string[], targetUrl: string): boolean => {
    const targetOrigin = new URL(targetUrl).origin;

    return sources.some((source) => {
      try {
        return new URL(source).origin === targetOrigin;
      } catch {
        return source === targetUrl;
      }
    });
  };

  const addSwaggerOrigin = (directive: string, fallback: string[]): void => {
    const sources = directives[directive] ?? fallback;
    directives[directive] = hasMatchingOrigin(sources, 'https://unpkg.com')
      ? sources
      : [...sources, 'https://unpkg.com'];
  };

  const defaultSources = directives['default-src'] ?? ["'self'"];
  addSwaggerOrigin('script-src', defaultSources);
  addSwaggerOrigin('style-src', defaultSources);
  addSwaggerOrigin('style-src-elem', directives['style-src'] ?? defaultSources);

  return { ...csp, directives };
};

function applyCsp(res: IResponse, csp?: SecurityOptions['csp']): void {
  if (!csp?.directives) return;

  const headerValue = Object.entries(csp.directives)
    .map(([key, values]) => `${key} ${values.join(' ')}`)
    .join('; ');
  res.setHeader('Content-Security-Policy', headerValue);
}

function applyCors(req: IRequest, res: IResponse, cors?: SecurityOptions['cors']): boolean {
  if (!cors || cors.enabled === false) return false;

  const method = req.getMethod();
  const originHeader = req.getHeader('origin');
  const origin = typeof originHeader === 'string' ? originHeader : undefined;

  // Handle Preflight
  if (method === 'OPTIONS') {
    const requestedMethodHeader = req.getHeader('access-control-request-method');
    const requestedMethod =
      typeof requestedMethodHeader === 'string' ? requestedMethodHeader : undefined;
    const requestedHeadersHeader = req.getHeader('access-control-request-headers');
    const requestedHeaders =
      typeof requestedHeadersHeader === 'string' ? parseHeaderList(requestedHeadersHeader) : [];

    // Validate origin first
    const allowedOrigin = resolveAllowedOrigin(cors.origin, origin, cors.credentials);
    if (allowedOrigin === undefined) {
      // Origin not allowed - don't set CORS headers and let request fail
      return false;
    }

    // Validate requested method is allowed
    const allowedMethods = resolveAllowedMethods(cors.methods, requestedMethod);
    if (allowedMethods.length === 0 || (allowedMethods.length === 1 && allowedMethods[0] === '*')) {
      // No specific methods configured or wildcard - allow
    } else if (
      !isUndefinedOrNull(requestedMethod) &&
      !isNullish(requestedMethod) &&
      !allowedMethods.includes(requestedMethod)
    ) {
      // Requested method not in allowed list
      return false;
    }

    // Apply CORS headers for preflight
    applyCorsHeaders(res, {
      origin: allowedOrigin,
      methods: allowedMethods,
      allowedHeaders: resolveAllowedHeaders(cors.allowedHeaders, requestedHeaders),
      exposedHeaders: resolveExposedHeaders(cors.exposedHeaders),
      credentials: cors.credentials,
      maxAge: cors.maxAge,
    });

    res.setStatus(204);
    res.send('');
    return true;
  }

  // Handle actual requests
  const allowedOrigin = resolveAllowedOrigin(cors.origin, origin, cors.credentials);
  if (allowedOrigin !== undefined) {
    applyCorsHeaders(res, {
      origin: allowedOrigin,
      methods: resolveAllowedMethods(cors.methods, undefined),
      allowedHeaders: resolveAllowedHeaders(cors.allowedHeaders, []),
      exposedHeaders: resolveExposedHeaders(cors.exposedHeaders),
      credentials: cors.credentials,
      maxAge: cors.maxAge,
    });
  }

  return false;
}

export const SecurityMiddleware = Object.freeze({
  /**
   * Create security middleware with options
   */
  create(options: SecurityOptions = {}): Middleware {
    const config = mergeSecurityOptions(options);
    if (
      config.cors?.enabled !== false &&
      config.cors?.credentials === true &&
      (config.cors.origin === '*' ||
        (Array.isArray(config.cors.origin) && hasWildcard(config.cors.origin)))
    ) {
      Logger.warn(
        'Wildcard CORS origins cannot authorize credentialed requests; configure an explicit CORS_ORIGINS allowlist.'
      );
    }

    return async (req: IRequest, res: IResponse, next: () => Promise<void>): Promise<void> => {
      if (config.helmet !== false) {
        applyHsts(res, config.hsts);
        applyFrameguard(res, config.frameguard);
        applyNoSniff(res);
        applyReferrerPolicy(res);
        applyCsp(res, resolveRequestCsp(config.csp, req.getPath()));
      }
      // X-XSS-Protection is emitted here (not only in boot/Server) so Workers
      // requests get the same header and XSS_ENABLED controls both runtimes.
      if (config.xss !== false) res.setHeader('X-XSS-Protection', '1; mode=block');

      const preflightHandled = applyCors(req, res, config.cors);
      if (preflightHandled) return;

      await next();
    };
  },
});
