// Fixed-size games sit small and off-center in the player. Scale the iframe about the game's canvas so it fills and centers.
(() => {
  const f = document.querySelector('iframe.player-frame'), H = document.querySelector('.player-header');
  if (!f) return;
  let on = false;
  const area = () => {
    const hs = H && getComputedStyle(H), t = hs && hs.display !== 'none' && hs.position !== 'fixed' ? H.getBoundingClientRect().bottom : 0;
    return { t, w: innerWidth, h: innerHeight - t };
  };
  const canvas = () => { // canvas rect in the iframe's own coordinates (unaffected by our transform)
    try { return [...f.contentDocument.querySelectorAll('canvas')].map(c => c.getBoundingClientRect()).sort((a, b) => b.width * b.height - a.width * a.height)[0]; }
    catch (e) { return null; } // cross-origin frame: leave alone
  };
  const place = () => {
    const b = canvas(); if (!on || !b || !b.width) return;
    const a = area(), s = Math.min(a.w / b.width, a.h / b.height);
    Object.assign(f.style, { position: 'fixed', left: '0', top: a.t + 'px', width: a.w + 'px', height: a.h + 'px', minHeight: '0', transformOrigin: '0 0',
      transform: `translate(${a.w / 2 - s * (b.x + b.width / 2)}px,${a.h / 2 - s * (b.y + b.height / 2)}px) scale(${s})` });
    if (H) Object.assign(H.style, { position: 'relative', zIndex: 2 }); // header stays above the scaled game
  };
  const fit = () => {
    const b = canvas(); if (!b || on) return;
    const W = f.clientWidth, Ht = f.clientHeight;
    if ((b.width >= W * .97 || b.height >= Ht * .97) && b.width <= W && b.height <= Ht && Math.abs(b.x + b.width / 2 - W / 2) < 8) return; // already fills and is centered
    on = true; place();
  };
  f.addEventListener('load', () => [3000, 8000].forEach(ms => setTimeout(fit, ms)));
  addEventListener('resize', place);
  document.addEventListener('fullscreenchange', () => setTimeout(place, 100));
})();
