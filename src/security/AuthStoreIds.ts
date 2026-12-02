import { generateUuid } from '@common/utility';
import { Env } from '@config/env';
import { ErrorFactory } from '@exceptions/ZintrustError';

export const AUTH_STORE_CAPACITY_CLEANUP_INTERVAL_MS = 60_000;

export const resolveAuthStoreMemoryLimit = (): number => {
  const raw = Env.get('MAX_MEMORY_ENTRIES', '50000').trim();
  const configured = Env.getInt('MAX_MEMORY_ENTRIES', 50_000);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(configured) || configured <= 0) {
    throw ErrorFactory.createConfigError('MAX_MEMORY_ENTRIES must be a positive integer');
  }
  return configured;
};

export const hashAuthStoreToken = async (token: string): Promise<string> => {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.subtle?.digest !== 'function') {
    throw ErrorFactory.createSecurityError('SHA-256 is unavailable for auth-store token keys');
  }

  const digest = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(
    ''
  );
  return hex;
};

const getErrorMessage = (error: unknown): string => {
  return error instanceof Error ? error.message : String(error);
};

const includesIdDefaultFailure = (message: string): boolean => {
  return (
    message.includes("field 'id' doesn't have a default value") ||
    message.includes("field `id` doesn't have a default value") ||
    message.includes('column "id" does not have a default value') ||
    message.includes('column "id" cannot be null') ||
    message.includes('null value in column "id" violates not-null constraint') ||
    message.includes("cannot insert the value null into column 'id'") ||
    message.includes('not null constraint failed') ||
    message.includes('missing a default value for column')
  );
};

export const shouldRetryAuthStoreInsertWithGeneratedId = (error: unknown): boolean => {
  const message = getErrorMessage(error).toLowerCase();
  return message.includes('id') && includesIdDefaultFailure(message);
};

export const withGeneratedAuthStoreId = (
  payload: Record<string, unknown>
): Record<string, unknown> => {
  if (Object.hasOwn(payload, 'id')) {
    return payload;
  }

  return {
    id: generateUuid(),
    ...payload,
  };
};

export default Object.freeze({
  shouldRetryAuthStoreInsertWithGeneratedId,
  withGeneratedAuthStoreId,
});
