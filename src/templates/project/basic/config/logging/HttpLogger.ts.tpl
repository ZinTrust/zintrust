/**
 * HTTP Logger (starter override)
 *
 * Starter projects log through the framework Logger from `@zintrust/core`.
 * This keeps templates free of deep/internal imports.
 */

import { Logger } from '@zintrust/core';

export type HttpLogEvent = {
  timestamp: string;
  level: 'debug' | 'info' | 'warn' | 'error' | 'fatal';
  message: string;
  category?: string;
  data?: unknown;
  error?: string;
};

export const HttpLogger = Object.freeze({
  async enqueue(event: HttpLogEvent): Promise<void> {
    Logger.info(event.message, event.data);
  },
});

export default HttpLogger;
