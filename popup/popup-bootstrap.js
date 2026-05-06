// Bridges the X button's window.close() call to a postMessage when popup.html is
// loaded inside the panel iframe. content-panel.js listens for that message and
// hides the panel. Harmless when popup.html is opened standalone.
if (window.parent && window.parent !== window) {
  window.close = () => window.parent.postMessage({ type: 'lh-close-panel' }, '*');
}
