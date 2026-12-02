import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { ModuleKind, transpileModule } from 'typescript';
import { describe, expect, it, vi } from 'vitest';

const loadController = (run: () => Promise<unknown>) => {
  const source = readFileSync(
    'src/templates/project/basic/app/Controllers/AuthController.ts.tpl',
    'utf8'
  );
  const output = transpileModule(source, {
    compilerOptions: { module: ModuleKind.CommonJS },
  }).outputText;
  const builder = {
    identify: () => builder,
    verify: () => builder,
    issue: () => builder,
    audit: () => builder,
    run,
  };
  const exports = {};
  runInNewContext(output, {
    exports,
    require: (specifier: string) => {
      if (specifier === '@app/Models/User') return { User: {} };
      if (specifier !== '@zintrust/core') throw new Error(`Unexpected import: ${specifier}`);
      return {
        LoginFlow: { create: () => builder },
        getValidatedBody: () => ({ email: 'user@example.com', password: 'password' }),
        getString: (value: unknown) => (typeof value === 'string' ? value : ''),
        isUndefinedOrNull: (value: unknown) => value === undefined || value === null,
        Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      };
    },
  });
  return (
    exports as {
      AuthController: {
        create: () => {
          login: (req: unknown, res: unknown) => Promise<void>;
        };
      };
    }
  ).AuthController.create();
};

const makeResponse = (regenerateSessionId?: () => Promise<string>) => {
  const response = {
    locals: { regenerateSessionId },
    json: vi.fn(),
    setStatus: vi.fn((_status: number) => response),
  };
  return response;
};

const request = {
  getRaw: () => ({ socket: { remoteAddress: '127.0.0.1' } }),
  getHeader: () => undefined,
};

describe('scaffolded AuthController session rotation', () => {
  const successfulLogin = async () => ({
    verified: { user: { id: 'user-1' }, claims: { sub: 'user-1' } },
    issued: { token: 'access-token' },
  });

  it('awaits session rotation before returning a successful login', async () => {
    const regenerateSessionId = vi.fn(async () => {
      await Promise.resolve();
      expect(response.json).not.toHaveBeenCalled();
      return 'new-session';
    });
    const response = makeResponse(regenerateSessionId);
    await loadController(successfulLogin).login(request, response);

    expect(regenerateSessionId).toHaveBeenCalledOnce();
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ token: 'access-token' }));
    expect(regenerateSessionId.mock.invocationCallOrder[0]).toBeLessThan(
      response.json.mock.invocationCallOrder[0]
    );
  });

  it('does not rotate when credentials are rejected', async () => {
    const regenerateSessionId = vi.fn(async () => 'new-session');
    const response = makeResponse(regenerateSessionId);
    const controller = loadController(async () => {
      throw { details: { error: { statusCode: 401 } } };
    });
    await controller.login(request, response);

    expect(regenerateSessionId).not.toHaveBeenCalled();
    expect(response.setStatus).toHaveBeenCalledWith(401);
  });

  it('preserves JWT-only logins without an installed session hook', async () => {
    const response = makeResponse();
    await loadController(successfulLogin).login(request, response);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ token: 'access-token' }));
    expect(response.setStatus).not.toHaveBeenCalled();
  });
});
