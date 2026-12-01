import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const slugsBetween = (file, startMarker, endMarker) => {
  const text = readFileSync(path.join(root, file), 'utf8');
  const start = text.indexOf(startMarker);
  if (start < 0) throw new Error(`Missing ${startMarker} in ${file}`);
  const end = text.indexOf(endMarker, start);
  if (end < 0) throw new Error(`Missing ${endMarker} in ${file}`);
  return [...text.slice(start, end).matchAll(/'([a-z0-9-]+)'/g)].map((match) => match[1]);
};

const source = slugsBetween(
  'packages/laravel-to-zintrust/src/docs.ts',
  'export const DOC_SLUGS',
  ']);'
);
const mirror = slugsBetween('packages/zintrust-mcp/src/index.ts', 'const DOC_PAGES', '];');

const missing = source.filter((slug) => !mirror.includes(slug));
if (missing.length > 0) {
  process.stderr.write(`DOC_PAGES is missing mapping doc slugs: ${missing.join(', ')}\n`);
  process.exit(1);
}
process.stdout.write(`DOC_PAGES covers all ${source.length} mapping doc slugs.\n`);
