import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const FORBIDDEN = [/fetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /https?:\/\//];

const SOURCES = ['src/content/detect.ts', 'src/content/index.ts', 'src/popup/popup.ts'];
// Built bundles are checked too when dist/ exists (npm run build runs
// before npm test in the documented flow).
const BUNDLES = ['dist/content.js', 'dist/popup.js'];

function expectNoNetwork(path: string): void {
  const content = readFileSync(join(process.cwd(), path), 'utf8');
  for (const pattern of FORBIDDEN) {
    expect(content, `${path} must not match ${pattern}`).not.toMatch(pattern);
  }
}

describe('no network access, no remote code', () => {
  it.each(SOURCES)('%s contains no fetch/XHR/WebSocket/URLs', (path) => {
    expectNoNetwork(path);
  });

  for (const bundle of BUNDLES) {
    const available = existsSync(join(process.cwd(), bundle));
    it.skipIf(!available)(`${bundle} contains no fetch/XHR/WebSocket/URLs`, () => {
      expectNoNetwork(bundle);
    });
  }
});
