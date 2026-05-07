# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Claude Behavior Rules
@.claude/rules/behavior.md

## Product
@.claude/rules/product.md

## Tech Stack
@.claude/rules/tech-stack.md

## Commands
@.claude/rules/commands.md

## Key Constraints
@.claude/rules/constraints.md

## Build Order
@.claude/rules/build-order.md

---

## Code Architecture

### Script loading & global scope

Content scripts are loaded by `manifest.json` in this fixed order on `amazon.com/cart*`:

```
src/parser.js → src/off-api.js → src/gemini.js → src/flagging.js → config.js → content.js → content-panel.js
```

There are **no ES modules** — each file exposes its public functions as globals. `content.js` is the orchestrator that calls `parseCartItems()`, `fetchAllProductData()`, `inferProductData()`, and `checkFlags()` which are all defined in earlier scripts.

### API fetch proxy (critical)

Content scripts running on `amazon.com` origin get CORS-blocked by Open Food Facts and hit Gemini without the right headers. **All external fetches go through `background.js`** via:

```js
chrome.runtime.sendMessage({ type: 'fetchJSON', url, method?, body? })
```

`background.js` performs the actual `fetch()` from the extension origin and returns `{ ok, data }` or `{ ok: false, status, error }`.

### State store (content → popup)

The pipeline in `content.js` writes results to `chrome.storage.local` under the key `longevityHelper`:

```js
{ status: 'loading' | 'done' | 'error', scannedAt, totalScanned, flaggedItems: [{ productName, flags }] }
```

`popup/popup.js` reads this key on open and subscribes to `chrome.storage.onChanged` to re-render automatically.

### Panel vs standalone popup

`content-panel.js` injects an `<iframe>` (id: `longevity-helper-panel`) pointing to `popup/popup.html` directly into the Amazon cart page — this is the primary UI. The iframe auto-shows on injection. The toolbar button (handled in `background.js` `action.onClicked`) sends `{ type: 'toggle-panel' }` to `content-panel.js` to show/hide. `popup-bootstrap.js` overrides `window.close()` inside the iframe to send a `postMessage` to the parent instead of closing a non-existent window.

### Rescan flow

Amazon updates the cart via AJAX without a page reload, so the initial content script run produces stale data. When `popup.js` opens, it sends `{ type: 'rescan' }` to the content script, which re-runs the full pipeline. A `pipelineRunning` guard in `content.js` prevents concurrent runs.

### Normalized ProductData shape

Both `src/off-api.js` and `src/gemini.js` normalize their output to the same shape so `src/flagging.js` is source-agnostic:

```js
{
  matchedName, barcode, brand,
  ingredientsText,          // string or null
  nutriments: { addedSugarPerServing, sodiumPerServing },  // numbers in g / mg
  additivesTags,            // string[] — OFF uses E-number tags; Gemini uses name strings
  novaGroup,                // 1–4 or null
  source: 'open_food_facts' | 'gemini_flash'
}
```

### OFF rate limiting

`fetchAllProductData()` queries OFF **sequentially with a 7-second delay** between items. OFF enforces ~10 req/min; bursting triggers 503s. A 10-item cart takes ~70 seconds to fully scan. The background service worker also sets a custom `User-Agent` header via a `declarativeNetRequest` dynamic rule (rule ID 1) — OFF 503s the default Chrome UA.

### Gemini model

Uses `gemini-3.1-flash-lite-preview` (preview tier — quota and pricing can change without notice). Stable fallback: `gemini-2.5-flash-lite` (GA, free tier on this account). `gemini-2.0-flash` is NOT on the free tier for this account — do not switch to it without checking quota at https://ai.dev/rate-limit.

### Config

`config.js` (gitignored) exports `const CONFIG = { GEMINI_API_KEY: '...' }`. Copy `config.example.js` to create it. `src/gemini.js` reads `CONFIG.GEMINI_API_KEY` at call time.
