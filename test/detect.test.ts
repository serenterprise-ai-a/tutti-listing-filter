import { beforeEach, describe, expect, it } from 'vitest';
import {
  HIDDEN_CLASS,
  MARKED_ATTR,
  findCard,
  isListingLink,
  isRicardoMarker,
  scan,
} from '../src/content/detect';
import { ensureStyleInjected, setEnabled } from '../src/content/index';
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
    expect(cards[1].classList.contains(HIDDEN_CLASS)).toBe(true);
    expect(cards[1].getAttribute(MARKED_ATTR)).toBe('1');
    // Card B: only a https://www.ricardo.ch/... link, no label.
    expect(cards[4].classList.contains(HIDDEN_CLASS)).toBe(true);
    expect(cards[4].getAttribute(MARKED_ATTR)).toBe('1');

    // Native cards and the ad tile stay untouched.
    for (const i of [0, 2, 3, 5]) {
      expect(cards[i].hasAttribute(MARKED_ATTR)).toBe(false);
      expect(cards[i].classList.contains(HIDDEN_CLASS)).toBe(false);
    }
    // The list container, main and body are never marked.
    expect(document.getElementById('results')!.hasAttribute(MARKED_ATTR)).toBe(false);
    expect(document.querySelector('main')!.hasAttribute(MARKED_ATTR)).toBe(false);
    expect(document.body.hasAttribute(MARKED_ATTR)).toBe(false);
  });

  it('hides marked cards via computed style only when tlf-enabled is set', () => {
    mountFixture('results.html');
    scan(document.body);
    ensureStyleInjected(document);
    setEnabled(true);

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
    expect(cardA.getAttribute(MARKED_ATTR)).toBe('1');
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
      expect(cards[i].getAttribute(MARKED_ATTR)).toBe('1');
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
    expect(isRicardoMarker(notRicardo)).toBe(false);
    expect(isListingLink(notRicardo)).toBe(false);

    const evil = document.createElement('a');
    evil.setAttribute('href', 'https://ricardo.ch.example.com/de/a/item/2');
    expect(isRicardoMarker(evil)).toBe(false);
    expect(isListingLink(evil)).toBe(false);

    const subdomain = document.createElement('a');
    subdomain.setAttribute('href', 'https://www.ricardo.ch/de/a/item/3');
    expect(isRicardoMarker(subdomain)).toBe(true);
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
