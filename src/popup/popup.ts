const toggleRicardo = document.getElementById('toggle-ricardo') as HTMLInputElement;
const toggleHomegate = document.getElementById('toggle-homegate') as HTMLInputElement;
const countEl = document.getElementById('count') as HTMLParagraphElement;

const NOT_TUTTI_MESSAGE = 'Open a tutti.ch results page';
const RELOAD_MESSAGE = 'Reload this tutti.ch tab to activate the filter';
const TUTTI_HOSTS = ['tutti.ch', 'www.tutti.ch'];

const KEY_RICARDO = 'enabled';
const KEY_HOMEGATE = 'hideHomegate';

interface CountResponse {
  count?: number;
  bySource?: { ricardo?: number; homegate?: number };
}

async function readToggles(): Promise<{ ricardo: boolean; homegate: boolean }> {
  try {
    const result = await chrome.storage.sync.get([KEY_RICARDO, KEY_HOMEGATE]);
    return { ricardo: result[KEY_RICARDO] !== false, homegate: result[KEY_HOMEGATE] !== false };
  } catch {
    return { ricardo: true, homegate: true };
  }
}

function isTuttiTab(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return TUTTI_HOSTS.includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

async function refreshCount(): Promise<void> {
  let tab: chrome.tabs.Tab | undefined;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error('no active tab');
    // Rejects on tabs without our content script (non-tutti pages, or tabs
    // open since before the extension was installed or reloaded).
    const response = (await chrome.tabs.sendMessage(tab.id, { type: 'getHiddenCount' })) as
      | CountResponse
      | undefined;
    if (!toggleRicardo.checked && !toggleHomegate.checked) {
      const detected = (response?.bySource?.ricardo ?? 0) + (response?.bySource?.homegate ?? 0);
      countEl.textContent = `${detected} cross-posted listings detected (shown)`;
    } else {
      countEl.textContent = `${response?.count ?? 0} listings hidden on this page`;
    }
  } catch {
    countEl.textContent = isTuttiTab(tab?.url) ? RELOAD_MESSAGE : NOT_TUTTI_MESSAGE;
  }
}

function bind(input: HTMLInputElement, key: string): void {
  input.addEventListener('change', () => {
    void chrome.storage.sync.set({ [key]: input.checked }).then(refreshCount);
  });
}

async function init(): Promise<void> {
  const toggles = await readToggles();
  toggleRicardo.checked = toggles.ricardo;
  toggleHomegate.checked = toggles.homegate;
  bind(toggleRicardo, KEY_RICARDO);
  bind(toggleHomegate, KEY_HOMEGATE);
  await refreshCount();
}

void init();
