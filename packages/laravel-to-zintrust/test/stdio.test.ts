import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, '..', 'src', 'bin.ts');
const cwd = path.resolve(here, '..', '..', '..');

type JsonLine = Record<string, unknown>;

const send = (child: ReturnType<typeof spawn>, message: JsonLine): void => {
  child.stdin.write(`${JSON.stringify(message)}\n`);
};

const collect = async (): Promise<JsonLine[]> => {
  const child = spawn(process.execPath, ['--import', 'tsx', bin], { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  const messages: JsonLine[] = [];
  let buffer = '';
  child.stdout.on('data', (chunk: Buffer) => {
    buffer += chunk.toString();
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line !== '') messages.push(JSON.parse(line) as JsonLine);
      newline = buffer.indexOf('\n');
    }
  });
  send(child, {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2026-07-28',
      capabilities: {},
      clientInfo: { name: 'm0-test', version: '0.0.0' },
    },
  });
  await delay(250);
  send(child, { jsonrpc: '2.0', method: 'notifications/initialized' });
  send(child, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  await delay(1500);
  child.kill();
  return messages;
};

describe('M0 stdio MCP server', () => {
  it('answers initialize and lists all Phase A tools', async () => {
    const messages = await collect();
    const initialize = messages.find((message) => message.id === 1);
    expect(initialize).toBeDefined();
    const metadata: { version: string } = JSON.parse(readFileSync(path.join(here, '..', 'package.json'), 'utf8'));
    expect(initialize?.result).toMatchObject({ serverInfo: { version: metadata.version } });
    const toolsMessage = messages.find((message) => message.id === 2);
    expect(toolsMessage).toBeDefined();
    const result = toolsMessage?.result as { tools?: Array<{ name: string }> } | undefined;
    const names = (result?.tools ?? []).map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'detect_laravel_version',
        'analyze_laravel_project',
        'list_artifacts',
        'get_mapping',
        'find_unsupported',
        'inspect_laravel_runtime',
        'list_doc_pages',
        'get_doc_page',
        'cli_command',
        'load_manifest',
        'list_manifests',
        'create_migration_plan',
        'generate_model',
        'generate_migration',
        'generate_routes_and_controllers',
        'generate_jobs_and_workers',
        'generate_schedules',
        'generate_integrations',
        'generate_auth_and_policies',
        'generate_config_and_adapters',
        'verify_migration',
        'migration_status',
        'resume',
        'mapping_coverage',
        'coverage_by_profile',
        'mark_resolved',
        'review_item',
      ])
    );
    expect(names).toHaveLength(27);
  });
});
