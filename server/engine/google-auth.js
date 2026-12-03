// Sign in with Google. The client gets an ID token from Google Identity Services
// and sends it over the socket (`auth_google`, server/index.js); this checks it
// with Google and maps the account's `sub` to a character through
// player_google_logins. Off unless GOOGLE_CLIENT_ID is set.

import { randomBytes } from 'node:crypto';
import { query } from '../models/db.js';

export const googleClientId = () => process.env.GOOGLE_CLIENT_ID || '';
export const isGoogleAuthEnabled = () => !!googleClientId();

const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

// Google's tokeninfo endpoint checks the signature and expiry for us; we check
// it was issued to this game and that Google has verified the address.
// Returns { sub, email } or null.
export async function verifyGoogleCredential(credential) {
  if (!isGoogleAuthEnabled() || typeof credential !== 'string' || credential.length > 4096) return null;
  let info;
  try {
    const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential));
    if (!r.ok) return null;
    info = await r.json();
  } catch (e) {
    console.error('[google-auth] tokeninfo failed:', e.message);
    return null;
  }
  if (info.aud !== googleClientId() || !ISSUERS.has(info.iss)) return null;
  if (Number(info.exp) * 1000 < Date.now()) return null;
  if (!info.sub || !info.email || String(info.email_verified) !== 'true') return null;
  return { sub: String(info.sub), email: String(info.email).toLowerCase() };
}

export async function playerIdForGoogle(sub) {
  const { rows } = await query('SELECT player_id FROM player_google_logins WHERE google_sub=$1', [sub]);
  return rows[0]?.player_id || null;
}

export async function linkGoogle(sub, playerId, email) {
  await query(
    'INSERT INTO player_google_logins (google_sub, player_id, email, created_at) VALUES ($1,$2,$3,$4)',
    [sub, playerId, email, Date.now()]
  );
}

// A Google account has no username or password of its own here, so it gets an
// unguessable placeholder username and no password (login by password is
// impossible until the player sets one through "forgot password").
export const googleUsername = () => `g_${randomBytes(8).toString('hex')}`;
