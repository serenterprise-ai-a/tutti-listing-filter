import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Parse a fixture file and mount its body into the live jsdom document. */
export function mountFixture(name: string): void {
  const html = readFileSync(join(process.cwd(), 'test', 'fixtures', name), 'utf8');
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.body.innerHTML = parsed.body.innerHTML;
}

export function resetDocument(): void {
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  document.documentElement.className = '';
}

export interface CardOptions {
  /** Link target used for both the image and the title anchor. */
  href?: string;
  /** Cross-post label rendered in the meta line (with an icon svg), or none. */
  label?: string | null;
  description?: string;
  title?: string;
  /** Plain-text suffix appended to the meta line (e.g. ", auf homegate.ch"), no element. */
  metaSuffix?: string;
}

/** A single result card wrapped in extra divs, mimicking tutti's nesting. */
export function cardHtml(opts: CardOptions = {}): string {
  const href = opts.href ?? '/de/vi/some-item/1';
  const label = opts.label ? ` <span class="xpost">${opts.label} <svg viewBox="0 0 10 10"><path d="M1 9 L9 1"/></svg></span>` : '';
  return `<li>
  <div class="card-shell">
    <div class="card">
      <a href="${href}"><img src="x.jpg" alt=""></a>
      <div class="card-text">
        <a href="${href}"><h2>${opts.title ?? 'Ein Inserat'}</h2></a>
        <p class="desc">${opts.description ?? 'Eine Beschreibung.'}</p>
        <div class="meta">Zürich, 8000, 27.11.2026${opts.metaSuffix ?? ''}${label}</div>
        <div class="price">CHF 10.-</div>
      </div>
    </div>
  </div>
</li>`;
}

/** Wrap cards in a results list with the same nesting depth as the fixture. */
export function listPageHtml(cards: string[]): string {
  return `<main><div id="app"><div class="results-outer"><div class="results-inner"><ul id="results">${cards.join('')}</ul></div></div></div></main>`;
}

export function mountHtml(html: string): void {
  document.body.innerHTML = html;
}

/** Parse an HTML fragment and return its first element (for appending to the DOM). */
export function fragment(html: string): Element {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  const el = tpl.content.firstElementChild;
  if (!el) throw new Error('fragment produced no element');
  return el;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
