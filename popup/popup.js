// Popup script — reads chrome.storage.local and renders the appropriate state.

const STATE_IDS = ['state-not-cart', 'state-idle', 'state-loading', 'state-clean', 'state-flagged'];

// Latest scannedAt from storage; updated in render(). Read by the timestamp
// ticker so the relative time stays current without a full re-render.
let lastScannedAt = null;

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

function buildCard(item, cachedAlts) {
  const card = el('div', 'flag-card');

  // Prefer the actual <img src> scraped from the cart row; the legacy
  // /images/P/{ASIN}.01._SX200_.jpg URL only resolves for some ASINs (originally
  // a books-era pattern) so we fall back to it only when the scraped URL is missing.
  const imgSrc = item.imageUrl
    || (item.asin && `https://images-na.ssl-images-amazon.com/images/P/${item.asin}.01._SX200_.jpg`);
  if (imgSrc) {
    const img = document.createElement('img');
    img.className = 'product-thumb';
    img.src = imgSrc;
    img.alt = '';
    img.addEventListener('error', () => { img.style.display = 'none'; });
    card.appendChild(img);
  }

  card.appendChild(el('div', 'product-name', item.productName));

  for (const flag of item.flags) {
    const block = el('div', 'flag-block');
    block.appendChild(el('span', 'category-tag', flag.category));
    block.appendChild(el('div', 'reason', flag.reason));
    block.appendChild(el('div', 'source', `Source: ${flag.source}`));
    card.appendChild(block);
  }

  const btn = el('button', 'alt-btn', 'See healthier alternatives');
  btn.type = 'button';
  const listEl = el('div', 'alt-list');
  const errEl = el('div', 'alt-error hidden', "Couldn't load alternatives");
  card.appendChild(btn);
  card.appendChild(listEl);
  card.appendChild(errEl);

  // Only honor cache entries with the bullets shape; pre-schema-change entries
  // (when alts had a `reason` string) would render as nothing AND still hide
  // the button, leaving the user with no alternatives and no way to fetch.
  const validCachedAlts = cachedAlts?.filter(a => Array.isArray(a.bullets) && a.bullets.length);
  if (validCachedAlts && validCachedAlts.length) {
    renderAlternatives(listEl, validCachedAlts);
    btn.classList.add('hidden');
  }

  btn.addEventListener('click', () => loadAlternatives(item, btn, listEl, errEl));

  return card;
}

function renderAlternatives(listEl, alts) {
  listEl.replaceChildren();
  for (const alt of alts) {
    if (!Array.isArray(alt.bullets) || alt.bullets.length === 0) continue;
    const altCard = el('div', 'alt-card');
    altCard.appendChild(el('div', 'alt-name', alt.name));

    const ul = document.createElement('ul');
    ul.className = 'alt-reason';
    for (const b of alt.bullets) {
      const li = document.createElement('li');
      li.textContent = b;
      ul.appendChild(li);
    }
    altCard.appendChild(ul);

    const link = document.createElement('a');
    link.className = 'alt-shop';
    link.target = '_blank';
    link.rel = 'noopener';
    link.href = `https://www.amazon.com/s?k=${encodeURIComponent(alt.name)}`;
    link.textContent = 'Shop on Amazon →';
    altCard.appendChild(link);
    listEl.appendChild(altCard);
  }
}

let alternativesScriptsLoading = null;
function ensureAlternativesScripts() {
  if (typeof fetchAlternatives === 'function') return Promise.resolve();
  if (alternativesScriptsLoading) return alternativesScriptsLoading;

  alternativesScriptsLoading = new Promise((resolve, reject) => {
    const inject = (src) => new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => res();
      s.onerror = () => rej(new Error(`failed to load ${src}`));
      document.head.appendChild(s);
    });
    inject('../config.js')
      .then(() => inject('../src/gemini.js'))
      .then(resolve)
      .catch(reject);
  });
  return alternativesScriptsLoading;
}

async function loadAlternatives(item, btn, listEl, errEl) {
  errEl.classList.add('hidden');
  btn.disabled = true;
  btn.textContent = 'Loading…';

  try {
    await ensureAlternativesScripts();
  } catch (err) {
    console.warn('[Popup] failed to load gemini scripts:', err);
    errEl.classList.remove('hidden');
    btn.disabled = false;
    btn.textContent = 'See healthier alternatives';
    return;
  }

  if (typeof fetchAlternatives !== 'function') {
    console.warn('[Popup] fetchAlternatives not available after script load');
    errEl.classList.remove('hidden');
    btn.disabled = false;
    btn.textContent = 'See healthier alternatives';
    return;
  }

  const flagCategory = item.flags?.[0]?.category || '';
  const alts = await fetchAlternatives(item.productName, flagCategory);

  if (!alts || !alts.length) {
    errEl.classList.remove('hidden');
    btn.disabled = false;
    btn.textContent = 'See healthier alternatives';
    return;
  }

  renderAlternatives(listEl, alts);
  btn.classList.add('hidden');

  try {
    const { longevityHelperAlternatives } = await chrome.storage.local.get('longevityHelperAlternatives');
    const next = longevityHelperAlternatives || {};
    next[item.productName] = {
      fetchedAt: Date.now(),
      flagCategory,
      alternatives: alts
    };
    await chrome.storage.local.set({ longevityHelperAlternatives: next });
  } catch (err) {
    console.warn('[Popup] failed to persist alternatives:', err);
  }
}

function renderFlaggedCards(items, cache) {
  const list = document.getElementById('flag-list');
  list.replaceChildren();
  for (const item of items) {
    const cached = cache?.[item.productName]?.alternatives;
    list.appendChild(buildCard(item, cached));
  }
}

function setHeadlineCount(n) {
  const word = n === 1 ? 'item' : 'items';
  document.getElementById('flagged-headline').textContent =
    `Cart reviewed. ${n} ${word} worth a look.`;
}

function formatRelativeTime(scannedAt) {
  if (typeof scannedAt !== 'number') return '';
  const elapsed = Date.now() - scannedAt;
  if (elapsed < 30_000) return 'Scanned just now';
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return 'Scanned 1m ago';
  if (minutes < 60) return `Scanned ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Scanned ${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `Scanned ${days}d ago`;
}

function updateRescanStamps(scannedAt) {
  const text = formatRelativeTime(scannedAt);
  document.querySelectorAll('.rescan-stamp').forEach(el => { el.textContent = text; });
}

async function render() {
  try {
    const { longevityHelper, longevityHelperAlternatives } = await chrome.storage.local.get(['longevityHelper', 'longevityHelperAlternatives']);
    console.log('[Popup] render() longevityHelper =', longevityHelper);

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
        lastScannedAt = longevityHelper.scannedAt;
        updateRescanStamps(longevityHelper.scannedAt);
        if (!Array.isArray(longevityHelper.flaggedItems) || longevityHelper.flaggedItems.length === 0) {
          showState('clean');
        } else {
          renderFlaggedCards(longevityHelper.flaggedItems, longevityHelperAlternatives);
          setHeadlineCount(longevityHelper.flaggedItems.length);
          // Reset why-section to hidden every render
          document.getElementById('why-section').classList.add('hidden');
          showState('flagged');
        }
        return;
      default:
        showState('idle');
    }
  } catch (err) {
    console.error('[Popup] render() failed:', err);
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
  // Safety baseline: show something immediately so the panel is never blank
  // even if a later async step throws.
  showState('loading');

  try {
    document.getElementById('btn-dismiss').addEventListener('click', () => { window.close(); });
    document.getElementById('btn-why').addEventListener('click', () => {
      document.getElementById('why-section').classList.toggle('hidden');
    });
    document.querySelectorAll('.rescan-btn').forEach(btn => {
      btn.addEventListener('click', () => requestRescan());
    });

    setInterval(() => {
      if (typeof lastScannedAt === 'number') updateRescanStamps(lastScannedAt);
    }, 30_000);

    const { panelIsCart } = await chrome.storage.local.get('panelIsCart');
    if (panelIsCart !== true) {
      showState('not-cart');
      return;
    }

    render();
  } catch (err) {
    console.error('[Popup] DOMContentLoaded failed:', err);
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;

  // `longevityHelperAlternatives` is mutated per-card by loadAlternatives, which
  // already updates the DOM directly. A full re-render here would tear down the
  // freshly-rendered alt cards and rebuild them from cache — wasteful at best,
  // visibly disruptive if the rebuild ever lands across a paint. This guard
  // bails on alt-only writes even if the outer filter below is later broadened.
  const changedKeys = Object.keys(changes);
  if (changedKeys.length === 1 && changedKeys[0] === 'longevityHelperAlternatives') return;

  if (!changes.longevityHelper) return;
  render();
});
