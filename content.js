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

let pipelineRunning = false;

async function runPipeline() {
  if (pipelineRunning) {
    console.log('[Longevity Helper] Pipeline already running, skipping rescan request.');
    return;
  }
  pipelineRunning = true;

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
    const items = parseCartItems();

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
      .map(e => ({ productName: e.item.name, asin: e.item.asin, flags: e.flags }));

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
