// The 18+ warning (docs/systems-adult-warning.md): the age sum on its edges, and the wiring.
// The wiring half reads source: every sign-in message the client sends has to carry the
// warning's version, and every one the server takes has to be refused without it. A new way
// to sign in that skips the warning fails here.
import { readFileSync } from 'node:fs';
import { ageCheck, warningAccepted, WARNING_ITEMS, WARNING_VERSION } from '../../client/shared/adult-warning.js';
import { typeDigit } from '../../client/game/js/dial.js';

let failed = 0;
const check = (name, ok, got) => { if (!ok) { failed++; console.log(`  FAIL ${name}${got === undefined ? '' : ` (got ${JSON.stringify(got)})`}`); } };
const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

// The age sum, on 22 December 2026
const now = new Date(2026, 11, 22, 12);
const is = (name, birth, state, year, at = now) => {
  const r = ageCheck(birth, at);
  check(name, r.state === state && (year === undefined || r.year === year), r);
};
is('born 1990', { year: '1990' }, 'adult');
is('born 2007, already 18 all year', { year: '2007' }, 'adult');
is('born 2008, the year alone is not enough', { year: '2008' }, 'date');
is('18 today', { year: '2008', month: '12', day: '22' }, 'adult');
is('18 tomorrow', { year: '2008', month: '12', day: '23' }, 'young', 2026);
is('18 last month', { year: '2008', month: '11', day: '30' }, 'adult');
is('born 2009', { year: '2009' }, 'young', 2027);
is('born this year', { year: '2026' }, 'young', 2044);
is('next year', { year: '2027' }, 'bad');
is('121 years ago', { year: '1905' }, 'bad');
for (const year of ['', '90', 'abcd', '19.9', '-1990', undefined]) is(`year ${year}`, { year }, 'bad');
is('30 February', { year: '2008', month: '2', day: '30' }, 'bad');
is('month 13', { year: '2008', month: '13', day: '1' }, 'bad');
is('empty date', { year: '2008', month: '', day: '' }, 'bad');
is('29 February, on 28 February', { year: '2008', month: '2', day: '29' }, 'young', 2026, new Date(2026, 1, 28, 12));
is('29 February, on 1 March', { year: '2008', month: '2', day: '29' }, 'adult', undefined, new Date(2026, 2, 1, 12));

// Typing on a dial: '3' is March at once, '1' waits in case it's October to December
const codes = (n) => Array.from({ length: n }, (_, i) => ({ code: String(i + 1).padStart(2, '0') }));
const type = (options, keys) => { let buf = '', r; for (const k of keys) { r = typeDigit(options, buf, k); buf = r.buf; } return r.index < 0 ? 'none' : options[r.index].code + (r.done ? '' : '...'); };
const century = [{ code: '19' }, { code: '20' }], months = codes(12), days = codes(31);
for (const [name, options, keys, want] of [
  ['century 1', century, '1', '19...'], ['century 19', century, '19', '19'], ['century 20', century, '20', '20'], ['century 5', century, '5', 'none'],
  ['month 3', months, '3', '03'], ['month 1', months, '1', '01...'], ['month 12', months, '12', '12'], ['month 03', months, '03', '03'], ['month 14 starts again at 4', months, '14', '04'],
  ['day 4', days, '4', '04'], ['day 3', days, '3', '03...'], ['day 31', days, '31', '31'], ['day 09', days, '09', '09'],
]) check(`typing ${name}`, type(options, keys) === want, type(options, keys));

check('the version is accepted', warningAccepted(WARNING_VERSION));
for (const v of [undefined, null, true, 0, WARNING_VERSION - 1, String(WARNING_VERSION)]) check(`stamp ${v} is refused`, !warningAccepted(v));
check('the list says something', WARNING_ITEMS.length > 0 && WARNING_ITEMS.every((t) => t && !/[<>&]/.test(t)));

// The server: every auth message it routes is held to the warning, or is excused here with a reason
const EXCUSED = {
  auth_reconnect: 'resumes a session that signed in through the warning',
  auth_forget: 'signs out',
  auth_ghost: 'the dev panel\'s admin camera, on a token only an admin can make',
};
const server = src('server/index.js');
const routed = [...server.matchAll(/msg\.type === "(auth\w*)"/g)].map((m) => m[1]);
const set = server.match(/const ADULT_ONLY_TYPES = new Set\(\[([^\]]*)\]\)/);
const held = new Set([...(set?.[1] || '').matchAll(/"(\w+)"/g)].map((m) => m[1]));
check('the server routes sign-ins', routed.length >= 5, routed);
for (const t of new Set(routed)) check(`server: ${t} needs the warning or an excuse`, held.has(t) !== (t in EXCUSED));
const gateAt = server.indexOf('ADULT_ONLY_TYPES.has(msg.type)');
check('the server asks before the first handler', gateAt > 0 && gateAt < server.indexOf('return handleAuth(ws'));
check('registering over HTTP is held too', /async function apiRegister[\s\S]{0,500}?warningAccepted\(body\?\.adult\)/.test(src('server/api/routes.js')));

// The client: every sign-in message it sends carries the stamp
const net = src('client/game/js/net.js');
const sends = [...net.matchAll(/type: '(auth\w*)'[^}]*\}/g)].filter((m) => !(m[1] in EXCUSED));
check('the client sends sign-ins', sends.length >= 4, sends.length);
for (const m of sends) check(`client: ${m[1]} carries adult`, m[0].includes('adult: adultStamp()'), m[0]);
for (const m of net.matchAll(/_connection\.send\((auto|\{ \.\.\.auto[^}]*\})\)/g)) check('client: a saved login carries adult', m[1].includes('adult: adultStamp()'), m[1]);

console.log(failed ? `adult-gate: ${failed} failed` : 'adult-gate: ok');
process.exit(failed ? 1 : 0);
