# Popup UI Design Recreation

## Goal
Redesign the Chrome extension popup to visually match the reference screenshots provided. Do not change any functional logic — only touch HTML/CSS in the popup/ folder.

## Workflow

When given reference screenshots:

1. **Redesign** the popup HTML/CSS to match the reference visual style as closely as possible.
2. **Screenshot** the rendered popup by opening `popup/popup.html` directly in Chrome as a local file and taking a screenshot.
3. **Compare** your screenshot against the reference. Check for mismatches in:
   - Spacing and padding
   - Font sizes, weights, and line heights
   - Colors
   - Alignment and positioning
   - Border radii and shadows
   - Card layout and tag styles
   - Button styles
4. **Fix** every mismatch found. Edit the HTML/CSS.
5. **Re-screenshot** and compare again.
6. **Repeat** steps 3–5 until the result is within ~2–3px of the reference everywhere.

Do NOT stop after one pass. Always do at least 2 comparison rounds. Only stop when no visible differences remain.

## Constraints

- Do not modify `popup/popup.js` or any functional logic
- All 3 states must be styled: loading, clean, flagged
- Flag cards must retain: product name, category tag, one-line reason, source citation
- Buttons must retain their click handlers

## Rules

- Let the reference screenshots drive all visual decisions — do not impose assumptions
- Match the reference closely — do not "improve" the design beyond what's shown
- When in doubt about a value, measure from the reference screenshot
