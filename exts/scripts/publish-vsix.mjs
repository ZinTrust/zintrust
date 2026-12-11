import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(scriptDir, '..');
const artifactsDir = path.join(workspaceRoot, '.artifacts', 'vsix');

const marketplaceQueryUrl =
  'https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery';
const marketplaceApiVersion = '3.0-preview.1';
const extensionNameFilter = 7; // ExtensionQueryFilterType.Name
const preflightTimeoutMs = 10_000;

function readExtensionIds() {
  const extensionIdsByArtifact = new Map();

  for (const entry of readdirSync(workspaceRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('zintrust-')) {
      continue;
    }

    const manifestPath = path.join(workspaceRoot, entry.name, 'package.json');
    if (!existsSync(manifestPath)) {
      continue;
    }

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (
      typeof manifest.publisher !== 'string' ||
      typeof manifest.name !== 'string' ||
      typeof manifest.version !== 'string'
    ) {
      continue;
    }

    extensionIdsByArtifact.set(
      `${manifest.name}-${manifest.version}.vsix`,
      `${manifest.publisher}.${manifest.name}`
    );
  }

  return extensionIdsByArtifact;
}

async function fetchIsPublished(extensionId) {
  const response = await fetch(marketplaceQueryUrl, {
    method: 'POST',
    headers: {
      Accept: `application/json;api-version=${marketplaceApiVersion}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      filters: [
        {
          pageNumber: 1,
          pageSize: 1,
          criteria: [{ filterType: extensionNameFilter, value: extensionId }],
        },
      ],
      assetTypes: [],
      flags: 0,
    }),
    signal: AbortSignal.timeout(preflightTimeoutMs),
  });

  if (!response.ok) {
    throw new Error(`Marketplace query returned HTTP ${String(response.status)}`);
  }

  const payload = await response.json();
  const extensions = payload?.results?.[0]?.extensions;
  if (!Array.isArray(extensions)) {
    throw new Error('Marketplace query returned an unexpected payload');
  }

  return extensions.some((extension) => {
    const publisherName = extension?.publisher?.publisherName;
    const extensionName = extension?.extensionName;

    return (
      typeof publisherName === 'string' &&
      typeof extensionName === 'string' &&
      `${publisherName}.${extensionName}`.toLowerCase() === extensionId.toLowerCase()
    );
  });
}

const pat = process.env.VSCE_PAT?.trim() || undefined;
const isGitHubActions = process.env.GITHUB_ACTIONS === 'true';

if (!pat && !isGitHubActions) {
  console.error(
    'publish-vsix: VSCE_PAT is not set. Local publishing requires a Marketplace PAT; ' +
      'CI publishing from GitHub Actions uses OIDC trusted publishing instead.'
  );
  process.exit(1);
}

const vsceBin = path.join(workspaceRoot, 'node_modules', '.bin', 'vsce');
if (!existsSync(vsceBin)) {
  console.error('publish-vsix: @vscode/vsce is not installed. Run npm --prefix exts ci first.');
  process.exit(1);
}

const vsixFiles = readdirSync(artifactsDir)
  .filter((entry) => entry.endsWith('.vsix'))
  .map((entry) => path.join(artifactsDir, entry))
  .filter((entry) => statSync(entry).isFile())
  .sort();

if (vsixFiles.length === 0) {
  console.error(
    'publish-vsix: no VSIX artifacts were found. Run npm --prefix exts run release:artifacts first.'
  );
  process.exit(1);
}

const extensionIdsByArtifact = readExtensionIds();
const unpublishedFiles = [];
const publishedFiles = [];
const unknownFiles = [];

for (const vsixFile of vsixFiles) {
  const artifactName = path.basename(vsixFile);
  const extensionId = extensionIdsByArtifact.get(artifactName);

  if (extensionId === undefined) {
    unknownFiles.push(vsixFile);
    continue;
  }

  try {
    const isPublished = await fetchIsPublished(extensionId);
    if (isPublished) {
      publishedFiles.push(vsixFile);
    } else {
      unpublishedFiles.push(vsixFile);
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(
      `publish-vsix: could not check Marketplace status for ${extensionId} (${reason}); ` +
        'queuing it as unknown.'
    );
    unknownFiles.push(vsixFile);
  }
}

const publishOrder = [...unpublishedFiles, ...unknownFiles, ...publishedFiles];

console.log(
  `publish-vsix: ${String(unpublishedFiles.length)} unpublished, ` +
    `${String(publishedFiles.length)} already published, ${String(unknownFiles.length)} unknown; ` +
    'publishing unpublished extensions first.'
);

let published = 0;
let skipped = 0;
for (const [index, vsixFile] of publishOrder.entries()) {
  console.log(`publish-vsix: publishing ${path.basename(vsixFile)}...`);

  // Local runs authenticate with a PAT; GitHub Actions runs use OIDC trusted publishing.
  const publishArgs = ['publish', '--packagePath', vsixFile];
  if (pat) {
    publishArgs.push('--pat', pat);
  } else {
    publishArgs.push('--oidc');
  }

  const result = spawnSync(vsceBin, publishArgs, {
    cwd: workspaceRoot,
    encoding: 'utf8',
  });

  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (output.trim() !== '') {
    process.stdout.write(output);
  }

  if (result.status !== 0) {
    if (/already (published|exists)/i.test(output)) {
      console.log(`publish-vsix: skipping ${path.basename(vsixFile)} (version already published).`);
      skipped += 1;
      continue;
    }

    if (/exceeded the maximum number of extensions/i.test(output)) {
      const remaining = publishOrder.length - index - 1;
      console.error(
        `publish-vsix: Marketplace rate limit hit for creating new extensions ` +
          `(rolling 12-hour window). ${remaining} artifact(s) were not attempted; ` +
          're-run npm --prefix exts run publish after the window resets.'
      );
      process.exit(1);
    }

    console.error(`publish-vsix: failed to publish ${path.basename(vsixFile)}.`);
    process.exit(result.status ?? 1);
  }

  published += 1;
}

console.log(`publish-vsix: done. Published ${published}, skipped ${skipped} already published.`);
