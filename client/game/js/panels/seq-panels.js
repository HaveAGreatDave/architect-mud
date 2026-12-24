// THE GRAPHICS THAT KEEP CLEAR OF THE PEOPLE. Every kind a `clear` sequence can put up (GFX in
// client/shared/sequence.js, the ones with a `room`), each drawn as a panel that fills whatever place
// seq-clear.js gives it. sequence-gfx.js positions the panel and calls `draw`; what a set's look
// (`deco`, `ice`) does to it is in seq-panels.css.
//
// `u` in the sheet is a hundredth of the panel's width, so nothing here knows how big the picture is.
// Nothing here knows a sport: names, colours, a plan of the ground and its marks are all data.
//
// Two sides are never told apart by colour alone. The left side's marks are discs and solid bars, the
// right's are diamonds and hatched bars, and each is named beside them.

import { fill, dig, tableRows, profileOf } from '../../../shared/sequence.js';
import { escapeHtml as esc, loadCss } from '../../../shared/dom.js';

export const PANEL_CSS = await loadCss(new URL('./seq-panels.css', import.meta.url));

const cut = (s) => { const i = String(s).lastIndexOf(':'); return i < 0 ? [String(s).trim(), ''] : [String(s).slice(0, i).trim(), String(s).slice(i + 1).trim()]; };
const pair = (s) => { const [l, r] = String(s).split('|'); return [(l || '').trim(), (r || '').trim()]; };
const num = (s) => { const m = /-?\d+(\.\d+)?/.exec(String(s)); return m ? +m[0] : NaN; };
const hue = (g, k, d, or) => { const c = fill(g[k] || '', d).trim(); return /^#[0-9a-f]{3,8}$|^hsl\(|^[a-z]+$/i.test(c) ? c : or; };
const head = (title, tag = '') => (title || tag ? `<header><span>${esc(title)}</span>${tag ? `<em>${esc(tag)}</em>` : ''}</header>` : '');
// a side's short name: what it's called, if the data says (awayNick), else its last word
const last = (name, d) => (d && name && name === d.away && d.awayNick) || (d && name && name === d.home && d.homeNick) || String(name || '').split(' ').pop();
// a number that counts up as it comes on (createPanel's `count`); anything that isn't a whole number just shows
const tick = (v) => (/^\d{1,3}$/.test(String(v)) ? `<span data-n="${v}">${v}</span>` : esc(v));
const rows = (list, d) => (list || []).map((r) => fill(r, d)).filter((r) => r.replace(/[:|\s]/g, ''));
const f1 = (n) => Math.round(n * 10) / 10;

export const PANELS = {
  lower(g, d) {
    return `<div class="sp-lower"><b>${esc(fill(g.text, d))}</b>${g.sub ? `<i>${esc(fill(g.sub, d))}</i>` : ''}</div>`;
  },
  monitor(g, d) {
    const tag = fill(g.tag || '', d), title = fill(g.title || '', d), sub = fill(g.sub || '', d);
    return `<div class="sp-card sp-monitor"><div class="sp-screen"><canvas width="640" height="360"></canvas>${tag ? `<em>${esc(tag)}</em>` : ''}</div>${title || sub ? `<div class="sp-cap"><b>${esc(title)}</b>${sub ? `<i>${esc(sub)}</i>` : ''}</div>` : ''}</div>`;
  },
  profile(g, d, { mark }) {
    const p = profileOf(g, d), stats = p.stats.filter((s) => String(s).replace(/[:\s]/g, ''));
    return `<div class="sp-card sp-profile" style="--club:${esc(p.colour || '')}"><div class="sp-photo"><img alt="" hidden><span>${esc(p.num)}</span>${mark(p.club)}</div>
      <div class="sp-who"><b>${esc(p.name)}</b><i>${esc([(p.stats || []).some((t) => String(t).startsWith(`${p.role}:`)) ? '' : p.role, p.club].filter(Boolean).join(' · '))}</i></div>
      <div class="sp-three">${stats.map((s) => { const [k, v] = cut(s); return `<div><b>${tick(v || k)}</b><i>${esc(v ? k : '')}</i></div>`; }).join('')}</div>${p.tonight ? `<p>Tonight <b>${esc(p.tonight)}</b></p>` : ''}</div>`;
  },
  score(g, d, { mark }) {
    const l = fill(g.left, d), r = fill(g.right, d);
    return `<div class="sp-score"><i>${esc(fill(g.title, d))}</i><div>${mark(l)}<b>${esc(l)}</b><em>${tick(fill(g.leftScore, d))}</em><em>${tick(fill(g.rightScore, d))}</em><b>${esc(r)}</b>${mark(r)}</div>${g.sub ? `<i>${esc(fill(g.sub, d))}</i>` : ''}</div>`;
  },
  table(g, d, { mark }) {
    const list = tableRows(g, d).filter((r) => r.replace(/[:\s]/g, '')).slice(0, 8);
    return `<div class="sp-card">${head(fill(g.title, d))}<div class="sp-list">${list.map((r) => { const [k, v] = cut(r); return `<div>${mark(k.replace(/^\d+\.?\s*/, ''))}<span>${esc(k)}</span><b>${tick(v)}</b></div>`; }).join('')}</div></div>`;
  },
  story(g, d) {
    return `<div class="sp-card sp-story">${head(fill(g.tag || g.title || '', d))}${g.tag && g.title ? `<b>${esc(fill(g.title, d))}</b>` : ''}<p>${esc(fill(g.text, d))}</p></div>`;
  },
  versus(g, d, { mark }) {
    const l = fill(g.left, d), r = fill(g.right, d), ls = fill(g.leftScore || '', d), rs = fill(g.rightScore || '', d);
    const body = rows(g.rows, d).map((row) => {
      const [k, v] = cut(row), [a, b] = pair(v), x = num(a), y = num(b);
      if (!a && !b) return '';
      const share = x + y > 0 && !/-\d|\d(st|nd|rd|th)\b/.test(v) ? x / (x + y) : NaN;   // a record or a place in the table is no amount, so no bar
      return `<div class="sp-row"><b>${tick(a)}</b><i>${esc(k)}</i><b>${tick(b)}</b>${Number.isFinite(share) ? `<div class="sp-bar"><s class="l" style="--w:${f1(share * 100)}%"></s><s class="r" style="--w:${f1(100 - share * 100)}%"></s></div>` : ''}</div>`;
    }).join('');
    return `<div class="sp-card" style="--l:${hue(g, 'leftColour', d, '#4aa3ff')};--r:${hue(g, 'rightColour', d, '#ff8a3c')}">${head(fill(g.title, d))}
      <div class="sp-sides"><div>${mark(l) || '<s class="disc l"></s>'}<b>${esc(last(l, d))}</b></div>${ls || rs ? `<strong><em>${tick(ls)}</em><em>${tick(rs)}</em></strong>` : '<strong class="v">v</strong>'}<div>${mark(r) || '<s class="disc r"></s>'}<b>${esc(last(r, d))}</b></div></div>${body}</div>`;
  },
  stat(g, d) {
    const n = Math.min(12, Math.max(0, Math.round(num(fill(g.pips || '', d))) || 0)), c = hue(g, 'colour', d, '');
    return `<div class="sp-card sp-stat"${c ? ` style="--club:${c}"` : ''}>${head(fill(g.title, d))}<strong>${tick(fill(g.value, d))}</strong><b>${esc(fill(g.label, d))}</b>${n ? `<div class="sp-pips">${'<s></s>'.repeat(n)}</div>` : ''}${g.sub ? `<p>${esc(fill(g.sub, d))}</p>` : ''}</div>`;
  },
  form(g, d, { mark }) {
    const list = (dig(d, g.list) || []).slice(-10), name = fill(g.name, d), W = 100 / Math.max(5, list.length);
    const bars = list.map((r, i) => `<rect class="m ${r === 'W' ? 'l' : 'r'}" style="transition-delay:${(0.25 + i * 0.07).toFixed(2)}s" x="${f1(i * W + W * 0.12)}" y="${r === 'W' ? 2 : 21}" width="${f1(W * 0.76)}" height="${r === 'W' ? 17 : 11}"/><text x="${f1(i * W + W / 2)}" y="${r === 'W' ? 13.5 : 29.5}">${esc(r)}</text>`).join('');
    return `<div class="sp-card sp-form" style="--l:${hue(g, 'colour', d, '#4aa3ff')}">${head(fill(g.title, d))}<div class="sp-top">${mark(name)}<div><b>${esc(name)}</b>${g.value ? `<strong>${esc(fill(g.value, d))}</strong>` : ''}</div></div>${list.length ? `<svg viewBox="-1 0 102 34">${bars}<path class="a" d="M0 20H100"/></svg>` : ''}${g.sub ? `<p>${esc(fill(g.sub, d))}</p>` : ''}</div>`;
  },
  stars(g, d) {
    const list = (dig(d, g.list) || []).slice(0, Math.min(3, g.limit || 3));
    return `<div class="sp-card">${head(fill(g.title, d))}${list.map((p, i) => `<div class="sp-star" style="--club:${esc(p.colour || '')}"><div class="sp-photo" data-who="${i}"><img alt="" hidden><span>${esc(p.num || i + 1)}</span></div><div><b>${esc(p.name)}</b><i>${esc(p.team || '')}</i><span>${esc(fill(g.row || '', { ...d, ...p }))}</span></div><strong>${i + 1}</strong></div>`).join('')}</div>`;
  },
  // who led, and by how much: a column for each stretch, up for the left side and down for the right
  flow(g, d) {
    const pts = (dig(d, g.list) || []).filter((p) => Number.isFinite(+p.x) && Number.isFinite(+p.y)), top = Math.max(2, ...pts.map((p) => Math.abs(p.y)));
    const W = 200, H = 96, mid = H / 2, k = (mid - 7) / top, ticks = dig(d, g.ticks) || [], l = fill(g.left, d), r = fill(g.right, d);
    const cols = pts.map((p, i) => {
      const x = p.x * W, w = Math.max(0, (pts[i + 1]?.x ?? p.to ?? 1) * W - x), h = Math.abs(p.y) * k, on = `style="transition-delay:${(0.25 + p.x * 0.9).toFixed(2)}s"`;
      if (!p.y || !w) return '';
      return `<rect class="m ${p.y > 0 ? 'l' : 'r'}" ${on} x="${f1(x)}" y="${f1(p.y > 0 ? mid - h : mid)}" width="${f1(Math.max(0.8, w - 0.8))}" height="${f1(h)}"/>`;
    }).join('');
    const lines = Array.from({ length: top }, (_, i) => i + 1).filter((n) => top < 5 || n % 2 === 0).map((n) => `<path class="g" d="M0 ${f1(mid - n * k)}H${W}M0 ${f1(mid + n * k)}H${W}"/>`).join('');
    const seams = ticks.length > 1 ? ticks.slice(1).map((_, i) => `<path class="g" d="M${f1(((i + 1) / ticks.length) * W)} 0V${H}"/>`).join('') : '';
    return `<div class="sp-card sp-flow" style="--l:${hue(g, 'leftColour', d, '#4aa3ff')};--r:${hue(g, 'rightColour', d, '#ff8a3c')}">${head(fill(g.title, d))}
      <div class="sp-key"><s class="disc l"></s><span>${esc(last(l, d))} ahead</span></div>
      <svg viewBox="-1 -1 ${W + 2} ${H + 2}">${lines}${seams}${cols}<path class="a" d="M0 ${mid}H${W}"/></svg>
      <div class="sp-key"><s class="disc r"></s><span>${esc(last(r, d))} ahead</span></div>${ticks.length ? `<div class="sp-ticks">${ticks.map((t) => `<i>${esc(t)}</i>`).join('')}</div>` : ''}${g.sub ? `<p>${esc(fill(g.sub, d))}</p>` : ''}</div>`;
  },
  plot(g, d) {
    const F = dig(d, g.field) || { w: 100, h: 60, lines: [] }, marks = dig(d, g.list) || [], s = F.w / 100, L = fill(g.left, d), R = fill(g.right, d);
    const body = marks.map((m, i) => {
      const x = m.x * F.w, y = m.y * F.h, right = m.side === 'right', q = (m.big ? 3.4 : 2) * s, on = `style="transition-delay:${(0.25 + (i / Math.max(1, marks.length)) * 0.9).toFixed(2)}s"`, c = `m ${right ? 'r' : 'l'}${m.big ? ' big' : ''}`;
      const shape = right ? `<path class="${c}" ${on} d="M${f1(x)} ${f1(y - q * 1.25)}L${f1(x + q * 1.25)} ${f1(y)}L${f1(x)} ${f1(y + q * 1.25)}L${f1(x - q * 1.25)} ${f1(y)}Z"/>` : `<circle class="${c}" ${on} cx="${f1(x)}" cy="${f1(y)}" r="${f1(q)}"/>`;
      return `${m.path ? `<path class="t ${right ? 'r' : 'l'}" ${on} d="${esc(m.path)}"/>` : ''}${shape}`;
    }).join('');
    const key = (n, side) => (n ? `<span><s class="disc ${side}"></s>${esc(n)}</span>` : '');
    // room round the plan for a mark on its edge; `top` is where the plan itself starts, if it leaves sky above
    const pad = 4 * s, y0 = Math.min(F.top ?? 0, ...marks.map((m) => m.y * F.h)) - pad;
    return `<div class="sp-card sp-plot" style="--l:${hue(g, 'leftColour', d, '#4aa3ff')};--r:${hue(g, 'rightColour', d, '#ff8a3c')};--s:${s}">${head(fill(g.title, d))}
      <svg viewBox="${f1(-pad)} ${f1(y0)} ${f1(F.w + pad * 2)} ${f1(F.h - y0 + pad)}">${F.ground ? `<path class="f" d="${esc(F.ground)}"/>` : ''}${(F.lines || []).map((p) => `<path class="n" d="${esc(p)}"/>`).join('')}${body}</svg>
      ${L || R ? `<div class="sp-key two">${key(L, 'l')}${key(R, 'r')}</div>` : ''}${g.sub ? `<p>${esc(fill(g.sub, d))}</p>` : ''}</div>`;
  },
  grid(g, d, { mark }) {
    const cols = dig(d, g.cols) || [], l = fill(g.left, d), r = fill(g.right, d), tot = rows(g.totals, d).map((t) => { const [k, v] = cut(t); return [k, ...pair(v)]; });
    const row = (name, k, side) => `<tr><th><s class="disc ${side}"></s>${mark(name)}<span>${esc(last(name, d))}</span></th>${cols.map((c) => `<td class="${+c[k] > 0 ? 'hit' : ''}">${esc(c[k] ?? '')}</td>`).join('')}${tot.map((t) => `<td class="tot">${tick(t[side === 'l' ? 1 : 2])}</td>`).join('')}</tr>`;
    return `<div class="sp-grid" style="--l:${hue(g, 'leftColour', d, '#4aa3ff')};--r:${hue(g, 'rightColour', d, '#ff8a3c')}"><table><tr><th>${esc(fill(g.title, d))}</th>${cols.map((c) => `<td>${esc(c.label ?? '')}</td>`).join('')}${tot.map((t) => `<td class="tot">${esc(t[0])}</td>`).join('')}</tr>${row(l, 'left', 'l')}${row(r, 'right', 'r')}</table></div>`;
  },
};
PANELS.box = PANELS.pip = PANELS.monitor;
// the kinds the older graphics layer has no way to draw: on a sequence that isn't `clear` they stand here
export const PANEL_ONLY = new Set(['versus', 'stat', 'stars', 'form', 'flow', 'plot', 'grid', 'monitor']);
export const PANEL_HOME = { left: { x: 0.03, y: 0.05, w: 0.4, h: 0.72 }, right: { x: 0.57, y: 0.05, w: 0.4, h: 0.72 }, low: { x: 0.04, y: 0.62, w: 0.92, h: 0.24 } };

const COUNT_MS = 700;
// The panel's element for a graphic, and `start()` for once it's on the page. `crest(name, px)` is a
// club's badge as markup, or nothing; `photo(g, data)` a person's picture.
export function createPanel(g, d, { crest = null, photo = null } = {}) {
  const el = document.createElement('div');
  el.className = `sq-g sq-p sp-room-${['score'].includes(g.kind) ? 'top' : ['lower'].includes(g.kind) ? 'name' : g.kind === 'grid' ? 'low' : 'side'}`;
  const mark = (name) => { const c = crest && name ? crest(name, 64) : ''; return c ? `<span class="sp-crest">${c}</span>` : ''; };
  el.innerHTML = PANELS[g.kind](g, d, { mark });
  // one after another down the panel
  el.querySelectorAll('.sp-row,.sp-list>div,.sp-star,.sp-pips s,.sp-three>div').forEach((e, i) => { e.style.transitionDelay = `${(0.15 + i * 0.09).toFixed(2)}s`; });
  const show = (box, ask) => Promise.resolve(photo?.(...ask)).then((url) => {
    const img = box.querySelector('img');
    if (!url || !img) return;
    img.src = url; img.hidden = false; box.querySelector('span').hidden = true;
  }).catch(() => { /* the number stands in */ });
  return {
    el,
    start() {
      el.classList.add('in');
      if (photo && g.kind === 'profile') show(el.querySelector('.sp-photo'), [g, d]);
      if (photo && g.kind === 'stars') el.querySelectorAll('.sp-photo').forEach((b) => show(b, [{ who: 'p' }, { p: dig(d, g.list)[+b.dataset.who] }]));
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const t0 = performance.now(), ns = [...el.querySelectorAll('[data-n]')].filter((n) => +n.dataset.n > 1);
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / COUNT_MS), e = 1 - (1 - k) ** 3;
        for (const n of ns) n.textContent = String(Math.round(+n.dataset.n * e));
        if (k < 1 && el.isConnected) requestAnimationFrame(step); else for (const n of ns) n.textContent = n.dataset.n;
      };
      if (ns.length) step();
    },
  };
}
