import { describe, expect, it } from 'vitest';

import {
  hashAuthStoreToken,
  shouldRetryAuthStoreInsertWithGeneratedId,
} from '@security/AuthStoreIds';

describe('AuthStoreIds', () => {
  it('uses a cryptographic SHA-256 digest for bearer-token keys', async () => {
    await expect(hashAuthStoreToken('abc')).resolves.toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });

  it('retries generated IDs only for missing-id default failures', () => {
    expect(
      shouldRetryAuthStoreInsertWithGeneratedId(
        new Error('null value in column "id" violates not-null constraint')
      )
    ).toBe(true);
    expect(
      shouldRetryAuthStoreInsertWithGeneratedId(
        new Error('duplicate key value violates unique constraint "revocations_jti_key"')
      )
    ).toBe(false);
  });
});
