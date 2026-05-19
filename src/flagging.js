// Flagging logic — checks one ProductData against the 6 longevity flag categories.
// Pure synchronous function. Source-agnostic: works whether data came from OFF or Gemini.

const SEED_OILS = [
  'canola oil', 'rapeseed oil',
  'soybean oil', 'soya oil', 'soy oil',
  'sunflower oil', 'corn oil',
  'cottonseed oil', 'safflower oil'
];

const REFINED_GRAINS = [
  'enriched flour', 'enriched wheat flour',
  'bleached flour', 'bleached wheat flour',
  'white rice', 'refined flour'
];

const PRESERVATIVES = [
  { eNum: 'en:e210', name: 'benzoic acid' },
  { eNum: 'en:e211', name: 'sodium benzoate' },
  { eNum: 'en:e212', name: 'potassium benzoate' },
  { eNum: 'en:e213', name: 'calcium benzoate' },
  { eNum: 'en:e320', name: 'BHA',  altNames: ['butylated hydroxyanisole'] },
  { eNum: 'en:e321', name: 'BHT',  altNames: ['butylated hydroxytoluene'] },
  { eNum: 'en:e281', name: 'sodium propionate' },
  { eNum: 'en:e282', name: 'calcium propionate' }
];

const SOURCES = {
  sugar:        'Attia (Outlive); Johnson (Blueprint); Longo (Longevity Diet)',
  seedOil:      'Attia (Outlive); Johnson (Blueprint)',
  ultra:        'Longo (Longevity Diet); NOVA framework',
  preservative: 'Johnson (Blueprint)',
  sodium:       'Attia (Outlive)',
  refinedGrain: 'Longo (Longevity Diet); Attia (Outlive)'
};

function containsAny(text, phrases) {
  if (!text) return null;
  const t = text.toLowerCase();
  for (const p of phrases) {
    if (t.includes(p.toLowerCase())) return p;
  }
  return null;
}

function checkHighSugar(data) {
  const grams = data.nutriments?.addedSugarPerServing;
  if (typeof grams !== 'number') return null;
  if (grams <= 5) return null;
  return {
    category: 'High added sugar',
    reason: `Contains ${grams}g of added sugar per serving (threshold: 5g)`,
    source: SOURCES.sugar
  };
}

function checkSeedOils(data) {
  const matched = containsAny(data.ingredientsText, SEED_OILS);
  if (!matched) return null;
  return {
    category: 'Seed / refined vegetable oils',
    reason: `Contains ${matched}, a refined seed oil`,
    source: SOURCES.seedOil
  };
}

function checkUltraProcessed(data) {
  const tags = data.additivesTags || [];
  const novaUltra = data.novaGroup === 4;
  const additiveCountTrigger = tags.length > 5;

  if (!novaUltra && !additiveCountTrigger) return null;

  // Prefer the more concrete additive-count reason when both fire
  const reason = additiveCountTrigger
    ? `Contains ${tags.length} food additives or emulsifiers (threshold: 5)`
    : 'Classified as ultra-processed food (NOVA group 4)';

  return {
    category: 'Ultra-processed ingredients',
    reason,
    source: SOURCES.ultra
  };
}

function matchPreservative(data) {
  const tags = data.additivesTags || [];
  const text = (data.ingredientsText || '').toLowerCase();

  for (const p of PRESERVATIVES) {
    // OFF format: exact E-number tag
    if (tags.includes(p.eNum)) return p.name;

    // Gemini format: name string in tags array (case-insensitive substring)
    const allNames = [p.name, ...(p.altNames || [])].map(n => n.toLowerCase());
    if (tags.some(t => allNames.some(n => t.toLowerCase().includes(n)))) return p.name;

    // Ingredients-text fallback. Use word-boundary regex for short tokens
    // (BHA, BHT) to avoid false positives like "rhubarb".
    const isShort = p.name.length <= 4;
    for (const n of allNames) {
      if (isShort) {
        if (new RegExp(`\\b${n}\\b`, 'i').test(text)) return p.name;
      } else if (text.includes(n)) {
        return p.name;
      }
    }
  }

  return null;
}

function checkArtificialPreservatives(data) {
  const matched = matchPreservative(data);
  if (!matched) return null;
  return {
    category: 'Artificial preservatives',
    reason: `Contains ${matched}, an artificial preservative`,
    source: SOURCES.preservative
  };
}

function checkHighSodium(data) {
  const mg = data.nutriments?.sodiumPerServing;
  if (typeof mg !== 'number') return null;
  if (mg <= 600) return null;
  return {
    category: 'High sodium',
    reason: `Contains ${mg}mg of sodium per serving (threshold: 600mg)`,
    source: SOURCES.sodium
  };
}

function checkRefinedGrains(data) {
  const text = data.ingredientsText;
  if (!text) return null;

  const matched = containsAny(text, REFINED_GRAINS);
  if (!matched) return null;

  // Approximate "primary ingredient" = appears in first 150 chars (weight-ordered list)
  const head = text.slice(0, 150).toLowerCase();
  const isPrimary = head.includes(matched.toLowerCase());

  return {
    category: 'Refined grains',
    reason: isPrimary
      ? `Contains ${matched} as primary ingredient`
      : `Contains ${matched}`,
    source: SOURCES.refinedGrain
  };
}

function checkFlags(productData) {
  if (!productData) return [];

  const checkers = [
    checkHighSugar,
    checkSeedOils,
    checkUltraProcessed,
    checkArtificialPreservatives,
    checkHighSodium,
    checkRefinedGrains
  ];

  return checkers
    .map(fn => fn(productData))
    .filter(Boolean)
    .map(flag => ({ ...flag, dataSource: productData.source }));
}

// Risk level for the popup's per-item badge. Base bucket from flag count
// (1 → Moderate, 2–3 → High, 4+ → Severe), bumped one level when a "major
// overshoot" signal is present (sugar ≥3× threshold, sodium ≥2× threshold,
// or NOVA 4). Reads raw ProductData rather than parsing flag.reason strings so
// the buckets stay decoupled from human-display phrasing.
function computeRiskLevel(flags, data) {
  const count = flags?.length || 0;
  if (count === 0) return null;

  let level = count >= 4 ? 'Severe' : count >= 2 ? 'High' : 'Moderate';

  const sugar = data?.nutriments?.addedSugarPerServing;
  const sodium = data?.nutriments?.sodiumPerServing;
  const nova = data?.novaGroup;
  const majorOvershoot =
    (typeof sugar === 'number' && sugar >= 15) ||
    (typeof sodium === 'number' && sodium >= 1200) ||
    nova === 4;

  if (majorOvershoot) {
    if (level === 'Moderate') level = 'High';
    else if (level === 'High') level = 'Severe';
  }

  return level;
}
