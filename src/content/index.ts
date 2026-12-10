import { MARKED_ATTR, SOURCES, reconcile, type SourceId } from './detect';

const STYLE_ID = 'tlf-style';
export const DEBOUNCE_MS = 150;

/** Storage key per source. `enabled` is the 0.1.0 key, kept for Ricardo. */
export const STORAGE_KEYS: Record<SourceId, string> = {
  ricardo: 'enabled',
  homegate: 'hideHomegate',
};

export const hideClass = (id: SourceId): string => `tlf-hide-${id}`;

export interface ContentScriptHandle {
  teardown: () => void;
}

export interface HiddenCount {
  count: number;
  bySource: Record<SourceId, number>;
}

/** Inject the hiding rules once. Toggling only flips classes on <html>. */
export function ensureStyleInjected(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = SOURCES.map(
    (s) => `.${hideClass(s.id)} [${MARKED_ATTR}="${s.id}"]`,
  ).join(', ') + ' { display: none !important; }';
  (doc.head ?? doc.documentElement).appendChild(style);
}

export function setHidden(id: SourceId, hidden: boolean, doc: Document = document): void {
  doc.documentElement.classList.toggle(hideClass(id), hidden);
}

export function hiddenCount(doc: Document = document): HiddenCount {
  const bySource = { ricardo: 0, homegate: 0 } as Record<SourceId, number>;
  for (const el of Array.from(doc.querySelectorAll(`[${MARKED_ATTR}]`))) {
    const id = el.getAttribute(MARKED_ATTR) as SourceId;
    if (id in bySource) bySource[id] += 1;
  }
  let count = 0;
  for (const s of SOURCES) {
    if (doc.documentElement.classList.contains(hideClass(s.id))) count += bySource[s.id];
  }
  return { count, bySource };
}

async function readToggles(): Promise<Record<SourceId, boolean>> {
  const result: Record<SourceId, boolean> = { ricardo: true, homegate: true };
  try {
    const stored = await chrome.storage.sync.get(Object.values(STORAGE_KEYS));
    for (const s of SOURCES) result[s.id] = stored[STORAGE_KEYS[s.id]] !== false;
  } catch {
    // keep defaults (on)
  }
  return result;
}

/**
 * Wire up the content script. The popup message listener is registered
 * FIRST so the popup always gets an answer, even if storage access or the
 * initial scan throws on an unexpected page. Returns a handle whose
 * teardown() disconnects the observer (used by tests).
 */
export async function init(): Promise<ContentScriptHandle> {
  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (
      typeof message === 'object' &&
      message !== null &&
      (message as { type?: unknown }).type === 'getHiddenCount'
    ) {
      sendResponse(hiddenCount());
    }
  });

  const safeReconcile = (): void => {
    try {
      reconcile(document.body);
    } catch (err) {
      console.error('tutti listing filter: scan failed', err);
    }
  };

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'sync') return;
    for (const s of SOURCES) {
      const change = changes[STORAGE_KEYS[s.id]];
      if (change) setHidden(s.id, change.newValue !== false);
    }
  });

  ensureStyleInjected(document);
  const toggles = await readToggles();
  for (const s of SOURCES) setHidden(s.id, toggles[s.id]);
  safeReconcile();

  // tutti renders client-side and may reuse card nodes on navigation, so any
  // text/href/structure change triggers a debounced reconciling full scan.
  // Only `href` is watched among attributes: our own class/data-tlf-source
  // writes must not retrigger the observer.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const observer = new MutationObserver(() => {
    if (timer === undefined) {
      timer = setTimeout(() => {
        timer = undefined;
        safeReconcile();
      }, DEBOUNCE_MS);
    }
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['href'],
  });

  return {
    teardown: () => {
      observer.disconnect();
      if (timer !== undefined) clearTimeout(timer);
    },
  };
}

// Auto-run only in a real extension content-script context. Tests import
// this module without a chrome global and call init() explicitly.
if (typeof chrome !== 'undefined' && chrome.storage?.sync && typeof document !== 'undefined') {
  void init();
}
