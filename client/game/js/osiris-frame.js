// The cockpit skin's chassis: one SVG, drawn from the live layout and the live theme.
//
// It is built as an image, not as inline SVG, on purpose. An SVG filter in the page is re-run
// whenever anything over it repaints, and a log that scrolls repaints all day; an SVG decoded as
// an image is rasterised once and is then a bitmap like any other background. The cost is that
// an image can't see the page's CSS variables or webfonts, so every colour is resolved here to
// rgb() and the frame carries no lettering. osiris.js rebuilds it when the layout or the theme
// changes, never per frame. docs/reference/osiris.md.

// What the frame draws round. `plate` is steel round the element; `lip` a dark rim at the
// screen's edge; `spill` the screen's light thrown onto its bezel; `tone` which theme colour
// lights it ('ac' the accent, 'ac2' the theme's --cyan).
export function measure() {
  const vis = (el) => {
    if (!el || !el.isConnected) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 6 || r.height < 6) return null;
    if (getComputedStyle(el).visibility === 'hidden') return null;
    return r;
  };
  const items = [];
  const add = (el, o) => { const r = vis(el); if (r) items.push({ r, ...o }); };
  const $ = (s) => document.querySelector(s);
  add($('#header'), { plate: 8, tone: 'ac' });
  for (const s of ['#header .logo', '#handle-display', '#credits-display', '#header-weapon']) add($(s), { lip: 1, spill: 1, tone: s === '#header .logo' ? 'ac' : 'ac2' });
  for (const sec of document.querySelectorAll('#sidebar > .sidebar-section')) add(sec, { plate: 7, lip: 1, spill: 1, tone: 'ac2', bolts: 1 });
  add($('#output'), { plate: 10, lip: 1, spill: 1, tone: 'ac', bolts: 1 });
  add($('#area-pane'), { plate: 10, lip: 1, spill: 1, tone: 'ac', bolts: 1 });
  add($('#bottom-input-wrap'), { plate: 4, tone: 'ac', bolts: 1 });
  add($('#input-area'), { lip: 1, spill: 1, tone: 'ac' });
  // The gutter between the sidebar and the workspace carries the cable run.
  const sb = vis($('#sidebar')), oc = vis($('#output-container'));
  let gutter = null;
  if (sb && oc) {
    const left = sb.right <= oc.left ? sb.right : oc.right, right = sb.right <= oc.left ? oc.left : sb.left;
    if (right - left > 8) gutter = { x: (left + right) / 2, top: Math.min(sb.top, oc.top), bottom: Math.max(sb.bottom, oc.bottom) };
  }
  return { w: innerWidth, h: innerHeight, items, gutter };
}

// The theme, resolved. A probe element turns any variable into rgb(); the mixes are done here.
export function themeColours() {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const read = (v, fb) => {
    probe.style.color = '';
    probe.style.color = `var(${v}, ${fb})`;
    const m = getComputedStyle(probe).color.match(/[\d.]+/g);
    return m ? m.slice(0, 3).map(Number) : [0, 0, 0];
  };
  const c = {
    bg: read('--bg', '#05050a'), bg3: read('--bg3', '#15151f'), border: read('--border', '#2a2a40'),
    ac: read('--accent', '#ff2ec4'), ac2: read('--cyan', '#28e5ff'), warn: read('--orange', '#ff9a3c'),
  };
  probe.remove();
  const mix = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t));
  const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const light = lum(c.bg) > 0.5;
  const gun = [42, 48, 56];
  const steel = mix(mix(c.bg3, gun, light ? 0.25 : 0.45), c.ac, 0.05);
  return {
    light,
    base: mix(c.bg, steel, light ? 0.55 : 0.4),
    steel,
    grid: mix(c.border, c.ac2, 0.2),
    ac: c.ac, ac2: c.ac2, warn: c.warn,
    bolt: mix(steel, [255, 255, 255], 0.28),
    cable: mix(steel, [0, 0, 0], 0.35),
    braid: mix(steel, [255, 255, 255], 0.1),
  };
}

const rgb = (a, o = 1) => (o >= 1 ? `rgb(${a[0]},${a[1]},${a[2]})` : `rgba(${a[0]},${a[1]},${a[2]},${o})`);
const f1 = (n) => Math.round(n * 10) / 10;
const chamf = (x, y, w, h, c) => `${f1(x)},${f1(y)} ${f1(x + w - c)},${f1(y)} ${f1(x + w)},${f1(y + c)} ${f1(x + w)},${f1(y + h)} ${f1(x + c)},${f1(y + h)} ${f1(x)},${f1(y + h - c)}`;

export function frameSvg({ w, h, items, gutter }, col) {
  let plates = '', inner = '', lips = '', spillA = '', spillB = '', neonA = '', neonB = '', bolts = '', hex = '';
  for (const it of items) {
    const { r } = it;
    if (it.plate) {
      const p = it.plate, c = Math.min(13, (r.height + 2 * p) / 3), X = r.left - p, Y = r.top - p, W = r.width + 2 * p, H = r.height + 2 * p;
      plates += `<polygon points="${chamf(X, Y, W, H, c)}"/>`;
      inner += `<polygon points="${chamf(X + 3, Y + 3, W - 6, H - 6, Math.max(1, c - 1))}"/>`;
      const edge = `<path d="M${f1(X + c + 3)} ${f1(Y + 0.8)}H${f1(X + Math.min(W * 0.3, 160))}"/><path d="M${f1(X + W - c + 1.5)} ${f1(Y + 2)}L${f1(X + W - 2)} ${f1(Y + c - 1.5)}"/>`;
      if (it.tone === 'ac2') neonB += edge; else neonA += edge;
      if (it.bolts && H > 44) for (const [a, b] of [[X + 7, Y + H - 7], [X + W - 7, Y + H - 7]]) {
        bolts += `<circle cx="${f1(a)}" cy="${f1(b)}" r="2.6"/>`;
        hex += `<polygon points="${[0, 1, 2, 3, 4, 5].map((k) => `${f1(a + 1.2 * Math.cos(k * 1.047))},${f1(b + 1.2 * Math.sin(k * 1.047))}`).join(' ')}"/>`;
      }
    }
    if (it.lip) lips += `<rect x="${f1(r.left - 2.5)}" y="${f1(r.top - 2.5)}" width="${f1(r.width + 5)}" height="${f1(r.height + 5)}" rx="5"/>`;
    if (it.spill) {
      const s = `<rect x="${f1(r.left)}" y="${f1(r.top)}" width="${f1(r.width)}" height="${f1(r.height)}" rx="4"/>`;
      if (it.tone === 'ac2') spillB += s; else spillA += s;
    }
  }
  let cables = '';
  if (gutter) {
    const { x, top, bottom } = gutter, len = bottom - top;
    const wob = (dx, k) => `M${f1(x + dx)} ${f1(top - 20)} C${f1(x + dx - 6 * k)} ${f1(top + len * 0.3)} ${f1(x + dx + 6 * k)} ${f1(top + len * 0.5)} ${f1(x + dx - 2 * k)} ${f1(top + len * 0.72)} S${f1(x + dx + 4 * k)} ${f1(bottom - 10)} ${f1(x + dx)} ${f1(bottom + 20)}`;
    cables = `<g filter="url(#drop)"><g fill="none" stroke-linecap="round" filter="url(#tube)"><path d="${wob(-3, 1)}" stroke="url(#braid)" stroke-width="9"/><path d="${wob(4, -1)}" stroke="${rgb(col.cable)}" stroke-width="5"/></g></g>`
      + `<g filter="url(#dome)" fill="${rgb(col.steel)}"><rect x="${f1(x - 9)}" y="${f1(top + len * 0.62)}" width="18" height="14" rx="3"/></g>`
      + `<g filter="url(#glow)" fill="${rgb(col.ac2)}"><rect x="${f1(x - 6)}" y="${f1(top + len * 0.62 + 6)}" width="12" height="2"/></g>`;
  }
  const spillO = col.light ? 0.12 : 0.24;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs>
<filter id="metal" x="-1%" y="-1%" width="102%" height="102%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency=".015 1.4" numOctaves="2" seed="5" result="n"/>
<feColorMatrix in="n" type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 .14 0 0 0 -.04" result="brush"/>
<feGaussianBlur in="SourceAlpha" stdDeviation="1.8" result="bump"/>
<feDiffuseLighting in="bump" surfaceScale="3.5" diffuseConstant="1.15" lighting-color="#fff" result="diff"><feDistantLight azimuth="250" elevation="55"/></feDiffuseLighting>
<feComposite in="SourceGraphic" in2="diff" operator="arithmetic" k1="1.2" result="lit"/>
<feSpecularLighting in="bump" surfaceScale="3.5" specularConstant=".6" specularExponent="38" lighting-color="#e3ecff" result="spec"><feDistantLight azimuth="250" elevation="33"/></feSpecularLighting>
<feComposite in="brush" in2="lit" operator="over" result="b1"/><feComposite in="spec" in2="b1" operator="arithmetic" k2=".75" k3="1" result="b2"/><feComposite in="b2" in2="SourceAlpha" operator="in"/></filter>
<filter id="dome" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="1" result="b"/><feDiffuseLighting in="b" surfaceScale="2.5" diffuseConstant="1.25" result="d"><feDistantLight azimuth="250" elevation="45"/></feDiffuseLighting><feComposite in="SourceGraphic" in2="d" operator="arithmetic" k1="1.3" result="l"/><feSpecularLighting in="b" surfaceScale="2.5" specularConstant=".9" specularExponent="36" result="s"><feDistantLight azimuth="250" elevation="40"/></feSpecularLighting><feComposite in="s" in2="l" operator="arithmetic" k2=".85" k3="1" result="o"/><feComposite in="o" in2="SourceAlpha" operator="in"/></filter>
<filter id="tube" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="2.2" result="b"/><feDiffuseLighting in="b" surfaceScale="5" diffuseConstant="1.1" result="d"><feDistantLight azimuth="250" elevation="45"/></feDiffuseLighting><feComposite in="SourceGraphic" in2="d" operator="arithmetic" k1="1.5" result="l"/><feSpecularLighting in="b" surfaceScale="5" specularConstant=".8" specularExponent="28" result="s"><feDistantLight azimuth="250" elevation="40"/></feSpecularLighting><feComposite in="s" in2="l" operator="arithmetic" k2=".65" k3="1" result="o"/><feComposite in="o" in2="SourceAlpha" operator="in"/></filter>
<filter id="drop" x="-5%" y="-5%" width="110%" height="115%"><feGaussianBlur in="SourceAlpha" stdDeviation="6"/><feOffset dy="7"/><feComponentTransfer><feFuncA type="linear" slope="${col.light ? 0.35 : 0.85}"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<filter id="inset"><feFlood flood-color="#000"/><feComposite in2="SourceAlpha" operator="out"/><feGaussianBlur stdDeviation="3"/><feOffset dy="2" result="s"/><feComposite in="s" in2="SourceAlpha" operator="in" result="i"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="i"/></feMerge></filter>
<filter id="glow" x="-20%" y="-300%" width="140%" height="700%"><feGaussianBlur stdDeviation="2.4" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<filter id="bloom" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="11"/></filter>
<pattern id="grid" width="14" height="14" patternUnits="userSpaceOnUse"><path d="M14 0H0V14" fill="none" stroke="${rgb(col.grid, 0.16)}"/></pattern>
<pattern id="braid" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><rect width="6" height="6" fill="${rgb(col.cable)}"/><path d="M0 0L6 6M6 0L0 6" stroke="${rgb(col.braid)}" stroke-width="1.4"/></pattern>
</defs>
<rect width="${w}" height="${h}" fill="${rgb(col.base)}"/><rect width="${w}" height="${h}" fill="url(#grid)"/>
<g filter="url(#drop)"><g fill="${rgb(col.steel)}" filter="url(#metal)">${plates}</g></g>
<g fill="none" stroke="rgba(255,255,255,${col.light ? 0.25 : 0.05})">${inner}</g>
<g fill="none" stroke-width="10" stroke="${rgb(col.ac)}" opacity="${spillO}" filter="url(#bloom)">${spillA}</g>
<g fill="none" stroke-width="10" stroke="${rgb(col.ac2)}" opacity="${spillO}" filter="url(#bloom)">${spillB}</g>
<g fill="#000" fill-opacity="${col.light ? 0.25 : 0.7}" stroke="rgba(255,255,255,0.08)" filter="url(#inset)">${lips}</g>
<g fill="none" stroke-width="2" stroke="${rgb(col.ac)}" filter="url(#glow)">${neonA}</g>
<g fill="none" stroke-width="2" stroke="${rgb(col.ac2)}" filter="url(#glow)">${neonB}</g>
<g fill="${rgb(col.bolt)}" filter="url(#dome)">${bolts}</g><g fill="rgba(0,0,0,0.75)">${hex}</g>
${cables}
</svg>`;
}
