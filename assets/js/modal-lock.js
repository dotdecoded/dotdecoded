// The page behind a modal stays still (owner 2026-12-18: "back stuff from the modal can still be scrolled").
// Imported by every module that opens a modal <dialog> (edge-act.js, driver.js, company-modal.js, lookup.js);
// importing it once wraps showModal for the whole page. While any modal is open the body is pinned
// (position: fixed at minus the scroll position, html overflow hidden), which also stops iOS Safari's
// rubber-band and touch scrolling of the page; the scroll position comes back exactly when the last one closes.
// A second modal opened over the first (the lookup pop-up from the right drawer) keeps the lock.
const P = HTMLDialogElement.prototype, show = P.showModal, de = document.documentElement;
let y = -1;

const anyOpen = () => { try { return !!document.querySelector('dialog:modal'); } catch { return !!document.querySelector('dialog[open]'); } };

function lock() {
  if (y >= 0) return;
  y = scrollY;
  const bar = innerWidth - de.clientWidth, b = document.body.style;
  de.style.overflow = 'hidden';
  Object.assign(b, { position: 'fixed', top: `${-y}px`, left: '0', right: '0', paddingRight: bar ? `${bar}px` : '' });
}

function unlock() {
  if (y < 0 || anyOpen()) return;
  const b = document.body.style;
  for (const k of ['position', 'top', 'left', 'right', 'paddingRight']) b[k] = '';
  de.style.overflow = '';
  de.style.scrollBehavior = 'auto';
  scrollTo(0, y);
  de.style.scrollBehavior = '';
  y = -1;
}

if (!P.ddLock) {
  P.ddLock = true;
  P.showModal = function () { lock(); try { show.call(this); } catch (e) { unlock(); throw e; } };
  // close does not bubble; a capturing listener on the document still sees every dialog's.
  document.addEventListener('close', () => unlock(), true);
}
