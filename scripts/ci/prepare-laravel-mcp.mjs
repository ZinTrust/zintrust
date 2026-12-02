import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export async function prepareLaravelMcp({
  version,
  outputPath,
  root = process.cwd(),
  fetchMetadata = fetch,
  wait = setTimeout,
}) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version ?? '')) {
    throw new Error('RELEASE_VERSION must be a release semver.');
  }
  const packageDir = path.join(root, 'packages/laravel-to-zintrust');
  const pkg = JSON.parse(await readFile(path.join(packageDir, 'package.json'), 'utf8'));
  const server = JSON.parse(await readFile(path.join(packageDir, 'server.json'), 'utf8'));
  const npmPackage = server.packages?.[0];
  if (
    server.name !== pkg.mcpName ||
    !server.name?.startsWith('io.github.zintrust/') ||
    server.packages?.length !== 1 ||
    npmPackage.registryType !== 'npm' ||
    npmPackage.identifier !== pkg.name ||
    npmPackage.transport?.type !== 'stdio'
  ) {
    throw new Error('Laravel MCP package and server.json identity/transport do not match.');
  }
  const url = `https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/${encodeURIComponent(version)}`;
  let published;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetchMetadata(url, { signal: AbortSignal.timeout(15_000) });
    if (response.ok) {
      published = await response.json();
      break;
    }
    if (response.status !== 404) {
      throw new Error(`npm metadata request failed: HTTP ${response.status}`);
    }
    if (attempt < 5) await wait(10_000);
  }
  if (published?.name !== pkg.name || published?.version !== version || published?.mcpName !== server.name) {
    throw new Error(`npm ${pkg.name}@${version} is missing or has mismatched mcpName. Publish a new npm version first.`);
  }
  server.version = version;
  npmPackage.version = version;
  await writeFile(outputPath, `${JSON.stringify(server, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await prepareLaravelMcp({
    version: process.env.RELEASE_VERSION,
    outputPath: path.join(process.env.RUNNER_TEMP ?? '.', 'laravel-mcp-server.json'),
  });
}
