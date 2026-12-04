import { MARKED_ATTR, HIDDEN_CLASS, scan } from './detect';

const STYLE_ID = 'tlf-style';
export const ENABLED_CLASS = 'tlf-enabled';
export const DEBOUNCE_MS = 150;

export interface ContentScriptHandle {
  teardown: () => void;
}

/** Inject the hiding rule once. Toggling only flips ENABLED_CLASS on <html>. */
export function ensureStyleInjected(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `.${ENABLED_CLASS} .${HIDDEN_CLASS} { display: none !important; }`;
  (doc.head ?? doc.documentElement).appendChild(style);
}

export function setEnabled(enabled: boolean, doc: Document = document): void {
  doc.documentElement.classList.toggle(ENABLED_CLASS, enabled);
}

export function hiddenCount(doc: Document = document): number {
  return doc.querySelectorAll(`[${MARKED_ATTR}]`).length;
}

async function readEnabled(): Promise<boolean> {
  try {
    const result = await chrome.storage.sync.get('enabled');
    return result.enabled !== false;
  } catch {
    return true;
  }
}

/**
 * Wire up the content script: inject CSS, apply the stored enabled state,
 * run the initial scan, then keep watching for dynamically added cards.
 * Returns a handle whose teardown() disconnects the observer (used by
 * tests; the real content script lives for the page lifetime).
 */
export async function init(): Promise<ContentScriptHandle> {
  ensureStyleInjected(document);
  setEnabled(await readEnabled());
  scan(document.body);

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'sync' || !('enabled' in changes)) return;
    setEnabled(changes.enabled.newValue !== false);
  });

  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (
      typeof message === 'object' &&
      message !== null &&
      (message as { type?: unknown }).type === 'getHiddenCount'
    ) {
      sendResponse({ count: hiddenCount() });
    }
  });

  const queue = new Set<Element>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = (): void => {
    timer = undefined;
    const nodes = Array.from(queue);
    queue.clear();
    for (const node of nodes) {
      if (!node.isConnected) continue;
      // Skip nodes already inside a marked card; re-scanning them is wasted work.
      if (node.closest(`[${MARKED_ATTR}]`)) continue;
      scan(node);
    }
  };

  // childList-only on purpose: our own class/attribute changes are attribute
  // mutations and must not retrigger the observer (no feedback loop).
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of Array.from(mutation.addedNodes)) {
        if (node instanceof Element) queue.add(node);
      }
    }
    if (queue.size > 0 && timer === undefined) {
      timer = setTimeout(flush, DEBOUNCE_MS);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  return {
    teardown: () => {
      observer.disconnect();
      if (timer !== undefined) clearTimeout(timer);
      queue.clear();
    },
  };
}

// Auto-run only in a real extension content-script context. Tests import
// this module without a chrome global and call init() explicitly.
if (typeof chrome !== 'undefined' && chrome.storage?.sync && typeof document !== 'undefined') {
  void init();
}
