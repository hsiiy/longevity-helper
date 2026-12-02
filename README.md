# Longevity Helper

**A Chrome extension that reviews groceries in your Amazon cart and highlights items that match a set of nutrition and ingredient rules.**

Open your cart, click the floating blue **b** button, and see which products were flagged, why they were flagged, and suggested alternatives you can look up on Amazon.

The interface also uses the name **Blueprint**. Both names refer to this project.

> **Prototype · version 0.1.0**
>
> Designed for desktop Chrome and Amazon.com. Installation is manual. You can try the interface with sample products and no API key, or connect your own Gemini API key to review a real cart.

## What it does

- Reads product names and brands from your Amazon.com cart.
- Uses Google Gemini to infer likely ingredients and estimate nutrition values.
- Checks those estimates against six fixed rules and explains each flag.
- Offers alternative product suggestions with Amazon search links.
- Lets you view the rules and re-analyze your cart after making changes.

The rules are inspired by longevity protocols associated with Peter Attia, Bryan Johnson, and Valter Longo. They reflect this project's chosen criteria; they do not establish a medical consensus or an endorsement by those individuals.

## Start here

| Your goal | Choose | What you need |
| --- | --- | --- |
| Explore the interface or review the project | **Demo mode** | Desktop Chrome and an internet connection |
| Analyze groceries in your own cart | **Live mode** | Desktop Chrome, an Amazon.com cart with groceries, and your own Gemini API key |

**No terminal commands, Node.js, or build step are required.**

## Install in four steps

### 1. Download the project

1. Open [this GitHub repository](https://github.com/hsiiy/longevity-helper).
2. Click the green **Code** button, then **Download ZIP**.
3. Extract the ZIP and open the extracted folder, usually named `longevity-helper-main`.

You should see `manifest.json`, `config.example.js`, and the `popup` folder directly inside it. Keep this folder on your computer while you use the extension.

### 2. Create your local configuration

In that folder, make a copy of `config.example.js` and rename the copy **`config.js`**. Open it in a plain text or code editor and choose **one** of the following configurations.

#### Option A: Demo mode — easiest for a first look

Replace the contents of `config.js` with:

```js
const CONFIG = {
  GEMINI_API_KEY: ''
};

const MOCK_MODE = true;
```

Demo mode shows three sample products: vegetable oil, Coca-Cola, and Oreos. The results and alternative suggestions are predefined. They do not describe your actual cart, and this mode makes no Gemini API requests.

#### Option B: Live mode — review your own groceries

Create or view your own key in [Google AI Studio](https://aistudio.google.com/apikey). Then replace the contents of `config.js` with:

```js
const CONFIG = {
  GEMINI_API_KEY: 'PASTE_YOUR_OWN_KEY_HERE'
};

const MOCK_MODE = false;
```

Replace only `PASTE_YOUR_OWN_KEY_HERE` with your key, keeping the quotes. API access, usage limits, and any charges depend on your Google project. See Google's [API key guide](https://ai.google.dev/gemini-api/docs/api-key) for setup details.

**Save the file as `config.js`, not `config.js.txt`.** It must sit beside `manifest.json`. This file is intentionally excluded from GitHub by `.gitignore`; keep your key private and do not include it in shared copies of the project.

### 3. Load it into Chrome

1. Open a new Chrome tab and enter `chrome://extensions` in the address bar.
2. Turn on **Developer mode**.
3. Click **Load unpacked**.
4. Select the extracted project folder containing `manifest.json` and your new `config.js`.

Chrome should list **Longevity Helper**, and an introduction page should open on first installation. These steps follow Chrome's [official instructions for loading a local extension](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-an-unpacked-extension).

### 4. Open your cart and try it

1. Visit [your Amazon.com cart](https://www.amazon.com/cart). If it was already open, refresh the page.
2. In live mode, sign in to Amazon and add groceries to your cart.
3. Click the floating blue **b** button near the right edge of the page to open the review panel and start a scan.
4. In demo mode, expect the three sample products above. In live mode, allow time for the Gemini requests to finish.

You can drag the button using its dotted grip. You can also open or close the panel through the extension icon in Chrome's extensions menu.

## Using the results

Each flagged product includes a category, a short explanation, and a reference label. You can open **See clean alternatives** to view suggestions and follow their Amazon search links. The word “clean” is the interface's label for suggestions under this project's rules, not a verified health certification.

After adding or removing products, click **Re-analyze cart**. Cart changes do not automatically trigger a fresh scan. Check the scan timestamp to see how recent the displayed results are.

To switch between demo and live mode, edit `MOCK_MODE` in `config.js`, save it, reload **Longevity Helper** at `chrome://extensions`, and refresh your Amazon cart tab. Previously saved alternative suggestions may persist; if you need a completely fresh demo or live session, remove the extension and load it again.

## What gets flagged

These checks run against Gemini's inferred data, rather than verified package labels.

| Category | Current rule |
| --- | --- |
| Added sugar | More than **5 g per serving** |
| Seed / refined vegetable oils | Listed oils such as canola, soybean, sunflower, corn, cottonseed, or safflower oil |
| Ultra-processed ingredients | **NOVA group 4**, or more than **5 additives or emulsifiers** |
| Artificial preservatives | Selected preservatives, including benzoates, BHA, BHT, and sodium or calcium propionate |
| Sodium | More than **600 mg per serving** |
| Refined grains | Listed ingredients such as enriched flour, bleached flour, white rice, or refined flour |

The complete rules are in [`src/flagging.js`](src/flagging.js). The panel's **Moderate**, **High**, and **Severe** badges are heuristic labels derived from flag counts and selected thresholds, not clinical risk assessments.

## Important limitations

- **AI estimates can be wrong.** Gemini infers ingredients and nutrition from product names and brands. Check the actual package label before relying on a result.
- **A “no flags” result is not a guarantee.** Items can be skipped when an API request fails or returns no usable data. The interface does not currently distinguish those cases from items that pass the checks.
- **Coverage is limited.** This prototype targets Amazon.com cart pages in desktop Chrome. Other Amazon country sites, separate grocery checkout layouts, mobile browsers, and other retailers are not supported or may not parse correctly.
- **Suggestions need checking.** Alternative products, availability, and ingredients are not independently verified. The live alternatives flow still needs end-to-end validation.
- **This is a project prototype, not medical advice.** The flags do not assess your overall diet, allergies, or personal health needs.

## Data and privacy

In live mode, product names and inferred brands are sent to Google's Gemini API. Requesting alternatives also sends the flagged product name and category. The extension has no project-operated backend or separate user account system; Google processes API requests under its applicable terms.

Scan results, alternative suggestions, and the floating button's position are stored locally in Chrome. The interface also loads external fonts and product images. Demo mode avoids Gemini requests but still uses the Amazon page and may load those external resources.

Your API key stays in your local `config.js` file and is sent to Google to authenticate requests. It is not included in this repository. Anyone you give a configured copy of the extension to could read that file.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| Chrome cannot load the extension | Select the extracted folder, not the ZIP or its parent. Confirm `manifest.json` and `config.js` are directly inside it. |
| An error mentions `config.js` | Create it from `config.example.js`. Check that the filename does not end in `.txt`. |
| The blue button does not appear | Confirm the extension is enabled, open `https://www.amazon.com/cart`, and refresh the page after installation or an extension reload. |
| You always see oil, Coca-Cola, and Oreos | Demo mode is enabled. Set `MOCK_MODE = false` and enter a valid key for live analysis, then reload the extension and cart page. |
| Live results are empty or alternatives fail to load | Check your API key, internet connection, and Google project quota. API failures can appear as “no flags”; do not treat that as a successful review. |
| Chrome will not let you enable Developer mode | A school or workplace browser policy may block manual installation. Use an allowed personal Chrome profile or ask your administrator. |

For debugging, open the Amazon page's developer console and look for `[Longevity Helper]`, `[Parser]`, or `[Gemini]` messages. Review logs before sharing them and remove any credentials or cart details you do not want to disclose.

## For developers

Built with Chrome Manifest V3 and vanilla JavaScript, HTML, and CSS. There are no package dependencies or compilation steps. After editing extension scripts, reload the extension at `chrome://extensions` and refresh the Amazon tab.

| File | Purpose |
| --- | --- |
| [`manifest.json`](manifest.json) | Permissions, supported pages, and script loading order |
| [`src/parser.js`](src/parser.js) | Reads products from the Amazon cart page |
| [`src/gemini.js`](src/gemini.js) | Builds Gemini requests and normalizes responses |
| [`src/flagging.js`](src/flagging.js) | Applies the six rules and assigns badge levels |
| [`content.js`](content.js) | Runs the scan and saves results locally |
| [`content-panel.js`](content-panel.js) | Adds the floating button and review panel |
| [`background.js`](background.js) | Proxies API requests and handles the toolbar action |
| [`popup/`](popup/) | Renders results, rules, and alternative suggestions |
| [`onboarding/`](onboarding/) | First-install introduction |
| [`config.example.js`](config.example.js) | Safe template for local configuration |

All external API fetches go through `background.js`. Content scripts load in the order defined by `manifest.json` and share global functions; they are not ES modules. Older planning notes in `docs/` describe an Open Food Facts integration that has since been removed. The current scan uses Gemini.
