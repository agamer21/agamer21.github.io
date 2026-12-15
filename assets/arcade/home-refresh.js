// Homepage refresh (2026-12-11): phone menu, "/" search shortcut, Random game,
// and hiding Featured while the list is filtered. library.js owns the list itself.

const header = document.querySelector('.arcade-header');
const menu = document.querySelector('#header-more');
const toggle = document.querySelector('#more-toggle');
const search = document.querySelector('#game-search');
const genre = document.querySelector('#game-genre');
const featured = document.querySelector('#featured-section');
const random = document.querySelector('#random-game');

// Additional library settings
function setMenu(open) {
  menu.classList.toggle('open', open);
  toggle.setAttribute('aria-expanded', String(open));
}
toggle?.addEventListener('click', e => { e.stopPropagation(); setMenu(!menu.classList.contains('open')); });
document.addEventListener('click', e => { if (!menu.contains(e.target)) setMenu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && menu.classList.contains('open')) { setMenu(false); toggle.focus(); } });
menu?.addEventListener('click', e => { if (e.target.closest('a, button')) setMenu(false); });

if(new URLSearchParams(location.search).has("settings")){
  if(getComputedStyle(toggle).display!=="none")setMenu(true);
  document.getElementById("arcade-theme")?.focus();
}
// "/" focuses search; Escape in search clears it.
if (search) {
  const hint = document.createElement('kbd');
  hint.textContent = '/';
  hint.setAttribute('aria-hidden', 'true');
  search.after(hint);
  search.setAttribute('aria-keyshortcuts', '/');
  document.addEventListener('keydown', e => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    search.focus();
    search.select();
  });
  search.addEventListener('keydown', e => {
    if (e.key === 'Escape' && search.value) {
      search.value = '';
      search.dispatchEvent(new Event('input'));
    }
  });
}

// Featured only shows on the plain "All games" view.
function syncFeatured() {
  if (!featured) return;
  const view = document.querySelector('[data-view][aria-pressed="true"]')?.dataset.view || 'all';
  featured.hidden = Boolean(search?.value.trim() || genre?.value || view !== 'all');
}
search?.addEventListener('input', syncFeatured);
genre?.addEventListener('change', syncFeatured);
document.addEventListener('click', e => { if (e.target.closest('[data-view], #accept-experimental')) queueMicrotask(syncFeatured); });
addEventListener('pageshow', () => setTimeout(syncFeatured));
syncFeatured();

// Random game from whatever the list currently shows (respects search, genre and tab).
random?.addEventListener('click', () => {
  const visible = [...document.querySelectorAll('.games-grid .game-shell:not([hidden]) .game-card')]
    .filter(card => !card.hidden);
  if (!visible.length) {
    const status = document.querySelector('#library-results');
    if (status) status.textContent = 'No games to pick from. Clear the search or filters first.';
    return;
  }
  // card.click() also records the play and recent entry through library.js.
  visible[Math.floor(Math.random() * visible.length)].click();
});
