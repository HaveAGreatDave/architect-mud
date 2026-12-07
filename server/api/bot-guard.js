/**
 * Friction for scripted signups: a human check on new characters and a daily
 * cap on how many one address can make.
 *
 * The human check is Cloudflare Turnstile. It's off until TURNSTILE_SITE_KEY and
 * TURNSTILE_SECRET are both set, so a dev server and the regress suite never see
 * it. With them set, a guest or a password registration must carry a token the
 * widget on the auth screen issued; Sign in with Google is exempt, because Google
 * has already done this job.
 *
 * ⚠ IT FAILS OPEN WHEN CLOUDFLARE CAN'T BE REACHED. A Turnstile outage would
 * otherwise close the door to every new player; the rate limits still stand
 * behind it. A token Cloudflare answers about and rejects is a refusal.
 *
 * The daily cap is one in-memory bucket shared by guests, registrations and new
 * Google characters, on top of their hourly limits (AUTH_LIMITS in routes.js).
 * The hourly limits stop a burst; this stops a farm that paces itself.
 */

import { checkRateLimit } from './rate-limit.js';

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const VERIFY_TIMEOUT_MS = 5000;

export const NEW_ACCOUNT_LIMIT = { limit: 6, windowMs: 24 * 60 * 60_000, globalLimit: 3000 };

export function humanCheckSiteKey() {
  return process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET ? process.env.TURNSTILE_SITE_KEY : '';
}

// → null when the caller passes, else a sentence for the player.
export async function humanCheckProblem(token, remoteIp) {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret || !process.env.TURNSTILE_SITE_KEY) return null;
  if (typeof token !== 'string' || !token || token.length > 2048) {
    return "Still checking you're human. Give it a second and try again.";
  }
  const form = new URLSearchParams({ secret, response: token });
  if (remoteIp && remoteIp !== 'unknown') form.set('remoteip', remoteIp);
  let data;
  try {
    const res = await fetch(SITEVERIFY, { method: 'POST', body: form, signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS) });
    data = await res.json();
  } catch (e) {
    console.warn('[bot-guard] Turnstile unreachable, letting this one through:', e.message);
    return null;
  }
  if (data?.success) return null;
  return "The human check didn't pass. Reload the page and try again.";
}

// Draws one from the address's daily allowance. Call it after the form has
// validated, so a typo doesn't spend one.
export function newAccountAllowed(addrKey) {
  return checkRateLimit('/auth/new-account', addrKey || 'unknown', NEW_ACCOUNT_LIMIT).ok;
}

export const NEW_ACCOUNT_CAP_MESSAGE = 'That is enough new characters from here for one day. Come back tomorrow.';
