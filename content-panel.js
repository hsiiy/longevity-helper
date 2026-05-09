// Injects the floating panel (iframe → popup/popup.html) on amazon.com cart pages.
// The panel mimics Phia's overlay: fixed position, rounded top corners, drop shadow.
// content.js still runs the analysis pipeline; this file only owns the panel UI shell.

const PANEL_ID = 'longevity-helper-panel';

function createPanel() {
  if (document.getElementById(PANEL_ID)) return document.getElementById(PANEL_ID);

  const iframe = document.createElement('iframe');
  iframe.id = PANEL_ID;
  iframe.src = chrome.runtime.getURL('popup/popup.html');
  iframe.setAttribute('aria-label', 'Longevity Helper');

  Object.assign(iframe.style, {
    position: 'fixed',
    top: '8px',
    right: '8px',
    width: '400px',
    minHeight: '300px',
    maxHeight: '85vh',
    height: '85vh',
    border: 'none',
    borderRadius: '26px',
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.10), 0 2px 6px rgba(0, 0, 0, 0.05)',
    background: '#F2F2F2',
    zIndex: '2147483647',
    colorScheme: 'light'
  });

  document.documentElement.appendChild(iframe);
  return iframe;
}

async function showPanel() {
  // /cart/smart-wagon is the post-add-to-cart interstitial — treat it as non-cart
  // so the popup shows the "Go to Cart" CTA instead of an empty cart UI.
  const path = window.location.pathname;
  const isCart = /\/cart/.test(path) && !path.startsWith('/cart/smart-wagon');
  await chrome.storage.local.set({ panelIsCart: isCart });
  const iframe = createPanel();
  iframe.style.display = 'block';
}

function hidePanel() {
  const iframe = document.getElementById(PANEL_ID);
  if (iframe) iframe.style.display = 'none';
}

function togglePanel() {
  const iframe = document.getElementById(PANEL_ID);
  if (!iframe || iframe.style.display === 'none') {
    showPanel();
  } else {
    hidePanel();
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'toggle-panel') {
    togglePanel();
    sendResponse({ ok: true });
  }
  return true;
});

// The X button inside the iframe calls window.close(); popup.html bootstraps that
// to a postMessage so the parent can dismiss the panel.
window.addEventListener('message', (event) => {
  if (event?.data?.type === 'lh-close-panel') {
    hidePanel();
  }
});
