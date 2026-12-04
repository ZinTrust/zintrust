import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { prepareLaravelMcp } from '../ci/prepare-laravel-mcp.mjs';

const PUBLISHER_VERSION = 'v1.8.1';
const PUBLISHER_BASE_URL = `https://github.com/modelcontextprotocol/registry/releases/download/${PUBLISHER_VERSION}`;
const NPM_PACKAGE = '@zintrust/laravel-to-zintrust';
const MCP_SERVER_NAME = 'io.github.ZinTrust/laravel-to-zintrust';
const TOKEN_ENV_VAR = 'MCP_PUBLISHER_GITHUB_TOKEN';
const DOWNLOAD_TIMEOUT_MS = 300_000;
const DOWNLOAD_ATTEMPTS = 3;

export function resolveGitHubLoginArgs(env = process.env) {
  const token = env[TOKEN_ENV_VAR]?.trim();
  if (!token) {
    throw new Error(
      `Missing ${TOKEN_ENV_VAR}: publishing ${MCP_SERVER_NAME} requires a classic GitHub PAT ` +
        'with read:org (you must be an Owner of the organization). ' +
        'Set it in the environment; do not pass it as a command-line argument.'
    );
  }

  return ['login', 'github', '--token', token];
}

export function formatCommand(command, args) {
  const safeArgs = args.map((arg, index) =>
    args[index - 1] === '--token' || args[index - 1] === '--private-key' ? '<redacted>' : arg
  );
  return `${command} ${safeArgs.join(' ')}`;
}

export function getPublisherAssetName(platform = process.platform, arch = process.arch) {
  const os = platform === 'darwin' || platform === 'linux' ? platform : null;
  const architecture = arch === 'x64' ? 'amd64' : arch === 'arm64' ? 'arm64' : null;

  if (os === null || architecture === null) {
    throw new Error(`Unsupported platform for mcp-publisher: ${platform}/${arch}`);
  }

  return `mcp-publisher_${os}_${architecture}.tar.gz`;
}

export function parsePublishOptions(args) {
  const options = { dryRun: false, version: process.env.RELEASE_VERSION, publisherPath: undefined };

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
    if (argument === '--publisher' || argument.startsWith('--publisher=')) {
      const publisherPath = argument === '--publisher' ? args[index + 1] : argument.slice(12);
      if (typeof publisherPath !== 'string' || publisherPath.length === 0) {
        throw new Error('Missing value for --publisher');
      }
      options.publisherPath = publisherPath;
      if (argument === '--publisher') index += 1;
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
      '  --publisher <path>  Use an already downloaded mcp-publisher binary (skips download)',
      '  --dry-run           Validate metadata without authenticating or publishing',
      '  --help, -h          Show this help',
      '',
      `Environment: ${TOKEN_ENV_VAR} must contain a classic GitHub PAT with read:org.`,
      'The interactive device login cannot prove organization ownership, so it cannot publish',
      `${MCP_SERVER_NAME}. You must be an Owner of the ZinTrust organization.`,
      '',
    ].join('\n')
  );
}

async function download(url, outputPath) {
  for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }
      await writeFile(outputPath, Buffer.from(await response.arrayBuffer()));
      return;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (attempt === DOWNLOAD_ATTEMPTS) {
        throw new Error(`Download failed after ${attempt} attempts (${url}): ${reason}`);
      }
      await setTimeout(1000 * attempt);
    }
  }
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${formatCommand(command, args)}`);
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
  publisherPath: providedPublisher,
  fetchPublisher = download,
  runCommand = run,
  prepareMetadata = prepareLaravelMcp,
}) {
  const workspace = await mkdtemp(path.join(tmpdir(), 'zintrust-laravel-mcp-'));

  try {
    const assetName = getPublisherAssetName(platform, arch);
    const archivePath = path.join(workspace, assetName);
    const checksumsPath = path.join(workspace, 'checksums.txt');
    const metadataPath = path.join(workspace, 'laravel-mcp-server.json');
    const publisherPath = providedPublisher
      ? path.resolve(root, providedPublisher)
      : path.join(workspace, 'mcp-publisher');

    process.stdout.write(
      `Preparing ${NPM_PACKAGE}@${version} with mcp-publisher ${PUBLISHER_VERSION}\n`
    );
    if (providedPublisher) {
      await access(publisherPath);
    } else {
      await fetchPublisher(`${PUBLISHER_BASE_URL}/${assetName}`, archivePath);
      await fetchPublisher(`${PUBLISHER_BASE_URL}/registry_1.8.1_checksums.txt`, checksumsPath);
      await verifyChecksum(archivePath, checksumsPath, assetName);
      runCommand('tar', ['-xzf', archivePath, '-C', workspace, 'mcp-publisher'], root);
    }

    await prepareMetadata({ version, outputPath: metadataPath, root });
    runCommand(publisherPath, ['validate', metadataPath], root);

    if (dryRun) {
      process.stdout.write(
        'Laravel MCP dry run succeeded; authentication and publish were skipped.\n'
      );
      return;
    }

    runCommand(publisherPath, resolveGitHubLoginArgs(), root);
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
  await publishLaravelMcp({ version, dryRun: options.dryRun, publisherPath: options.publisherPath });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
