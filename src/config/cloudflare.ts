/**
 * Cloudflare Workers Environment Access
 *
 * Centralizes access to Workers bindings via globalThis.env.
 * This keeps runtime-specific globals out of adapters/drivers.
 */

import type { AssetsBinding, KVNamespace, WorkersEnv } from '@config/type';
import { toSafeString } from '@helper/index';
import type { DatabaseConfig, ID1Database } from '@orm/DatabaseAdapter';

const getWorkersEnv = (): WorkersEnv | null => {
  const env = (globalThis as unknown as { env?: unknown }).env;
  if (env === undefined || env === null) return null;
  if (typeof env !== 'object') return null;
  return env as WorkersEnv;
};

const getD1Binding = (config: DatabaseConfig): ID1Database | null => {
  if (config.d1 !== undefined && config.d1 !== null) return config.d1;

  const env = getWorkersEnv();
  // Keep the legacy names first so existing deployments keep their precedence;
  // `ZIN_DB` is the name used by the scaffold/benchmark wrangler configs.
  const candidateNames = [
    'DB',
    'zintrust_db',
    getWorkersVar('D1_BINDING') ?? '',
    'ZIN_DB',
  ].filter((name, idx, arr) => name.trim() !== '' && arr.indexOf(name) === idx);

  if (env !== null) {
    for (const name of candidateNames) {
      const binding = env[name] as ID1Database | undefined;
      if (binding !== undefined && binding !== null) return binding;
    }
  }

  const globalRef = globalThis as unknown as Record<string, unknown>;
  for (const name of candidateNames) {
    const binding = globalRef[name] as ID1Database | undefined;
    if (binding !== undefined && binding !== null) return binding;
  }

  return null;
};

const getKVBinding = (bindingName?: string): KVNamespace | null => {
  const env = getWorkersEnv();
  if (env === null) return null;

  const explicitName =
    typeof bindingName === 'string' && bindingName.trim() !== ''
      ? bindingName
      : getWorkersVar('KV_NAMESPACE');

  // An explicit binding name still wins outright; `CACHE` remains the first
  // default and `ZIN_KV` is added for scaffold/benchmark deployments.
  if (explicitName !== null) {
    const kv = env[explicitName] as KVNamespace | undefined;
    return kv ?? null;
  }

  for (const name of ['CACHE', 'ZIN_KV']) {
    const kv = env[name] as KVNamespace | undefined;
    if (kv !== undefined && kv !== null) return kv;
  }

  return null;
};

const getR2Binding = (bindingName?: string): unknown => {
  const env = getWorkersEnv();
  if (env === null) return null;

  if (typeof bindingName === 'string' && bindingName.trim() !== '') {
    return env[bindingName] ?? null;
  }

  const defaultNames = ['R2_BUCKET', 'R2', 'BUCKET'];
  for (const name of defaultNames) {
    const binding = env[name];
    if (binding !== undefined && binding !== null) return binding;
  }

  return null;
};

const getWorkersVar = (key: string): string | null => {
  const env = getWorkersEnv();
  if (env === null) return null;
  const value = env[key];
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') return value;
  return toSafeString(value);
};

const getAssetsBinding = (): AssetsBinding | null => {
  const env = getWorkersEnv();
  if (env === null) return null;
  const binding = env['ASSETS'] as AssetsBinding | undefined;
  if (binding && typeof binding.fetch === 'function') return binding;
  return null;
};

const isCloudflareSocketsEnabled = (): boolean => {
  const raw = getWorkersVar('ENABLE_CLOUDFLARE_SOCKETS');
  if (raw === null) return false;
  const normalized = raw.trim().toLowerCase();
  if (normalized === '') return false;
  return normalized === 'true' || normalized === '1';
};

export const Cloudflare = Object.freeze({
  getWorkersEnv,
  getD1Binding,
  getKVBinding,
  getR2Binding,
  getAssetsBinding,
  getWorkersVar,
  isCloudflareSocketsEnabled,
});
