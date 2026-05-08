# Healthier Alternatives Feature Brief

## Overview
When a cart item is flagged, give users an on-demand way to find a cleaner alternative product on Amazon.

## Trigger
User clicks "See healthier alternatives" button on a flag card. Do NOT call Gemini automatically.

## Input to Gemini
- Flagged product name
- Flag category (e.g. "seed oils", "high added sugar", "ultra-processed ingredients")

## Gemini Prompt Goal
Return 2-3 specific, real alternative products that:
- Are likely available on Amazon
- Avoid the flagged issue
- Are in the same product category as the flagged item

## Expected Gemini Output (strict JSON)
```json
[
  { "name": "Chosen Foods Avocado Oil Spray", "reason": "No seed oils — pure avocado oil" },
  { "name": "Primal Kitchen Avocado Oil", "reason": "Clean ingredients, no canola or soybean oil" }
]
```

## UI Per Alternative Card
- Product name
- One-line reason why it's better
- "Shop on Amazon →" link → `https://www.amazon.com/s?k={url-encoded product name}`
- Link opens in new tab

## Files Allowed to Touch
- `src/gemini.js` — add a new `fetchAlternatives(productName, flagCategory)` function
- `popup/popup.js` — add button to flag card, handle click, render alternatives
- `popup/popup.css` — style the alternatives section and cards

## Files NOT to Touch
- `src/parser.js`
- `src/off-api.js`
- `src/flagging.js`
- `content.js`
- `content-panel.js`
- `background.js`
- `manifest.json`

## Constraints
- Only call Gemini on button click — never automatically
- Handle loading state on the button while Gemini is fetching
- Handle error gracefully if Gemini fails — show "Couldn't load alternatives" message
- Do not modify the existing flagging Gemini call in `src/gemini.js`
