const toggle = document.getElementById('toggle') as HTMLInputElement;
const countEl = document.getElementById('count') as HTMLParagraphElement;

const NOT_TUTTI_MESSAGE = 'Open a tutti.ch results page';

async function readEnabled(): Promise<boolean> {
  try {
    const result = await chrome.storage.sync.get('enabled');
    return result.enabled !== false;
  } catch {
    return true;
  }
}

async function refreshCount(): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error('no active tab');
    // Rejects on tabs without our content script (non-tutti pages, or tabs
    // open since before the extension was installed).
    const response = (await chrome.tabs.sendMessage(tab.id, { type: 'getHiddenCount' })) as
      | { count?: number }
      | undefined;
    const count = response?.count ?? 0;
    countEl.textContent = toggle.checked
      ? `${count} Ricardo listings hidden on this page`
      : `${count} Ricardo listings detected (shown)`;
  } catch {
    countEl.textContent = NOT_TUTTI_MESSAGE;
  }
}

async function init(): Promise<void> {
  toggle.checked = await readEnabled();
  toggle.addEventListener('change', () => {
    void chrome.storage.sync.set({ enabled: toggle.checked }).then(refreshCount);
  });
  await refreshCount();
}

void init();
