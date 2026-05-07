// Gemini Flash fallback. Triggered when OFF returns null for a cart item.
// Infers ingredients + nutrition from product name + brand, returns ProductData
// in the SAME shape as off-api.js so flagging logic is source-agnostic.
// API key read from CONFIG.GEMINI_API_KEY (config.js, gitignored). Never hardcoded.

// gemini-3.1-flash-lite-preview — preview-tier model. Google can change quota,
// pricing, or deprecate at any time. If it starts 404'ing or hitting quota,
// fall back to 'gemini-2.5-flash-lite' (GA, free tier on this account).
const GEMINI_MODEL = 'gemini-3.1-flash-lite-preview';
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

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

async function callGemini(body) {
  const apiKey = (typeof CONFIG !== 'undefined' && CONFIG?.GEMINI_API_KEY) || '';
  if (!apiKey) {
    console.warn('[Gemini] missing API key');
    return null;
  }

  const url = `${GEMINI_ENDPOINT}?key=${apiKey}`;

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
