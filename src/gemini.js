// Gemini Flash fallback. Triggered when OFF returns null for a cart item.
// Infers ingredients + nutrition from product name + brand, returns ProductData
// in the SAME shape as off-api.js so flagging logic is source-agnostic.
// API key read from CONFIG.GEMINI_API_KEY (config.js, gitignored). Never hardcoded.

const GEMINI_MODEL = 'gemini-3.1-flash-lite-preview';
const GEMINI_FALLBACK_MODEL = 'gemini-2.5-flash-lite';
const GEMINI_FALLBACK_MODEL_2 = 'gemini-2.5-flash';

const GEMINI_SCHEMA = {
  type: 'object',
  properties: {
    is_food:                    { type: 'boolean' },
    product_name:               { type: 'string' },
    brand:                      { type: 'string' },
    ingredients_text:           { type: 'string' },
    added_sugar_per_serving_g:  { type: 'number' },
    sodium_per_serving_mg:      { type: 'number' },
    additives:                  { type: 'array', items: { type: 'string' } },
    nova_group:                 { type: 'integer' }
  },
  required: ['is_food', 'product_name']
};

function buildRequestBody(name, brand) {
  const promptText = `You are a food ingredient analyst. Given a grocery product, infer its likely ingredients and estimate nutritional values per typical serving. If this is NOT a food item (cosmetics, electronics, household, skincare, supplements), set is_food: false and leave other fields empty.

For food items, ALWAYS include numeric values for added_sugar_per_serving_g and sodium_per_serving_mg — use 0 for unprocessed/whole foods that contain none, not undefined. NOVA group must reflect processing level (1 = unprocessed, 4 = ultra-processed).

Product: "${name}"
Brand: "${brand || 'unknown'}"

Return ONLY valid JSON matching the schema. No prose outside the JSON.`;

  return {
    contents: [{ parts: [{ text: promptText }] }],
    generationConfig: {
      response_mime_type: 'application/json',
      temperature: 0.1,
      maxOutputTokens: 1024,
      response_schema: GEMINI_SCHEMA
    }
  };
}

async function callGemini(body, model = GEMINI_MODEL) {
  const apiKey = (typeof CONFIG !== 'undefined' && CONFIG?.GEMINI_API_KEY) || '';
  if (!apiKey) {
    console.warn('[Gemini] missing API key');
    return null;
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const url = `${endpoint}?key=${apiKey}`;

  let result;
  try {
    result = await chrome.runtime.sendMessage({
      type: 'fetchJSON',
      method: 'POST',
      url,
      body
    });
  } catch (err) {
    console.warn('[Gemini] message error', err);
    return null;
  }

  if (!result) {
    console.warn('[Gemini] no response from background');
    return null;
  }

  if (!result.ok) {
    const status = result.status;
    const errStatus = result.error?.error?.status;
    const errMessage = result.error?.error?.message;

    // Fallback chain: 3.1 → 2.5-flash-lite → 2.5-flash
    if (status === 503 && model === GEMINI_MODEL) {
      console.log(`[Gemini] ${model} overloaded (${errMessage || 'high demand'}), trying fallback`);
      return callGemini(body, GEMINI_FALLBACK_MODEL);
    }
    if (status === 503 && model === GEMINI_FALLBACK_MODEL) {
      console.log(`[Gemini] ${model} overloaded (${errMessage || 'high demand'}), trying second fallback`);
      return callGemini(body, GEMINI_FALLBACK_MODEL_2);
    }

    if (status === 429 || errStatus === 'RESOURCE_EXHAUSTED') {
      console.warn(`[Gemini] quota exceeded — ${errMessage || '(no detail)'}`);
    } else if (status === 400 || errStatus === 'INVALID_ARGUMENT') {
      console.warn(`[Gemini] invalid request — ${errMessage || '(no detail)'}`);
    } else if (status === 404) {
      console.warn(`[Gemini] model not found — ${errMessage || '(no detail)'}`);
    } else if (status === 403 || errStatus === 'PERMISSION_DENIED') {
      console.warn(`[Gemini] permission denied — ${errMessage || '(no detail)'}`);
    } else if (status) {
      console.warn(`[Gemini] HTTP ${status} — ${errMessage || JSON.stringify(result.error)}`);
    } else {
      console.warn('[Gemini] network error', result.error);
    }
    return null;
  }

  return result.data;
}

function extractText(data, productName) {
  const candidate = data?.candidates?.[0];
  if (!candidate) {
    console.warn('[Gemini] no candidate in response');
    return null;
  }

  if (candidate.finishReason === 'SAFETY') {
    console.warn(`[Gemini] safety block: "${productName}"`);
    return null;
  }
  if (candidate.finishReason === 'MAX_TOKENS') {
    console.warn(`[Gemini] truncated: "${productName}"`);
    return null;
  }
  if (candidate.finishReason && candidate.finishReason !== 'STOP') {
    console.warn(`[Gemini] unexpected finishReason: ${candidate.finishReason}`);
    return null;
  }

  return candidate.content?.parts?.[0]?.text || null;
}

function normalise(raw, cartItem) {
  if (raw.is_food === false) return null; // non-food, silent skip

  const addedSugar = typeof raw.added_sugar_per_serving_g === 'number'
    ? raw.added_sugar_per_serving_g
    : null;
  const sodium = typeof raw.sodium_per_serving_mg === 'number'
    ? raw.sodium_per_serving_mg
    : null;

  return {
    matchedName: raw.product_name || cartItem.name,
    barcode: null,
    brand: raw.brand || cartItem.brand || null,
    ingredientsText: raw.ingredients_text || null,
    nutriments: {
      addedSugarPerServing: addedSugar,
      sodiumPerServing: sodium,
    },
    additivesTags: Array.isArray(raw.additives) ? raw.additives : [],
    novaGroup: typeof raw.nova_group === 'number' ? raw.nova_group : null,
    source: 'gemini_flash'
  };
}

const ALTERNATIVES_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      name:   { type: 'string' },
      reason: { type: 'string' }
    },
    required: ['name', 'reason']
  }
};

function buildAlternativesRequestBody(productName, flagCategory) {
  const promptText = `You recommend healthier grocery alternatives. Given a flagged product and the issue with it, suggest 2-3 specific real products that:
- Are likely sold on Amazon (real brand names, not generic descriptions)
- Are in the same product category as the flagged item (e.g. cooking oil → cooking oil, granola bar → granola bar)
- Avoid the flagged issue

Flagged product: "${productName}"
Issue: "${flagCategory}"

Return ONLY a JSON array of 2-3 objects, each with:
- "name": specific product name including brand (e.g. "Primal Kitchen Avocado Oil")
- "reason": one short sentence on why it's a better choice with respect to the issue

No prose outside the JSON.`;

  return {
    contents: [{ parts: [{ text: promptText }] }],
    generationConfig: {
      response_mime_type: 'application/json',
      temperature: 0.2,
      maxOutputTokens: 512,
      response_schema: ALTERNATIVES_SCHEMA
    }
  };
}

const MOCK_ALTERNATIVES = [
  { name: 'Primal Kitchen Avocado Oil', reason: 'Pure avocado oil — no seed oils or refined vegetable oils.' },
  { name: 'Chosen Foods 100% Pure Avocado Oil Spray', reason: 'Single-ingredient avocado oil, clean label.' }
];

async function fetchAlternatives(productName, flagCategory) {
  if (!productName) return null;

  if (typeof MOCK_MODE !== 'undefined' && MOCK_MODE) {
    console.log('[Gemini] MOCK_MODE on — returning mock alternatives.');
    return MOCK_ALTERNATIVES;
  }

  const body = buildAlternativesRequestBody(productName, flagCategory || '');
  const data = await callGemini(body);
  if (!data) return null;

  const text = extractText(data, productName);
  if (!text) return null;

  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    console.warn(`[Gemini] alternatives JSON parse failed for "${productName}":`, err);
    return null;
  }

  if (!Array.isArray(raw)) return null;

  const cleaned = raw
    .filter(x => x && typeof x.name === 'string' && typeof x.reason === 'string' && x.name.trim() && x.reason.trim())
    .slice(0, 3)
    .map(x => ({ name: x.name.trim(), reason: x.reason.trim() }));

  return cleaned.length ? cleaned : null;
}

async function inferProductData(cartItem) {
  if (!cartItem?.name) return null;

  const body = buildRequestBody(cartItem.name, cartItem.brand);
  const data = await callGemini(body);
  if (!data) return null;

  const text = extractText(data, cartItem.name);
  if (!text) return null;

  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    console.warn(`[Gemini] JSON parse failed for "${cartItem.name}":`, err);
    return null;
  }

  return normalise(raw, cartItem);
}
