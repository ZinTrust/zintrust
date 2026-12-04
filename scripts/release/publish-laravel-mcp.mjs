import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareLaravelMcp } from '../ci/prepare-laravel-mcp.mjs';

const PUBLISHER_VERSION = 'v1.8.1';
const PUBLISHER_BASE_URL = `https://github.com/modelcontextprotocol/registry/releases/download/${PUBLISHER_VERSION}`;
const NPM_PACKAGE = '@zintrust/laravel-to-zintrust';

export function getPublisherAssetName(platform = process.platform, arch = process.arch) {
  const os = platform === 'darwin' || platform === 'linux' ? platform : null;
  const architecture = arch === 'x64' ? 'amd64' : arch === 'arm64' ? 'arm64' : null;

  if (os === null || architecture === null) {
    throw new Error(`Unsupported platform for mcp-publisher: ${platform}/${arch}`);
  }

  return `mcp-publisher_${os}_${architecture}.tar.gz`;
}

export function parsePublishOptions(args) {
  const options = { dryRun: false, version: process.env.RELEASE_VERSION };

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--dry-run') {
      options.dryRun = true;
      continue;
    }
    if (argument === '--version') {
      const version = args[index + 1];
      if (typeof version !== 'string' || version.length === 0) {
        throw new Error('Missing value for --version');
      }
      options.version = version;
      index += 1;
      continue;
    }
    if (argument.startsWith('--version=')) {
      options.version = argument.slice('--version='.length);
      continue;
    }
    if (argument === '--help' || argument === '-h') {
      options.help = true;
      continue;
    }
    throw new Error(`Unknown option: ${argument}`);
  }

  return options;
}

export function resolveReleaseVersion(
  requestedVersion,
  getLatestVersion = () =>
    execFileSync('npm', ['view', NPM_PACKAGE, 'version'], {
      encoding: 'utf8',
    }).trim()
) {
  const version = requestedVersion ?? getLatestVersion();
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`Invalid Laravel MCP npm version: ${version}`);
  }
  return version;
}

function printHelp() {
  process.stdout.write(
    [
      'Usage: npm run pub:lara:mcp -- [options]',
      '',
      'Options:',
      '  --version <semver>  Publish a specific npm version (defaults to npm latest)',
      '  --dry-run           Validate metadata without authenticating or publishing',
      '  --help, -h          Show this help',
      '',
    ].join('\n')
  );
}

async function download(url, outputPath) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) {
    throw new Error(`Download failed (${response.status}): ${url}`);
  }
  await writeFile(outputPath, Buffer.from(await response.arrayBuffer()));
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${command} ${args.join(' ')}`);
  }
}

async function verifyChecksum(archivePath, checksumsPath, assetName) {
  const checksums = await readFile(checksumsPath, 'utf8');
  const checksumLine = checksums
    .split('\n')
    .find((line) => line.trimEnd().endsWith(`  ${assetName}`));
  const expected = checksumLine?.slice(0, 64);
  if (!expected || !/^[0-9a-f]{64}$/.test(expected)) {
    throw new Error(`Checksum not found for ${assetName}`);
  }

  const actual = createHash('sha256')
    .update(await readFile(archivePath))
    .digest('hex');
  if (actual !== expected) {
    throw new Error(`Checksum mismatch for ${assetName}`);
  }
}

export async function publishLaravelMcp({
  version,
  dryRun,
  platform = process.platform,
  arch = process.arch,
  root = process.cwd(),
  fetchPublisher = download,
  runCommand = run,
}) {
  const workspace = await mkdtemp(path.join(tmpdir(), 'zintrust-laravel-mcp-'));

  try {
    const assetName = getPublisherAssetName(platform, arch);
    const archivePath = path.join(workspace, assetName);
    const checksumsPath = path.join(workspace, 'checksums.txt');
    const metadataPath = path.join(workspace, 'laravel-mcp-server.json');
    const publisherPath = path.join(workspace, 'mcp-publisher');

    process.stdout.write(
      `Preparing ${NPM_PACKAGE}@${version} with mcp-publisher ${PUBLISHER_VERSION}\n`
    );
    await fetchPublisher(`${PUBLISHER_BASE_URL}/${assetName}`, archivePath);
    await fetchPublisher(`${PUBLISHER_BASE_URL}/registry_1.8.1_checksums.txt`, checksumsPath);
    await verifyChecksum(archivePath, checksumsPath, assetName);
    runCommand('tar', ['-xzf', archivePath, '-C', workspace, 'mcp-publisher'], root);

    await prepareLaravelMcp({ version, outputPath: metadataPath, root });
    runCommand(publisherPath, ['validate', metadataPath], root);

    if (dryRun) {
      process.stdout.write(
        'Laravel MCP dry run succeeded; authentication and publish were skipped.\n'
      );
      return;
    }

    runCommand(publisherPath, ['login', 'github'], root);
    runCommand(publisherPath, ['publish', metadataPath], root);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}

async function main() {
  const options = parsePublishOptions(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const version = resolveReleaseVersion(options.version);
  await publishLaravelMcp({ version, dryRun: options.dryRun });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
