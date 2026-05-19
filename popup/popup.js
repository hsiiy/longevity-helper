// Popup script — reads chrome.storage.local and renders the appropriate state.

const STATE_IDS = ['state-not-cart', 'state-idle', 'state-loading', 'state-clean', 'state-flagged', 'state-rubric'];

// Latest scannedAt from storage; updated in render(). Read by the timestamp
// ticker so the relative time stays current without a full re-render.
let lastScannedAt = null;

// Preserved scroll position of state-flagged so returning from the rubric
// view via "← Back to cart" lands the user where they left off.
let savedCartScroll = 0;

// Canonical rubric — must match the 6 categories produced by src/flagging.js.
// `match` is the substring used to map a flag.category back to a rule id.
const RUBRIC = [
  { id: 'sugar',  match: 'added sugar',            label: 'Added sugar',
    why: 'Drives insulin resistance and accelerates glycation.',
    threshold: '> 5g per serving' },
  { id: 'seed',   match: 'seed',                   label: 'Seed & vegetable oils',
    why: 'High omega-6 load promotes systemic inflammation.',
    threshold: 'Any amount in ingredients' },
  { id: 'upf',    match: 'ultra-processed',        label: 'Ultra-processed',
    why: 'Disrupts gut microbiome; linked with earlier all-cause mortality.',
    threshold: 'NOVA group 4 or > 5 additives' },
  { id: 'pres',   match: 'preservative',           label: 'Artificial preservatives',
    why: 'Linked to gut dysbiosis and immune disruption.',
    threshold: 'Any amount in ingredients' },
  { id: 'sodium', match: 'sodium',                 label: 'High sodium',
    why: 'Raises blood pressure; kidneys carry the burden over decades.',
    threshold: '> 600mg per serving' },
  { id: 'grain',  match: 'refined grain',          label: 'Refined grains',
    why: 'Rapid glucose spike with near-zero fiber or micronutrients.',
    threshold: 'Enriched/white flour as primary ingredient' },
];

function flagCategoryToRuleId(category) {
  if (!category) return null;
  const lc = category.toLowerCase();
  const hit = RUBRIC.find(r => lc.includes(r.match));
  return hit ? hit.id : null;
}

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

  const top = el('div', 'flag-card-top');

  // Prefer the actual <img src> scraped from the cart row; the legacy
  // /images/P/{ASIN}.01._SX200_.jpg URL only resolves for some ASINs (originally
  // a books-era pattern) so we fall back to it only when the scraped URL is missing.
  const imgSrc = item.imageUrl
    || (item.asin && `https://images-na.ssl-images-amazon.com/images/P/${item.asin}.01._SX200_.jpg`);
  const media = el('div', 'flag-card-media');
  if (imgSrc) {
    const img = document.createElement('img');
    img.className = 'product-thumb';
    img.src = imgSrc;
    img.alt = '';
    img.addEventListener('error', () => { img.style.display = 'none'; });
    media.appendChild(img);
  }
  top.appendChild(media);

  const main = el('div', 'flag-card-main');
  main.appendChild(el('div', 'product-name', item.productName));

  const blocks = el('div', 'flag-blocks');
  for (const flag of item.flags) {
    const block = el('div', 'flag-block');
    const tag = el('button', 'category-tag', flag.category);
    tag.type = 'button';
    const ruleId = flagCategoryToRuleId(flag.category);
    if (ruleId) {
      tag.addEventListener('click', () => navigateToRubric(ruleId));
    }
    block.appendChild(tag);
    block.appendChild(el('span', 'reason', flag.reason));
    blocks.appendChild(block);
  }
  main.appendChild(blocks);
  top.appendChild(main);

  if (item.riskLevel) {
    top.appendChild(el('span', `risk-badge risk-${item.riskLevel.toLowerCase()}`, item.riskLevel.toLowerCase()));
  }

  card.appendChild(top);

  const btn = el('button', 'alt-btn', null);
  btn.type = 'button';
  const label = el('span', 'alt-btn-label', null);
  label.insertAdjacentHTML('beforeend', '<span class="alt-btn-spark" aria-hidden="true">✦</span>');
  label.appendChild(el('span', 'alt-btn-text', 'See clean alternatives'));
  btn.appendChild(label);
  btn.insertAdjacentHTML('beforeend',
    '<svg class="alt-chev" width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">' +
    '<path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>'
  );

  const listEl = el('div', 'alt-list hidden');
  const errEl = el('div', 'alt-error hidden', "Couldn't load alternatives");
  card.appendChild(btn);
  card.appendChild(listEl);
  card.appendChild(errEl);

  // Only honor cache entries with the current single-bullet shape; older entries
  // (when alts had bullets[] or a reason string) would silently render nothing,
  // making the toggle a no-op.
  const validCachedAlts = cachedAlts?.filter(a => typeof a.bullet === 'string' && a.bullet);
  if (validCachedAlts && validCachedAlts.length) {
    renderAlternatives(listEl, validCachedAlts);
    label.querySelector('.alt-btn-text').textContent = `See ${validCachedAlts.length} clean alternative${validCachedAlts.length !== 1 ? 's' : ''}`;
    // Stays collapsed by default; user clicks to expand.
  }

  btn.addEventListener('click', () => {
    if (listEl.children.length > 0) {
      listEl.classList.toggle('hidden');
      const open = !listEl.classList.contains('hidden');
      label.querySelector('.alt-btn-text').textContent = open
        ? 'Hide alternatives'
        : `See ${listEl.children.length} clean alternative${listEl.children.length !== 1 ? 's' : ''}`;
    } else {
      loadAlternatives(item, btn, listEl, errEl);
    }
  });

  return card;
}

function renderAlternatives(listEl, alts) {
  listEl.replaceChildren();
  for (const alt of alts) {
    if (typeof alt.bullet !== 'string' || !alt.bullet) continue;
    const altCard = el('div', 'alt-card');

    const content = el('div', 'alt-content');
    content.appendChild(el('div', 'alt-name', alt.name));

    const reason = el('div', 'alt-reason', null);
    reason.insertAdjacentHTML('beforeend', '<span class="alt-reason-spark" aria-hidden="true">✦</span>');
    reason.appendChild(el('span', null, alt.bullet));
    content.appendChild(reason);

    altCard.appendChild(content);

    const link = document.createElement('a');
    link.className = 'alt-shop';
    link.target = '_blank';
    link.rel = 'noopener';
    link.href = `https://www.amazon.com/s?k=${encodeURIComponent(alt.name)}`;
    link.textContent = 'Shop ↗';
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
  const textEl = btn.querySelector('.alt-btn-text');
  textEl.textContent = 'Loading…';

  const reset = (count) => {
    btn.disabled = false;
    textEl.textContent = count != null
      ? `See ${count} clean alternative${count !== 1 ? 's' : ''}`
      : 'See clean alternatives';
  };

  try {
    await ensureAlternativesScripts();
  } catch (err) {
    console.warn('[Popup] failed to load gemini scripts:', err);
    errEl.classList.remove('hidden');
    reset();
    return;
  }

  if (typeof fetchAlternatives !== 'function') {
    console.warn('[Popup] fetchAlternatives not available after script load');
    errEl.classList.remove('hidden');
    reset();
    return;
  }

  const flagCategory = item.flags?.[0]?.category || '';
  const alts = await fetchAlternatives(item.productName, flagCategory);

  if (!alts || !alts.length) {
    errEl.classList.remove('hidden');
    reset();
    return;
  }

  renderAlternatives(listEl, alts);
  listEl.classList.remove('hidden');
  textEl.textContent = 'Hide alternatives';
  btn.disabled = false;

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

const NUMBER_WORDS = {
  1: 'One', 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five',
  6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine',
};

function setHeadlineCount(n) {
  const num = NUMBER_WORDS[n] || String(n);
  const word = n === 1 ? 'thing' : 'things';
  // Hardcoded line break mirrors the design — "{N} {things} / worth a second look."
  const headline = document.getElementById('flagged-headline');
  headline.replaceChildren();
  headline.append(`${num} ${word}`);
  headline.appendChild(document.createElement('br'));
  headline.append('worth a second look.');
}

function setRiskSummary(items) {
  const target = document.getElementById('status-counts');
  if (!target) return;

  const counts = { Severe: 0, High: 0, Moderate: 0 };
  for (const item of items) {
    if (counts.hasOwnProperty(item.riskLevel)) counts[item.riskLevel]++;
  }

  target.replaceChildren();
  ['Severe', 'High', 'Moderate'].forEach(level => {
    if (counts[level] === 0) return;
    const lc = level.toLowerCase();
    const seg = el('span', 'status-count');
    seg.appendChild(el('span', `status-dot status-dot-${lc}`));
    seg.appendChild(document.createTextNode(`${counts[level]} `));
    seg.appendChild(el('span', 'status-count-label', lc));
    target.appendChild(seg);
  });
}

// Short form ("1m ago") — used in the hero eyebrow next to "CART REVIEW ·".
function formatRelativeShort(scannedAt) {
  if (typeof scannedAt !== 'number') return '';
  const elapsed = Date.now() - scannedAt;
  if (elapsed < 30_000) return 'just now';
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return '1m ago';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function updateRescanStamps(scannedAt) {
  const short = formatRelativeShort(scannedAt);
  document.querySelectorAll('.rescan-stamp').forEach(stamp => {
    // The clean-state stamp lives standalone under a "Re-analyze cart" CTA,
    // so a bare "1m ago" reads orphaned. Prefix with "Last scanned" there;
    // the eyebrow stamp already has "CART REVIEW ·" context.
    stamp.textContent = stamp.classList.contains('rescan-stamp-clean')
      ? (short ? `Last scanned ${short}` : '')
      : short;
  });
}

/* ------ RUBRIC RENDERING + NAVIGATION ------ */

function renderRubric(anchorId) {
  const container = document.getElementById('rubric-rules');
  container.replaceChildren();

  RUBRIC.forEach((rule, i) => {
    const row = el('div', 'rule-row');
    row.id = `rule-${rule.id}`;
    if (rule.id === anchorId) row.classList.add('anchored');

    row.appendChild(el('div', 'rule-numeral', String(i + 1).padStart(2, '0')));

    const body = el('div', 'rule-body');
    body.appendChild(el('div', 'rule-title', rule.label));
    body.appendChild(el('div', 'rule-why', rule.why));

    const threshold = el('div', 'rule-threshold');
    threshold.appendChild(el('span', 'rule-threshold-label', 'Flags when'));
    threshold.appendChild(el('span', 'rule-threshold-value', rule.threshold));
    body.appendChild(threshold);

    row.appendChild(body);
    container.appendChild(row);
  });
}

function navigateToRubric(anchorId = null) {
  // Save scroll inside the iframe scrolling element so we can restore it
  // when the user goes back. Both html and body can be the scroller depending
  // on layout — read whichever is non-zero.
  savedCartScroll = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;

  renderRubric(anchorId);
  showState('rubric');
  window.scrollTo(0, 0);

  if (anchorId) {
    // Wait one frame so layout has settled before scrolling the anchored row
    // into view; "start" leaves it near the top of the panel.
    requestAnimationFrame(() => {
      const row = document.getElementById(`rule-${anchorId}`);
      if (row) row.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}

function navigateToCart() {
  showState('flagged');
  // Restore scroll on the next frame so the layout is in place.
  requestAnimationFrame(() => window.scrollTo(0, savedCartScroll));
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
          setRiskSummary(longevityHelper.flaggedItems);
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
    document.getElementById('btn-view-rubric').addEventListener('click', () => navigateToRubric(null));
    document.getElementById('btn-back-to-cart').addEventListener('click', () => navigateToCart());
    document.querySelectorAll('.rescan-link, .rescan-btn').forEach(btn => {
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
  // Stay on the rubric view if the user is reading it when storage updates;
  // otherwise re-render the cart view.
  if (!document.getElementById('state-rubric').classList.contains('hidden')) return;
  render();
});
