import type { IRequest } from '@http/Request';
import type { IResponse } from '@http/Response';
import type { Middleware } from '@middleware/MiddlewareStack';
import {
  SESSION_REGENERATE_LOCALS_KEY,
  SessionManager,
  type SessionManagerOptions,
} from '@session/SessionManager';

export type SessionOptions = SessionManagerOptions;

export const SessionMiddleware = Object.freeze({
  create(options: SessionOptions = {}): Middleware {
    const manager = SessionManager.create(options);

    return async (req: IRequest, res: IResponse, next: () => Promise<void>): Promise<void> => {
      const sessionId = await manager.ensureSessionId(req, res);

      // Keep both request state + context aligned.
      req.sessionId = sessionId;
      req.context['sessionId'] = sessionId;

      res.locals['sessionId'] = sessionId;
      res.locals[SESSION_REGENERATE_LOCALS_KEY] = async (): Promise<string> => {
        const rotatedSessionId = await manager.regenerateSessionId(req, res);
        res.locals['sessionId'] = rotatedSessionId;
        return rotatedSessionId;
      };

      await next();
    };
  },
});

export default SessionMiddleware;
