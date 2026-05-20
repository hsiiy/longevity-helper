const OFF_UA_RULE_ID = 1;

// Set a custom User-Agent on Open Food Facts requests.
// OFF requires AppName/Version (contact) format and 503's the default Chrome UA
// at any volume. Applied via declarativeNetRequest dynamic rule on install/startup.
async function ensureOFFUserAgentRule() {
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [OFF_UA_RULE_ID],
      addRules: [{
        id: OFF_UA_RULE_ID,
        priority: 1,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [{
            header: 'User-Agent',
            operation: 'set',
            value: 'LongevityHelper/0.1.0 (howard@jm-invest.co)'
          }]
        },
        condition: {
          urlFilter: '||world.openfoodfacts.org',
          resourceTypes: ['xmlhttprequest']
        }
      }]
    });
    console.log('[Longevity Helper] OFF User-Agent rule registered');
  } catch (err) {
    console.error('[Longevity Helper] Failed to register UA rule:', err);
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  console.log('[Longevity Helper] background ready');
  ensureOFFUserAgentRule();
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('onboarding/Onboarding.html') });
  }
});

chrome.runtime.onStartup.addListener(() => {
  ensureOFFUserAgentRule();
});

// Also register at top level so the rule is set on every service-worker spawn,
// not just on install/startup. Dynamic rules persist across restarts, so this
// is idempotent — but ensures we never have a window where the rule is missing.
ensureOFFUserAgentRule();

// Clicking the toolbar action toggles the panel injected by content-panel.js.
// We message the active cart tab; content-panel.js handles show/hide.
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id || !tab.url) return;
  if (!/^https:\/\/www\.amazon\.com\//.test(tab.url)) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'toggle-panel' });
  } catch (err) {
    console.log('[Longevity Helper] toggle-panel failed:', err?.message || err);
  }
});

// Fetch proxy: content scripts can't reliably reach external APIs from amazon.com
// origin (CORS/503). Background runs from the extension origin, so requests
// succeed normally. Supports GET (default) and POST with JSON body.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== 'fetchJSON') return false;

  (async () => {
    try {
      const opts = msg.method === 'POST'
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(msg.body)
          }
        : undefined;
      const res = await fetch(msg.url, opts);
      if (!res.ok) {
        let errorBody = null;
        try { errorBody = await res.json(); } catch { /* ignore */ }
        sendResponse({ ok: false, status: res.status, error: errorBody });
        return;
      }
      const data = await res.json();
      sendResponse({ ok: true, data });
    } catch (err) {
      sendResponse({ ok: false, error: String(err) });
    }
  })();

  return true; // keep the message channel open for async sendResponse
});
