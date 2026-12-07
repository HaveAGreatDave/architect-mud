// The human check on the auth screen (server/api/bot-guard.js). Asks the server
// for the Turnstile site key (/api/auth/human-config); with none, nothing loads
// and takeHumanToken() hands back ''. Otherwise the widget sits in #auth-human
// and only shows itself when Cloudflare wants the player to click something.
//
// A token is good for one check, so taking one resets the widget for the next
// try (a taken name, a typo in the email).

let widgetId = null;
let token = '';

export async function initHumanCheck() {
  const box = document.getElementById('auth-human');
  if (!box) return;
  let siteKey = '';
  try { siteKey = (await (await fetch('/api/auth/human-config')).json()).siteKey || ''; } catch { return; }
  if (!siteKey) return;
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  }).catch(() => null);
  const ts = window.turnstile;
  if (!ts) return;
  widgetId = ts.render(box, {
    sitekey: siteKey,
    theme: 'dark',
    appearance: 'interaction-only',
    callback: (t) => { token = t; },
    'expired-callback': () => { token = ''; },
    'error-callback': () => { token = ''; },
  });
}

export function takeHumanToken() {
  const t = token;
  if (widgetId !== null && window.turnstile) {
    token = '';
    try { window.turnstile.reset(widgetId); } catch { /* widget gone */ }
  }
  return t;
}
