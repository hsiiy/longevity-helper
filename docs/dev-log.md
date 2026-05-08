# Dev Log

## 2026-05-08
**Built**:
- Healthier Alternatives feature — per-flag-card "See healthier alternatives" CTA. Click triggers `fetchAlternatives()` in `src/gemini.js`, renders 2–3 mock/Gemini picks with "Shop on Amazon →" search links. Results persist in `chrome.storage.local` under a separate `longevityHelperAlternatives` key (keyed by productName) so they survive popup reopens and full rescans without being clobbered by `content.js`'s wholesale rewrites of `longevityHelper`.
- Manual rescan UX — removed the auto-rescan that fired on every popup open. Added a "Re-analyze cart" pill + "Scanned Nm ago" timestamp in both the flagged-state hero card and the clean-state empty card. `RESCAN_FRESHNESS_MS` and the freshness-check block in `DOMContentLoaded` deleted.
- Auto-show removed — `content-panel.js` no longer calls `showPanel()` on injection. The panel only appears via toolbar icon click. `background.js`'s click handler broadened from cart-only to any `https://www.amazon.com/*` URL so the icon works everywhere on Amazon (non-cart pages get the existing "Go to Cart" CTA).
- Parser hardening — `extractTitle()` now skips empty selector matches instead of accepting the first match found (Amazon's `.a-truncate-cut` can be present-but-empty during render). Broadened `span.a-truncate-full` (no longer requires `.a-offscreen`) and added `.sc-product-title` as an extra fallback. `content.js`'s `runPipeline` retries `parseCartItems()` once after 500ms if the first call returns 0, defending against transient mid-render DOM states.
- `MOCK_MODE` flag in `config.js` (and mirrored into `config.example.js`) — when true, `content.js` short-circuits to a hardcoded 3-item flagged list (seed oils, sugar, multi-flag Oreos) and `fetchAlternatives()` returns 2 hardcoded picks. Lets UI iteration happen without burning Gemini quota.
- Lazy-loaded Gemini in popup — `config.js` and `src/gemini.js` are no longer eagerly loaded by `popup.html`. `popup.js` injects them on first alternatives-button click via `ensureAlternativesScripts()`. Cuts popup boot latency and was the workaround for an earlier stuck-on-loading symptom that resolved when DevTools was opened.
- Storage-listener safety net — `chrome.storage.onChanged` listener in `popup.js` now has a two-layer guard: explicit early-bail when the only changed key is `longevityHelperAlternatives` (per-card writes from `loadAlternatives` shouldn't trigger a full re-render), plus the existing narrow `changes.longevityHelper` filter. Comment explains the contract so a future broadening of the outer filter still leaves the inner guard intact.
- Ticking timestamp — `setInterval` in `DOMContentLoaded` re-runs `updateRescanStamps(lastScannedAt)` every 30s. `lastScannedAt` is tracked at module scope and updated in `render()` so the ticker has the latest value without re-reading storage.

**Broken / TODO**:
- `MOCK_MODE` is currently `true` in `config.js` — must be flipped back to `false` before any real demo.
- The popup-stuck-on-loading bug was patched by lazy-loading the Gemini scripts, but root cause (suspected `chrome.storage.onChanged` delivery delay in iframes embedded in busy parent pages) was never proven. If it recurs, lazy-loading isn't a guaranteed fix.

**Next**:
- Flip `MOCK_MODE` back to `false` before demo.
- Run the alternatives flow against real Gemini at least once end-to-end to confirm the prompt produces sensible output and the JSON shape parses cleanly.
