// NAMETAGS ON THE STREET, ON FOOT (freelook-view.js). A small name over the head of everybody nearby the server has
// named for you (`here`, plugins/freelook hereFor), so you can see who's who before you walk up. The figure is where
// GLASS drew them (streetActorSpots); who they are is only ever the server's list. A click on a tag holds the card on
// them, the same card a click on the figure gives, with Talk on it.
//
// Placed by bearing and elevation off the free camera (yaw degrees, pitch radians, z in tiles like x and y), the way
// streetClick reads a click, so it needs no matrix from GLASS and works with no room drawn.
import { loadCss, escapeHtml as esc } from '../../../shared/dom.js';
import { m2t as m2tf } from '../../../shared/world-scale.js';

const CSS = await loadCss(new URL('./street-tags.css', import.meta.url));

const POW_WORDS = ['POW!', 'WHAM!', 'THUD!', 'BAM!', 'SMACK!'];
export const STREET_TAGS = { reachM: 14, aboveEyeM: 0.5, max: 8, foeReachM: 24, foeAboveM: 0.3 };

// A point `ahead` and `side` of the camera on the ground and `up` from it, on the picture in focal lengths off its middle
// (right, up), or null behind it. GLASS's own sum (windshield.js makeCam's proj): the tilt turns the depth too, so a point
// off to the side of a camera looking down lands where it's drawn.
function tagAt(eye, ahead, side, up) {
  const p = eye.pitch || 0, c = Math.cos(p), s = Math.sin(p), f = ahead * c + up * s;
  return f > 1e-4 ? [side / f, (up * c - ahead * s) / f] : null;
}

// `root` the view's root, `pick(t)` called with a street token when its tag is clicked.
export function createStreetTags(root, pick) {
  if (CSS && !document.getElementById('street-tags-css')) {
    const s = document.createElement('style'); s.id = 'street-tags-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  const layer = document.createElement('div');
  layer.className = 'st-tags';
  root.appendChild(layer);
  const tags = new Map();   // token -> element
  layer.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.st-tag');
    if (!el) return;
    e.stopPropagation(); e.preventDefault();
    pick(el.dataset.t);
  });
  const drop = (t) => { tags.get(t)?.remove(); tags.delete(t); };
  // your own line over your head while you're seen from outside (npc-bubbles.js selfSaid, `self:speaking`)
  let mine = null, mineEl = null;
  return {
    // true when it's taken the line (you're drawn from outside, `self` on the last tick)
    selfSay(text, ms) { mine = { text, until: performance.now() + ms }; return true; },
    // `here` Map token -> { n, npc }, `spots` [{ t, x, y }] absolute tiles, `eye` { x, y, z, yaw, pitch } absolute
    // tiles, `focal` px, `active` the token the card is on (or null). `foes` (plugins/streetfoes, windshield.js
    // streetFoeSpots): [{ t, x, y, top, n, hp, hm, st, tg }], each an enemy's name, its health and a '!' while it's
    // coming at you, over its head, seen further off than a person's name.
    // `self` is you seen from outside ({ x, y, z, clip }, absolute tiles) or null in first person.
    // `eye` is the camera the picture is drawn from, which in third person stands behind you; `eyeZ` your own eyes' height.
    // `lock` the enemy the fight panel is showing: its name and health are there, so its tag keeps only what it says and
    // the blows on it. Anybody else fighting you keeps a bare health bar.
    tick(here, spots, eye, focal, active, foes = null, self = null, { lock = null, eyeZ = null } = {}) {
      const W = root.clientWidth, H = root.clientHeight, keep = new Set();
      let selfShown = false;
      if (mine && mine.until > performance.now() && self && eye && W && H && focal > 0) {
        const yaw = eye.yaw * Math.PI / 180, fx = Math.sin(yaw), fy = -Math.cos(yaw);
        const dx = self.x - eye.x, dy = self.y - eye.y, d = Math.max(1e-4, Math.hypot(dx, dy)), ahead = dx * fx + dy * fy;
        if (ahead > 1e-4) {
          const sx = W / 2 + focal * ((dx * -fy + dy * fx) / ahead);
          const up = (self.z || 0) + m2tf(self.clip === 'sit' ? 1.45 : 1.95) - (eye.z || 0);
          const sy = H / 2 - focal * Math.tan(Math.atan2(up, ahead) - (eye.pitch || 0));
          if (!mineEl) { mineEl = document.createElement('div'); mineEl.className = 'st-tag st-self'; mineEl.innerHTML = '<b class="st-say on"></b>'; layer.appendChild(mineEl); }
          const say = mineEl.firstChild;
          if (say.textContent !== mine.text) say.textContent = mine.text;
          mineEl.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
          selfShown = true;
        }
      }
      if (!selfShown) { if (mine && !(mine.until > performance.now())) mine = null; mineEl?.remove(); mineEl = null; }
      if (foes?.length && eye && W && H && focal > 0) {
        const yaw = eye.yaw * Math.PI / 180, fx = Math.sin(yaw), fy = -Math.cos(yaw), reach = m2tf(STREET_TAGS.foeReachM);
        for (const q of foes) {
          if (q.st === 'dead') continue;
          const dx = q.x - eye.x, dy = q.y - eye.y, d = Math.hypot(dx, dy);
          if (d > reach || d < 1e-4) continue;
          const ahead = dx * fx + dy * fy;
          if (ahead <= d * 0.2) continue;
          const at = tagAt(eye, ahead, dx * -fy + dy * fx, m2tf(q.top + STREET_TAGS.foeAboveM) - (eye.z || 0));
          if (!at) continue;
          const sx = W / 2 + focal * at[0], sy = H / 2 - focal * at[1];
          if (sx < -60 || sx > W + 60 || sy < -30 || sy > H + 30) continue;
          const key = 'foe:' + q.t;
          let tag = tags.get(key);
          if (!tag) {
            tag = document.createElement('div');
            tag.className = 'st-tag st-foe';
            tag.innerHTML = '<b class="st-say"></b><b class="st-alert">!</b><b class="st-pow"></b><span class="st-n"></span><i class="st-hp"><i></i></i>';
            layer.appendChild(tag); tags.set(key, tag);
          }
          if (tag.dataset.n !== q.n) { tag.dataset.n = q.n; tag.querySelector('.st-n').textContent = String(q.n || ''); }
          const coming = q.st === 'spotted', fighting = !!q.tg || q.st === 'engaged';
          // the '!' pops when it sees you (CSS animation, restarted by the class going on)
          tag.classList.toggle('coming', coming);
          tag.classList.toggle('fighting', fighting);
          tag.classList.toggle('locked', fighting && q.t === lock);
          tag.classList.toggle('bare', fighting && q.t !== lock);
          // what it shouted as it saw you, in a speech balloon over it while it's fresh (plugins/streetfoes CRY_MS)
          const say = tag.querySelector('.st-say');
          if ((q.cy || '') !== (say.dataset.t || '')) { say.dataset.t = q.cy || ''; say.textContent = q.cy || ''; say.classList.toggle('on', !!q.cy); }
          // a blow landing on it: a comic star bursts over its body, restarted for each blow
          if (q.hitAt && q.hitAt !== +tag.dataset.hit) {
            tag.dataset.hit = String(q.hitAt);
            const pow = tag.querySelector('.st-pow');
            pow.textContent = POW_WORDS[Math.floor(Math.abs(Math.sin(q.hitAt)) * POW_WORDS.length) % POW_WORDS.length];
            pow.classList.remove('go'); void pow.offsetWidth; pow.classList.add('go');
          }
          tag.querySelector('.st-hp > i').style.width = `${(100 * Math.max(0, Math.min(1, (q.hp ?? 1) / (q.hm || 1)))).toFixed(0)}%`;
          tag.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
          tag.style.opacity = String(Math.max(0.45, Math.min(1, 1.3 - d / reach)));
          keep.add(key);
        }
      }
      if (here?.size && eye && W && H && focal > 0) {
        const yaw = eye.yaw * Math.PI / 180, fx = Math.sin(yaw), fy = -Math.cos(yaw), reach = m2tf(STREET_TAGS.reachM);
        const near = [];
        for (const q of spots) {
          const who = here.get(q.t);
          if (!who) continue;
          const dx = q.x - eye.x, dy = q.y - eye.y, d = Math.hypot(dx, dy);
          if (d > reach || d < 1e-4) continue;
          const ahead = dx * fx + dy * fy;
          if (ahead <= d * 0.2) continue;   // behind or off to the side
          near.push({ q, who, d, ahead, side: dx * -fy + dy * fx });
        }
        near.sort((a, b) => a.d - b.d);
        for (const { q, who, d, ahead, side } of near.slice(0, STREET_TAGS.max)) {
          const at = tagAt(eye, ahead, side, m2tf(STREET_TAGS.aboveEyeM) + (eyeZ ?? (eye.z || 0)) - (eye.z || 0));
          if (!at) continue;
          const sx = W / 2 + focal * at[0], sy = H / 2 - focal * at[1];
          if (sx < -40 || sx > W + 40 || sy < -20 || sy > H + 20) continue;
          let tag = tags.get(q.t);
          if (!tag) {
            tag = document.createElement('div');
            tag.className = 'st-tag'; tag.dataset.t = q.t;
            layer.appendChild(tag); tags.set(q.t, tag);
          }
          if (tag.dataset.n !== who.n) { tag.dataset.n = who.n; tag.innerHTML = esc(String(who.n)); }
          tag.classList.toggle('on', q.t === active);
          tag.classList.toggle('npc', !!who.npc);
          tag.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
          tag.style.opacity = String(Math.max(0.35, Math.min(1, 1.25 - d / reach)));
          keep.add(q.t);
        }
      }
      for (const t of [...tags.keys()]) if (!keep.has(t)) drop(t);
    },
    clear() { for (const t of [...tags.keys()]) drop(t); mine = null; mineEl?.remove(); mineEl = null; },
    dispose() { this.clear(); layer.remove(); },
  };
}
