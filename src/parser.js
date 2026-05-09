// DOM parser for Amazon cart items.
// Extracts product name, brand, ASIN, and raw title from amazon.com/cart

function querySelector(root, ...selectors) {
  for (const selector of selectors) {
    try {
      const el = root.querySelector(selector);
      if (el) return el;
    } catch (e) {
      // Invalid selector syntax, try next
      continue;
    }
  }
  return null;
}

function findCartContainer() {
  const selectors = ['.sc-list-body', '#activeCartViewForm', '#sc-active-cart'];
  const container = querySelector(document, ...selectors);

  if (container) {
    const index = selectors.indexOf(
      selectors.find(sel => document.querySelector(sel) === container)
    );
    if (index > 0) {
      console.log(`[Longevity Helper] Cart container: fallback selector #${index} used (${selectors[index]})`);
    }
  }

  return container;
}

function getItemElements(container) {
  if (!container) return [];

  const items = [];

  // Try to get direct children divs that aren't marked as removed
  const children = container.querySelectorAll(':scope > div');

  for (const child of children) {
    const isRemoved = child.dataset.removed === 'true';
    if (isRemoved) continue;

    // Only include if it looks like a cart item (has product info)
    const hasTitle = child.querySelector('.sc-product-title');
    const hasLink = child.querySelector('a[href*="/dp/"]');

    if (hasTitle || hasLink) {
      items.push(child);
    }
  }

  return items;
}

// Defensive backstop against DOM duplication. The root cause was the title selector
// matching the outer <a class="sc-product-title">, which contains TWO sibling spans
// holding identical text (.a-truncate-full + .a-truncate-cut). extractTitle() now
// targets .a-truncate-full directly, so duplication shouldn't occur — but if Amazon's
// DOM changes and we fall through to a looser fallback selector, this function
// catches duplication patterns: exact half-equality, or truncated-half (where the
// second copy ends with an ellipsis).
function deduplicateName(raw) {
  const str = raw.trim();

  // Case 1: exact half-duplication ("ABCABC" -> "ABC")
  const mid = Math.floor(str.length / 2);
  if (str.slice(0, mid) === str.slice(mid, mid * 2)) {
    return str.slice(0, mid).trim();
  }

  // Case 2: truncated half-duplication ("ABCDEF...ABCD…" -> "ABCDEF...")
  // Find a long enough prefix that also appears starting later in the string.
  // Walk from longest-possible prefix down; the first match is the original full title.
  for (let prefixLen = Math.floor(str.length * 0.6); prefixLen >= 20; prefixLen--) {
    const prefix = str.slice(0, prefixLen);
    // Look for the prefix's first 20 chars repeating later in the string
    const probe = prefix.slice(0, 20);
    const repeatIdx = str.indexOf(probe, prefixLen);
    if (repeatIdx !== -1) {
      // Found a repeat; the original title ends right before the repeat starts
      return str.slice(0, repeatIdx).trim().replace(/[…\s]+$/, '').trim();
    }
  }

  return str;
}

function cleanTitle(text) {
  if (!text) return null;

  // Remove "Opens in a new tab" and similar accessibility text
  text = text.replace(/\s*Opens in a new tab\s*/gi, ' ');
  text = text.replace(/\s*Opens in a new window\s*/gi, ' ');

  // Collapse multiple whitespace into single spaces
  text = text.replace(/\s+/g, ' ').trim();

  // Deduplicate if first half equals second half
  text = deduplicateName(text);

  return text || null;
}

function extractTitle(itemEl) {
  // Amazon's cart DOM holds the title in TWO sibling spans inside .a-truncate:
  //   .a-truncate-full (full text, often offscreen for a11y)
  //   .a-truncate-cut  (visible, possibly truncated with "…")
  // Either may be empty depending on render phase, so iterate and skip empties.
  const selectors = [
    'span.a-truncate-full',
    'span.a-truncate-cut',
    '.sc-product-title h3',
    '.sc-product-title',
    '.sc-product-link span',
    'a[href*="/dp/"] span'
  ];

  for (let i = 0; i < selectors.length; i++) {
    let el;
    try {
      el = itemEl.querySelector(selectors[i]);
    } catch (e) {
      continue;
    }
    if (!el) continue;

    const rawText = el.textContent.trim();
    if (!rawText) continue;

    console.log(`[Parser] Title selector #${i} (${selectors[i]}): "${rawText.slice(0, 80)}"`);
    return cleanTitle(rawText);
  }

  return null;
}

function extractImageUrl(itemEl) {
  // Amazon renders a per-row product thumbnail; selectors ordered most-specific first.
  const selectors = [
    '.sc-product-image img',
    'img.sc-product-image',
    '[data-feature-id="item-image"] img',
    'a[href*="/dp/"] img'
  ];

  for (const sel of selectors) {
    let el;
    try {
      el = itemEl.querySelector(sel);
    } catch (e) {
      continue;
    }
    if (!el) continue;
    const src = el.currentSrc || el.src || el.getAttribute('data-src') || el.getAttribute('src');
    if (src && /^https?:/.test(src)) return src;
  }

  return null;
}

function extractAsin(itemEl) {
  // Try to parse from product link href
  const linkEl = querySelector(itemEl, '.sc-product-link', 'a[href*="/dp/"]');

  if (linkEl && linkEl.href) {
    const match = linkEl.href.match(/\/dp\/([A-Z0-9]{10})/);
    if (match) return match[1];
  }

  // Fallback: check dataset
  if (itemEl.dataset.asin) {
    return itemEl.dataset.asin;
  }

  return null;
}

function extractBrand(title) {
  if (!title || title.length === 0) return null;

  // Pattern: "{Number/Code} by {Brand Name}, ..." (e.g., "365 by Whole Foods Market, ...")
  const byBrandMatch = title.match(/^[\w\d]+\s+by\s+([A-Z][A-Za-z0-9&\-\s]+?)(?:,|$)/);
  if (byBrandMatch) {
    return byBrandMatch[1].trim();
  }

  // Reject common product descriptors that aren't brands
  const notBrands = /^(yellow|red|blue|green|orange|purple|white|black|brown|pink|organic|natural|fresh|premium|pure|real)\b/i;
  if (notBrands.test(title)) {
    return 'Generic';
  }

  // Look for ALL-CAPS brand names (e.g., "NYX", "YETI")
  const allCapsMatch = title.match(/^([A-Z][A-Z0-9\-&]+)\b/);
  if (allCapsMatch && allCapsMatch[1].length > 2) {
    return allCapsMatch[1];
  }

  // Look for CamelCase brand names (e.g., "CeraVe")
  const camelMatch = title.match(/^([A-Z][a-z]+(?:[A-Z][a-z]*)+)\b/);
  if (camelMatch) {
    return camelMatch[1];
  }

  // Look for multi-word brands (e.g., "Whole Foods")
  const multiCapMatch = title.match(/^([A-Z][a-z]+)\s+([A-Z][a-z]+)\b/);
  if (multiCapMatch && multiCapMatch[1].length > 2) {
    return multiCapMatch[1];
  }

  // Unbranded items (e.g., produce): default to Generic so downstream code knows it's not unset
  return 'Generic';
}

function parseCartItems() {
  const container = findCartContainer();

  if (!container) {
    console.log('[Longevity Helper] Cart container not found. Page may not be amazon.com/cart.');
    return [];
  }

  const itemElements = getItemElements(container);

  if (itemElements.length === 0) {
    console.log('[Longevity Helper] No cart items found.');
    return [];
  }

  const items = [];

  for (const itemEl of itemElements) {
    const title = extractTitle(itemEl);
    const asin = extractAsin(itemEl);
    const imageUrl = extractImageUrl(itemEl);

    if (!title) continue; // Skip if no title extracted

    // Apply deduplication explicitly to both name and rawTitle
    // to ensure the duplication bug is mitigated regardless of source
    const dedupedName = deduplicateName(title);
    const dedupedRaw = deduplicateName(title);
    const brand = extractBrand(dedupedName);

    items.push({
      name: dedupedName,
      brand,
      asin,
      imageUrl,
      rawTitle: dedupedRaw
    });
  }

  console.log(`[Longevity Helper] Parsed ${items.length} cart items.`);
  if (items.length > 0) {
    console.log('[Longevity Helper] Items:', items);
  }

  return items;
}
