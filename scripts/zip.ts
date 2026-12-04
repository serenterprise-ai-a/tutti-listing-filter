import { existsSync } from 'node:fs';
import AdmZip from 'adm-zip';

const DIST = 'dist';
const OUT = 'tutti-listing-filter.zip';

if (!existsSync(`${DIST}/manifest.json`)) {
  throw new Error(`${DIST}/manifest.json not found — run \`npm run build\` first`);
}

const zip = new AdmZip();
zip.addLocalFolder(DIST);
zip.writeZip(OUT);

const entries = zip.getEntries().map((entry) => entry.entryName);
if (!entries.includes('manifest.json')) {
  throw new Error('manifest.json is not at the zip root');
}
console.log(`Wrote ${OUT} (${entries.length} entries): ${entries.join(', ')}`);
