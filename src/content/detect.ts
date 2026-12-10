/**
 * Pure DOM detection logic for cross-posted listings on tutti.ch
 * (Ricardo auctions, homegate.ch real estate).
 *
 * Detection never relies on tutti's (hashed) CSS class names or data-*
 * test ids, only on visible label text and link targets, so it survives
 * tutti re-deploys. If tutti changes its listing URL scheme, adjust
 * LISTING_PATH_SEGMENT below. To add another cross-post source, add an
 * entry to SOURCES.
 */

export type SourceId = 'ricardo' | 'homegate';

export interface CrossPostSource {
  id: SourceId;
  /** Host of the cross-post target. Subdomains match, lookalikes must not. */
  host: string;
  /** Lowercase names that may follow the label preposition. */
  names: readonly string[];
}

/** Order matters: if a card matches several sources, the first wins. */
export const SOURCES: readonly CrossPostSource[] = [
  { id: 'ricardo', host: 'ricardo.ch', names: ['ricardo', 'ricardo.ch'] },
  { id: 'homegate', host: 'homegate.ch', names: ['homegate', 'homegate.ch'] },
];

/** Label prepositions per tutti UI language: de, fr, it, en. */
export const LABEL_PREPOSITIONS = ['auf', 'sur', 'su', 'on'] as const;

/** Attribute marking a card as a detected cross-post; the value is the SourceId. */
export const MARKED_ATTR = 'data-tlf-source';

/** Path segment present in tutti listing detail URLs (/de/vi/<slug>/<id>). */
export const LISTING_PATH_SEGMENT = '/vi/';

/**
 * Coarse CSS prefilter for anchors that may be listing links. Matches are
 * always re-validated with isListingLink(), which does the precise host /
 * path check (the CSS attribute selector alone would also match lookalike
 * hosts such as notricardo.ch).
 */
export const LISTING_LINK_SELECTOR = [
  `a[href*="${LISTING_PATH_SEGMENT}"]`,
  ...SOURCES.map((s) => `a[href*="${s.host}"]`),
].join(', ');

/** Whole-element markers never have long text; skip anything longer. */
export const MAX_MARKER_TEXT_LENGTH = 40;

/** Line-suffix labels are only looked for in short text nodes (meta lines). */
export const MAX_LINE_TEXT_LENGTH = 120;

/** A results list is recognized by a parent with at least this many link-bearing children. */
export const MIN_LIST_SIBLINGS = 3;

export function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Normalize, lowercase and strip trailing arrow/icon characters. */
function normalizeForLabel(text: string): string {
  return normalizeText(text)
    .toLowerCase()
    .replace(/[\s←-⇿⌀-⏿■-➿⤀-⥿⬀-⯿›»>]+$/u, '');
}

function labelsOf(source: CrossPostSource): string[] {
  const labels: string[] = [];
  for (const prep of LABEL_PREPOSITIONS) {
    for (const name of source.names) labels.push(`${prep} ${name}`);
  }
  return labels;
}

const LABELS: ReadonlyArray<{ id: SourceId; labels: string[] }> = SOURCES.map((s) => ({
  id: s.id,
  labels: labelsOf(s),
}));

export function isSourceHost(source: CrossPostSource, hostname: string): boolean {
  return hostname === source.host || hostname.endsWith(`.${source.host}`);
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

/** Source whose host the anchor links to, or null. Parsed-host check only. */
function linkSource(el: Element): SourceId | null {
  if (el.tagName !== 'A') return null;
  const url = parseHref(el);
  if (!url) return null;
  for (const source of SOURCES) {
    if (isSourceHost(source, url.hostname)) return source.id;
  }
  return null;
}

/**
 * A listing link points to a tutti listing detail page (path contains
 * /vi/) or out to any cross-post source host.
 */
export function isListingLink(el: Element): boolean {
  if (el.tagName !== 'A') return false;
  const url = parseHref(el);
  if (!url) return false;
  if (url.pathname.includes(LISTING_PATH_SEGMENT)) return true;
  return SOURCES.some((s) => isSourceHost(s, url.hostname));
}

/** Whole-element form: the normalized text IS a label (e.g. `<span>auf Ricardo <svg/></span>`). */
function wholeLabelSource(text: string): SourceId | null {
  const norm = normalizeForLabel(text);
  if (norm.length === 0 || norm.length > MAX_MARKER_TEXT_LENGTH) return null;
  for (const { id, labels } of LABELS) {
    if (labels.includes(norm)) return id;
  }
  return null;
}

const SEPARATOR_BEFORE_LABEL = /(?:^|[,·|–-])\s*$/u;

/**
 * Line-suffix form: a short text node that ENDS with a label, preceded by
 * start-of-text or a separator, e.g. "Pregassona, 6963, Gestern 13:31, auf homegate.ch".
 */
function suffixLabelSource(text: string): SourceId | null {
  const norm = normalizeForLabel(text);
  if (norm.length === 0 || norm.length > MAX_LINE_TEXT_LENGTH) return null;
  for (const { id, labels } of LABELS) {
    for (const label of labels) {
      if (!norm.endsWith(label)) continue;
      if (SEPARATOR_BEFORE_LABEL.test(norm.slice(0, norm.length - label.length))) return id;
    }
  }
  return null;
}

/**
 * Source of a marker element, or null. An element is a marker if it is an
 * anchor to a source host, or if its normalized textContent is exactly a
 * label. (Line-suffix labels live in text nodes: see collectMarkers.)
 */
export function markerSource(el: Element): SourceId | null {
  const byLink = linkSource(el);
  if (byLink) return byLink;
  return wholeLabelSource(el.textContent ?? '');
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
 * (its own children satisfy the sibling rule); in those cases, or when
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

interface Marker {
  el: Element;
  source: SourceId;
}

function collectMarkers(root: ParentNode): Marker[] {
  const markers: Marker[] = [];
  const consider = (el: Element): void => {
    const source = markerSource(el);
    if (source) markers.push({ el, source });
  };
  if (root instanceof Element) consider(root);
  for (const el of Array.from(root.querySelectorAll('*'))) consider(el);

  const doc = root instanceof Document ? root : root.ownerDocument;
  if (doc) {
    const walker = doc.createTreeWalker(root as Node, 4 /* NodeFilter.SHOW_TEXT */);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent) continue;
      const source = suffixLabelSource(n.nodeValue ?? '');
      if (source) markers.push({ el: parent, source });
    }
  }
  return markers;
}

/** Map of card -> source for every card under root that contains a marker. */
function detectCards(root: ParentNode): Map<Element, SourceId> {
  const order = (id: SourceId): number => SOURCES.findIndex((s) => s.id === id);
  const cards = new Map<Element, SourceId>();
  for (const { el, source } of collectMarkers(root)) {
    const card = findCard(el);
    if (!card) continue;
    const existing = cards.get(card);
    if (existing === undefined || order(source) < order(existing)) cards.set(card, source);
  }
  return cards;
}

/** Source a card is currently detected as (by its markers), or null. */
export function detectSource(card: Element): SourceId | null {
  return detectCards(card).get(card) ?? null;
}

/**
 * Find all markers within root (and root itself), resolve each to its card
 * and mark the card with MARKED_ATTR=<SourceId>. Only adds or updates
 * marks, never removes them (see reconcile). Idempotent. Returns the
 * number of newly marked cards.
 */
export function scan(root: ParentNode): number {
  let added = 0;
  for (const [card, source] of detectCards(root)) {
    const current = card.getAttribute(MARKED_ATTR);
    if (current === source) continue;
    if (current === null) added += 1;
    card.setAttribute(MARKED_ATTR, source);
  }
  return added;
}

/**
 * Bring all marks under root in line with the current DOM: mark new
 * cards, update changed sources and REMOVE marks from cards that no longer
 * contain a marker (tutti reuses card nodes on SPA navigation). Idempotent:
 * a second run with no DOM change writes nothing. Returns the number of
 * marks written (added, changed or removed).
 */
export function reconcile(root: ParentNode): number {
  const desired = detectCards(root);
  let changes = 0;
  const marked = Array.from(root.querySelectorAll(`[${MARKED_ATTR}]`));
  if (root instanceof Element && root.hasAttribute(MARKED_ATTR)) marked.push(root);
  for (const card of marked) {
    if (!desired.has(card)) {
      card.removeAttribute(MARKED_ATTR);
      changes += 1;
    }
  }
  for (const [card, source] of desired) {
    if (card.getAttribute(MARKED_ATTR) === source) continue;
    card.setAttribute(MARKED_ATTR, source);
    changes += 1;
  }
  return changes;
}
