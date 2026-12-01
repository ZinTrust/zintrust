import type { IRequest } from '@/http/Request';
import type { IResponse } from '@/http/Response';
import type { MiddlewareFailureResponder } from '@/middleware/MiddlewareFailureResponder';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { verifyMock, isActiveMock, loggerDebugMock } = vi.hoisted(() => ({
  verifyMock: vi.fn(),
  isActiveMock: vi.fn(),
  loggerDebugMock: vi.fn(),
}));

vi.mock('@config/logger', () => ({
  Logger: {
    debug: loggerDebugMock,
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('@config/security', () => ({
  securityConfig: { jwt: { algorithm: 'HS256', secret: 'test-secret' } },
}));

vi.mock('@security/JwtManager', () => ({
  JwtManager: {
    create: () => ({ setHmacSecret: vi.fn(), verify: verifyMock }),
  },
}));

vi.mock('@security/JwtSessions', () => ({
  JwtSessions: { isActive: isActiveMock },
}));

import { JwtAuthMiddleware } from '@/middleware/JwtAuthMiddleware';

const createReq = (): IRequest =>
  ({ getHeader: vi.fn(() => 'Bearer valid-token') } as unknown as IRequest);

const createRes = (): IResponse =>
  ({
    setStatus: vi.fn().mockReturnThis(),
    json: vi.fn(),
  } as unknown as IResponse);

describe('JwtAuthMiddleware downstream error propagation', () => {
  const onUnauthorized = vi.fn<MiddlewareFailureResponder>(async (_req, res, context) => {
    res.setStatus(context.statusCode);
    res.json(context.body);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    verifyMock.mockReturnValue({ sub: 'user-1', tenantId: 'tenant-1' });
    isActiveMock.mockResolvedValue(true);
  });

  it('lets downstream handler errors propagate without an unauthorized response', async () => {
    const middleware = JwtAuthMiddleware.create({ onUnauthorized });
    const downstreamError = new Error('D1 query failed: INSERT INTO "tenants" ...');
    const req = createReq();
    const res = createRes();
    const next = vi.fn().mockRejectedValue(downstreamError);

    await expect(middleware(req, res, next)).rejects.toBe(downstreamError);

    expect(next).toHaveBeenCalledOnce();
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(loggerDebugMock).not.toHaveBeenCalled();
    expect(res.setStatus).not.toHaveBeenCalled();
  });

  it('keeps successful downstream calls and request hydration unchanged', async () => {
    const middleware = JwtAuthMiddleware.create({ onUnauthorized });
    const req = createReq();
    const res = createRes();
    const next = vi.fn().mockResolvedValue(undefined);

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(req.user).toEqual({ sub: 'user-1', tenantId: 'tenant-1' });
    expect(req.context).toMatchObject({ userId: 'user-1', tenantId: 'tenant-1' });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('still returns 401 expired_token for an expired token', async () => {
    const error = new Error('expired');
    error.name = 'TokenExpiredError';
    verifyMock.mockImplementation(() => {
      throw error;
    });
    const middleware = JwtAuthMiddleware.create({ onUnauthorized });
    const res = createRes();
    const next = vi.fn().mockResolvedValue(undefined);

    await middleware(createReq(), res, next);

    expect(onUnauthorized).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ reason: 'expired_token', statusCode: 401 })
    );
    expect(next).not.toHaveBeenCalled();
    expect(loggerDebugMock).toHaveBeenCalled();
  });

  it('still returns 401 invalid_token for a malformed token', async () => {
    verifyMock.mockImplementation(() => {
      throw new Error('malformed');
    });
    const middleware = JwtAuthMiddleware.create({ onUnauthorized });
    const res = createRes();
    const next = vi.fn().mockResolvedValue(undefined);

    await middleware(createReq(), res, next);

    expect(onUnauthorized).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ reason: 'invalid_token', statusCode: 401 })
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('still returns 401 inactive_session when the session is inactive', async () => {
    isActiveMock.mockResolvedValue(false);
    const middleware = JwtAuthMiddleware.create({ onUnauthorized });
    const res = createRes();
    const next = vi.fn().mockResolvedValue(undefined);

    await middleware(createReq(), res, next);

    expect(onUnauthorized).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ reason: 'inactive_session', statusCode: 401 })
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('still treats a session-store failure during verification as an auth failure', async () => {
    isActiveMock.mockRejectedValue(new Error('session store unavailable'));
    const middleware = JwtAuthMiddleware.create({ onUnauthorized });
    const res = createRes();
    const next = vi.fn().mockResolvedValue(undefined);

    await middleware(createReq(), res, next);

    expect(onUnauthorized).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ reason: 'invalid_token', statusCode: 401 })
    );
    expect(next).not.toHaveBeenCalled();
    expect(loggerDebugMock).toHaveBeenCalled();
  });
});
