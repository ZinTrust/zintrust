import { describe, expect, it, vi } from 'vitest';

const b64url = (input: string): string =>
  Buffer.from(input, 'utf-8')
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

const makeJwtWithExp = (expSeconds: number, extra: Record<string, unknown> = {}): string => {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ exp: expSeconds, ...extra }));
  return `${header}.${payload}.sig`;
};

describe('patch coverage: TokenRevocation memory expired delete branch', () => {
  it('deletes expired entries in isRevoked and returns false', async () => {
    const prev = process.env['JWT_REVOCATION_DRIVER'];
    process.env['JWT_REVOCATION_DRIVER'] = 'memory';

    try {
      const { TokenRevocation } = await import('../../../src/security/TokenRevocation');
      TokenRevocation._resetForTests();

      const expired = makeJwtWithExp(Math.floor(Date.now() / 1000) - 10);
      await expect(TokenRevocation.revoke(`Bearer ${expired}`)).resolves.toBe(expired);

      // Should delete and return false
      await expect(TokenRevocation.isRevoked(expired)).resolves.toBe(false);
      // Second call stays false (ensures deletion happened)
      await expect(TokenRevocation.isRevoked(expired)).resolves.toBe(false);
    } finally {
      if (prev === undefined) delete process.env['JWT_REVOCATION_DRIVER'];
      else process.env['JWT_REVOCATION_DRIVER'] = prev;
    }
  });

  it('covers the in-method expiry delete branch (expires between cleanup and check)', async () => {
    const prev = process.env['JWT_REVOCATION_DRIVER'];
    process.env['JWT_REVOCATION_DRIVER'] = 'memory';

    const nowSpy = vi.spyOn(Date, 'now');
    // The per-key expiry check runs without an eager full-store sweep.
    nowSpy.mockImplementationOnce(() => 2000);

    try {
      const { TokenRevocation } = await import('../../../src/security/TokenRevocation');
      TokenRevocation._resetForTests();

      // exp=1s => expiresAtMs=1000ms. Not expired during cleanupExpired (now=0),
      // but expired during the later comparison (now=2000) so it hits the delete+return-false branch.
      const token = makeJwtWithExp(1);
      await expect(TokenRevocation.revoke(`Bearer ${token}`)).resolves.toBe(token);
      await expect(TokenRevocation.isRevoked(token)).resolves.toBe(false);
    } finally {
      nowSpy.mockRestore();
      if (prev === undefined) delete process.env['JWT_REVOCATION_DRIVER'];
      else process.env['JWT_REVOCATION_DRIVER'] = prev;
    }
  });

  it('caps memory entries after expiry cleanup and does not evict on existing-id updates', async () => {
    vi.resetModules();
    const previousDriver = process.env['JWT_REVOCATION_DRIVER'];
    const previousLimit = process.env['MAX_MEMORY_ENTRIES'];
    process.env['JWT_REVOCATION_DRIVER'] = 'memory';
    process.env['MAX_MEMORY_ENTRIES'] = '2';

    try {
      const { TokenRevocation } = await import('../../../src/security/TokenRevocation');
      TokenRevocation._resetForTests();

      const exp = Math.floor(Date.now() / 1000) + 60;
      const tokenA = makeJwtWithExp(exp, { jti: 'a' });
      const tokenAUpdated = makeJwtWithExp(exp + 10, { jti: 'a' });
      const tokenB = makeJwtWithExp(exp, { jti: 'b' });
      const tokenC = makeJwtWithExp(exp, { jti: 'c' });
      const tokenD = makeJwtWithExp(exp, { jti: 'd' });
      const expiredToken = makeJwtWithExp(exp - 120, { jti: 'expired' });

      await TokenRevocation.revoke(`Bearer ${tokenA}`);
      await TokenRevocation.revoke(`Bearer ${expiredToken}`);
      await TokenRevocation.revoke(`Bearer ${tokenB}`);
      await expect(TokenRevocation.isRevoked(tokenA)).resolves.toBe(true);
      await expect(TokenRevocation.isRevoked(expiredToken)).resolves.toBe(false);
      TokenRevocation._resetForTests();

      await TokenRevocation.revoke(`Bearer ${tokenA}`);
      await TokenRevocation.revoke(`Bearer ${tokenB}`);
      await TokenRevocation.revoke(`Bearer ${tokenAUpdated}`);
      await expect(TokenRevocation.isRevoked(tokenAUpdated)).resolves.toBe(true);
      await expect(TokenRevocation.isRevoked(tokenB)).resolves.toBe(true);

      const entriesSpy = vi.spyOn(Map.prototype, 'entries');
      try {
        await TokenRevocation.revoke(`Bearer ${tokenC}`);
        const sweepsAfterFirstWrite = entriesSpy.mock.calls.length;
        expect(sweepsAfterFirstWrite).toBeGreaterThan(0);
        await TokenRevocation.revoke(`Bearer ${tokenD}`);
        expect(entriesSpy).toHaveBeenCalledTimes(sweepsAfterFirstWrite);
        await TokenRevocation.cleanupExpired();
        expect(entriesSpy.mock.calls.length).toBeGreaterThan(sweepsAfterFirstWrite);
      } finally {
        entriesSpy.mockRestore();
      }
      await expect(TokenRevocation.isRevoked(tokenA)).resolves.toBe(false);
      await expect(TokenRevocation.isRevoked(tokenB)).resolves.toBe(false);
      await expect(TokenRevocation.isRevoked(tokenC)).resolves.toBe(true);
      await expect(TokenRevocation.isRevoked(tokenD)).resolves.toBe(true);

      process.env['MAX_MEMORY_ENTRIES'] = '1invalid';
      TokenRevocation._resetForTests();
      await expect(TokenRevocation.revoke(`Bearer ${tokenA}`)).rejects.toThrow(
        'MAX_MEMORY_ENTRIES must be a positive integer'
      );
    } finally {
      if (previousDriver === undefined) delete process.env['JWT_REVOCATION_DRIVER'];
      else process.env['JWT_REVOCATION_DRIVER'] = previousDriver;
      if (previousLimit === undefined) delete process.env['MAX_MEMORY_ENTRIES'];
      else process.env['MAX_MEMORY_ENTRIES'] = previousLimit;
    }
  });

  it('reclaims expired capacity during cooldown before evicting a live revocation', async () => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    const previousDriver = process.env['JWT_REVOCATION_DRIVER'];
    const previousLimit = process.env['MAX_MEMORY_ENTRIES'];
    process.env['JWT_REVOCATION_DRIVER'] = 'memory';
    process.env['MAX_MEMORY_ENTRIES'] = '2';

    try {
      const { TokenRevocation } = await import('../../../src/security/TokenRevocation');
      TokenRevocation._resetForTests();

      const tokenA = makeJwtWithExp(200, { jti: 'a' });
      const tokenB = makeJwtWithExp(101, { jti: 'b' });
      const tokenC = makeJwtWithExp(105, { jti: 'c' });
      const tokenD = makeJwtWithExp(300, { jti: 'd' });

      await TokenRevocation.revoke(`Bearer ${tokenA}`);
      await TokenRevocation.revoke(`Bearer ${tokenB}`);
      vi.setSystemTime(102_000);
      await TokenRevocation.revoke(`Bearer ${tokenC}`);
      vi.setSystemTime(106_000);
      await TokenRevocation.revoke(`Bearer ${tokenD}`);

      await expect(TokenRevocation.isRevoked(tokenA)).resolves.toBe(true);
      await expect(TokenRevocation.isRevoked(tokenC)).resolves.toBe(false);
      await expect(TokenRevocation.isRevoked(tokenD)).resolves.toBe(true);
    } finally {
      vi.useRealTimers();
      if (previousDriver === undefined) delete process.env['JWT_REVOCATION_DRIVER'];
      else process.env['JWT_REVOCATION_DRIVER'] = previousDriver;
      if (previousLimit === undefined) delete process.env['MAX_MEMORY_ENTRIES'];
      else process.env['MAX_MEMORY_ENTRIES'] = previousLimit;
    }
  });
});
