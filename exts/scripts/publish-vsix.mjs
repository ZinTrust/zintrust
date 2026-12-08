import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(scriptDir, '..');
const artifactsDir = path.join(workspaceRoot, '.artifacts', 'vsix');

const pat = process.env.VSCE_PAT;
if (typeof pat !== 'string' || pat.trim() === '') {
  console.error(
    'publish-vsix: VSCE_PAT is not set. Create a Marketplace PAT and store it as the VSCE_PAT secret.'
  );
  process.exit(1);
}

const vsceBin = path.join(workspaceRoot, 'node_modules', '.bin', 'vsce');
if (!existsSync(vsceBin)) {
  console.error(
    'publish-vsix: @vscode/vsce is not installed. Run npm --prefix exts ci first.'
  );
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

let published = 0;
let skipped = 0;
for (const vsixFile of vsixFiles) {
  console.log(`publish-vsix: publishing ${path.basename(vsixFile)}...`);
  const result = spawnSync(vsceBin, ['publish', '--pat', pat.trim(), '--packagePath', vsixFile], {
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
      const remaining = vsixFiles.length - published - skipped - 1;
      console.error(
        `publish-vsix: Marketplace rate limit hit for creating new extensions ` +
          `(rolling 12-hour window). ${remaining} extension(s) still pending; ` +
          're-run npm --prefix exts run publish after the window resets.'
      );
      process.exit(1);
    }

    console.error(`publish-vsix: failed to publish ${path.basename(vsixFile)}.`);
    process.exit(result.status ?? 1);
  }

  published += 1;
}

console.log(
  `publish-vsix: done. Published ${published}, skipped ${skipped} already published.`
);
