#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { buildServer } from './server.js';

serveStdio(() => buildServer(), {
  onerror: (error) => process.stderr.write(`laravel-to-zintrust: ${error.message}\n`),
});
