(function () {
  const cards = Array.from(document.querySelectorAll('.card'));
  const dots = Array.from(document.querySelectorAll('.dot-step'));
  const back = document.getElementById('back');
  const next = document.getElementById('next');
  const go = document.getElementById('go');

  let idx = 0;
  const TOTAL = cards.length;

  function render(prev, nextIdx) {
    const dir = nextIdx > prev ? 1 : -1;
    cards.forEach((c, i) => {
      c.classList.remove('active', 'exit-left', 'exit-right');
      if (i === nextIdx) {
        c.style.transition = 'none';
        c.style.opacity = '0';
        c.style.transform = 'translateX(' + (dir > 0 ? 36 : -36) + 'px)';
        void c.offsetWidth;
        c.style.transition = '';
        c.style.opacity = '';
        c.style.transform = '';
        c.classList.add('active');
      } else if (i === prev) {
        c.classList.add(dir > 0 ? 'exit-left' : 'exit-right');
      }
    });
    dots.forEach((d, i) => d.classList.toggle('active', i === nextIdx));
    back.classList.toggle('hidden', nextIdx === 0);
    next.classList.toggle('hidden', nextIdx === TOTAL - 1);
  }

  function goTo(n) {
    n = Math.max(0, Math.min(TOTAL - 1, n));
    if (n === idx) return;
    const prev = idx;
    idx = n;
    render(prev, idx);
  }

  next.addEventListener('click', () => goTo(idx + 1));
  back.addEventListener('click', () => goTo(idx - 1));
  dots.forEach(d => {
    d.addEventListener('click', () => goTo(parseInt(d.dataset.dot, 10)));
    d.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' && idx < TOTAL - 1) {
        e.preventDefault();
        goTo(idx + 1);
        dots[idx].focus();
      } else if (e.key === 'ArrowLeft' && idx > 0) {
        e.preventDefault();
        goTo(idx - 1);
        dots[idx].focus();
      }
    });
  });

  go.addEventListener('click', () => {
    window.location.href = 'https://www.amazon.com/cart';
  });

  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === 'ArrowRight' && idx < TOTAL - 1) goTo(idx + 1);
    else if (e.key === 'ArrowLeft' && idx > 0) goTo(idx - 1);
    else if (e.key === 'Enter' && idx === TOTAL - 1) go.click();
  });
})();
