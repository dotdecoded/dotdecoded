// Sticky table headers. A .table-wrap scrolls sideways, which stops position: sticky from holding a
// header to the page, so while a table's top has scrolled under the site header and its body is still
// on screen, a copy of its header row is shown fixed just below the site header. The copy is a scroll
// box kept at the same scrollLeft as the table (so the sticky first column works in it too), takes the
// real header cells' widths, and passes clicks anywhere in a header cell on to the real header button. It is aria-hidden and
// out of the tab order: keyboard and screen reader users use the real header. core.js loads this on
// the first scroll of a page with a table.

const floats = new Map(); // table -> { box, sig }
let queued = false;

function headerBottom() {
  const h = document.querySelector('.site-header');
  if (!h || getComputedStyle(h).position !== 'sticky') return 0;
  return Math.max(0, h.getBoundingClientRect().bottom);
}

function build(table, wrap) {
  const box = document.createElement('div');
  box.className = 'table-wrap thead-float';
  box.setAttribute('aria-hidden', 'true');
  const t = document.createElement('table');
  t.className = table.className;
  box.append(t);
  box.addEventListener('click', (e) => {
    const th = e.target.closest('th');
    if (!th) return;
    const real = table.tHead?.rows[0]?.cells[th.cellIndex]?.querySelector('button');
    if (!real) return;
    const y = scrollY;
    real.click();
    requestAnimationFrame(() => { if (scrollY !== y) scrollTo(scrollX, y); });
  });
  wrap.after(box);
  return { box, sig: '' };
}

function sync(table, f, wrap, top) {
  const head = table.tHead;
  const sig = head.innerHTML;
  if (f.sig !== sig) {
    f.sig = sig;
    const h = head.cloneNode(true);
    h.querySelectorAll('button').forEach((b) => b.setAttribute('tabindex', '-1'));
    f.box.firstChild.replaceChildren(h);
  }
  const w = wrap.getBoundingClientRect();
  const t = f.box.firstChild;
  t.style.width = `${table.offsetWidth}px`;
  const src = head.rows[0].cells, dst = t.tHead.rows[0].cells;
  for (let i = 0; i < src.length; i++) dst[i].style.width = dst[i].style.minWidth = dst[i].style.maxWidth = `${src[i].getBoundingClientRect().width}px`;
  Object.assign(f.box.style, { top: `${top}px`, left: `${w.left}px`, width: `${wrap.clientWidth}px` });
  f.box.scrollLeft = wrap.scrollLeft;
}

function update() {
  queued = false;
  const top = headerBottom();
  for (const [table, f] of floats) if (!table.isConnected) { f.box.remove(); floats.delete(table); }
  for (const table of document.querySelectorAll('.table-wrap:not(.thead-float) > table')) {
    const head = table.tHead;
    if (!head || !head.rows[0]) continue;
    const r = table.getBoundingClientRect();
    const on = r.top < top && r.bottom - head.offsetHeight * 2 > top && table.offsetParent;
    let f = floats.get(table);
    if (!on) { if (f) f.box.hidden = true; continue; }
    const wrap = table.parentElement;
    if (!f) floats.set(table, (f = build(table, wrap)));
    f.box.hidden = false;
    sync(table, f, wrap, top);
  }
}

const later = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
document.addEventListener('scroll', later, { capture: true, passive: true });
addEventListener('resize', later);
update();
