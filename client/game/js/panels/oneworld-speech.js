// WHAT PEOPLE SAY IN A ROOM WALKED IN GLASS (one-world-interiors.md, phase C): the Room Stage's speech, ported.
// npc-bubbles.js sends the same three events it sends the Stage, and this answers them for the room you're in:
//   `npc:speaking`  the line goes over the speaker's head (and `over` is set, so the bottom bubble isn't shown too),
//                   and they stand on the talk clip while it lasts (`clipOf`)
//   `npc:place`     their sex, and where their head is on the room's plan, the frame oneworld-sound.js poses the ear in
//   `npc:voice`     the line's handle, kept on them while they walk (`tick`)
// Nothing here decides anything; who's where is oneworld-people.js placePeople, as the Stage's placeOf.
// It also puts each person's name over their head, as the Stage's .rs-tag does (hidden by the same `rs-no-tags`, the
// Stage's N), and not through a wall: a name is HTML over the picture, so the room's depth can't hide it (roomSees).

import { loadCss, escapeHtml as esc } from '../../../shared/dom.js';
import { placePeople } from './oneworld-people.js';
import { token as personToken } from '../../../shared/person-token.js';
import { m2t } from '../../../shared/world-scale.js';
import { placeBubble, bubbleStyle } from '../../../shared/speech-place.js';
import { speechBubblesOn } from '../../../shared/settings.js';
import { subtitleLine } from './npc-bubbles.js';
import { mouthTrack, textTrack, mouthAt } from '../../../shared/lip-sync.js';   // the mouth moving to the voice, as the Stage's
import { roomSees } from '../../../shared/room-layout.js';

const CSS = await loadCss(new URL('./oneworld-speech.css', import.meta.url));
const HEAD_Z = { stand: 1.6, sit: 1.15, lie: 0.45 }, VOICE_AT = { ref: 1.5, rolloff: 0.6 };
const OVER_M = 2.0, OVER_SIT_M = 1.55;   // where the line's tail points, above the head
const TAG_M = 1.95, TAG_SIT_M = 1.45, TAG_PX = 22;   // where a name sits over the head, and how far a line goes up past it
// the Stage's switch for names, read again a second at most after it changes
let tagsAt = -1e9, tagsOff = false;
const noTags = (now) => {
  if (now - tagsAt > 1000) { tagsAt = now; try { tagsOff = localStorage.getItem('rs-no-tags') === '1'; } catch { tagsOff = false; } }
  return tagsOff;
};

// `get()` is the view's state for the room you're walking ({ inside, root, ... }) or null; `project(x, y, z)` puts an
// absolute GLASS point on the root's box in px, or null behind the eye; `eared()` whether the room's ear is posed.
// `eyePlan()` is where your eye is on the room's plan ([u, v]) or null, for whether there's a wall in the way of a name.
export function createOneWorldSpeech({ get, project, eared, selfAt = () => null, eyePlan = () => null }) {
  let mine = null;   // your own line, over your head while the camera shows you from outside ({ until, text })
  const talking = new Map();   // name -> { until, text }
  const voiced = new Map();    // a live line's handle -> its speaker's name
  const lips = new Map();      // name -> { track, t0, effort }: the line being voiced, its mouth shapes and when it starts
  const addressed = new Map(); // name -> { to, from, until }: who their line is said to, and while they look at them
  let inView = new Set(), layer = null, html = '';
  const memo = new Map();

  const roomOf = () => { const s = get(); return s?.inside?.room?.L ? s : null; };
  const personOf = (I, name) => (I.people || []).find((p) => p.id !== I.you && p.name === name);
  function headOf(I, name) {
    const p = personOf(I, name);
    if (!p) return null;
    const q = placePeople(I.room.L, I.people, I.you).find((r) => r.p.id === p.id);
    if (!q?.at) return null;
    const head = q.pose === 'lie' && q.head ? q.head : [0, 0];
    return [q.at[0] + head[0], q.at[1] + head[1], (HEAD_Z[q.pose] ?? HEAD_Z.stand) + (q.pose === 'sit' ? q.lift || 0 : 0)];
  }

  const onSpeaking = (e) => {
    const d = e.detail, s = roomOf();
    if (!d || !s || !personOf(s.inside, d.name)) return;
    talking.set(d.name, { until: performance.now() + d.ms, text: d.text, panel: !!d.panel });
    if (inView.has(d.name) && speechBubblesOn()) d.over = true;
    // subtitled, the line goes along the bottom only (npc-bubbles.js), and the talk clip still plays
    talking.get(d.name).sub = !d.over;
  };
  const onPlace = (e) => {
    const d = e.detail, s = roomOf();
    if (!d || !s) return;
    const p = personOf(s.inside, d.name);
    if (!p) return;
    if (!d.sex && p.sex) d.sex = p.sex;
    if (!d.accent && p.accent) d.accent = p.accent;   // an NPC's own accent (flags.accent), over the name's roll
    if (!d.mood && p.mood?.m) d.mood = p.mood;
    if (d.place || !eared()) return;
    const at = headOf(s.inside, d.name);
    if (at) d.place = { frame: 'room', position: at, ...VOICE_AT };
  };
  const onVoice = (e) => {
    const d = e.detail, s = roomOf();
    if (!d || !s || !personOf(s.inside, d.name)) return;
    if (d.voice?.move) voiced.set(d.voice, d.name);
    // (unvoiced, the phonemes the voice would have said, in its accent, at reading pace: lip-sync.js textTrack)
    lips.set(d.name, { track: d.trace?.length ? mouthTrack(d.trace) : textTrack(d.text || '', undefined, { seed: d.name, accent: d.accent }), t0: performance.now() + (+d.delay || 0) * 1000, effort: +d.effort || 0 });
    const l = lips.get(d.name), end = l.track.length ? l.track[l.track.length - 1].t : 0;
    if (d.to) addressed.set(d.name, { to: d.to, from: l.t0 - 400, until: l.t0 + end * 1000 + 1200 });
    else addressed.delete(d.name);
  };
  // your own line (npc-bubbles.js selfSaid): over your head when you're drawn from outside, else it stays a subtitle
  const onSelf = (e) => {
    const d = e.detail;
    if (!d || !roomOf() || !selfAt() || !speechBubblesOn()) return;
    mine = { until: performance.now() + d.ms, text: d.text };
    d.over = true;
  };
  window.addEventListener('self:speaking', onSelf);
  window.addEventListener('npc:speaking', onSpeaking);
  window.addEventListener('npc:place', onPlace);
  window.addEventListener('npc:voice', onVoice);

  function draw(s, recs, now) {
    const I = s.inside;
    if (!layer || layer.parentNode !== s.root) {
      // the sheet goes on the page once: read and never added, a line was an unstyled strip at the top left
      if (!document.getElementById('ow-speech-css')) {
        const st = document.createElement('style');
        st.id = 'ow-speech-css'; st.textContent = CSS;
        document.head.appendChild(st);
      }
      layer?.remove();
      layer = document.createElement('div'); layer.className = 'ow-says'; layer.setAttribute('aria-hidden', 'true');
      s.root.appendChild(layer); html = '';
    }
    const w = s.root.clientWidth, h = s.root.clientHeight, seen = new Set(), out = [];
    const tags = !noTags(now) && !s.owMorph?.plain, eye = tags ? eyePlan() : null;   // (no names over a screen you're leant in at)
    const plan = tags && eye ? new Map(placePeople(I.room.L, I.people, I.you).map((q) => [q.p.id, q.at])) : null;
    for (const p of I.people || []) {
      if (p.id === I.you) continue;
      const r = recs.find((q) => q.t === personToken(p.id));
      if (!r) continue;
      const at = project(r.x, r.y, r.z + m2t(r.clip === 'sit' ? OVER_SIT_M : OVER_M));
      if (!at || at.x < 0 || at.x > w || at.y < 0 || at.y > h) continue;
      const pa = plan?.get(p.id), tagged = tags && p.name && !p.escort && !r.closeup && (!pa || roomSees(I.room.L, eye, pa));
      if (tagged) {
        const tq = project(r.x, r.y, r.z + m2t(r.clip === 'sit' ? TAG_SIT_M : TAG_M));
        if (tq) out.push(`<span class="ow-tag${p.npc ? ' npc' : ''}" style="left:${tq.x.toFixed(0)}px;top:${tq.y.toFixed(0)}px">${esc(p.name)}</span>`);
      }
      seen.add(p.name);
      const line = talking.get(p.name);
      if (line?.sub || !(line?.until > now)) continue;
      // in the empty space beside them, never over them (speech-place.js), and over the name if there is one
      const head = tagged ? { x: at.x, y: at.y - TAG_PX } : at;
      const { cls, style } = bubbleStyle(placeBubble({ head, feet: project(r.x, r.y, r.z), w, h, text: line.text, name: p.name, memo }));
      out.push(`<span class="ow-say ${cls}" style="${style}">${esc(line.text)}</span>`);
    }
    const me = mine?.until > now ? selfAt() : null;
    if (!(mine?.until > now)) mine = null;
    if (me) {
      const at = project(me.x, me.y, me.z + m2t(me.clip === 'sit' ? OVER_SIT_M : OVER_M));
      if (at && at.x >= 0 && at.x <= w && at.y >= 0 && at.y <= h) {
        const { cls, style } = bubbleStyle(placeBubble({ head: at, feet: project(me.x, me.y, me.z), w, h, text: mine.text, name: 'you', memo }));
        out.push(`<span class="ow-say ${cls}" style="${style}">${esc(mine.text)}</span>`);
      }
    }
    inView = seen;
    // ⚠ `over` was decided off the last frame: a speaker who's left the screen since (the camera turning, his figure
    // not placed yet) had his line shown nowhere. It goes along the bottom instead.
    for (const [name, line] of talking) {
      if (line.sub || line.panel || seen.has(name) || !(line.until > now)) continue;
      line.sub = true; subtitleLine(name, line.text, (line.until - now) / 1000);
    }
    const next = out.join('');
    if (next !== html) { html = next; layer.innerHTML = next; }
  }

  return {
    // the mouth's shape this moment for somebody whose line is being voiced (lip-sync.js mouthAt), as room-stage.js
    // mouthOf has it, its effort riding along for a yell; undefined between lines
    // who somebody is saying their line to ('you' or the name the server gave), from a moment before the words to a
    // second after them, or null: they look at them (freelook-view.js). `name` is the speaker's.
    toOf(name, now = performance.now()) {
      const a = addressed.get(name);
      if (!a) return null;
      if (now > a.until) { addressed.delete(name); return null; }
      return now >= a.from ? a.to : null;
    },
    // whoever is saying a line to `name` this moment (their whole name, or their first as a line might give it), or
    // null: the one spoken to looks back at them.
    speakerTo(name, now = performance.now()) {
      const want = String(name || '').toLowerCase(), first = want.split(/\s+/)[0];
      if (!want) return null;
      for (const [who, a] of addressed) {
        if (now > a.until || now < a.from) continue;
        const to = String(a.to).toLowerCase();
        if (to === want || to === first || to.split(/\s+/)[0] === first) return who;
      }
      return null;
    },
    mouthOf(name) {
      const l = lips.get(name);
      if (!l) return undefined;
      const now = performance.now(), m = mouthAt(l.track, (now - l.t0) / 1000);
      if (!m && now > l.t0) lips.delete(name);
      return m ? (l.effort ? { ...m, effort: l.effort } : m) : undefined;
    },
    // whether somebody's line is still up (the talk clip, for the close-up figure)
    talking(name, now) { return talking.get(name)?.until > now; },
    // the talk clip for somebody standing still while their line lasts (the Stage's `eased`)
    clipOf(recs, people, now) {
      if (!talking.size) return recs;
      const toks = new Set();
      for (const [name, l] of talking) {
        if (l.until <= now) { talking.delete(name); continue; }
        const p = (people || []).find((q) => q.name === name);
        if (p) toks.add(personToken(p.id));
      }
      return toks.size ? recs.map((r) => (toks.has(r.t) && r.clip !== 'walk' && r.clip !== 'sit' ? { ...r, clip: 'talk' } : r)) : recs;
    },
    // once a frame while you're inside: the lines over heads and the voices kept on their speakers
    tick(recs, now) {
      const s = roomOf();
      if (!s) { this.clear(); return; }
      draw(s, recs || [], now);
      for (const [v, name] of voiced) {
        if (v.state?.()?.closed) { voiced.delete(v); continue; }
        const at = headOf(s.inside, name);
        if (at) v.move(at);
      }
    },
    clear() { mine = null; talking.clear(); voiced.clear(); lips.clear(); addressed.clear(); inView = new Set(); if (layer) { layer.remove(); layer = null; html = ''; } },
  };
}
