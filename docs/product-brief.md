# Longevity Helper — Product Brief

## Problem
Longevity-motivated users already know what they should and shouldn't eat. The gap isn't knowledge — it's action. They add items to their Amazon cart without a moment to cross-check against what they know.

## Solution
A Chrome extension that silently reviews the Amazon cart in real time and surfaces only what matters: items that conflict with a consensus longevity protocol, with a one-line reason and a source.

---

## Target User
Health-conscious, affluent shoppers who actively follow longevity research (Attia, Johnson, Longo, Huberman). They shop on Amazon / Whole Foods. They don't need to be educated — they need a fast gut-check at the moment of purchase.

---

## MVP Scope

**Platform**: Chrome extension, amazon.com cart only  
**Retailer**: Amazon (covers Whole Foods + Amazon Fresh items in the same cart)  
**Trigger**: User opens amazon.com/cart — extension runs automatically

---

## Core Loop

1. Content script reads cart items (product name + brand) from Amazon cart DOM
2. Query Open Food Facts API for ingredient and nutrition data
3. If no match found → fall back to Gemini Flash API to infer ingredients from product name + brand
4. Run flagging logic against 6 longevity flag categories
5. Display result in popup (one of 3 states)

---

## Flag Categories
Consensus across Attia (Outlive), Bryan Johnson (Blueprint), and Valter Longo (Longevity Diet):

| Category | Example trigger |
|---|---|
| High added sugar | >5g added sugar per serving |
| Seed / refined vegetable oils | canola, soybean, sunflower, corn oil |
| Ultra-processed ingredients | ingredient lists with >5 additives/emulsifiers |
| Artificial preservatives | sodium benzoate, BHA, BHT, calcium propionate |
| High sodium | >600mg per serving |
| Refined grains | enriched flour, white rice as primary ingredient |

Non-food items (electronics, household, etc.) are skipped silently.

---

## UI — 3 States

**State 1: Clean**
> "Cart reviewed. Nothing worth flagging."
> Checked against the longevity protocol.

**State 2: Flagged**
> "Cart reviewed. 3 things worth a look."
- Each flag card shows: product name, category tag, one-line reason, source citation
- CTA: "Why these were flagged?" → opens detailed view
- Dismiss: "Keep shopping"

**State 3: Loading**
> Spinner while analysis runs

---

## API Architecture

| Layer | Tool | Notes |
|---|---|---|
| Primary data | Open Food Facts API | Free, no key, good grocery coverage |
| Fallback | Gemini Flash API | Free tier (1,500 req/day), used when OFF returns no match |
| Flagging logic | Client-side JS | Runs against data from either source |

Gemini Flash prompt: given product name + brand, infer likely ingredients and return JSON flags across the 6 categories with a one-sentence reason each.

API keys stored in extension config — never hardcoded.

---

## What's Out of Scope for MVP
- User accounts or profiles
- Protocol customization (fixed consensus ruleset only)
- Multi-retailer support (Instacart, Walmart, etc.)
- Safari / Firefox support
- Backend or server-side logic
- Detailed nutrition dashboard
- Supplement flagging (separate logic needed)

---

## Definition of Done (MVP)
- [ ] Extension loads on amazon.com/cart without errors
- [ ] Correctly reads product name + brand for all cart items
- [ ] Skips non-food items gracefully
- [ ] Returns accurate flags on at least 80% of common grocery items
- [ ] All 3 UI states render correctly
- [ ] Gemini Flash fallback triggers when Open Food Facts returns no match
- [ ] No API keys hardcoded in source
