/**
 * Logger utility - Central logging configuration
 * Sealed namespace pattern - all exports through Logger namespace
 * Replaces console.* calls throughout the codebase
 */
import { isNonEmptyString } from '@/helper';
import { appConfig } from '@config/app';
import { Env } from '@config/env';
import type { LogLevel } from '@config/type';
import { detectRuntime } from '@runtime/detectRuntime';

interface ILogger {
  debug(message: string, data?: unknown, category?: string): void;
  info(message: string, data?: unknown, category?: string): void;
  warn(message: string, data?: unknown, category?: string): void;
  error(message: string, error?: unknown, category?: string): void;
  fatal(message: string, error?: unknown, category?: string): void;
}

interface ILoggerNamespace extends ILogger {
  cleanLogsOnce(): Promise<string[]>;
  scope(scope: string): ILogger;
  addSink(fn: LogSink): () => void;
  withTraceSkipContext(context?: Record<string, unknown>): Record<string, unknown>;
  shouldSkipTraceLogContext(context?: Record<string, unknown>): boolean;
}

const isProduction = (): boolean => appConfig.isProduction();

const getEnvString = (key: string, fallback: string): string => {
  const envGet = (Env as { get?: (k: string, f?: string) => string }).get;
  if (typeof envGet !== 'function') return fallback;
  try {
    const value = envGet(key, fallback);
    if (typeof value === 'string') return value;
    if (value === null || value === undefined) return fallback;
    return String(value);
  } catch {
    return fallback;
  }
};

const getEnvBool = (key: string, fallback: boolean): boolean => {
  const envGetBool = (Env as { getBool?: (k: string, f?: boolean) => boolean }).getBool;
  if (typeof envGetBool !== 'function') return fallback;
  try {
    return envGetBool(key, fallback);
  } catch {
    return fallback;
  }
};

const getLogFormat = (): string => getEnvString('LOG_FORMAT', 'text');
const isJsonFormat = (value: unknown): value is 'json' => value === 'json';

const ANSI = Object.freeze({
  reset: '\u001b[0m',
  bold: '\u001b[1m',
  dim: '\u001b[2m',
  gray: '\u001b[90m',
  red: '\u001b[31m',
  brightRed: '\u001b[91m',
  green: '\u001b[32m',
  brightGreen: '\u001b[92m',
  yellow: '\u001b[33m',
  brightYellow: '\u001b[93m',
  blue: '\u001b[34m',
  brightBlue: '\u001b[94m',
  magenta: '\u001b[35m',
  brightMagenta: '\u001b[95m',
  cyan: '\u001b[36m',
  brightCyan: '\u001b[96m',
  white: '\u001b[97m',
  pink: '\u001b[38;5;211m',
});

type LoggerColorThemeName =
  | 'arctic'
  | 'sharp-ops'
  | 'soft-contrast'
  | 'neon-grid'
  | 'production-safe';

type RequestLogColorTheme = Readonly<{
  level: Readonly<Record<LogLevel, string>>;
  method: Readonly<Record<string, string>>;
  methodFallback: string;
  path: string;
  status: Readonly<{
    success: string;
    redirect: string;
    warn: string;
    special: string;
    error: string;
    fallback: string;
  }>;
  duration: Readonly<{
    fast: string;
    steady: string;
    elevated: string;
    slow: string;
    critical: string;
  }>;
  meta: string;
}>;

const REQUEST_LOG_COLOR_THEMES: Readonly<Record<LoggerColorThemeName, RequestLogColorTheme>> =
  Object.freeze({
    arctic: Object.freeze({
      // Bold is reserved for the level tag and the status so a request line
      // keeps a clear reading order instead of turning into a wall of bright text.
      level: Object.freeze({
        debug: ANSI.pink,
        info: `${ANSI.bold}${ANSI.cyan}`,
        warn: `${ANSI.bold}${ANSI.yellow}`,
        error: `${ANSI.bold}${ANSI.red}`,
        fatal: `${ANSI.bold}${ANSI.magenta}`,
      }),
      method: Object.freeze({
        GET: ANSI.blue,
        POST: ANSI.green,
        PUT: ANSI.yellow,
        PATCH: ANSI.magenta,
        DELETE: ANSI.red,
        HEAD: ANSI.cyan,
        OPTIONS: ANSI.magenta,
      }),
      methodFallback: ANSI.white,
      path: '',
      status: Object.freeze({
        success: `${ANSI.bold}${ANSI.green}`,
        redirect: ANSI.cyan,
        warn: `${ANSI.bold}${ANSI.yellow}`,
        special: `${ANSI.bold}${ANSI.magenta}`,
        error: `${ANSI.bold}${ANSI.red}`,
        fallback: ANSI.white,
      }),
      duration: Object.freeze({
        fast: ANSI.cyan,
        steady: ANSI.blue,
        elevated: ANSI.yellow,
        slow: `${ANSI.bold}${ANSI.yellow}`,
        critical: `${ANSI.bold}${ANSI.red}`,
      }),
      meta: ANSI.gray,
    }),
    'sharp-ops': Object.freeze({
      level: Object.freeze({
        debug: ANSI.pink,
        info: `${ANSI.bold}${ANSI.cyan}`,
        warn: `${ANSI.bold}${ANSI.yellow}`,
        error: `${ANSI.bold}${ANSI.red}`,
        fatal: `${ANSI.bold}${ANSI.brightMagenta}`,
      }),
      method: Object.freeze({
        GET: `${ANSI.bold}${ANSI.brightBlue}`,
        POST: `${ANSI.bold}${ANSI.green}`,
        PUT: `${ANSI.bold}${ANSI.yellow}`,
        PATCH: `${ANSI.bold}${ANSI.magenta}`,
        DELETE: `${ANSI.bold}${ANSI.red}`,
        HEAD: `${ANSI.bold}${ANSI.blue}`,
        OPTIONS: `${ANSI.bold}${ANSI.brightMagenta}`,
      }),
      methodFallback: `${ANSI.bold}${ANSI.white}`,
      path: ANSI.white,
      status: Object.freeze({
        success: `${ANSI.bold}${ANSI.green}`,
        redirect: `${ANSI.bold}${ANSI.brightBlue}`,
        warn: `${ANSI.bold}${ANSI.yellow}`,
        special: `${ANSI.bold}${ANSI.brightMagenta}`,
        error: `${ANSI.bold}${ANSI.red}`,
        fallback: `${ANSI.bold}${ANSI.white}`,
      }),
      duration: Object.freeze({
        fast: `${ANSI.bold}${ANSI.green}`,
        steady: `${ANSI.bold}${ANSI.brightGreen}`,
        elevated: `${ANSI.bold}${ANSI.yellow}`,
        slow: `${ANSI.bold}${ANSI.brightYellow}`,
        critical: `${ANSI.bold}${ANSI.red}`,
      }),
      meta: `${ANSI.dim}${ANSI.gray}`,
    }),
    'soft-contrast': Object.freeze({
      level: Object.freeze({
        debug: ANSI.pink,
        info: `${ANSI.bold}${ANSI.white}`,
        warn: `${ANSI.bold}${ANSI.yellow}`,
        error: `${ANSI.bold}${ANSI.red}`,
        fatal: `${ANSI.bold}${ANSI.magenta}`,
      }),
      method: Object.freeze({
        GET: `${ANSI.bold}${ANSI.blue}`,
        POST: `${ANSI.bold}${ANSI.cyan}`,
        PUT: `${ANSI.bold}${ANSI.yellow}`,
        PATCH: `${ANSI.bold}${ANSI.magenta}`,
        DELETE: `${ANSI.bold}${ANSI.brightRed}`,
        HEAD: `${ANSI.bold}${ANSI.gray}`,
        OPTIONS: `${ANSI.bold}${ANSI.brightMagenta}`,
      }),
      methodFallback: `${ANSI.bold}${ANSI.white}`,
      path: `${ANSI.bold}${ANSI.white}`,
      status: Object.freeze({
        success: `${ANSI.bold}${ANSI.cyan}`,
        redirect: `${ANSI.bold}${ANSI.blue}`,
        warn: `${ANSI.bold}${ANSI.yellow}`,
        special: `${ANSI.bold}${ANSI.brightMagenta}`,
        error: `${ANSI.bold}${ANSI.red}`,
        fallback: `${ANSI.bold}${ANSI.white}`,
      }),
      duration: Object.freeze({
        fast: `${ANSI.bold}${ANSI.cyan}`,
        steady: `${ANSI.bold}${ANSI.brightBlue}`,
        elevated: `${ANSI.bold}${ANSI.yellow}`,
        slow: `${ANSI.bold}${ANSI.brightYellow}`,
        critical: `${ANSI.bold}${ANSI.red}`,
      }),
      meta: `${ANSI.dim}${ANSI.white}`,
    }),
    'neon-grid': Object.freeze({
      level: Object.freeze({
        debug: ANSI.pink,
        info: `${ANSI.bold}${ANSI.cyan}`,
        warn: `${ANSI.bold}${ANSI.brightYellow}`,
        error: `${ANSI.bold}${ANSI.brightRed}`,
        fatal: `${ANSI.bold}${ANSI.brightMagenta}`,
      }),
      method: Object.freeze({
        GET: `${ANSI.bold}${ANSI.brightCyan}`,
        POST: `${ANSI.bold}${ANSI.brightGreen}`,
        PUT: `${ANSI.bold}${ANSI.brightYellow}`,
        PATCH: `${ANSI.bold}${ANSI.brightMagenta}`,
        DELETE: `${ANSI.bold}${ANSI.brightRed}`,
        HEAD: `${ANSI.bold}${ANSI.brightBlue}`,
        OPTIONS: `${ANSI.bold}${ANSI.magenta}`,
      }),
      methodFallback: `${ANSI.bold}${ANSI.white}`,
      path: `${ANSI.bold}${ANSI.white}`,
      status: Object.freeze({
        success: `${ANSI.bold}${ANSI.brightGreen}`,
        redirect: `${ANSI.bold}${ANSI.brightCyan}`,
        warn: `${ANSI.bold}${ANSI.brightYellow}`,
        special: `${ANSI.bold}${ANSI.brightMagenta}`,
        error: `${ANSI.bold}${ANSI.brightRed}`,
        fallback: `${ANSI.bold}${ANSI.white}`,
      }),
      duration: Object.freeze({
        fast: `${ANSI.bold}${ANSI.brightCyan}`,
        steady: `${ANSI.bold}${ANSI.brightGreen}`,
        elevated: `${ANSI.bold}${ANSI.yellow}`,
        slow: `${ANSI.bold}${ANSI.brightYellow}`,
        critical: `${ANSI.bold}${ANSI.brightRed}`,
      }),
      meta: `${ANSI.dim}${ANSI.gray}`,
    }),
    'production-safe': Object.freeze({
      level: Object.freeze({
        debug: ANSI.pink,
        info: `${ANSI.bold}${ANSI.blue}`,
        warn: `${ANSI.bold}${ANSI.yellow}`,
        error: `${ANSI.bold}${ANSI.red}`,
        fatal: `${ANSI.bold}${ANSI.magenta}`,
      }),
      method: Object.freeze({
        GET: `${ANSI.bold}${ANSI.blue}`,
        POST: `${ANSI.bold}${ANSI.green}`,
        PUT: `${ANSI.bold}${ANSI.yellow}`,
        PATCH: `${ANSI.bold}${ANSI.magenta}`,
        DELETE: `${ANSI.bold}${ANSI.red}`,
        HEAD: `${ANSI.bold}${ANSI.gray}`,
        OPTIONS: `${ANSI.bold}${ANSI.brightMagenta}`,
      }),
      methodFallback: `${ANSI.bold}${ANSI.white}`,
      path: ANSI.white,
      status: Object.freeze({
        success: `${ANSI.bold}${ANSI.green}`,
        redirect: `${ANSI.bold}${ANSI.blue}`,
        warn: `${ANSI.bold}${ANSI.yellow}`,
        special: `${ANSI.bold}${ANSI.brightMagenta}`,
        error: `${ANSI.bold}${ANSI.red}`,
        fallback: `${ANSI.bold}${ANSI.white}`,
      }),
      duration: Object.freeze({
        fast: `${ANSI.bold}${ANSI.green}`,
        steady: `${ANSI.bold}${ANSI.brightGreen}`,
        elevated: `${ANSI.bold}${ANSI.yellow}`,
        slow: `${ANSI.bold}${ANSI.brightYellow}`,
        critical: `${ANSI.bold}${ANSI.red}`,
      }),
      meta: `${ANSI.dim}${ANSI.gray}`,
    }),
  });

const LOGGER_COLOR_THEME_ALIASES: Readonly<Record<string, LoggerColorThemeName>> = Object.freeze({
  arctic: 'arctic',
  'arctic-terminal': 'arctic',
  'theme-a': 'arctic',
  'sharp-ops': 'sharp-ops',
  sharpops: 'sharp-ops',
  'theme-b': 'sharp-ops',
  'soft-contrast': 'soft-contrast',
  softcontrast: 'soft-contrast',
  'theme-c': 'soft-contrast',
  'neon-grid': 'neon-grid',
  neongrid: 'neon-grid',
  'theme-d': 'neon-grid',
  'production-safe': 'production-safe',
  productionsafe: 'production-safe',
  'theme-e': 'production-safe',
});

const getLoggerColorThemeName = (): LoggerColorThemeName => {
  const normalized = getEnvString('LOG_COLOR_THEME', 'arctic')
    .trim()
    .toLowerCase()
    .replaceAll('_', '-')
    .replaceAll(' ', '-');

  return LOGGER_COLOR_THEME_ALIASES[normalized] ?? 'arctic';
};

const getLoggerColorTheme = (): RequestLogColorTheme =>
  REQUEST_LOG_COLOR_THEMES[getLoggerColorThemeName()];

const REQUEST_LOG_PATTERN =
  /^(\[[A-Z]+\])\s(.+?)\s(\d{3}(?: [A-Za-z][A-Za-z' -]*)?)\s\((\d+)ms\)(\s\[[^\]]+\])?$/;

const colorize = (value: string, colorCode: string): string =>
  colorCode === '' ? value : `${colorCode}${value}${ANSI.reset}`;

const shouldColorizeConsoleText = (): boolean => {
  if (isJsonFormat(getLogFormat())) return false;

  // Wrangler serializes Worker console strings and escapes ANSI control characters
  // into literal \u001b text, so color codes can never render in that runtime.
  if (detectRuntime().isCloudflare) return false;

  const configured = getEnvString('LOG_COLOR', 'true').trim().toLowerCase();
  if (
    configured === 'false' ||
    configured === '0' ||
    configured === 'off' ||
    configured === 'never'
  ) {
    return false;
  }

  if (getEnvString('NO_COLOR', '').trim() !== '') return false;

  if (
    configured === 'true' ||
    configured === '1' ||
    configured === 'on' ||
    configured === 'always'
  ) {
    return true;
  }
  if (typeof process === 'undefined') return true;
  return process.stdout?.isTTY !== false;
};

const getLevelColor = (level: LogLevel): string => {
  return getLoggerColorTheme().level[level];
};

const getMethodColor = (methodToken: string): string => {
  const theme = getLoggerColorTheme();
  const method = methodToken.replaceAll('[', '').replaceAll(']', '');
  return theme.method[method] ?? theme.methodFallback;
};

const getStatusColor = (status: number): string => {
  const theme = getLoggerColorTheme();
  if (status === 419) return theme.status.special;
  if (status >= 500) return theme.status.error;
  if (status >= 400) return theme.status.warn;
  if (status >= 300) return theme.status.redirect;
  if (status >= 200) return theme.status.success;
  return theme.status.fallback;
};

const getDurationColor = (durationMs: number): string => {
  const theme = getLoggerColorTheme();
  if (durationMs >= 1000) return theme.duration.critical;
  if (durationMs >= 250) return theme.duration.slow;
  if (durationMs >= 100) return theme.duration.elevated;
  if (durationMs >= 50) return theme.duration.steady;
  return theme.duration.fast;
};

const colorizeRequestLogMessage = (line: string): string => {
  const match = REQUEST_LOG_PATTERN.exec(line);
  if (!match) return line;

  const theme = getLoggerColorTheme();

  const methodToken = match[1] ?? '';
  const path = match[2] ?? '';
  const statusSummary = match[3] ?? '';
  const durationMs = Number.parseInt(match[4] ?? '0', 10);
  const meta = (match[5] ?? '').trim();
  const statusCode = Number.parseInt(statusSummary.split(' ')[0] ?? '0', 10);

  const pieces = [
    colorize(methodToken, getMethodColor(methodToken)),
    colorize(path, theme.path),
    colorize(statusSummary, getStatusColor(statusCode)),
    colorize(`(${durationMs}ms)`, getDurationColor(durationMs)),
  ];

  if (meta !== '') {
    pieces.push(colorize(meta, theme.meta));
  }

  return pieces.join(' ');
};

const colorizeConsoleTextMessage = (level: LogLevel, line: string): string => {
  if (!shouldColorizeConsoleText()) return line;

  const levelToken = `[${level.toUpperCase()}]`;
  if (!line.startsWith(`${levelToken} `)) {
    return colorize(line, getLevelColor(level));
  }

  const rest = line.slice(levelToken.length + 1);
  return `${colorize(levelToken, getLevelColor(level))} ${colorizeRequestLogMessage(rest)}`;
};

// Log level priority: lower means more verbose
const levelPriority: Record<string, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  fatal: 4,
};

const getConfiguredLogLevel = (): LogLevel => {
  const raw = getEnvString('LOG_LEVEL', Env.LOG_LEVEL ?? 'debug')
    .trim()
    .toLowerCase();
  if (raw === 'debug') return 'debug';
  if (raw === 'info') return 'info';
  if (raw === 'warn') return 'warn';
  if (raw === 'error') return 'error';
  return 'info';
};

const shouldEmit = (level: LogLevel): boolean => {
  // If global disable, never emit
  if (getEnvBool('DISABLE_LOGGING', false)) return false;

  // Respect configured LOG_LEVEL
  const configured = getConfiguredLogLevel();
  const lp = levelPriority[level];
  const configuredLp = levelPriority[configured] ?? levelPriority['info'];
  return lp >= configuredLp;
};

const BASE_SENSITIVE_FIELDS = Object.freeze([
  'password',
  'token',
  'authorization',
  'secret',
  'apikey',
  'api_key',
  'jwt',
  'bearer',
]);

const SENSITIVE_FIELD_KEY_PATTERN = /^[a-z0-9_.-]+$/;

const parseSensitiveFields = (rawValue: string): string[] => {
  try {
    return rawValue
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter((value) => isNonEmptyString(value) && SENSITIVE_FIELD_KEY_PATTERN.test(value));
  } catch {
    return [];
  }
};

let cachedSensitiveFields: Set<string> | undefined;

const getSensitiveFields = (): Set<string> => {
  if (cachedSensitiveFields !== undefined) return cachedSensitiveFields;

  const configuredFieldsRaw = getEnvString('SENSITIVE_FIELDS', '');
  const configuredFields = isNonEmptyString(configuredFieldsRaw)
    ? parseSensitiveFields(configuredFieldsRaw)
    : [];

  cachedSensitiveFields = new Set<string>([...BASE_SENSITIVE_FIELDS, ...configuredFields]);
  return cachedSensitiveFields;
};

type RedactContext = Readonly<{
  sensitiveFields: ReadonlySet<string>;
  seen: WeakSet<object>;
  walk: (value: unknown) => unknown;
  markChanged: () => void;
}>;

const redactArray = (value: unknown[], context: RedactContext): unknown => {
  if (context.seen.has(value)) return '[Circular]';
  context.seen.add(value);

  let copy: unknown[] | undefined;
  for (let i = 0; i < value.length; i++) {
    const next = context.walk(value[i]);
    if (next !== value[i]) {
      copy ??= value.slice();
      copy[i] = next;
    }
  }
  if (copy === undefined) return value;
  context.markChanged();
  return copy;
};

const redactObject = (value: Record<string, unknown>, context: RedactContext): unknown => {
  if (context.seen.has(value)) return '[Circular]';
  context.seen.add(value);

  // Only allocate a shallow copy when a key actually needs changing.
  let copy: Record<string, unknown> | undefined;
  for (const [key, inner] of Object.entries(value)) {
    if (context.sensitiveFields.has(key.toLowerCase())) {
      copy ??= { ...value };
      copy[key] = '[REDACTED]';
      continue;
    }

    const next = context.walk(inner);
    if (next !== inner) {
      copy ??= { ...value };
      copy[key] = next;
    }
  }
  if (copy === undefined) return value;
  context.markChanged();
  return copy;
};

const redactSensitiveData = (data: unknown): unknown => {
  let changed = false;
  const context: RedactContext = {
    sensitiveFields: getSensitiveFields(),
    seen: new WeakSet<object>(),
    walk: (value: unknown): unknown => {
      if (Array.isArray(value)) return redactArray(value, context);
      if (typeof value === 'object' && value !== null) {
        return redactObject(value as Record<string, unknown>, context);
      }
      return value;
    },
    markChanged: (): void => {
      changed = true;
    },
  };

  const walked = context.walk(data);
  return changed ? walked : data;
};

const safeStringify = (obj: unknown, indent: boolean = false): string => {
  const seen = new WeakSet<object>();
  return JSON.stringify(
    obj,
    (_key: string, value: unknown) => {
      if (typeof value === 'object' && value !== null) {
        const asObj = value;
        if (seen.has(asObj)) return '[Circular]';
        seen.add(asObj);
      }
      return value;
    },
    indent ? 2 : 0
  );
};

type FileWriterModule = { FileLogWriter: { write: (line: string) => boolean } };

let fileWriterPromise: Promise<FileWriterModule> | undefined;
let fileWriter: FileWriterModule['FileLogWriter'] | undefined;

const getFileWriter = (): void => {
  if (fileWriter !== undefined) return;
  if (fileWriterPromise !== undefined) return;
  fileWriterPromise = import('@config/FileLogWriter.js')
    .then((mod) => {
      fileWriter = mod.FileLogWriter;
      return mod;
    })
    .catch(() => {
      fileWriterPromise = undefined;
      return { FileLogWriter: { write: (_line: string) => false } };
    });
};

const shouldLogToFile = (): boolean => {
  // Respect global disable
  if (getEnvBool('DISABLE_LOGGING', false)) return false;

  // Prefer dynamic lookup so late-bound env (tests, some runtimes) is respected.
  const channel = getEnvString('LOG_CHANNEL', '').trim().toLowerCase();
  const channelWantsFile = channel === 'file' || channel === 'all';
  if (!getEnvBool('LOG_TO_FILE', false) && !channelWantsFile) return false;
  if (typeof process === 'undefined') return false;
  return true;
};

const buildFileLine = (params: {
  formatted: string;
  data?: unknown;
  errorMessage?: string;
}): string => {
  if (isJsonFormat(getLogFormat())) return params.formatted;

  let line = params.formatted;
  if (typeof params.errorMessage === 'string' && params.errorMessage.length > 0) {
    line = `${line} ${params.errorMessage}`;
  } else if (params.data !== undefined && params.data !== '') {
    line = `${line} ${safeStringify(redactSensitiveData(params.data))}`;
  }
  return line;
};

const writeToFile = (line: string): void => {
  if (!shouldLogToFile()) return;

  if (fileWriter !== undefined) {
    try {
      if (typeof fileWriter.write === 'function') {
        fileWriter.write(line);
      }
    } catch {
      // best-effort
    }
    return;
  }

  getFileWriter();
  // getFileWriter() already handles import rejection, so this promise is safe to ignore.
  void fileWriterPromise?.then((mod) => {
    try {
      if (typeof mod.FileLogWriter?.write === 'function') {
        mod.FileLogWriter.write(line);
      }
    } catch {
      // best-effort
    }
  });
};

const formatLogMessage = (params: {
  level: LogLevel;
  message: string;
  data?: unknown;
  category?: string;
  errorMessage?: string;
}): string => {
  if (isJsonFormat(getLogFormat())) {
    return safeStringify({
      timestamp: new Date().toISOString(),
      level: params.level,
      message: params.message,
      category: params.category,
      data: redactSensitiveData(params.data),
      error: params.errorMessage,
    });
  }

  // text format
  return `[${params.level.toUpperCase()}] ${params.message}`;
};

/**
 * Helper to extract error message from unknown error type
 */
const getErrorMessage = (error?: unknown): string => {
  if (error === undefined) {
    return '';
  }
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') return error;
  if (typeof error === 'number' || typeof error === 'bigint') return error.toString();
  if (typeof error === 'boolean') return error ? 'true' : 'false';
  if (typeof error === 'symbol') return error.toString();
  if (typeof error === 'function') return '[Function]';

  try {
    return safeStringify(error);
  } catch {
    return '[Unserializable error]';
  }
};

type CloudLogEvent = {
  timestamp: string;
  level: LogLevel;
  message: string;
  category?: string;
  data?: unknown;
  error?: string;
};

type CloudSinkFlags = Readonly<{ kv: boolean; slack: boolean; http: boolean }>;

let cachedCloudSinkFlags: CloudSinkFlags | undefined;

const getCloudSinkFlags = (): CloudSinkFlags => {
  if (cachedCloudSinkFlags !== undefined) return cachedCloudSinkFlags;

  cachedCloudSinkFlags = Object.freeze({
    kv: getEnvBool('KV_LOG_ENABLED', false),
    slack: getEnvBool('SLACK_LOG_ENABLED', false),
    http: getEnvBool('HTTP_LOG_ENABLED', false),
  });
  return cachedCloudSinkFlags;
};

const isKvLogLevel = (level: LogLevel): boolean => level === 'error' || level === 'fatal';
const isSlackLogLevel = (level: LogLevel): boolean =>
  level === 'warn' || level === 'error' || level === 'fatal';

/**
 * Redaction is only needed when an enabled sink will actually receive the event payload.
 */
const cloudEventData = (level: LogLevel, data: unknown): unknown => {
  const flags = getCloudSinkFlags();
  const needsPayload =
    flags.http || (flags.kv && isKvLogLevel(level)) || (flags.slack && isSlackLogLevel(level));
  if (!needsPayload) return data;
  return redactSensitiveData(data);
};

const emitCloudLogs = (event: CloudLogEvent): void => {
  // Check flags before importing: all sinks are off in the common case.
  const flags = getCloudSinkFlags();
  if (!flags.kv && !flags.slack && !flags.http) return;

  void (async (): Promise<void> => {
    if (flags.kv && isKvLogLevel(event.level)) {
      try {
        const mod = await import('./logging/KvLogger.js');
        void mod.KvLogger.enqueue(event);
      } catch {
        // best-effort
      }
    }

    if (flags.slack && isSlackLogLevel(event.level)) {
      try {
        const mod = await import('./logging/SlackLogger.js');
        void mod.SlackLogger.enqueue(event);
      } catch {
        // best-effort
      }
    }

    if (flags.http) {
      try {
        const mod = await import('./logging/HttpLogger.js');
        void mod.HttpLogger.enqueue(event);
      } catch {
        // best-effort
      }
    }
  })();
};

// Private helper functions
const logDebug = (message: string, data?: unknown, category?: string): void => {
  if (!shouldEmit('debug')) return;
  String(category);
  const timestamp = new Date().toISOString();
  const out = formatLogMessage({ level: 'debug', message, data, category });
  writeToFile(buildFileLine({ formatted: out, data }));
  if (isJsonFormat(getLogFormat())) {
    console.debug(out); // eslint-disable-line no-console
  } else {
    console.debug(colorizeConsoleTextMessage('debug', out), data ?? ''); // eslint-disable-line no-console
  }

  emitCloudLogs({
    timestamp,
    level: 'debug',
    message,
    category,
    data: cloudEventData('debug', data),
  });

  dispatchToSinks('debug', message, data);
};

const logInfo = (message: string, data?: unknown, category?: string): void => {
  if (!shouldEmit('info')) return;
  String(category);
  const timestamp = new Date().toISOString();
  const out = formatLogMessage({ level: 'info', message, data, category });
  writeToFile(buildFileLine({ formatted: out, data }));
  if (isJsonFormat(getLogFormat())) {
    console.log(out); // eslint-disable-line no-console
  } else {
    console.log(colorizeConsoleTextMessage('info', out), data ?? ''); // eslint-disable-line no-console
  }

  emitCloudLogs({
    timestamp,
    level: 'info',
    message,
    category,
    data: cloudEventData('info', data),
  });

  dispatchToSinks('info', message, data);
};

const logWarn = (message: string, data?: unknown, category?: string): void => {
  if (!shouldEmit('warn')) return;
  String(category);
  const timestamp = new Date().toISOString();
  const out = formatLogMessage({ level: 'warn', message, data, category });
  writeToFile(buildFileLine({ formatted: out, data }));
  if (isJsonFormat(getLogFormat())) {
    console.warn(out); // eslint-disable-line no-console
  } else {
    console.warn(colorizeConsoleTextMessage('warn', out), data ?? ''); // eslint-disable-line no-console
  }

  emitCloudLogs({
    timestamp,
    level: 'warn',
    message,
    category,
    data: cloudEventData('warn', data),
  });

  dispatchToSinks('warn', message, data);
};

const logError = (message: string, error?: unknown, category?: string): void => {
  if (!shouldEmit('error')) return;
  const errorMessage = getErrorMessage(error);
  String(category);
  const timestamp = new Date().toISOString();
  const out = formatLogMessage({
    level: 'error',
    message,
    category,
    errorMessage,
  });
  writeToFile(buildFileLine({ formatted: out, errorMessage }));
  if (isJsonFormat(getLogFormat())) {
    console.error(out); // eslint-disable-line no-console
  } else {
    console.error(colorizeConsoleTextMessage('error', out), errorMessage); // eslint-disable-line no-console
  }

  emitCloudLogs({
    timestamp,
    level: 'error',
    message,
    category,
    error: errorMessage,
  });

  dispatchToSinks('error', message, error);
};

const logFatal = (message: string, error?: unknown, category?: string): void => {
  if (!shouldEmit('fatal')) return;
  const errorMessage = getErrorMessage(error);
  String(category);
  const timestamp = new Date().toISOString();
  const out = formatLogMessage({
    level: 'fatal',
    message,
    category,
    errorMessage,
  });
  writeToFile(buildFileLine({ formatted: out, errorMessage }));
  if (isJsonFormat(getLogFormat())) {
    console.error(out); // eslint-disable-line no-console
  } else {
    console.error(colorizeConsoleTextMessage('fatal', out), errorMessage); // eslint-disable-line no-console
  }

  emitCloudLogs({
    timestamp,
    level: 'fatal',
    message,
    category,
    error: errorMessage,
  });

  dispatchToSinks('fatal', message, error);

  if (isProduction() && typeof process !== 'undefined') {
    process.exit(1);
  }
};

const createLoggerScope = (scope: string): ILogger => {
  return {
    debug(message: string, data?: unknown): void {
      logDebug(`[${scope}] ${message}`, data, scope);
    },
    info(message: string, data?: unknown): void {
      logInfo(`[${scope}] ${message}`, data, scope);
    },
    warn(message: string, data?: unknown): void {
      logWarn(`[${scope}] ${message}`, data, scope);
    },
    error(message: string, error?: unknown): void {
      logError(`[${scope}] ${message}`, error, scope);
    },
    fatal(message: string, error?: unknown): void {
      logFatal(`[${scope}] ${message}`, error, scope);
    },
  };
};

/**
 * External log sink. Receives every log line after the built-in sinks have fired.
 * Return value is ignored; errors are swallowed to protect the caller.
 */
export type LogSink = (level: LogLevel, message: string, context?: Record<string, unknown>) => void;

const TRACE_SKIP_LOG_CONTEXT_KEY = '__zintrustSkipTraceLog' as const;

export const withTraceSkipContext = (
  context?: Record<string, unknown>
): Record<string, unknown> => {
  if (context === undefined) {
    return { [TRACE_SKIP_LOG_CONTEXT_KEY]: true };
  }

  return {
    ...context,
    [TRACE_SKIP_LOG_CONTEXT_KEY]: true,
  };
};

export const shouldSkipTraceLogContext = (context?: Record<string, unknown>): boolean => {
  return context?.[TRACE_SKIP_LOG_CONTEXT_KEY] === true;
};

const loggerSinks: LogSink[] = [];

const dispatchToSinks = (level: LogLevel, message: string, data?: unknown): void => {
  if (loggerSinks.length === 0) return;
  let context: Record<string, unknown> | undefined;

  if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
    context = data as Record<string, unknown>;
  } else if (data === undefined) {
    context = undefined;
  } else {
    context = { value: data };
  }

  for (const sink of loggerSinks) {
    try {
      sink(level, message, context);
    } catch {
      // best-effort — sinks must never crash the caller
    }
  }
};

const addSink = (fn: LogSink): (() => void) => {
  loggerSinks.push(fn);
  return (): void => {
    const idx = loggerSinks.indexOf(fn);
    if (idx !== -1) loggerSinks.splice(idx, 1);
  };
};

// Expose log cleanup API and sealed namespace with all logger functionality
export const cleanLogsOnce = async (): Promise<string[]> => {
  if (!shouldLogToFile()) return [];

  try {
    const mod = await import('@config/FileLogWriter.js');
    const deleted = mod.cleanOnce();
    logInfo('Log cleanup executed', { deletedCount: deleted.length });
    return deleted;
  } catch (err: unknown) {
    logError('Log cleanup failed', err);
    return [];
  }
};

export const Logger: ILoggerNamespace = Object.freeze({
  debug: logDebug,
  info: logInfo,
  warn: logWarn,
  error: logError,
  fatal: logFatal,
  cleanLogsOnce,
  scope: createLoggerScope,
  addSink,
  withTraceSkipContext,
  shouldSkipTraceLogContext,
});

export default Logger;
