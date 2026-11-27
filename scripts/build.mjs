import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const bundles = await Promise.all([
  build({
    entryPoints: ['src/main.js'], bundle: true, format: 'iife', target: 'es2022',
    minify: true, outfile: 'panel/main.js', metafile: true,
  }),
  build({
    entryPoints: ['service/server.js'], bundle: true, platform: 'node', format: 'esm',
    target: 'node22', outfile: 'service/main.js', metafile: true,
  }),
]);
const dependencies = new Set();
for (const bundle of bundles) {
  for (const input of Object.keys(bundle.metafile.inputs)) {
    const dependency = /^node_modules\/(@[^/]+\/[^/]+|[^/]+)\//.exec(input)?.[1];
    if (dependency) dependencies.add(dependency);
  }
}
const licenses = await Promise.all([...dependencies].sort().map(async name => {
  const path = `node_modules/${name}`;
  const { version } = JSON.parse(await readFile(`${path}/package.json`, 'utf8'));
  const license = await readFile(`${path}/LICENSE`, 'utf8');
  return `## ${name} ${version}\n\n${license.trim()}`;
}));
await writeFile('THIRD_PARTY_LICENSES.txt', `Licenses for bundled dependencies\n\n${licenses.join('\n\n')}\n`);
