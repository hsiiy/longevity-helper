// Open Food Facts API module.
// Takes parser cart items, returns normalised ProductData (or null on no-match/error).

const OFF_SEARCH_URL = 'https://world.openfoodfacts.org/cgi/search.pl';
const OFF_FIELDS = 'product_name,code,brands,ingredients_text,nutriments,additives_tags,nova_group';

function cleanQuery(rawTitle) {
  if (!rawTitle) return '';

  let q = rawTitle;
  q = q.replace(/\([^)]*\)/g, ' ');
  q = q.replace(/\b\d+(\.\d+)?\s*(oz|fl\s*oz|lb|lbs|g|kg|ml|l|count|ct|pack|pk)\b/gi, ' ');
  q = q.replace(/\b\d+\s+(each|count|pack|pieces?|pcs?)\b/gi, ' ');
  q = q.replace(/\b(organic|non-gmo|gluten[\s-]free|kosher|usda|certified|natural|premium|original|classic|pack of \d+)\b/gi, ' ');

  // Split on commas and drop chunks that look like brand-prefix junk:
  //   "365 by Whole Foods Market"  → starts with digits
  //   "by Brand Name"              → starts with "by"
  //   "1 Each", "12 oz"            → numeric size remnants
  // The remaining chunks contain the actual product noun.
  const chunks = q.split(',').map(c => c.trim()).filter(c => {
    if (!c) return false;
    if (/^\d/.test(c)) return false;
    if (/^by\b/i.test(c)) return false;
    return true;
  });
  q = chunks.join(' ');

  q = q.replace(/[\-–—&]/g, ' ');
  q = q.replace(/\s+/g, ' ').trim();

  return q.split(' ').slice(0, 5).join(' ');
}

async function queryOFF(cleanedQuery) {
  if (!cleanedQuery) return null;

  const url = `${OFF_SEARCH_URL}?search_terms=${encodeURIComponent(cleanedQuery)}&search_simple=1&action=process&json=1&page_size=3&fields=${OFF_FIELDS}`;

  // Route through the background service worker. Content-script fetches from
  // amazon.com origin get 503'd by OFF without CORS headers; background runs
  // from the extension origin and works normally.
  let result;
  try {
    result = await chrome.runtime.sendMessage({ type: 'fetchJSON', url });
  } catch (err) {
    console.warn('[OFF] message error', err);
    return null;
  }

  if (!result) {
    console.warn('[OFF] no response from background');
    return null;
  }

  if (!result.ok) {
    if (result.status === 503) {
      console.warn('[OFF] rate limit (503)');
    } else if (result.status) {
      console.warn(`[OFF] HTTP ${result.status}`);
    } else {
      console.warn('[OFF] network error', result.error);
    }
    return null;
  }

  return result.data;
}

function tokenize(text) {
  if (!text) return [];
  return text.toLowerCase().split(/[\s,\-–—()&/]+/).filter(t => t.length > 1);
}

function pickBestMatch(products, cleanedQuery) {
  if (!products || products.length === 0) return null;

  const queryTokens = new Set(tokenize(cleanedQuery));
  if (queryTokens.size === 0) return null;

  for (const product of products) {
    const nameTokens = tokenize(product.product_name);
    let overlap = 0;
    for (const t of nameTokens) {
      if (queryTokens.has(t)) overlap++;
    }
    if (overlap >= 2) return product;
  }

  return null;
}

function normaliseProduct(raw) {
  const nutriments = raw.nutriments || {};
  const addedSugarRaw = nutriments['added-sugars_serving'];
  const sodiumRaw = nutriments['sodium_serving'];
  const ingredientsText = raw.ingredients_text || null;
  const additivesTags = raw.additives_tags || [];
  const novaGroup = typeof raw.nova_group === 'number' ? raw.nova_group : null;

  // Reject hollow matches: OFF entries for cosmetics/non-food often match by name
  // but contain no ingredients, no nutrition, no additives, no NOVA group.
  // These are useless for flagging — return null so Gemini can infer instead.
  const hasUsefulData =
    ingredientsText ||
    typeof addedSugarRaw === 'number' ||
    typeof sodiumRaw === 'number' ||
    additivesTags.length > 0 ||
    novaGroup !== null;

  if (!hasUsefulData) return null;

  const brand = raw.brands ? raw.brands.split(',')[0].trim() || null : null;

  return {
    matchedName: raw.product_name || '',
    barcode: raw.code || null,
    brand,
    ingredientsText,
    nutriments: {
      addedSugarPerServing: typeof addedSugarRaw === 'number' ? addedSugarRaw : null,
      sodiumPerServing: typeof sodiumRaw === 'number' ? sodiumRaw * 1000 : null,
    },
    additivesTags,
    novaGroup,
    source: 'open_food_facts'
  };
}

async function fetchOne(cartItem) {
  const cleaned = cleanQuery(cartItem.rawTitle || cartItem.name);
  if (!cleaned) return null;

  const data = await queryOFF(cleaned);
  if (!data) return null;

  if (data.count === 0 || !data.products || data.products.length === 0) {
    return null;
  }

  const match = pickBestMatch(data.products, cleaned);
  if (!match) {
    console.warn(`[OFF] low-confidence: "${cleaned}"`);
    return null;
  }

  const normalised = normaliseProduct(match);
  if (!normalised) {
    console.warn(`[OFF] hollow match (no ingredients/nutrition): "${match.product_name}"`);
    return null;
  }
  return normalised;
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function fetchAllProductData(cartItems) {
  if (!cartItems || cartItems.length === 0) return [];

  // Sequential with 7s gap. OFF's 10 req/min is a sliding window — bursts
  // (even at 1.5s spacing) trigger 503 because the effective burst rate
  // exceeds 10/min. 7s spacing = ~8.5 req/min, comfortably under the limit
  // while still completing a 10-item cart in ~70s.
  const results = [];
  for (let i = 0; i < cartItems.length; i++) {
    if (i > 0) await sleep(7000);
    try {
      results.push(await fetchOne(cartItems[i]));
    } catch (err) {
      console.warn('[OFF] item failed', err);
      results.push(null);
    }
  }
  return results;
}
