// The highlight shows' graphics (plugins/broadcast/sports/highlight-show.js): one card per page,
// `fx.page` open, top, final, replay, react, table, leaders, story, guest, matchup or close, branded in the
// show's own colour. A replay runs the play itself (tv-replay.js has what goes over it). One with no payload
// is a play diagram, seeded by the man and the moment, so every set draws the same one: a rink with the puck's path into the net,
// the fight or the hit; a diamond with the ball's flight and the runners coming round.
// On the 'textgames' rung the same card is drawn in characters. Nothing here decides anything.
import { loadCss } from '../../../shared/dom.js';
import { replayHtml } from './tv-replay.js';

const CSS = await loadCss(new URL('./tv-showcard.css', import.meta.url));
function ensureCss() {
  if (document.getElementById('tv-showcard-styles')) return;
  const s = document.createElement('style');
  s.id = 'tv-showcard-styles';
  s.textContent = CSS;
  document.head.appendChild(s);
}

function rng(key) {
  let h = 0x811c9dc5;
  for (const ch of String(key)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  let s = h >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pips = (form = [], esc) => `<span class="sc-pips">${form.map((r) => `<i class="${r === 'W' ? 'w' : r === 'O' ? 'o' : 'l'}">${esc(r)}</i>`).join('')}</span>`;
const LABEL = { open: '', final: 'FINAL', replay: 'REPLAY', react: 'REPLAY', top: 'COUNTDOWN', table: 'STANDINGS', leaders: 'LEADERS', story: 'STORYLINE', guest: '', matchup: 'COMING UP', close: '' };

// The rink, the puck's path and what happened: SVG, 300 x 150.
function rinkSvg(r, colour) {
  const R = rng(r.seed || r.player || 'x');
  const right = R() < 0.5, gx = right ? 270 : 30;
  let marks = '';
  if (r.kind === 'fight' || r.kind === 'death') {
    const x = 70 + R() * 160, y = 35 + R() * 80;
    marks = r.kind === 'fight'
      ? `<circle class="sc-man a" cx="${x - 14}" cy="${y}" r="6"/><circle class="sc-man b" cx="${x + 14}" cy="${y}" r="6"/><g class="sc-burst" transform="translate(${x},${y})">${Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return `<line x1="${(Math.cos(a) * 8).toFixed(1)}" y1="${(Math.sin(a) * 8).toFixed(1)}" x2="${(Math.cos(a) * 18).toFixed(1)}" y2="${(Math.sin(a) * 18).toFixed(1)}"/>`; }).join('')}</g>`
      : `<circle class="sc-hitter" cx="${x - 40}" cy="${y - 10}" r="6"><animate attributeName="cx" from="${x - 60}" to="${x - 8}" dur="0.9s" fill="freeze"/></circle><g class="sc-down" transform="translate(${x},${y})"><circle r="7"/><path d="M-4 -4 L4 4 M4 -4 L-4 4"/></g><circle class="sc-pulse" cx="${x}" cy="${y}" r="10"/>`;
  } else {
    const pts = [[right ? 60 + R() * 60 : 180 + R() * 60, 30 + R() * 90]];
    for (let i = 0; i < 2; i++) pts.push([pts[i][0] + (right ? 1 : -1) * (30 + R() * 30), 30 + R() * 90]);
    pts.push([gx + (right ? -6 : 6), 75 + (R() - 0.5) * 8]);
    const d = `M${pts.map(([x, y]) => `${x.toFixed(0)} ${y.toFixed(0)}`).join(' L')}`;
    marks = pts.slice(0, -1).map(([x, y], i) => `<circle class="sc-man ${i === pts.length - 2 ? 'a' : 'mate'}" cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="5"/>`).join('') +
      `<path class="sc-path" d="${d}" pathLength="100"/><circle class="sc-puck" r="3.4"><animateMotion dur="1.6s" fill="freeze" path="${d}"/></circle>` +
      `<g class="sc-goal-light" transform="translate(${gx},${right ? 40 : 40})"><circle r="5"/></g>`;
  }
  return `<svg class="sc-rink" viewBox="0 0 300 150" style="--club:${colour}">` +
    `<rect x="4" y="4" width="292" height="142" rx="40" class="ice"/>` +
    `<line x1="150" y1="4" x2="150" y2="146" class="red"/><line x1="100" y1="4" x2="100" y2="146" class="blue"/><line x1="200" y1="4" x2="200" y2="146" class="blue"/>` +
    `<circle cx="150" cy="75" r="18" class="faceoff"/>` +
    `<rect x="22" y="66" width="8" height="18" class="net"/><rect x="270" y="66" width="8" height="18" class="net"/>` +
    marks + `</svg>`;
}
// The diamond, the ball's flight and the runners: SVG, 300 x 170.
function diamondSvg(r) {
  const R = rng(r.seed || r.player || 'x');
  const home = [150, 150], bases = [[205, 95], [150, 40], [95, 95]];
  const deep = r.kind === 'grandslam' || r.play === 'homerun';
  const ang = -Math.PI / 2 + (R() - 0.5) * 1.3, dist = deep ? 150 + R() * 10 : 70 + R() * 50;
  const land = [home[0] + Math.cos(ang) * dist, home[1] + Math.sin(ang) * dist];
  const ctrl = [(home[0] + land[0]) / 2, Math.min(home[1], land[1]) - (deep ? 60 : 30)];
  const flight = `M${home[0]} ${home[1]} Q${ctrl[0].toFixed(0)} ${ctrl[1].toFixed(0)} ${land[0].toFixed(0)} ${land[1].toFixed(0)}`;
  const runners = r.kind === 'grandslam' ? 4 : r.kind === 'late' || r.kind === 'decider' || r.walkoff ? 2 : 1;
  const loop = `M${home[0]} ${home[1]} L${bases[0]} L${bases[1]} L${bases[2]} L${home[0]} ${home[1]}`;
  const run = Array.from({ length: runners }, (_, i) => `<circle class="sc-runner" r="4"><animateMotion dur="2.2s" begin="${(0.4 + i * 0.25).toFixed(2)}s" fill="freeze" keyPoints="${(i / 4).toFixed(2)};1" keyTimes="0;1" calcMode="linear" path="${loop}"/></circle>`).join('');
  return `<svg class="sc-diamond" viewBox="0 0 300 170">` +
    `<path d="M150 150 L10 20 A200 200 0 0 1 290 20 Z" class="grass"/>` +
    `<path d="M150 150 L205 95 L150 40 L95 95 Z" class="dirt"/>` +
    bases.map(([x, y]) => `<rect x="${x - 4}" y="${y - 4}" width="8" height="8" class="base" transform="rotate(45 ${x} ${y})"/>`).join('') +
    `<path d="M10 20 A200 200 0 0 1 290 20" class="wall"/>` +
    `<path class="sc-path" d="${flight}" pathLength="100"/><circle class="sc-ball" r="3"><animateMotion dur="1.3s" fill="freeze" path="${flight}"/></circle>` +
    (deep ? `<circle class="sc-pulse" cx="${land[0].toFixed(0)}" cy="${land[1].toFixed(0)}" r="9"/>` : '') + run + `</svg>`;
}

// THE SAME CARD ON THE SET. With the 3-D stage up, a page is drawn as panels beside whoever's talking
// (sequence.js GFX, seq-panels.js) instead of a card over them. Returns { gfx, data, secs, sting }, or null for a
// page that has none (a replay, which takes the screen). A `panel` page brings its own.
export function showPanels(fx, { colour = () => '' } = {}) {
  ensureCss();
  const c = (n) => colour(n, fx.sport) || '', secs = (fx.span || fx.duration || 12) + 1.5, wins = (f) => (f || []).filter((r) => r === 'W').length;
  const out = (gfx, data = fx, more = {}) => ({ gfx, data, secs, ...more });
  const place = (n) => (n ? ordinal(n) : '-');
  const pair = (title, l, r, rows, more = {}) => ({ kind: 'versus', title, left: l?.name || '', right: r?.name || '', leftColour: c(l?.name), rightColour: c(r?.name), rows, ...more });
  switch (fx.page) {
    case 'open': return out([{ kind: 'lower', text: '{show}', sub: '{tagline}' }], fx, { sting: fx.show });
    case 'close': return out([{ kind: 'lower', text: '{show}', sub: '{tagline}' }]);
    case 'final': return fx.cols?.length
      ? out([{ kind: 'grid', title: 'Final', cols: 'cols', left: '{away}', right: '{home}', leftColour: fx.paint?.[0] || c(fx.away?.name), rightColour: fx.paint?.[1] || c(fx.home?.name), totals: fx.totals || [] }], { ...fx, away: fx.away.name, home: fx.home.name, ...(fx.nicks ? { awayNick: fx.nicks[0], homeNick: fx.nicks[1] } : {}) }, { sting: fx.sting || '' })
      : out([pair('Final', fx.away, fx.home, [`Record: ${fx.away?.record || '-'} | ${fx.home?.record || '-'}`], { leftScore: String(fx.awayScore), rightScore: String(fx.homeScore) })]);
    case 'table': return out([{ kind: 'table', title: 'The table', list: 'rows', row: '{rank}. {team}: {record}', limit: 8 }]);
    case 'leaders': return out([{ kind: 'table', title: fx.title || 'Leaders', list: 'leaders', row: '{name}: {big}', limit: 5 }]);
    case 'story': {
      if (fx.club) return out([{ kind: 'form', title: fx.head, name: fx.club, value: fx.record || '', sub: fx.rank ? `${place(fx.rank)} in the league` : '', list: 'form', colour: c(fx.club) }]);
      const [a, b] = (fx.clubs || []).map((name) => ({ name })), s = fx.series;
      return out([pair(fx.head, a, b, [...(fx.records ? [`Record: ${fx.records[0]} | ${fx.records[1]}`] : []), ...(s ? [`Wins: ${s[0]} | ${s[1]}`] : [])], fx.gap != null && !s ? { sub: '' } : {})]);
    }
    case 'matchup': {
      const s = fx.series || [0, 0];
      return out([pair(fx.final ? 'The final' : fx.when || 'Coming up', fx.away, fx.home, [`Record: ${fx.away?.record || '-'} | ${fx.home?.record || '-'}`, `In the table: ${place(fx.away?.rank)} | ${place(fx.home?.rank)}`, `Last five: ${wins(fx.away?.form)} | ${wins(fx.home?.form)}`, ...(s[0] + s[1] ? [`Against each other: ${s[0]} | ${s[1]}`] : [])])]);
    }
    // on the phone they've no chair, so it's a card beside the host; in the studio it's their name, under them
    case 'guest': return fx.phone ? out([{ kind: 'story', tag: 'On the phone', title: '{guest}', text: '{role}' }]) : out([{ kind: 'lower', text: '{guest}', sub: '{role}' }], fx, { on: fx.guest });
    case 'panel': case 'react': return out(fx.gfx || [], fx.data || {});
    case 'top': return out([{ kind: 'stat', title: '{show}', value: '{count}', label: 'plays of the day', pips: '{count}' }], fx, { sting: `Top ${fx.count}` });
    default: return null;
  }
}


// `h` the TV's helpers: esc, crest(name, size, cls), colour(name, sport), net (the network tag).
export function showCardHtml(fx, h, text = false) {
  ensureCss();
  const { esc } = h, sport = fx.sport, col = (n) => h.colour(n, sport);
  if (text) return `<div class="tv-pg tv-pg-text"><pre class="tv-pg-pre">${esc(showCardText(fx).join('\n'))}</pre><div class="tv-pg-caption" aria-live="off"></div></div>`;
  const num = (v, cls = '') => `<b class="sc-num ${cls}" style="--to:${v | 0}">${v | 0}</b>`;
  const club = (t, cls = '') => `<div class="sc-club ${cls}" style="--club:${col(t?.name)}">${h.crest(t?.name, 54, 'sc-crest') || ''}<div class="sc-club-txt"><b>${esc(t?.name || '')}</b><span>${esc(t?.record || '')}${t?.rank ? ` · ${ordinal(t.rank)}` : ''}</span>${t?.form?.length ? pips(t.form, esc) : ''}</div></div>`;
  let body = '';
  switch (fx.page) {
    case 'open': case 'close':
      body = `<div class="sc-title"><div class="sc-name">${esc(fx.show)}</div>${fx.tagline ? `<div class="sc-tag">${esc(fx.tagline)}</div>` : ''}<div class="sc-hosts">${(fx.hosts || []).map((n) => `<span>${esc(n)}</span>`).join('<i>&amp;</i>')}</div>${fx.page === 'close' ? '<div class="sc-tag small">KSAB5</div>' : ''}</div>`;
      break;
    case 'final': {
      const aw = fx.awayScore > fx.homeScore;
      body = `<div class="sc-final">${club(fx.away, aw ? 'win' : 'lose')}<div class="sc-score">${num(fx.awayScore, aw ? 'win' : '')}<i>FINAL</i>${num(fx.homeScore, aw ? '' : 'win')}</div>${club(fx.home, aw ? 'lose' : 'win')}</div>` +
        (fx.venue ? `<div class="sc-venue">${esc(fx.venue)}</div>` : '');
      break;
    }
    case 'replay': {
      const r = fx.replay || {};
      // with the play's own payload (`r.gd`) the TV runs it in the real rink or park (tv.js _mountReplay) into
      // .sc-live, full frame, with tv-replay.js's graphics over it; without one, the diagram
      if (r.gd) { body = replayHtml(fx, h); break; }
      const pic = sport === 'hockey' ? rinkSvg(r, col(r.team)) : diamondSvg(r);
      body = `<div class="sc-replay"><div class="sc-pic"><span class="sc-rec"><i></i>REPLAY</span><span class="sc-brk tl"></span><span class="sc-brk tr"></span><span class="sc-brk bl"></span><span class="sc-brk br"></span>${pic}</div>` +
        `<div class="sc-play" style="--club:${col(r.team)}"><div class="sc-kind">${esc(r.label || 'THE PLAY')}</div>` +
        `${h.crest(r.team, 44, 'sc-crest') || ''}<div class="sc-man">${esc(r.player || '')}</div><div class="sc-when">${esc(r.team || '')} · ${esc(r.when || '')}</div>` +
        `${r.of > 1 ? `<div class="sc-count">${r.n} of ${r.of}</div>` : ''}</div></div>`;
      break;
    }
    // Back from the replay with no set to go back to: the picture is squeezed into one side and the play's numbers are
    // beside it.
    case 'react': {
      const r = fx.replay || {};
      body = `<div class="sc-squeeze" style="--club:${col(r.team)}"><div class="sc-pic live"><div class="sc-live"></div><span class="sc-rec"><i></i>REPLAY</span></div>` +
        `<div class="sc-side"><div class="sc-kind">${esc(r.label || '')}</div><div class="sc-man">${esc(r.player || '')}</div><div class="sc-when">${esc([r.team, r.when].filter(Boolean).join(' · '))}</div>` +
        `${(r.chips || []).slice(0, 4).map(([k, v]) => `<div class="sc-chip"><i>${esc(k)}</i><b>${esc(v)}</b></div>`).join('')}</div></div>`;
      break;
    }
    case 'top':
      body = `<div class="sc-top"><b>${fx.count | 0}</b><div><i>PLAYS OF THE DAY</i><div class="sc-top-clubs">${(fx.clubs || []).map((n) => h.crest(n, 44, 'sc-crest') || '').join('')}</div></div></div>`;
      break;
    case 'table':
      body = `<div class="sc-table"><div class="sc-th"><span>CLUB</span><b>${sport === 'hockey' ? 'W-L-OTL' : 'W-L'}</b><b>${sport === 'hockey' ? 'PTS' : 'RD'}</b><b>LAST 5</b></div>` +
        (fx.rows || []).map((r, i) => `<div class="sc-tr" style="animation-delay:${(0.3 + i * 0.07).toFixed(2)}s;--club:${col(r.team)}"><i>${r.rank}</i>${h.crest(r.team, 20, 'sc-crest') || '<span class="chip"></span>'}<span class="nm">${esc(r.team)}</span><b>${esc(r.record)}</b><b>${sport === 'hockey' ? r.pts : (r.pts > 0 ? '+' : '') + r.pts}</b>${pips(r.form, esc)}</div>`).join('') + `</div>`;
      break;
    case 'leaders': {
      body = `<div class="sc-leaders"><div class="sc-sub">${esc(fx.title || '')}</div>` + (fx.leaders || []).map((m, i) =>
        `<div class="sc-ld" style="animation-delay:${(0.3 + i * 0.12).toFixed(2)}s;--w:${100 - i * 14}%"><i>${i + 1}</i><span class="nm">${esc(m.name)}</span><span class="st">${esc(m.stat)}</span><span class="bar"></span></div>`).join('') + `</div>`;
      break;
    }
    case 'story': {
      const tone = fx.tone || 'race';
      if (fx.club) {
        body = `<div class="sc-story ${tone}" style="--club:${col(fx.club)}"><div class="sc-head">${esc(fx.head || '')}</div>${h.crest(fx.club, 84, 'sc-crest big') || ''}<div class="sc-man">${esc(fx.club)}</div><div class="sc-when">${esc(fx.record || '')}${fx.rank ? ` · ${ordinal(fx.rank)}` : ''}</div>${pips(fx.form || [], esc)}</div>`;
      } else {
        const [a, b] = fx.clubs || [];
        const mid = fx.series ? `<div class="sc-score small"><b>${fx.series[0]}</b><i>SERIES</i><b>${fx.series[1]}</b></div>` : fx.gap != null ? `<div class="sc-score small"><i>${fx.gap === 0 ? 'LEVEL' : `GAP ${Math.abs(fx.gap)}`}</i></div>` : '<div class="sc-vs">vs</div>';
        body = `<div class="sc-story ${tone}"><div class="sc-head">${esc(fx.head || '')}</div><div class="sc-final">${club({ name: a, record: fx.records?.[0] })}${mid}${club({ name: b, record: fx.records?.[1] })}</div>` +
          (fx.games?.length ? `<div class="sc-games">${fx.games.map((g) => `<span>${esc(g.away)} ${g.awayScore} · ${esc(g.home)} ${g.homeScore}${g.ot ? ' OT' : ''}</span>`).join('')}</div>` : '') + `</div>`;
      }
      break;
    }
    case 'guest':
      return `<div class="sc-l3" style="--brand:${fx.colour}"><span class="sc-l3-tag">${esc(fx.label || 'GUEST')}</span><b>${esc(fx.guest || '')}</b><i>${esc(fx.role || '')}</i></div>`;
    case 'matchup': {
      const s = fx.series || [0, 0];
      body = `<div class="sc-head small">${esc(fx.when || '')}${fx.final ? ' · THE FINAL' : ''}</div><div class="sc-final">${club(fx.away)}<div class="sc-score small">${num(s[0])}<i>${s[0] + s[1] ? 'SERIES' : 'FIRST MEETING'}</i>${num(s[1])}</div>${club(fx.home)}</div>` +
        (fx.games?.length ? `<div class="sc-games">${fx.games.map((g) => `<span>${esc(g.away)} ${g.awayScore} · ${esc(g.home)} ${g.homeScore}${g.ot ? ' OT' : ''}</span>`).join('')}</div>` : '');
      break;
    }
    // a chart with no set to stand it on: the panel fills the card (tv.js puts it in .sc-panel)
    case 'panel': body = '<div class="sc-panel"></div>'; break;
    default: body = '';
  }
  const mark = fx.page === 'final' ? (fx.awayScore > fx.homeScore ? fx.away?.name : fx.home?.name)
    : fx.page === 'replay' || fx.page === 'react' ? fx.replay?.team : fx.page === 'story' ? (fx.club || fx.clubs?.[0]) : fx.page === 'matchup' ? fx.home?.name : null;
  const water = mark ? (h.crest(mark, 320, 'sc-water') || '') : '';
  const markCol = mark ? col(mark) : fx.colour;
  return `<div class="sc-card page-${esc(fx.page)}" style="--brand:${fx.colour};--brand2:${fx.accent || fx.colour};--mark:${markCol}">` +
    `<div class="sc-bg" aria-hidden="true"><i class="s1"></i><i class="s2"></i><span class="sc-lines"></span>${water}</div>` +
    `<div class="sc-wipe" aria-hidden="true"><i></i><i></i><i></i></div>` +
    `<div class="sc-bar"><span class="sc-show">${esc(fx.show || '')}</span>${fx.label || LABEL[fx.page] ? `<span class="sc-label">${esc(fx.label || LABEL[fx.page])}</span>` : ''}</div>` +
    `<div class="sc-body">${body}</div><div class="tv-pg-caption" aria-live="off"></div></div>`;
}

function ordinal(n) { const v = n % 100; return n + ((v >= 11 && v <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'); }

// The card in characters, for the 'textgames' rung.
export function showCardText(fx) {
  const pad = (v, n) => String(v ?? '').slice(0, n).padEnd(n), side = (t) => `${pad(t?.name, 24)} ${pad(t?.record, 9)} ${(t?.form || []).join('')}`;
  const out = [`== ${String(fx.show || '').toUpperCase()}${LABEL[fx.page] ? ` : ${LABEL[fx.page]}` : ''} ==`, ''];
  switch (fx.page) {
    case 'open': case 'close': out.push(fx.tagline || '', '', (fx.hosts || []).join(' & ')); break;
    case 'final': out.push(`${side(fx.away)} ${fx.awayScore}`, `${side(fx.home)} ${fx.homeScore}`, '', fx.venue || ''); break;
    case 'top': out.push(...(fx.text || []), '', ...(fx.clubs || [])); break;
    case 'react': case 'replay': { const r = fx.replay || {}; out.push(`${r.rank ? `No. ${r.rank}. ` : ''}${r.label || 'THE PLAY'}: ${r.player}`, `${r.team} · ${r.when}`, '', ...(r.score ? [`${fx.away?.name} ${r.score[0]}, ${fx.home?.name} ${r.score[1]}`] : []), ...(r.chips || []).map(([k, v]) => `${k}: ${v}`)); break; }
    case 'table': out.push(...(fx.rows || []).map((r) => `${String(r.rank).padStart(2)}. ${pad(r.team, 24)} ${pad(r.record, 9)} ${pad(r.pts, 4)} ${(r.form || []).join('')}`)); break;
    case 'leaders': out.push(fx.title || '', ...(fx.leaders || []).map((m, i) => `${i + 1}. ${pad(m.name, 24)} ${m.stat}`)); break;
    case 'story': out.push(fx.head || '', fx.club ? `${fx.club} ${fx.record || ''} ${(fx.form || []).join('')}` : (fx.clubs || []).join(' vs '), ...(fx.series ? [`Series ${fx.series[0]}-${fx.series[1]}`] : [])); break;
    case 'guest': out.push(`${fx.label}: ${fx.guest}, ${fx.role}`); break;
    case 'panel': out.push(...(fx.text || [])); break;
    case 'matchup': out.push(fx.when || '', side(fx.away), side(fx.home), `Series ${(fx.series || [0, 0]).join('-')}`); break;
  }
  return out;
}
