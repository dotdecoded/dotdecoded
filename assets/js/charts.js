// Small SVG charts, drawn at the host's real width (redrawn on resize) so text stays legible.
import { esc, int, compact } from './core.js';

const NS = 'http://www.w3.org/2000/svg';

function responsive(host, draw) {
  let w = 0;
  const run = () => {
    const nw = Math.round(host.clientWidth);
    if (nw && nw !== w) { w = nw; draw(w); }
  };
  new ResizeObserver(run).observe(host);
  run();
}

function tooltip(host) {
  let tip = host.querySelector('.tooltip');
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'tooltip';
    tip.hidden = true;
    host.append(tip);
  }
  return {
    show(html, x, y) { tip.innerHTML = html; tip.hidden = false; tip.style.left = `${x}px`; tip.style.top = `${y}px`; },
    hide() { tip.hidden = true; },
  };
}

/** Barely-rounded data-end (1px), square at the baseline. */
function columnPath(x, y, w, h, r = 1) {
  if (h <= 0) return '';
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
function barPath(x, y, w, h, r = 1) {
  if (w <= 0) return '';
  r = Math.min(r, h / 2, w);
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

function tableView(caption, head, rows) {
  return `<details class="table-view"><summary>Show as table</summary><div class="table-wrap" tabindex="0" role="region" aria-label="${esc(caption)}"><table data-sort>
    <caption class="sr-only">${esc(caption)}</caption>
    <thead><tr>${head.map((h, i) => (h === '' ? '<td></td>' : `<th scope="col"${i ? ' class="num"' : ' data-type="num" data-sort-first="asc"'}><button type="button">${esc(h)}</button></th>`)).join('')}</tr></thead>
    <tbody>${rows.map((r, j) => `<tr>${r.map((c, i) => `<td${i ? ' class="num"' : ` data-sort-value="${j}"`}>${c}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div></details>`;
}

/**
 * Stacked monthly columns.
 * series: [{ name, cls: 's1'|'s2', values: number[] }] stacked bottom-up.
 */
export function columns(host, { labels, tickLabels, series, caption, total = 'Total' }) {
  const n = labels.length;
  const totals = labels.map((_, i) => series.reduce((s, ser) => s + ser.values[i], 0));
  const max = niceMax(Math.max(...totals));
  host.classList.add('chart');
  host.innerHTML = `
    ${series.length > 1 ? `<div class="legend">${series.map((s) => `<span><i class="${s.cls}" style="background:var(--${s.cls === 's1' ? 'series-1' : 'series-2'})"></i>${esc(s.name)}</span>`).join('')}</div>` : ''}
    <div class="plot"></div>
    ${tableView(caption, ['Month', ...series.map((s) => s.name), ...(series.length > 1 ? [total] : [])],
      labels.map((l, i) => [esc(l), ...series.map((s) => int(s.values[i])), ...(series.length > 1 ? [int(totals[i])] : [])]))}`;
  const plot = host.querySelector('.plot');
  plot.style.position = 'relative';

  responsive(plot, (W) => {
    const H = 220, m = { t: 10, r: 8, b: 26, l: 40 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const band = pw / n, bw = Math.min(24, band * 0.7);
    const y = (v) => m.t + ph - (v / max) * ph;
    const ticks = Number.isInteger(max / 2) || max > 10 ? [0, max / 2, max] : [0, max];
    let s = `<svg xmlns="${NS}" width="${W}" height="${H}" role="img" aria-label="${esc(caption)}">`;
    for (const t of ticks) s += `<line class="grid-line" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/><text class="axis-text" x="${m.l - 6}" y="${y(t) + 4}" text-anchor="end">${compact(t)}</text>`;
    const every = band < 22 ? 3 : band < 34 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const cx = m.l + band * i + band / 2;
      s += `<rect class="hover-band" data-i="${i}" x="${m.l + band * i}" y="${m.t}" width="${band}" height="${ph}" fill="transparent"/>`;
      let base = 0;
      series.forEach((ser, si) => {
        const v = ser.values[i];
        if (!v) return;
        const top = base + v;
        const isTop = series.slice(si + 1).every((o) => !o.values[i]);
        const gap = base > 0 ? 2 : 0; // 2px surface gap between stacked segments
        const y0 = y(top), h = y(base) - y(top) - gap;
        s += isTop ? `<path class="${ser.cls}" d="${columnPath(cx - bw / 2, y0, bw, h)}"/>` : `<rect class="${ser.cls}" x="${cx - bw / 2}" y="${y0}" width="${bw}" height="${Math.max(0, h)}"/>`;
        base = top;
      });
      if (i % every === 0) s += `<text class="axis-text" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(tickLabels ? tickLabels[i] : labels[i])}</text>`;
    }
    s += `<rect class="hit" x="${m.l}" y="${m.t}" width="${pw}" height="${ph}"/></svg>`;
    plot.innerHTML = s;
    const tip = tooltip(plot);
    const hit = plot.querySelector('.hit');
    const bands = [...plot.querySelectorAll('.hover-band')];
    hit.addEventListener('mousemove', (e) => {
      const r = hit.getBoundingClientRect();
      const i = Math.max(0, Math.min(n - 1, Math.floor((e.clientX - r.left) / band)));
      bands.forEach((b, j) => b.classList.toggle('on', j === i));
      const rows = series.map((ser) => `<div><i style="display:inline-block;width:.6rem;height:.6rem;margin-right:.35rem;background:var(--${ser.cls === 's1' ? 'series-1' : 'series-2'})"></i>${esc(ser.name)}: <b>${int(ser.values[i])}</b></div>`).join('');
      tip.show(`<b>${esc(labels[i])}</b>${rows}`, m.l + band * i + band / 2, y(totals[i]));
    });
    hit.addEventListener('mouseleave', () => { tip.hide(); bands.forEach((b) => b.classList.remove('on')); });
  });
}

/**
 * Horizontal rate bars, each with its own dashed reference (e.g. the national average).
 * rows: [{ label, value (0..1|null), ref, refLabel, note }]
 */
export function compareRates(host, { rows, caption }) {
  host.classList.add('chart');
  host.innerHTML = `<div class="plot"></div>${tableView(caption, ['Measure', 'Rate', 'National average'],
    rows.map((r) => [esc(r.label), r.value == null ? 'Not enough data' : `${(r.value * 100).toFixed(1)}%`, `${(r.ref * 100).toFixed(1)}%`]))}`;
  const plot = host.querySelector('.plot');
  plot.style.position = 'relative';
  const max = Math.min(1, Math.max(...rows.map((r) => Math.max(r.value || 0, r.ref)), 0.05) * 1.3);
  responsive(plot, (W) => {
    const rowH = 64, m = { t: 4, r: 56, l: 4 };
    const H = rows.length * rowH + m.t;
    const pw = W - m.l - m.r;
    const x = (v) => m.l + (v / max) * pw;
    let s = `<svg xmlns="${NS}" width="${W}" height="${H}" role="img" aria-label="${esc(caption)}">`;
    rows.forEach((r, i) => {
      const y0 = m.t + i * rowH;
      const by = y0 + 22, bh = 20;
      s += `<text class="label-text" x="${m.l}" y="${y0 + 14}">${esc(r.label)}</text>`;
      s += `<rect class="track" x="${m.l}" y="${by}" width="${pw}" height="${bh}"/>`;
      s += `<line class="grid-line" x1="${m.l}" x2="${m.l}" y1="${by - 2}" y2="${by + bh + 2}"/>`;
      if (r.value == null) {
        // Right of the national mark when it fits, else left of it (the label ran past the box on phones).
        const right = x(r.ref) < W / 2;
        s += `<text class="axis-text" x="${x(r.ref) + (right ? 8 : -8)}" y="${by + 14}"${right ? '' : ' text-anchor="end"'}>Not enough inspections</text>`;
      } else {
        s += `<path class="s1" d="${barPath(m.l, by, Math.max(2, x(r.value) - m.l), bh)}"/>`;
        s += `<text class="value-text" x="${x(r.value) + 6}" y="${by + 15}">${(r.value * 100).toFixed(1)}%</text>`;
      }
      const rx = x(r.ref);
      s += `<line class="ref" x1="${rx}" x2="${rx}" y1="${by - 4}" y2="${by + bh + 4}"/>`;
      s += `<text class="ref-text" x="${rx}" y="${by + bh + 16}" text-anchor="middle">${esc(r.refLabel)} ${(r.ref * 100).toFixed(1)}%</text>`;
    });
    plot.innerHTML = s + '</svg>';
  });
}

/** Single-series horizontal bars with labels on the left; rows: [{ label, value, href }]. */
export function bars(host, { rows, caption, valueHead = 'Carriers', fmt = int }) {
  host.classList.add('chart');
  host.innerHTML = `<div class="plot"></div>${tableView(caption, ['', valueHead], rows.map((r) => [esc(r.label), fmt(r.value)]))}`;
  const plot = host.querySelector('.plot');
  plot.style.position = 'relative';
  const max = Math.max(...rows.map((r) => r.value), 1);
  responsive(plot, (W) => {
    const rowH = 30, labelW = Math.min(230, W * 0.42), m = { t: 2, r: 64 };
    const H = rows.length * rowH + m.t;
    const pw = W - labelW - m.r;
    let s = `<svg xmlns="${NS}" width="${W}" height="${H}" role="img" aria-label="${esc(caption)}">`;
    rows.forEach((r, i) => {
      const y0 = m.t + i * rowH, bh = Math.min(18, rowH - 8);
      const label = r.label.length > 34 && W < 520 ? `${r.label.slice(0, 32)}…` : r.label;
      const text = `<text class="label-text" x="${labelW - 8}" y="${y0 + rowH / 2 + 4}" text-anchor="end">${esc(label)}</text>`;
      s += r.href ? `<a href="${esc(r.href)}">${text}</a>` : text;
      const w = Math.max(r.value ? 2 : 0, (r.value / max) * pw);
      s += `<path class="s1" d="${barPath(labelW, y0 + (rowH - bh) / 2, w, bh)}"/>`;
      s += `<text class="value-text" x="${labelW + w + 6}" y="${y0 + rowH / 2 + 4}">${fmt(r.value)}</text>`;
      s += `<rect class="hit" data-i="${i}" x="${labelW}" y="${y0}" width="${pw + m.r}" height="${rowH}"/>`;
    });
    plot.innerHTML = s + '</svg>';
    const tip = tooltip(plot);
    plot.querySelectorAll('.hit').forEach((h) => {
      h.addEventListener('mouseenter', () => {
        const r = rows[h.dataset.i];
        tip.show(`<b>${esc(r.label)}</b><div>${esc(valueHead)}: ${fmt(r.value)}</div>`, labelW + pw / 2, Number(h.getAttribute('y')) + 4);
      });
      h.addEventListener('mouseleave', tip.hide);
    });
  });
}
