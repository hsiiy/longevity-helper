// Popup script — reads chrome.storage.local and renders the appropriate state.

const STATE_IDS = ['state-idle', 'state-loading', 'state-clean', 'state-flagged'];

function hideAllStates() {
  for (const id of STATE_IDS) {
    document.getElementById(id).classList.add('hidden');
  }
}

function showState(name) {
  hideAllStates();
  document.getElementById(`state-${name}`).classList.remove('hidden');
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function buildCard(item) {
  const card = el('div', 'flag-card');
  card.appendChild(el('div', 'product-name', item.productName));

  for (const flag of item.flags) {
    const block = el('div', 'flag-block');
    block.appendChild(el('span', 'category-tag', flag.category));
    block.appendChild(el('div', 'reason', flag.reason));
    block.appendChild(el('div', 'source', `Source: ${flag.source}`));
    card.appendChild(block);
  }

  return card;
}

function renderFlaggedCards(items) {
  const list = document.getElementById('flag-list');
  list.replaceChildren();
  for (const item of items) {
    list.appendChild(buildCard(item));
  }
}

function setHeadlineCount(n) {
  const word = n === 1 ? 'item' : 'items';
  document.getElementById('flagged-headline').textContent =
    `Cart reviewed. ${n} ${word} worth a look.`;
}

async function render() {
  const { longevityHelper } = await chrome.storage.local.get('longevityHelper');

  if (!longevityHelper) {
    showState('idle');
    return;
  }

  switch (longevityHelper.status) {
    case 'loading':
      showState('loading');
      return;
    case 'error':
      showState('idle');
      return;
    case 'done':
      if (longevityHelper.flaggedItems.length === 0) {
        showState('clean');
      } else {
        renderFlaggedCards(longevityHelper.flaggedItems);
        setHeadlineCount(longevityHelper.flaggedItems.length);
        // Reset why-section to hidden every render
        document.getElementById('why-section').classList.add('hidden');
        showState('flagged');
      }
      return;
    default:
      showState('idle');
  }
}

// When the popup opens, ask the cart tab's content script to re-run the pipeline.
// Necessary because Amazon updates the cart DOM via AJAX without a page reload,
// so the content script's initial run produces stale data after cart changes.
async function requestRescan() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (!tab || !tab.url) return;
    if (!/amazon\.com\/(gp\/)?cart/.test(tab.url)) return; // only on cart pages
    await chrome.tabs.sendMessage(tab.id, { type: 'rescan' });
  } catch (err) {
    // Content script may not be loaded yet, or tab isn't a cart page — silent.
    console.log('[Popup] rescan skipped:', err?.message || err);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  render();

  // If a scan isn't already running, kick off a fresh one so the popup
  // reflects the current cart, not the cart at last page load.
  const { longevityHelper } = await chrome.storage.local.get('longevityHelper');
  if (longevityHelper?.status !== 'loading') {
    requestRescan();
  }

  document.getElementById('btn-why').addEventListener('click', () => {
    document.getElementById('why-section').classList.toggle('hidden');
  });

  document.getElementById('btn-dismiss').addEventListener('click', () => {
    window.close();
  });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.longevityHelper) {
    render();
  }
});
