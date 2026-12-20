// The loading screen between login and the first room: a Commodore-style
// receding grid over the workspace, so the empty HUD never shows. It goes as
// soon as the game log has text or the workspace has a drawn canvas, and it is
// capped so a slow server can never lock it on.

const CAP_MS = 30000;
const CSS = `
#load-grid{position:absolute;inset:0;z-index:50;background:#352879;display:flex;
	align-items:center;justify-content:center;transition:opacity .35s;pointer-events:none}
#load-grid.out{opacity:0}
#load-grid canvas{position:absolute;inset:6%;width:88%;height:88%;background:#000;image-rendering:pixelated}
#load-grid .lg-text{position:relative;font:bold 18px/1.4 monospace;letter-spacing:.18em;
	color:#a5a5ff;text-shadow:2px 2px 0 #352879;margin-top:-28%;text-align:center}
#load-grid .lg-caret{display:inline-block;width:.7em;height:1em;background:#a5a5ff;vertical-align:-2px;
	animation:lg-blink 1s steps(1) infinite}
@keyframes lg-blink{50%{opacity:0}}`;

function ready(main) {
	const out = document.getElementById('output');
	if (out && out.textContent.trim()) return true;
	for (const c of main.querySelectorAll('canvas')) {
		if (c.closest('#load-grid')) continue;
		if (c.width > 64 && c.height > 64 && c.offsetWidth > 64 && c.offsetHeight > 64) return true;
	}
	return false;
}

function draw(cv, t) {
	const w = cv.width = cv.clientWidth >> 1, h = cv.height = cv.clientHeight >> 1;
	const g = cv.getContext('2d');
	if (!g || !w || !h) return;
	const hy = Math.round(h * 0.55);
	// Sky: C64 raster bars down to the horizon.
	const bars = ['#000', '#352879', '#6c5eb5', '#a5a5ff', '#b8c76f', '#9a6759', '#68372b'];
	const bh = hy / bars.length;
	bars.forEach((col, i) => { g.fillStyle = col; g.fillRect(0, Math.floor(i * bh), w, Math.ceil(bh)); });
	g.fillStyle = '#000';
	g.fillRect(0, hy, w, h - hy);
	g.strokeStyle = '#70a4b2';
	g.lineWidth = 1;
	g.beginPath();
	// Rows rush toward the viewer.
	const phase = (t / 700) % 1;
	for (let i = 0; i < 16; i++) {
		const z = 1 / (i + 1 - phase);
		const y = Math.round(hy + (h - hy) * Math.min(1, z * 0.9)) + 0.5;
		g.moveTo(0, y); g.lineTo(w, y);
	}
	// Columns fan out from a vanishing point.
	const cx = w / 2;
	for (let k = -14; k <= 14; k++) {
		g.moveTo(cx + k * 3, hy);
		g.lineTo(cx + k * w * 0.16, h);
	}
	g.stroke();
	g.fillStyle = '#a5a5ff';
	g.fillRect(0, hy, w, 1);
}

export function watchLoadGrid() {
	const main = document.getElementById('main');
	if (!main || document.getElementById('load-grid') || ready(main)) return;
	if (!document.getElementById('load-grid-css')) {
		const s = document.createElement('style');
		s.id = 'load-grid-css';
		s.textContent = CSS;
		document.head.appendChild(s);
	}
	if (getComputedStyle(main).position === 'static') main.style.position = 'relative';
	const el = document.createElement('div');
	el.id = 'load-grid';
	el.innerHTML = '<canvas></canvas><div class="lg-text">LOADING<br>PRESS PLAY ON TAPE <span class="lg-caret"></span></div>';
	main.appendChild(el);
	const cv = el.querySelector('canvas');
	const t0 = performance.now();
	let raf = 0, done = false;
	const tick = (now) => {
		if (done) return;
		draw(cv, now);
		if (ready(main) || now - t0 > CAP_MS) return end();
		raf = requestAnimationFrame(tick);
	};
	// rAF stalls in a hidden tab; a timer keeps the exit honest there.
	const iv = setInterval(() => { if (ready(main) || performance.now() - t0 > CAP_MS) end(); }, 250);
	function end() {
		if (done) return;
		done = true;
		cancelAnimationFrame(raf);
		clearInterval(iv);
		el.classList.add('out');
		setTimeout(() => el.remove(), 400);
	}
	raf = requestAnimationFrame(tick);
}
