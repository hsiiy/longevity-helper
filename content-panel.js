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
    height: '768px',
    maxHeight: 'calc(100vh - 16px)',
    border: 'none',
    borderRadius: '26px 26px 0 0',
    boxShadow: '0 12px 32px rgba(0, 0, 0, 0.18), 0 2px 8px rgba(0, 0, 0, 0.08)',
    background: '#F2F2F2',
    zIndex: '2147483647',
    colorScheme: 'light'
  });

  document.documentElement.appendChild(iframe);
  return iframe;
}

function showPanel() {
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

// Auto-show once on first injection so users see the review without clicking.
showPanel();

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
