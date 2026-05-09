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
      name:    { type: 'string' },
      bullets: { type: 'array', items: { type: 'string' } }
    },
    required: ['name', 'bullets']
  }
};

function buildAlternativesRequestBody(productName, flagCategory) {
  const promptText = `You recommend healthier grocery alternatives. Suggest 2-3 specific real products sold on Amazon (real brand names, not generic descriptions) in the same product category as the flagged item (cooking oil → cooking oil, cookie → cookie, soda → soda).

Each suggestion should AVOID ALL of these issues:
1. Added sugar > 5g per serving
2. Seed/refined vegetable oils: canola, rapeseed, soybean (soy/soya), sunflower, corn, cottonseed, safflower
3. Ultra-processed: NOVA group 4, OR more than 5 food additives/emulsifiers
4. Artificial preservatives: benzoic acid / sodium benzoate / potassium benzoate / calcium benzoate (E210–E213), BHA, BHT, sodium propionate, calcium propionate
5. Sodium > 600 mg per serving
6. Refined grains: enriched flour, bleached flour, white rice, refined flour

Prefer products that pass ALL six rules. If no realistic option in this category passes every rule, pick the closest available and explicitly call out the remaining tradeoff in the bullets (e.g. "still has ~6g added sugar, but no seed oils or preservatives"). Be honest — never claim a product is perfect when it isn't.

Flagged product: "${productName}"
Primary issue: "${flagCategory}"

Return ONLY a JSON array of 2-3 objects, each with:
- "name": specific product name including brand (e.g. "Primal Kitchen Avocado Oil")
- "bullets": array of 2-3 short bullets (each 6-12 words, no trailing periods). Focus on what makes it better and any remaining tradeoff. No fluff.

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

// Keyed by flag category — matches the categories produced by src/flagging.js
// and the mocks in content.js. The first key found in flagCategory wins; default
// is the seed-oils set so we always have something to show.
const MOCK_ALTERNATIVES_BY_CATEGORY = {
  'Seed oils': [
    {
      name: 'Primal Kitchen Avocado Oil',
      bullets: [
        'Pure avocado oil, no seed oils',
        'Single ingredient — clean label',
        'High smoke point for cooking'
      ]
    },
    {
      name: 'California Olive Ranch Extra Virgin Olive Oil',
      bullets: [
        '100% olive oil, no canola or soybean blend',
        'Cold-pressed, no refining solvents'
      ]
    },
    {
      name: 'Bragg Organic Extra Virgin Coconut Oil',
      bullets: [
        'Single-ingredient coconut oil',
        'Stable saturated fat — no PUFA seed oils'
      ]
    }
  ],
  'High added sugar': [
    {
      name: 'Olipop Vintage Cola',
      bullets: [
        '2g added sugar per can vs ~39g in regular cola',
        'No HFCS, no artificial sweeteners',
        'Adds prebiotic fiber'
      ]
    },
    {
      name: 'Spindrift Sparkling Water — Lemon',
      bullets: [
        'Zero added sugar, just real fruit juice',
        'No sweeteners or preservatives'
      ]
    },
    {
      name: "Hu Kitchen Dark Chocolate Cookies",
      bullets: [
        '~3g added sugar per cookie',
        'No refined flour, no seed oils',
        'Still has some sugar — eat sparingly'
      ]
    }
  ],
  'Ultra-processed': [
    {
      name: 'Simple Mills Almond Flour Crackers',
      bullets: [
        'Short ingredient list, no emulsifiers',
        'Almond flour base — not refined wheat',
        'NOVA group 3, not 4'
      ]
    },
    {
      name: "Mary's Gone Crackers Original",
      bullets: [
        'Whole grains and seeds only',
        'No additives or artificial preservatives'
      ]
    }
  ],
  'Refined grains': [
    {
      name: "Bob's Red Mill Organic Steel Cut Oats",
      bullets: [
        'Whole-grain oats, minimally processed',
        'No enriched or bleached flour'
      ]
    },
    {
      name: 'Lundberg Organic Brown Basmati Rice',
      bullets: [
        'Whole-grain brown rice, bran intact',
        'Replaces white/refined rice 1:1'
      ]
    }
  ],
  'Artificial preservatives': [
    {
      name: 'Applegate Naturals Uncured Turkey Slices',
      bullets: [
        'No sodium benzoate or BHA/BHT',
        'No nitrates or artificial preservatives'
      ]
    },
    {
      name: "Dave's Killer Bread 21 Whole Grains",
      bullets: [
        'No calcium propionate preservative',
        'Whole grains, no refined flour'
      ]
    }
  ],
  'High sodium': [
    {
      name: 'Pacific Foods Low Sodium Chicken Broth',
      bullets: [
        '~70mg sodium per serving vs ~600+',
        'Organic, no MSG or additives'
      ]
    },
    {
      name: 'Eden Foods No-Salt-Added Black Beans',
      bullets: [
        'Zero added sodium',
        'BPA-free can, kombu for digestibility'
      ]
    }
  ]
};

function pickMockAlternatives(flagCategory) {
  const cat = flagCategory || '';
  for (const key of Object.keys(MOCK_ALTERNATIVES_BY_CATEGORY)) {
    if (cat.toLowerCase().includes(key.toLowerCase())) {
      return MOCK_ALTERNATIVES_BY_CATEGORY[key];
    }
  }
  return MOCK_ALTERNATIVES_BY_CATEGORY['Seed oils'];
}

async function fetchAlternatives(productName, flagCategory) {
  if (!productName) return null;

  if (typeof MOCK_MODE !== 'undefined' && MOCK_MODE) {
    console.log(`[Gemini] MOCK_MODE on — returning mock alternatives for "${flagCategory}".`);
    return pickMockAlternatives(flagCategory);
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
    .filter(x => x && typeof x.name === 'string' && x.name.trim() && Array.isArray(x.bullets))
    .map(x => ({
      name: x.name.trim(),
      bullets: x.bullets
        .map(b => String(b).trim().replace(/\.+$/, ''))
        .filter(Boolean)
        .slice(0, 3)
    }))
    .filter(x => x.bullets.length > 0)
    .slice(0, 3);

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
