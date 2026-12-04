import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MARKED_ATTR } from '../src/content/detect';
import {
  DEBOUNCE_MS,
  ENABLED_CLASS,
  init,
  type ContentScriptHandle,
} from '../src/content/index';
import { cardHtml, fragment, mountFixture, resetDocument, sleep } from './helpers';

type StorageChangeListener = (
  changes: Record<string, { newValue?: unknown; oldValue?: unknown }>,
  areaName: string,
) => void;
type MessageListener = (
  message: unknown,
  sender: unknown,
  sendResponse: (response: unknown) => void,
) => void;

interface ChromeMock {
  storageChangeListeners: StorageChangeListener[];
  messageListeners: MessageListener[];
  fireStorageChange: (newValue: boolean) => void;
}

function installChromeMock(storedEnabled?: boolean): ChromeMock {
  const storageChangeListeners: StorageChangeListener[] = [];
  const messageListeners: MessageListener[] = [];
  let stored = storedEnabled;
  const mock = {
    storage: {
      sync: {
        get: vi.fn(async () => (stored === undefined ? {} : { enabled: stored })),
        set: vi.fn(async (items: { enabled?: boolean }) => {
          stored = items.enabled;
        }),
      },
      onChanged: {
        addListener: (fn: StorageChangeListener) => storageChangeListeners.push(fn),
      },
    },
    runtime: {
      onMessage: {
        addListener: (fn: MessageListener) => messageListeners.push(fn),
      },
    },
  };
  vi.stubGlobal('chrome', mock);
  return {
    storageChangeListeners,
    messageListeners,
    fireStorageChange: (newValue: boolean) => {
      for (const fn of storageChangeListeners) {
        fn({ enabled: { newValue, oldValue: !newValue } }, 'sync');
      }
    },
  };
}

let handle: ContentScriptHandle | undefined;

beforeEach(() => {
  resetDocument();
  mountFixture('results.html');
});

afterEach(() => {
  handle?.teardown();
  handle = undefined;
  vi.unstubAllGlobals();
});

function resultCards(): Element[] {
  return Array.from(document.querySelectorAll('#results > li'));
}

describe('content script wiring', () => {
  it('defaults to enabled when storage is empty: cards hidden on load', async () => {
    installChromeMock(undefined);
    handle = await init();

    expect(document.documentElement.classList.contains(ENABLED_CLASS)).toBe(true);
    expect(document.getElementById('tlf-style')).not.toBeNull();
    const cards = resultCards();
    expect(cards[1].getAttribute(MARKED_ATTR)).toBe('1');
    expect(cards[4].getAttribute(MARKED_ATTR)).toBe('1');
    expect(getComputedStyle(cards[1]).display).toBe('none');
    expect(getComputedStyle(cards[0]).display).not.toBe('none');
  });

  it('respects enabled=false from storage: cards marked but shown', async () => {
    installChromeMock(false);
    handle = await init();

    expect(document.documentElement.classList.contains(ENABLED_CLASS)).toBe(false);
    const cards = resultCards();
    expect(cards[1].getAttribute(MARKED_ATTR)).toBe('1');
    expect(getComputedStyle(cards[1]).display).not.toBe('none');
  });

  it('toggles visibility live via chrome.storage.onChanged, without re-scanning', async () => {
    const chromeMock = installChromeMock(true);
    handle = await init();
    const cardA = resultCards()[1];
    expect(getComputedStyle(cardA).display).toBe('none');

    chromeMock.fireStorageChange(false);
    expect(document.documentElement.classList.contains(ENABLED_CLASS)).toBe(false);
    expect(getComputedStyle(cardA).display).not.toBe('none');
    // Markings stay in place — no re-scan needed.
    expect(cardA.getAttribute(MARKED_ATTR)).toBe('1');

    chromeMock.fireStorageChange(true);
    expect(getComputedStyle(cardA).display).toBe('none');
    expect(document.querySelectorAll(`[${MARKED_ATTR}]`)).toHaveLength(2);
  });

  it('hides Ricardo cards added later via DOM mutations (infinite scroll)', async () => {
    installChromeMock(true);
    handle = await init();
    const list = document.getElementById('results')!;

    list.appendChild(fragment(cardHtml({ href: '/de/vi/spaet/7', label: 'auf Ricardo' })));
    list.appendChild(fragment(cardHtml({ href: '/de/vi/spaet/8' })));
    // Observer callback is a microtask; the scan itself is debounced.
    await sleep(DEBOUNCE_MS + 100);

    const cards = resultCards();
    const added = cards[cards.length - 2];
    const addedNative = cards[cards.length - 1];
    expect(added.getAttribute(MARKED_ATTR)).toBe('1');
    expect(getComputedStyle(added).display).toBe('none');
    expect(addedNative.hasAttribute(MARKED_ATTR)).toBe(false);
    expect(document.querySelectorAll(`[${MARKED_ATTR}]`)).toHaveLength(3);
  });

  it('answers getHiddenCount messages with the number of marked cards', async () => {
    const chromeMock = installChromeMock(true);
    handle = await init();

    const sendResponse = vi.fn();
    for (const fn of chromeMock.messageListeners) {
      fn({ type: 'getHiddenCount' }, {}, sendResponse);
    }
    expect(sendResponse).toHaveBeenCalledWith({ count: 2 });
  });
});
