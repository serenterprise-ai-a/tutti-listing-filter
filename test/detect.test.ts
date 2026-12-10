import { beforeEach, describe, expect, it } from 'vitest';
import {
  MARKED_ATTR,
  findCard,
  isListingLink,
  detectSource,
  markerSource,
  reconcile,
  scan,
} from '../src/content/detect';
import { ensureStyleInjected, setHidden } from '../src/content/index';
import { cardHtml, listPageHtml, mountFixture, mountHtml, resetDocument } from './helpers';

function resultCards(): Element[] {
  return Array.from(document.querySelectorAll('#results > li'));
}

function markedCards(): Element[] {
  return Array.from(document.querySelectorAll(`[${MARKED_ATTR}]`));
}

beforeEach(() => {
  resetDocument();
});

describe('scan on the core fixture (5 cards, 2 Ricardo cross-posts + 1 ad tile)', () => {
  it('marks exactly the label card and the ricardo.ch-link card', () => {
    mountFixture('results.html');
    const added = scan(document.body);
    expect(added).toBe(2);

    const cards = resultCards();
    expect(cards).toHaveLength(6);

    // Card A: "auf Ricardo" label (with <svg> in the same <span>).
    expect(cards[1].getAttribute(MARKED_ATTR)).toBe('ricardo');
    // Card B: only a https://www.ricardo.ch/... link, no label.
    expect(cards[4].getAttribute(MARKED_ATTR)).toBe('ricardo');

    // Native cards and the ad tile stay untouched.
    for (const i of [0, 2, 3, 5]) {
      expect(cards[i].hasAttribute(MARKED_ATTR)).toBe(false);
          }
    // The list container, main and body are never marked.
    expect(document.getElementById('results')!.hasAttribute(MARKED_ATTR)).toBe(false);
    expect(document.querySelector('main')!.hasAttribute(MARKED_ATTR)).toBe(false);
    expect(document.body.hasAttribute(MARKED_ATTR)).toBe(false);
  });

  it('hides marked cards via computed style only when tlf-hide-ricardo is set', () => {
    mountFixture('results.html');
    scan(document.body);
    ensureStyleInjected(document);
    setHidden('ricardo', true);

    const cards = resultCards();
    expect(getComputedStyle(cards[1]).display).toBe('none');
    expect(getComputedStyle(cards[4]).display).toBe('none');
    for (const i of [0, 2, 3, 5]) {
      expect(getComputedStyle(cards[i]).display).not.toBe('none');
    }
  });

  it('is idempotent: a second scan marks nothing new', () => {
    mountFixture('results.html');
    expect(scan(document.body)).toBe(2);
    expect(scan(document.body)).toBe(0);
    expect(markedCards()).toHaveLength(2);
  });

  it('scans a subtree (root itself included) and resolves the same card', () => {
    mountFixture('results.html');
    const cardA = resultCards()[1];
    expect(scan(cardA)).toBe(1);
    expect(cardA.getAttribute(MARKED_ATTR)).toBe('ricardo');
  });
});

describe('language variants of the cross-post label', () => {
  it('detects FR/IT/EN labels, mixed case and irregular whitespace', () => {
    mountHtml(
      listPageHtml([
        cardHtml({ href: '/de/vi/a/1', label: 'sur Ricardo' }),
        cardHtml({ href: '/de/vi/b/2', label: 'su Ricardo' }),
        cardHtml({ href: '/de/vi/c/3', label: 'on Ricardo' }),
        cardHtml({ href: '/de/vi/d/4', label: 'AUF RICARDO' }),
        cardHtml({ href: '/de/vi/e/5', label: 'auf\n\t Ricardo ' }),
        cardHtml({ href: '/de/vi/f/6' }),
      ]),
    );
    expect(scan(document.body)).toBe(5);
    const cards = resultCards();
    for (const i of [0, 1, 2, 3, 4]) {
      expect(cards[i].getAttribute(MARKED_ATTR)).toBe('ricardo');
    }
    expect(cards[5].hasAttribute(MARKED_ATTR)).toBe(false);
  });
});

describe('negative cases', () => {
  it('ignores a description that merely mentions Ricardo', () => {
    mountHtml(
      listPageHtml([
        cardHtml({ href: '/de/vi/a/1', description: 'Dieser Artikel ist auch auf Ricardo erhältlich.' }),
        cardHtml({ href: '/de/vi/b/2' }),
        cardHtml({ href: '/de/vi/c/3' }),
        cardHtml({ href: '/de/vi/d/4' }),
      ]),
    );
    expect(scan(document.body)).toBe(0);
    expect(markedCards()).toHaveLength(0);
  });

  it('ignores lookalike hosts: notricardo.ch and ricardo.ch.example.com', () => {
    mountHtml(
      listPageHtml([
        cardHtml({ href: 'https://notricardo.ch/de/a/item/1', title: 'Fake 1' }),
        cardHtml({ href: 'https://ricardo.ch.example.com/de/a/item/2', title: 'Fake 2' }),
        cardHtml({ href: '/de/vi/c/3' }),
        cardHtml({ href: '/de/vi/d/4' }),
        cardHtml({ href: '/de/vi/e/5' }),
      ]),
    );
    expect(scan(document.body)).toBe(0);
    expect(markedCards()).toHaveLength(0);

    const notRicardo = document.createElement('a');
    notRicardo.setAttribute('href', 'https://notricardo.ch/de/a/item/1');
    expect(markerSource(notRicardo) === 'ricardo').toBe(false);
    expect(isListingLink(notRicardo)).toBe(false);

    const evil = document.createElement('a');
    evil.setAttribute('href', 'https://ricardo.ch.example.com/de/a/item/2');
    expect(markerSource(evil) === 'ricardo').toBe(false);
    expect(isListingLink(evil)).toBe(false);

    const subdomain = document.createElement('a');
    subdomain.setAttribute('href', 'https://www.ricardo.ch/de/a/item/3');
    expect(markerSource(subdomain) === 'ricardo').toBe(true);
    expect(isListingLink(subdomain)).toBe(true);
  });
});

describe('card boundary safety', () => {
  it('returns null for a marker outside any results list (footer)', () => {
    mountHtml(
      `${listPageHtml([
        cardHtml({ href: '/de/vi/a/1' }),
        cardHtml({ href: '/de/vi/b/2' }),
        cardHtml({ href: '/de/vi/c/3' }),
      ])}
      <footer><p><a href="/de/vi/impressum/9">Impressum</a> <span>auf Ricardo</span></p></footer>`,
    );
    const marker = Array.from(document.querySelectorAll('footer span')).find(
      (el) => el.textContent === 'auf Ricardo',
    )!;
    expect(findCard(marker)).toBeNull();
    expect(scan(document.body)).toBe(0);
    expect(markedCards()).toHaveLength(0);
    expect(document.body.hasAttribute(MARKED_ATTR)).toBe(false);
    expect(document.querySelector('main')!.hasAttribute(MARKED_ATTR)).toBe(false);
  });

  it('never hides a whole list: a marker sitting directly in the list container', () => {
    mountHtml(
      listPageHtml([
        cardHtml({ href: '/de/vi/a/1' }),
        cardHtml({ href: '/de/vi/b/2' }),
        cardHtml({ href: '/de/vi/c/3' }),
        `<li class="list-notice"><span>auf Ricardo</span></li>`,
      ]),
    );
    const marker = document.querySelector('.list-notice span')!;
    expect(findCard(marker)).toBeNull();
    expect(scan(document.body)).toBe(0);
    expect(document.getElementById('results')!.hasAttribute(MARKED_ATTR)).toBe(false);
  });
});

describe('real tutti markup (results-2026-12.html, captured 2026-12-10)', () => {
  it('marks the one real Ricardo cross-post card and no native card', () => {
    mountFixture('results-2026-12.html');
    expect(scan(document.body)).toBe(1);
    const marked = markedCards();
    expect(marked).toHaveLength(1);
    expect(marked[0].getAttribute(MARKED_ATTR)).toBe('ricardo');
    expect(marked[0].textContent).toContain('auf Ricardo');
    expect(marked[0].parentElement!.hasAttribute(MARKED_ATTR)).toBe(false);
  });

  /**
   * RECONSTRUCTED: the live capture contained no homegate card, so this
   * clones the real Ricardo card and rewrites it the way the operator's
   * screenshot shows it: plain text ", auf homegate.ch" at the end of the
   * location/date text node, no label element, no ricardo.ch links.
   */
  function reconstructHomegateCard(): Element {
    const real = document.querySelector(`[${MARKED_ATTR}]`)!;
    document.querySelectorAll(`[${MARKED_ATTR}]`).forEach((e) => e.removeAttribute(MARKED_ATTR));
    const card = real.cloneNode(true) as Element;
    for (const a of Array.from(card.querySelectorAll('a'))) a.setAttribute('href', '/de/vi/zuerich/immobilien/wohnungen/x/99999999');
    const label = Array.from(card.querySelectorAll('span')).find((s) => s.textContent === 'auf Ricardo')!;
    label.previousElementSibling!.textContent = 'Pregassona, 6963, Gestern 13:31, auf homegate.ch';
    label.nextElementSibling?.tagName === 'svg' && label.nextElementSibling.remove();
    label.remove();
    real.parentElement!.insertBefore(card, real.nextSibling);
    return card;
  }

  it('marks a reconstructed homegate card with a plain-text line-suffix label', () => {
    mountFixture('results-2026-12.html');
    scan(document.body);
    const card = reconstructHomegateCard();
    expect(card.textContent).not.toContain('Ricardo');
    // The real Ricardo card (marks cleared by the helper) and the homegate clone.
    expect(scan(document.body)).toBe(2);
    expect(card.getAttribute(MARKED_ATTR)).toBe('homegate');
    expect(markedCards().map((c) => c.getAttribute(MARKED_ATTR)).sort()).toEqual(['homegate', 'ricardo']);
  });
});

describe('homegate and the source list', () => {
  it('detects the plain-text line-suffix label as homegate', () => {
    mountHtml(
      listPageHtml([
        cardHtml({ href: '/de/vi/a/1', metaSuffix: ', auf homegate.ch' }),
        cardHtml({ href: '/de/vi/b/2' }),
        cardHtml({ href: '/de/vi/c/3' }),
        cardHtml({ href: '/de/vi/d/4' }),
      ]),
    );
    expect(scan(document.body)).toBe(1);
    expect(resultCards()[0].getAttribute(MARKED_ATTR)).toBe('homegate');
    expect(detectSource(resultCards()[0])).toBe('homegate');
    expect(detectSource(resultCards()[1])).toBeNull();
  });

  it('detects span label, link and bare-name variants for both sources', () => {
    mountHtml(
      listPageHtml([
        cardHtml({ href: '/de/vi/a/1', label: 'auf homegate.ch' }),
        cardHtml({ href: 'https://www.homegate.ch/mieten/123' }),
        cardHtml({ href: '/de/vi/c/3', metaSuffix: ' · sur Homegate' }),
        cardHtml({ href: '/de/vi/d/4', metaSuffix: ', on Ricardo' }),
        cardHtml({ href: '/de/vi/e/5' }),
      ]),
    );
    expect(scan(document.body)).toBe(4);
    const ids = resultCards().map((c) => c.getAttribute(MARKED_ATTR));
    expect(ids).toEqual(['homegate', 'homegate', 'homegate', 'ricardo', null]);
  });

  it('first source in SOURCES order wins when a card matches both', () => {
    mountHtml(
      listPageHtml([
        cardHtml({ href: '/de/vi/a/1', label: 'auf homegate.ch', metaSuffix: ', auf Ricardo' }),
        cardHtml({ href: '/de/vi/b/2' }),
        cardHtml({ href: '/de/vi/c/3' }),
        cardHtml({ href: '/de/vi/d/4' }),
      ]),
    );
    scan(document.body);
    expect(resultCards()[0].getAttribute(MARKED_ATTR)).toBe('ricardo');
  });

  it('ignores lookalike hosts and lookalike label text', () => {
    mountHtml(
      listPageHtml([
        cardHtml({ href: 'https://nothomegate.ch/x/1' }),
        cardHtml({ href: 'https://homegate.ch.example.com/x/2' }),
        cardHtml({ href: '/de/vi/c/3', label: 'auf nothomegate.ch' }),
        cardHtml({ href: '/de/vi/d/4', metaSuffix: ', auf nothomegate.ch' }),
        cardHtml({ href: '/de/vi/e/5', metaSuffix: ', auf notricardo' }),
        cardHtml({ href: '/de/vi/f/6' }),
      ]),
    );
    expect(scan(document.body)).toBe(0);
    expect(markedCards()).toHaveLength(0);
  });

  it('ignores "auf Ricardo"/"auf homegate.ch" mid-sentence or ending a long description', () => {
    const long = `${'Sehr schöne Wohnung mit Aussicht. '.repeat(5)}Ebenfalls, auf homegate.ch`;
    mountHtml(
      listPageHtml([
        cardHtml({ href: '/de/vi/a/1', metaSuffix: ', auf homegate.ch inseriert und mehr' }),
        cardHtml({ href: '/de/vi/b/2', description: long }),
        cardHtml({ href: '/de/vi/c/3', description: 'Auch auf Ricardo erhältlich, jetzt' }),
        cardHtml({ href: '/de/vi/d/4', description: 'Verkauft auf Ricardo' }),
      ]),
    );
    expect(scan(document.body)).toBe(0);
  });
});

describe('reconcile', () => {
  it('is idempotent and removes marks from reused card nodes (and re-adds them)', () => {
    mountHtml(
      listPageHtml([
        cardHtml({ href: '/de/vi/a/1', label: 'auf Ricardo' }),
        cardHtml({ href: '/de/vi/b/2' }),
        cardHtml({ href: '/de/vi/c/3' }),
        cardHtml({ href: '/de/vi/d/4' }),
      ]),
    );
    expect(reconcile(document.body)).toBe(1);
    expect(reconcile(document.body)).toBe(0);
    const [a, b] = resultCards();

    // Node reuse: card A turns native (label and ricardo link gone).
    a.querySelector('.xpost')!.remove();
    expect(reconcile(document.body)).toBe(1);
    expect(a.hasAttribute(MARKED_ATTR)).toBe(false);

    // Reverse: native card B gains a homegate plain-text label in place.
    b.querySelector('.meta')!.firstChild!.nodeValue += ', auf homegate.ch';
    expect(reconcile(document.body)).toBe(1);
    expect(b.getAttribute(MARKED_ATTR)).toBe('homegate');

    // Source changes in place: B turns into a Ricardo card.
    b.querySelector('.meta')!.firstChild!.nodeValue = 'Bern, 3000, Heute, auf Ricardo';
    expect(reconcile(document.body)).toBe(1);
    expect(b.getAttribute(MARKED_ATTR)).toBe('ricardo');
    expect(reconcile(document.body)).toBe(0);
  });
});
