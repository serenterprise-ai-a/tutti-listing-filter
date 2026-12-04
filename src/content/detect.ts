/**
 * Pure DOM detection logic for Ricardo cross-posted listings on tutti.ch.
 *
 * Detection never relies on tutti's (hashed) CSS class names or data-*
 * test ids — only on visible label text and link targets, so it survives
 * tutti re-deploys. If tutti changes its listing URL scheme, adjust
 * LISTING_PATH_SEGMENT / LISTING_LINK_SELECTOR below.
 */

/** Class applied to cards that should be hidden. */
export const HIDDEN_CLASS = 'tlf-hidden';
/** Attribute marking a card as a detected Ricardo cross-post. */
export const MARKED_ATTR = 'data-tlf-ricardo';

/** Normalized (lowercase, whitespace-collapsed) label texts, per tutti UI language. */
export const RICARDO_LABELS: readonly string[] = [
  'auf ricardo', // de
  'sur ricardo', // fr
  'su ricardo', // it
  'on ricardo', // en
];

/** Host of the cross-post target. Subdomains match, lookalikes must not. */
export const RICARDO_HOST = 'ricardo.ch';

/** Path segment present in tutti listing detail URLs (/de/vi/<slug>/<id>). */
export const LISTING_PATH_SEGMENT = '/vi/';

/**
 * Coarse CSS prefilter for anchors that may be listing links. Matches are
 * always re-validated with isListingLink(), which does the precise host /
 * path check (the CSS attribute selector alone would also match
 * lookalike hosts such as notricardo.ch).
 */
export const LISTING_LINK_SELECTOR = `a[href*="${LISTING_PATH_SEGMENT}"], a[href*="${RICARDO_HOST}"]`;

/** Markers never have long text; skip anything longer to keep scans cheap. */
export const MAX_MARKER_TEXT_LENGTH = 40;

/** A results list is recognized by a parent with at least this many link-bearing children. */
export const MIN_LIST_SIBLINGS = 3;

export function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function isRicardoHost(hostname: string): boolean {
  return hostname === RICARDO_HOST || hostname.endsWith(`.${RICARDO_HOST}`);
}

function parseHref(el: Element): URL | null {
  const href = el.getAttribute('href');
  if (!href) return null;
  try {
    return new URL(href, el.ownerDocument.baseURI);
  } catch {
    return null;
  }
}

/**
 * A listing link points to a tutti listing detail page (path contains
 * /vi/) or out to ricardo.ch — a Ricardo cross-post card may link to
 * Ricardo instead of to a tutti detail page.
 */
export function isListingLink(el: Element): boolean {
  if (el.tagName !== 'A') return false;
  const url = parseHref(el);
  if (!url) return false;
  if (url.pathname.includes(LISTING_PATH_SEGMENT)) return true;
  return isRicardoHost(url.hostname);
}

function isRicardoLink(el: Element): boolean {
  if (el.tagName !== 'A') return false;
  const url = parseHref(el);
  return url !== null && isRicardoHost(url.hostname);
}

/**
 * An element is a Ricardo marker if it is an anchor to ricardo.ch /
 * *.ricardo.ch, or if its whitespace-normalized textContent is exactly one
 * of the known "auf Ricardo" labels. Checking textContent (not single text
 * nodes) handles the real markup, where the label text and an icon <svg>
 * share the same <span>.
 */
export function isRicardoMarker(el: Element): boolean {
  if (isRicardoLink(el)) return true;
  const text = normalizeText(el.textContent ?? '');
  if (text.length === 0 || text.length > MAX_MARKER_TEXT_LENGTH) return false;
  return RICARDO_LABELS.includes(text.toLowerCase());
}

function containsListingLink(el: Element): boolean {
  if (isListingLink(el)) return true;
  for (const a of Array.from(el.querySelectorAll(LISTING_LINK_SELECTOR))) {
    if (isListingLink(a)) return true;
  }
  return false;
}

function countChildrenWithListingLinks(el: Element): number {
  let count = 0;
  for (const child of Array.from(el.children)) {
    if (containsListingLink(child)) count += 1;
  }
  return count;
}

/**
 * Resolve a marker to the card element that should be hidden: the first
 * ancestor that contains a listing link and sits in a results-list parent
 * (>= MIN_LIST_SIBLINGS children that each contain a listing link;
 * siblings without listing links, e.g. ads or banners, are ignored).
 *
 * Safety: never returns html/body/main or an element that is itself a list
 * (its own children satisfy the sibling rule) — in those cases, or when
 * nothing qualifies before reaching <body>, returns null so the page can
 * never be hidden wholesale.
 */
export function findCard(marker: Element): Element | null {
  let el: Element | null = marker;
  while (el) {
    const tag = el.tagName;
    if (tag === 'HTML' || tag === 'BODY' || tag === 'MAIN') return null;
    if (containsListingLink(el)) {
      if (countChildrenWithListingLinks(el) >= MIN_LIST_SIBLINGS) return null;
      const parent = el.parentElement;
      if (parent && countChildrenWithListingLinks(parent) >= MIN_LIST_SIBLINGS) {
        return el;
      }
    }
    el = el.parentElement;
  }
  return null;
}

/**
 * Find all Ricardo markers within root (and root itself), resolve each to
 * its card, and mark the card with HIDDEN_CLASS + MARKED_ATTR. Idempotent:
 * already-marked cards are skipped. Returns the number of newly marked
 * cards.
 */
export function scan(root: ParentNode): number {
  const markers: Element[] = [];
  if (root instanceof Element && isRicardoMarker(root)) markers.push(root);
  for (const el of Array.from(root.querySelectorAll('*'))) {
    if (isRicardoMarker(el)) markers.push(el);
  }
  let added = 0;
  for (const marker of markers) {
    const card = findCard(marker);
    if (!card || card.hasAttribute(MARKED_ATTR)) continue;
    card.classList.add(HIDDEN_CLASS);
    card.setAttribute(MARKED_ATTR, '1');
    added += 1;
  }
  return added;
}
