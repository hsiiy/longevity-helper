# Dev Log

## 2026-05-12
**Built**:
- Re-analyze CTA bottom-spacing fix — the "Re-analyze cart" footer was visibly inconsistent: ~29px gap when content was short, ~24px when scrollable. Root cause was twofold. (1) `.rescan-link` inherited `line-height: 1.45` from body, so its flex box had ~5px of phantom space below the visual icon/text glyphs, inflating the apparent gap above the footer's 24px padding-bottom. (2) `.panel-footer` is `position: sticky; bottom: 0`, which only pins to viewport bottom when content overflows — when content was shorter than the iframe, the footer sat at the end of the (short) body flow and the iframe's `#f0efed` background filled the space below it, making the gap look bigger.
- Fix in `popup/popup.css`: `.rescan-link` now has `line-height: 1` so its box hugs the 18px icon; `body` gets `min-height: 100vh` + `display: flex; flex-direction: column` so body always fills the iframe; `.app-body` becomes `flex: 1` flex-column; `#state-flagged:not(.hidden)` becomes `flex: 1` flex-column; `.panel-footer` gets `margin-top: auto` to anchor at the bottom in both short and scrollable layouts. Sticky positioning kept so the footer stays visible while mid-scroll.

**Broken / TODO**:
- Other states (`#state-clean`, `#state-idle`, `#state-loading`, `#state-not-cart`, `#state-rubric`) were not given the same flex-grow treatment — they still render at content height with iframe background below. Not currently a visible problem because those states have no footer, but if a footer or bottom-anchored element is added to any of them later, the same fix pattern (`:not(.hidden) { display: flex; flex-direction: column; flex: 1 }`) will need to be applied per state.

**Next**:
- None blocking. Resume the 2026-05-09 list: flip `MOCK_MODE` to `false` and validate the alternatives flow end-to-end against real Gemini.

## 2026-05-09
**Built**:
- Product thumbnails — `src/parser.js` now extracts each cart row's actual `<img src>` via `extractImageUrl()` (selectors: `.sc-product-image img`, `img.sc-product-image`, `[data-feature-id="item-image"] img`, `a[href*="/dp/"] img`). Threaded as `imageUrl` through `content.js`'s flagged-items projection and consumed by `popup.js`. The legacy `/images/P/{ASIN}.01._SX200_.jpg` URL (books-era pattern) is kept as a fallback only when the scraped URL is missing — that pattern resolved for some grocery ASINs and 404'd for others, which was the "sometimes images don't show" symptom.
- `/cart/smart-wagon` handling — Amazon's post-add-to-cart interstitial matched the `cart*` content-script pattern, so the pipeline ran, found no cart DOM, and clobbered prior scan results with `totalScanned: 0`. Fixed in code (not manifest) since Chrome match patterns can't cleanly distinguish `/cart` from `/cart/smart-wagon`: `runPipeline()` early-returns on smart-wagon paths, and `content-panel.js`'s `isCart` check excludes smart-wagon so the panel shows the "Go to Cart" CTA there.
- Alternatives prompt rewrite — `buildAlternativesRequestBody()` now bakes in all six flagging rules (added sugar > 5g, seed-oil list, NOVA-4-or-> 5-additives, full preservative list with E-numbers, sodium > 600mg, refined-grain list) and instructs Gemini to be honest about residual tradeoffs when no realistic option in the category passes everything ("still has ~6g added sugar, but no seed oils"). The previous prompt only said "avoid the flagged issue" — Gemini would suggest a low-sugar cookie that still had BHT or seed oils.
- Bullets schema — `ALTERNATIVES_SCHEMA` swapped `reason: string` → `bullets: string[]`. Cleaning step in `fetchAlternatives()` trims, strips trailing periods, caps at 3 bullets per item. `popup.js`'s `renderAlternatives()` renders `<ul class="alt-reason">` with `<li>` per bullet; `.alt-reason` CSS reformatted from a `<div>` style to a tight bulleted-list style.
- Per-category mock alternatives — replaced single `MOCK_ALTERNATIVES` with `MOCK_ALTERNATIVES_BY_CATEGORY` covering all six flag categories (Seed oils, High added sugar, Ultra-processed, Refined grains, Artificial preservatives, High sodium). `pickMockAlternatives()` does case-insensitive `.includes()` matching on `flagCategory`. Includes one honest-tradeoff entry (Hu Kitchen cookies — "still has some sugar — eat sparingly") so the tradeoff framing is visible in MOCK_MODE.
- Stale-cache guard in popup — pre-schema-change entries in `longevityHelperAlternatives` had `{ name, reason }` shape. After the bullets switch, the cache block in `buildCard` would run `renderAlternatives()` (which silently skipped every entry due to the `Array.isArray(alt.bullets)` guard) AND hide the "See healthier alternatives" button — net effect: no alternatives, no button. Fixed by filtering `cachedAlts` to entries with valid `bullets` before deciding to render-and-hide.

**Broken / TODO**:
- `MOCK_MODE` is currently `true` again (was flipped on at end of session for bullets-UI testing). Flip back to `false` before any real demo.
- Alternatives flow has still never been tested end-to-end against real Gemini. The bulleted prompt is rewritten but unverified — JSON shape, bullet length, tradeoff framing all only validated against MOCK_MODE.
- The stale-cache fix is a guard, not a wipe. If users have any other shape changes ahead, plan a one-time `chrome.storage.local.remove('longevityHelperAlternatives')` migration.

**Next**:
- Flip `MOCK_MODE` to `false` and run alternatives end-to-end against real Gemini for at least the three mock-cart categories. Verify bullets render cleanly, names are real Amazon-searchable products, and at least one tradeoff-callout case fires honestly.
- Smoke-test product thumbnails on a few real grocery cart items to confirm the scraped `<img src>` paths are stable across Amazon's cart variants.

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
