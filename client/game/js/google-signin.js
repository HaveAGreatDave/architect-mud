// Sign in with Google on the auth screen. Asks the server for the client id
// (/api/auth/google-config); with none set, nothing shows. Otherwise loads
// Google Identity Services, draws its button into #auth-google, and hands the
// credential to sendGoogleAuth (net.js), which sends `auth_google`.

import { state } from './state.js';
import { sendGoogleAuth } from './net.js';

export async function initGoogleSignIn() {
  const box = document.getElementById('auth-google');
  if (!box) return;
  let clientId = '';
  try { clientId = (await (await fetch('/api/auth/google-config')).json()).clientId || ''; } catch { return; }
  if (!clientId) return;
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  }).catch(() => null);
  const gis = window.google?.accounts?.id;
  if (!gis) return;
  gis.initialize({
    client_id: clientId,
    callback: (resp) => {
      if (!resp?.credential) return;
      state.googleCredential = resp.credential;
      sendGoogleAuth();
    },
  });
  gis.renderButton(box, { theme: 'filled_black', size: 'large', text: 'continue_with', shape: 'rectangular' });
  box.style.display = '';
}
