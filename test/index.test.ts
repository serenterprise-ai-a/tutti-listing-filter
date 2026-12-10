import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MARKED_ATTR } from '../src/content/detect';
import { DEBOUNCE_MS, hideClass, init, type ContentScriptHandle } from '../src/content/index';
import { cardHtml, fragment, listPageHtml, mountHtml, resetDocument, sleep } from './helpers';

type Changes = Record<string, { newValue?: unknown; oldValue?: unknown }>;
type StorageChangeListener = (changes: Changes, areaName: string) => void;
type MessageListener = (
  message: unknown,
  sender: unknown,
  sendResponse: (response: unknown) => void,
) => void;

interface ChromeMock {
  messageListeners: MessageListener[];
  fireStorageChange: (changes: Record<string, boolean>) => void;
  ask: () => unknown;
  getCalls: () => number;
}

function installChromeMock(stored: Record<string, boolean> = {}, getFails = false): ChromeMock {
  const storageChangeListeners: StorageChangeListener[] = [];
  const messageListeners: MessageListener[] = [];
  const get = vi.fn(async () => {
    if (getFails) throw new Error('storage unavailable');
    return { ...stored };
  });
  vi.stubGlobal('chrome', {
    storage: {
      sync: { get, set: vi.fn() },
      onChanged: { addListener: (fn: StorageChangeListener) => storageChangeListeners.push(fn) },
    },
    runtime: { onMessage: { addListener: (fn: MessageListener) => messageListeners.push(fn) } },
  });
  return {
    messageListeners,
    getCalls: () => get.mock.calls.length,
    fireStorageChange: (values) => {
      const changes: Changes = {};
      for (const [k, v] of Object.entries(values)) changes[k] = { newValue: v, oldValue: !v };
      for (const fn of storageChangeListeners) fn(changes, 'sync');
    },
    ask: () => {
      const sendResponse = vi.fn();
      for (const fn of messageListeners) fn({ type: 'getHiddenCount' }, {}, sendResponse);
      return sendResponse.mock.calls[0]?.[0];
    },
  };
}

let handle: ContentScriptHandle | undefined;

/** 2 Ricardo + 1 homegate (plain-text suffix) + 3 native cards. */
function mountMixed(): void {
  mountHtml(
    listPageHtml([
      cardHtml({ href: '/de/vi/a/1' }),
      cardHtml({ href: '/de/vi/b/2', label: 'auf Ricardo' }),
      cardHtml({ href: '/de/vi/c/3', metaSuffix: ', auf homegate.ch' }),
      cardHtml({ href: 'https://www.ricardo.ch/de/a/x/4' }),
      cardHtml({ href: '/de/vi/e/5' }),
      cardHtml({ href: '/de/vi/f/6' }),
    ]),
  );
}

const cards = (): Element[] => Array.from(document.querySelectorAll('#results > li'));
const hidden = (el: Element): boolean => getComputedStyle(el).display === 'none';

beforeEach(() => {
  resetDocument();
  mountMixed();
});

afterEach(() => {
  handle?.teardown();
  handle = undefined;
  vi.unstubAllGlobals();
});

describe('content script wiring', () => {
  it('defaults both sources to hidden when storage is empty', async () => {
    installChromeMock();
    handle = await init();
    const c = cards();
    expect(c.map((e) => e.getAttribute(MARKED_ATTR))).toEqual([null, 'ricardo', 'homegate', 'ricardo', null, null]);
    expect(c.map(hidden)).toEqual([false, true, true, true, false, false]);
  });

  it('applies stored toggles per source (only === false is off)', async () => {
    installChromeMock({ enabled: false });
    handle = await init();
    expect(cards().map(hidden)).toEqual([false, false, true, false, false, false]);
  });

  it('toggles each source independently via storage.onChanged, without rescanning', async () => {
    const mock = installChromeMock();
    handle = await init();
    const getCalls = mock.getCalls();
    const before = cards().map((e) => e.getAttribute(MARKED_ATTR));

    mock.fireStorageChange({ hideHomegate: false });
    expect(cards().map(hidden)).toEqual([false, true, false, true, false, false]);
    mock.fireStorageChange({ enabled: false });
    expect(cards().map(hidden)).toEqual([false, false, false, false, false, false]);
    mock.fireStorageChange({ hideHomegate: true });
    expect(cards().map(hidden)).toEqual([false, false, true, false, false, false]);
    mock.fireStorageChange({ enabled: true });
    expect(cards().map(hidden)).toEqual([false, true, true, true, false, false]);

    expect(cards().map((e) => e.getAttribute(MARKED_ATTR))).toEqual(before);
    expect(mock.getCalls()).toBe(getCalls);
    expect(document.documentElement.classList.contains(hideClass('ricardo'))).toBe(true);
  });

  it('answers getHiddenCount with { count, bySource } for each toggle combination', async () => {
    const mock = installChromeMock();
    handle = await init();
    const bySource = { ricardo: 2, homegate: 1 };
    expect(mock.ask()).toEqual({ count: 3, bySource });
    mock.fireStorageChange({ hideHomegate: false });
    expect(mock.ask()).toEqual({ count: 2, bySource });
    mock.fireStorageChange({ enabled: false });
    expect(mock.ask()).toEqual({ count: 0, bySource });
    mock.fireStorageChange({ hideHomegate: true });
    expect(mock.ask()).toEqual({ count: 1, bySource });
  });

  it('registers the message listener before anything else, so it answers even if storage throws', async () => {
    const mock = installChromeMock({}, true);
    const pending = init();
    expect(mock.messageListeners).toHaveLength(1); // synchronously, before the storage read
    handle = await pending;
    expect(mock.ask()).toMatchObject({ bySource: { ricardo: 2, homegate: 1 } });
  });

  it('answers even if the initial scan throws', async () => {
    const mock = installChromeMock();
    const spy = vi.spyOn(document, 'createTreeWalker').mockImplementation(() => {
      throw new Error('boom');
    });
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    handle = await init();
    spy.mockRestore();
    err.mockRestore();
    expect(mock.ask()).toEqual({ count: 0, bySource: { ricardo: 0, homegate: 0 } });
  });

  it('hides cards added later (infinite scroll) for both sources', async () => {
    installChromeMock();
    handle = await init();
    const list = document.getElementById('results')!;
    list.appendChild(fragment(cardHtml({ href: '/de/vi/g/7', label: 'auf Ricardo' })));
    list.appendChild(fragment(cardHtml({ href: '/de/vi/h/8', metaSuffix: ', auf homegate.ch' })));
    list.appendChild(fragment(cardHtml({ href: '/de/vi/i/9' })));
    await sleep(DEBOUNCE_MS + 100);
    const c = cards();
    expect(c.slice(-3).map((e) => e.getAttribute(MARKED_ATTR))).toEqual(['ricardo', 'homegate', null]);
    expect(c.slice(-3).map(hidden)).toEqual([true, true, false]);
  });

  it('hides new cross-posts after the whole results list is replaced (navigation)', async () => {
    installChromeMock();
    handle = await init();
    const main = document.querySelector('main')!;
    main.innerHTML = listPageHtml([
      cardHtml({ href: '/de/vi/n/1', metaSuffix: ', auf homegate.ch' }),
      cardHtml({ href: '/de/vi/n/2', label: 'auf Ricardo' }),
      cardHtml({ href: '/de/vi/n/3' }),
      cardHtml({ href: '/de/vi/n/4' }),
    ]).replace(/^<main>|<\/main>$/g, '');
    await sleep(DEBOUNCE_MS + 100);
    expect(cards().map((e) => e.getAttribute(MARKED_ATTR))).toEqual(['homegate', 'ricardo', null, null]);
    expect(cards().map(hidden)).toEqual([true, true, false, false]);
  });

  it('un-hides a reused card node whose text/href changed to a native listing, and the reverse', async () => {
    installChromeMock();
    handle = await init();
    const [native, ricardo] = cards();
    expect(hidden(ricardo)).toBe(true);

    // React reuses the node: text node edited in place, links retargeted.
    ricardo.querySelector('.xpost')!.firstChild!.nodeValue = 'Gratis ';
    ricardo.querySelectorAll('a').forEach((a) => a.setAttribute('href', '/de/vi/neu/77'));
    // And a native node gains a homegate label by text edit.
    native.querySelector('.meta')!.firstChild!.nodeValue = 'Lugano, 6900, Heute, auf homegate.ch';
    await sleep(DEBOUNCE_MS + 100);

    expect(ricardo.hasAttribute(MARKED_ATTR)).toBe(false);
    expect(hidden(ricardo)).toBe(false);
    expect(native.getAttribute(MARKED_ATTR)).toBe('homegate');
    expect(hidden(native)).toBe(true);
  });

  it('does not retrigger itself: a settled page stays unchanged after further waits', async () => {
    installChromeMock();
    handle = await init();
    const spy = vi.fn();
    const mo = new MutationObserver(spy);
    mo.observe(document.documentElement, { attributes: true, childList: true, subtree: true, characterData: true });
    await sleep(DEBOUNCE_MS * 3);
    mo.disconnect();
    expect(spy).not.toHaveBeenCalled();
  });
});
