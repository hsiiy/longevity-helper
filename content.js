// Content script orchestrator — ties parser + APIs + flagging together,
// then writes results to chrome.storage.local for the popup to read.

function logResult(i, item, data, flags) {
  console.log(`  ${i}. ${item.name}`);
  if (!data) {
    console.log('     → no data (non-food or all sources failed)');
    return;
  }
  console.log(`     → source: ${data.source}`);
  console.log(`     → matched: ${data.matchedName}`);
  console.log(`     → ingredients: ${data.ingredientsText?.slice(0, 120) || '(none)'}`);
  console.log(`     → addedSugar: ${data.nutriments.addedSugarPerServing}g, sodium: ${data.nutriments.sodiumPerServing}mg`);
  console.log(`     → additives: ${data.additivesTags.length}, NOVA: ${data.novaGroup}`);
  if (flags.length === 0) {
    console.log('     → ✓ no flags');
  } else {
    console.log(`     → ⚑ ${flags.length} flag(s):`);
    flags.forEach(f => {
      console.log(`         • ${f.category}: ${f.reason}`);
      console.log(`           source: ${f.source}`);
    });
  }
}

const MOCK_FLAGGED_ITEMS = [
  {
    productName: 'Wesson Vegetable Oil, Pure 100% Natural, 1 Gallon',
    asin: 'B000H7HKK6',
    imageUrl: 'https://m.media-amazon.com/images/I/41Vih16agkL.jpg',
    riskLevel: 'Moderate',
    flags: [{
      category: 'Seed oils',
      reason: 'Contains soybean and canola oil — refined seed oils linked to omega-6 imbalance.',
      source: 'Attia (Outlive); Johnson (Blueprint)'
    }]
  },
  {
    productName: 'Coca-Cola Soda Soft Drink, 12 fl oz, 12 Pack',
    asin: 'B00DTLU0NA',
    imageUrl: 'https://images.thdstatic.com/productImages/8733f709-d4f4-42a2-86ce-5402734eb348/svn/coca-cola-soda-flavors-049000028904-64_600.jpg',
    riskLevel: 'High',
    flags: [{
      category: 'High added sugar',
      reason: 'Contains 39g of added sugar per serving (threshold: 5g)',
      source: 'Attia (Outlive); Johnson (Blueprint); Longo (Longevity Diet)'
    }]
  },
  {
    productName: 'Oreo Chocolate Sandwich Cookies, Family Size, 19.1 oz',
    asin: 'B00ANFTNPM',
    imageUrl: 'https://i5.walmartimages.com/seo/Oreo-Chocolate-Sandwich-Cookies-Baked-Family-Size-19-1-oz-Shelf-Stable-Plastic-Tray_5d334038-4505-4d3f-b0db-3dad6648dee5.5028b5c1d0c550ff8447a523c102d530.jpeg',
    riskLevel: 'Severe',
    flags: [
      {
        category: 'High added sugar',
        reason: 'Contains 14g of added sugar per serving (threshold: 5g)',
        source: 'Attia (Outlive); Johnson (Blueprint); Longo (Longevity Diet)'
      },
      {
        category: 'Ultra-processed ingredients',
        reason: 'Classified as ultra-processed food (NOVA group 4)',
        source: 'Longo (Longevity Diet); NOVA framework'
      }
    ]
  }
];

let pipelineRunning = false;

// /cart/smart-wagon is the post-add-to-cart interstitial — no real cart DOM,
// so the pipeline would just write an empty result and clobber a prior scan.
function isSmartWagon() {
  return window.location.pathname.startsWith('/cart/smart-wagon');
}

async function runPipeline() {
  if (isSmartWagon()) {
    console.log('[Longevity Helper] On /cart/smart-wagon — skipping pipeline.');
    return;
  }
  if (pipelineRunning) {
    console.log('[Longevity Helper] Pipeline already running, skipping rescan request.');
    return;
  }
  pipelineRunning = true;

  if (MOCK_MODE) {
    console.log('[Longevity Helper] MOCK_MODE on — injecting mock flagged items.');
    await chrome.storage.local.set({
      longevityHelper: {
        status: 'done',
        scannedAt: Date.now(),
        totalScanned: MOCK_FLAGGED_ITEMS.length,
        flaggedItems: MOCK_FLAGGED_ITEMS
      }
    });
    pipelineRunning = false;
    return;
  }

  // Mark loading immediately so popup opened mid-analysis shows spinner.
  await chrome.storage.local.set({
    longevityHelper: {
      status: 'loading',
      scannedAt: Date.now(),
      totalScanned: 0,
      flaggedItems: []
    }
  });

  try {
    // Amazon re-renders the cart DOM on its own schedule; a rescan that lands
    // mid-render returns 0 items even though the cart isn't empty. One retry
    // after a short delay handles the transient state.
    let items = parseCartItems();
    if (items.length === 0) {
      console.log('[Longevity Helper] First parse returned 0 items, retrying after 500ms...');
      await new Promise(r => setTimeout(r, 500));
      items = parseCartItems();
    }

    if (items.length === 0) {
      console.log('[Longevity Helper] No items to analyze.');
      await chrome.storage.local.set({
        longevityHelper: {
          status: 'done',
          scannedAt: Date.now(),
          totalScanned: 0,
          flaggedItems: []
        }
      });
      return;
    }

    console.log('[Longevity Helper] Querying Open Food Facts...');
    const offResults = await fetchAllProductData(items);

    console.log('[Longevity Helper] Running Gemini fallback for OFF misses...');
    const enriched = [];
    for (let i = 0; i < items.length; i++) {
      let data = offResults[i];
      if (!data) data = await inferProductData(items[i]);
      enriched.push({
        item: items[i],
        data,
        flags: checkFlags(data)
      });
    }

    const totalFlags = enriched.reduce((sum, e) => sum + e.flags.length, 0);
    console.log(`[Longevity Helper] Final results: ${totalFlags} total flag(s) across ${items.length} item(s).`);
    enriched.forEach((e, i) => logResult(i, e.item, e.data, e.flags));

    const flaggedItems = enriched
      .filter(e => e.flags.length > 0)
      .map(e => ({
        productName: e.item.name,
        asin: e.item.asin,
        imageUrl: e.item.imageUrl,
        flags: e.flags,
        riskLevel: computeRiskLevel(e.flags, e.data)
      }));

    await chrome.storage.local.set({
      longevityHelper: {
        status: 'done',
        scannedAt: Date.now(),
        totalScanned: items.length,
        flaggedItems
      }
    });
  } catch (error) {
    console.error('[Longevity Helper] Error:', error);
    await chrome.storage.local.set({
      longevityHelper: {
        status: 'error',
        scannedAt: Date.now(),
        totalScanned: 0,
        flaggedItems: [],
        error: String(error)
      }
    });
  } finally {
    pipelineRunning = false;
  }
}

// Allow the popup to trigger a fresh scan after the cart has been updated
// (Amazon updates cart via AJAX, so the content script doesn't re-run automatically).
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'rescan') {
    runPipeline();
    sendResponse({ ok: true });
  }
  return true;
});

// Initial run on injection.
runPipeline();
