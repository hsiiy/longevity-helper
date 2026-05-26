// Injects the floating panel (iframe → popup/popup.html) on amazon.com cart pages.
// The panel mimics Phia's overlay: fixed position, rounded top corners, drop shadow.
// content.js still runs the analysis pipeline; this file only owns the panel UI shell.

const PANEL_ID = 'longevity-helper-panel';
const HANDLE_ID = 'longevity-helper-handle';
const HANDLE_POSITION_KEY = 'lhHandlePosition';

function isCartPath() {
  const path = window.location.pathname;
  return /\/cart/.test(path) && !path.startsWith('/cart/smart-wagon');
}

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
    height: 'calc(100vh - 16px)',
    minHeight: '300px',
    border: 'none',
    borderRadius: '26px',
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.10), 0 2px 6px rgba(0, 0, 0, 0.05)',
    background: '#f0efed',
    zIndex: '2147483647',
    colorScheme: 'light'
  });

  document.documentElement.appendChild(iframe);
  return iframe;
}

async function showPanel() {
  // /cart/smart-wagon is the post-add-to-cart interstitial — treat it as non-cart
  // so the popup shows the "Go to Cart" CTA instead of an empty cart UI.
  await chrome.storage.local.set({ panelIsCart: isCartPath() });
  const iframe = createPanel();
  iframe.style.display = 'block';
  setHandleVisible(false);
}

function hidePanel() {
  const iframe = document.getElementById(PANEL_ID);
  if (iframe) iframe.style.display = 'none';
  setHandleVisible(true);
}

function setHandleVisible(visible) {
  const handle = document.getElementById(HANDLE_ID);
  if (handle) handle.style.display = visible ? 'flex' : 'none';
}

async function createHandle() {
  if (!isCartPath()) return;
  if (document.getElementById(HANDLE_ID)) return;

  const handle = document.createElement('div');
  handle.id = HANDLE_ID;
  handle.setAttribute('role', 'group');
  handle.setAttribute('aria-label', 'Longevity Helper');

  const scanBtn = document.createElement('button');
  scanBtn.type = 'button';
  scanBtn.className = 'lh-handle-scan';
  scanBtn.setAttribute('aria-label', 'Open Longevity Helper and scan cart');
  scanBtn.textContent = 'b';

  const grip = document.createElement('div');
  grip.className = 'lh-handle-grip';
  grip.setAttribute('aria-label', 'Drag to reposition');
  grip.setAttribute('role', 'button');
  grip.textContent = '⠿';

  handle.appendChild(scanBtn);
  handle.appendChild(grip);

  Object.assign(handle.style, {
    position: 'fixed',
    zIndex: '2147483646',
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    background: '#137CBD',
    color: '#fff',
    borderRadius: '999px',
    boxShadow: '0 6px 16px rgba(0,0,0,0.18), 0 2px 4px rgba(0,0,0,0.08)',
    fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
    userSelect: 'none',
    padding: '4px',
    boxSizing: 'border-box'
  });

  Object.assign(scanBtn.style, {
    background: 'transparent',
    border: 'none',
    color: '#fff',
    fontSize: '22px',
    fontWeight: '700',
    fontStyle: 'italic',
    cursor: 'pointer',
    padding: '4px 12px',
    fontFamily: 'Newsreader, Georgia, serif',
    lineHeight: '1',
    borderRadius: '999px'
  });

  Object.assign(grip.style, {
    color: '#fff',
    fontSize: '18px',
    cursor: 'grab',
    padding: '6px 10px',
    lineHeight: '1',
    opacity: '0.9',
    letterSpacing: '-2px'
  });

  const stored = await chrome.storage.local.get(HANDLE_POSITION_KEY);
  const saved = stored[HANDLE_POSITION_KEY];
  // Append before measuring so offsetWidth/Height are real.
  document.documentElement.appendChild(handle);
  applyHandlePosition(handle, saved);

  scanBtn.addEventListener('click', async () => {
    await showPanel();
    if (typeof runPipeline === 'function') {
      runPipeline();
    }
  });

  attachHandleDrag(handle, grip);
}

function applyHandlePosition(handle, saved) {
  const w = handle.offsetWidth || 96;
  const h = handle.offsetHeight || 44;
  let left, top;
  if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
    left = clamp(saved.left, 0, window.innerWidth - w);
    top = clamp(saved.top, 0, window.innerHeight - h);
  } else {
    left = window.innerWidth - w - 4;
    top = Math.round(window.innerHeight / 3);
  }
  handle.style.left = `${left}px`;
  handle.style.top = `${top}px`;
  handle.style.right = 'auto';
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function attachHandleDrag(handle, grip) {
  let dragging = false;
  let startX = 0, startY = 0, startLeft = 0, startTop = 0;
  let moved = false;

  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    dragging = true;
    moved = false;
    grip.style.cursor = 'grabbing';
    const rect = handle.getBoundingClientRect();
    startLeft = rect.left;
    startTop = rect.top;
    startX = e.clientX;
    startY = e.clientY;
    grip.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!moved && Math.hypot(dx, dy) < 3) return;
    moved = true;
    const left = clamp(startLeft + dx, 0, window.innerWidth - handle.offsetWidth);
    const top = clamp(startTop + dy, 0, window.innerHeight - handle.offsetHeight);
    handle.style.left = `${left}px`;
    handle.style.top = `${top}px`;
  };
  const onPointerUp = async (e) => {
    if (!dragging) return;
    dragging = false;
    grip.style.cursor = 'grab';
    grip.releasePointerCapture?.(e.pointerId);
    if (moved) {
      const left = parseFloat(handle.style.left) || 0;
      const top = parseFloat(handle.style.top) || 0;
      await chrome.storage.local.set({ [HANDLE_POSITION_KEY]: { left, top } });
    }
  };

  grip.addEventListener('pointerdown', onPointerDown);
  grip.addEventListener('pointermove', onPointerMove);
  grip.addEventListener('pointerup', onPointerUp);
  grip.addEventListener('pointercancel', onPointerUp);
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

createHandle();
