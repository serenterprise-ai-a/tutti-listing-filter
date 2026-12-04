import { copyFile, mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';

const DIST = 'dist';

await rm(DIST, { recursive: true, force: true });
await mkdir(DIST, { recursive: true });

await build({
  entryPoints: {
    content: 'src/content/index.ts',
    popup: 'src/popup/popup.ts',
  },
  outdir: DIST,
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  sourcemap: false,
  logLevel: 'info',
});

await copyFile('src/manifest.json', `${DIST}/manifest.json`);
await copyFile('src/popup/popup.html', `${DIST}/popup.html`);
await copyFile('src/popup/popup.css', `${DIST}/popup.css`);

console.log(`Built ${DIST}/ (manifest.json, content.js, popup.html, popup.js, popup.css)`);
