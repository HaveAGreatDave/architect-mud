// admin plugin regression suite, run by tests/regress.js (never in production).
// Setting the weather writes world_clock and weather_forecast and broadcasts to
// every client, so this checks the gates and the validation that refuses a bad
// value before any write, not the override itself.
import { findTabletApp } from '../tablet/registry.js';
import { weatherView, weatherEventOptions, setWeather } from './index.js';
import { spokenTime, parseClock, skipTime, setClock, setSpeed } from './time.js';
import { espView, setEsp } from './esp.js';
import { bringWetCellOver } from '../weather/index.js';
import { getWeatherFieldSnapshot } from '../../server/engine/environment.js';
import { allBlocks } from '../unrest/blocks.js';
import * as ledger from '../unrest/ledger.js';
import { ensureLoaded as ensureUnrest } from '../unrest/index.js';

export default async function regress({ run, check, getPlayer }) {
  const p = getPlayer();
  const savedRole = p.role;
  const app = findTabletApp('admin');
  try {
    p.role = 'player';
    let r = await run('sysop weather');
    check('sysop refused for a player', /unknown command/i.test(r?.message || ''), r?.message);
    r = await run('sysop weather set storm');
    r = await run('sysop rename joe to Bob Smith');
    check('sysop rename refused for a player', /unknown command/i.test(r?.message || ''), r?.message);
    const { namingIn } = await import('./rename.js');
    check('naming: "Your name is now Bumblepants McGee"', namingIn('Your name is now Bumblepants McGee') === 'Bumblepants McGee', namingIn('Your name is now Bumblepants McGee'));
    check('naming: "you\'re nice" is not a renaming', namingIn("you're nice") === null);
    r = await run('sysop roof open');
    check('sysop roof refused for a player', /unknown command/i.test(r?.message || ''), r?.message);
    r = await run('sysop time skip 4');
    check('sysop time skip refused for a player', /unknown command/i.test(r?.message || ''), r?.message);
    check('sysop weather set refused for a player', /unknown command/i.test(r?.message || ''), r?.message);
    check('Admin app hidden from a player', app && !(await app.visible(p)), String(app && await app.visible(p)));
    const scr = await app.buildScreen(p, 'weather', '');
    check('Admin app screen refused to a player', scr?.view === 'error', JSON.stringify(scr)?.slice(0, 120));
    const act = await app.handleAction(p, 'w_set', 'storm');
    check('Admin app action refused to a player', act?.view === 'error', JSON.stringify(act)?.slice(0, 120));

    for (const role of ['admin', 'dev', 'builder', 'designer']) {
      p.role = role;
      check(`Admin app visible to ${role}`, await app.visible(p) === true);
    }

    // NPC looks (npc-look.js): the gates, the reading and the merge. Nothing here writes the row.
    p.role = 'player';
    r = await run('restyle joe');
    check('restyle refused for a player', /unknown command/i.test(r?.message || ''), r?.message);
    r = await run('sysop look joe');
    check('sysop look refused for a player', /unknown command/i.test(r?.message || ''), r?.message);
    {
      const L = await import('./npc-look.js');
      const kept = L.mergeLook({ stalks: true, props: { L: 'cigarette' }, hair: [1, 2, 3], text: 1 }, { hair: [300, -4, 9.6], cut: 'trench', head: 99, hat: false, gear: 'yes', tune: 'jaw:2,nose:-3', shape: 'nonsense' });
      check('mergeLook keeps what the editor cannot show', kept.stalks === true && kept.props?.L === 'cigarette', JSON.stringify(kept));
      check('…clamps a colour and a number, takes a name and a none', JSON.stringify(kept.hair) === '[255,0,10]' && kept.head === 14 && kept.cut === 'trench' && kept.hat === false, JSON.stringify(kept));
      check('…drops a bad value and a key the draft left off', !('gear' in kept) && !('shape' in kept) && kept.tune === 'jaw:2,nose:-3' && !('text' in kept), JSON.stringify(kept));
      p.role = 'admin';
      const npc = [...(await import('../../server/engine/world.js')).world.npcs.values()].find(n => !n._dead && n.name);
      if (npc) {
        r = await run(`restyle ${npc.id}`);
        check('restyle opens the tablet on the NPC look', r?.type === 'tablet_panel' && r.view === 'npc_look' && r.npcLook?.id === npc.id, JSON.stringify(r)?.slice(0, 160));
        check('…with a sex and their own figure or none', ['male', 'female'].includes(r?.npcLook?.sex) && (r.npcLook.figure === null || typeof r.npcLook.figure === 'object'), JSON.stringify(r?.npcLook)?.slice(0, 160));
        r = await run(`sysop look ${npc.id}`);
        check('sysop look reads the look', (r?.message || '').includes(npc.name), r?.message);
        r = await run(`sysop look ${npc.id} set nosuchkey 1`);
        check('sysop look set refuses a key it does not know', /Not a look key/.test(r?.message || ''), r?.message);
        const tab = await app.buildScreen(p, 'npcs', '');
        check('NPCs tab builds', tab?.activeTab === 'npcs' && tab.actions?.some(a => a.id === 'n_find'), JSON.stringify(tab)?.slice(0, 160));
        const open = await app.handleAction(p, 'n_open', npc.id);
        check('n_open opens the look', open?.view === 'npc_look' && open.npcLook?.id === npc.id, JSON.stringify(open)?.slice(0, 160));
      }
      r = await run('restyle nobody-at-all-xyz');
      check('restyle says when there is nobody', /No NPC/.test(r?.message || ''), r?.message);
    }

    p.role = 'admin';
    r = await run('sysop weather');
    check('sysop weather reports the live state', /Weather/.test(r?.message || '') && /Override/.test(r?.message || ''), r?.message);
    const w = weatherView();
    check('weatherView reads a type and a temperature', typeof w.weatherType === 'string' && Number.isFinite(w.tempC), JSON.stringify(w));
    check('weather event options include ion_storm', weatherEventOptions().some(e => e.type === 'ion_storm'));
    // Moving a cell is in-memory only (the field is reseeded from the date), so it is safe to drive.
    check('bringWetCellOver refuses a missing tile', bringWetCellOver(null, null) === false);
    const wetBefore = (getWeatherFieldSnapshot()?.systems || []).some(s => s.type === 'precip' || s.type === 'storm');
    const moved = bringWetCellOver(900, 900);
    check('bringWetCellOver puts a wet cell on the tile when the day has one',
      moved === wetBefore && (!moved || getWeatherFieldSnapshot().systems.some(s => (s.type === 'precip' || s.type === 'storm') && s.x === 900 && s.y === 900)),
      JSON.stringify({ moved, wetBefore }));

    r = await run('sysop weather set monsoon');
    check('an unknown weather type is refused', /Unknown weather/i.test(r?.message || ''), r?.message);
    let res = await setWeather(p, { tempC: 99 });
    check('an out-of-range temperature is refused before any write', res.ok === false && /-60 and 60/.test(res.error), JSON.stringify(res));
    res = await setWeather(p, { precipPct: 140 });
    check('an out-of-range precipitation chance is refused', res.ok === false && /0 to 100/.test(res.error), JSON.stringify(res));
    // Refusals only: a real gale writes the forecast rows.
    r = await run('sysop weather gale 9');
    check('a gale longer than the forecast is refused', /1 to 7 days/.test(r?.message || ''), r?.message);
    r = await run('sysop weather gale 3 500');
    check('a gale peak out of range is refused', /30 to 150/.test(r?.message || ''), r?.message);
    const { windDiurnal } = await import('../../server/engine/environment.js');
    check('the wind peaks in the afternoon and lulls before dawn', windDiurnal(15 * 60) > 1.15 && windDiurnal(3 * 60) < 0.85,
      JSON.stringify([windDiurnal(15 * 60), windDiurnal(3 * 60)]));
    r = await run('sysop weather event nothing_real');
    check('an unknown named event is refused', /Unknown event/i.test(r?.message || ''), r?.message);

    const screen = await app.buildScreen(p, 'weather', '');
    check('Weather tab shows rows and the set actions',
      screen?.view === 'detail' && !!screen.detail.hero && screen.detail.tiles.length >= 3 && screen.actions.some(a => a.id === 'w_set' && a.chips?.options?.length),
      JSON.stringify(screen)?.slice(0, 160));
    check('Weather tab has temperature, wind and precipitation sliders',
      ['w_temp', 'w_wind', 'w_rain'].every(id => screen.actions.find(a => a.id === id)?.slider), JSON.stringify(screen.actions.map(a => a.id)));
    res = await setWeather(p, { windKph: 500 });
    check('an out-of-range wind is refused', res.ok === false && /0 to 200/.test(res.error), JSON.stringify(res));
    // Time: the pure parts and the refusals. A real skip runs tick24h (date,
    // forecast, power) and announces to every socket, so it isn't driven here.
    r = await run('sysop time');
    check('sysop time reports the clock', /Time/.test(r?.message || '') && /speed/.test(r?.message || ''), r?.message);
    check('spokenTime reads the hour as a PA would', spokenTime('06:00') === 'oh six hundred hours' && spokenTime('21:30') === 'twenty-one thirty' && spokenTime('00:05') === 'zero oh five', [spokenTime('06:00'), spokenTime('21:30'), spokenTime('00:05')].join(' | '));
    check('parseClock takes 18:00 and 0630 and refuses 25:00', parseClock('18:00') === 1080 && parseClock('0630') === 390 && parseClock('25:00') === null);
    res = await skipTime(p, 5);
    check('a skip outside 4/8/12/24 is refused', res.ok === false, JSON.stringify(res));
    res = await setClock(p, 'noon');
    check('a bad clock time is refused', res.ok === false, JSON.stringify(res));
    res = await setSpeed(p, 9);
    check('an unlisted speed is refused', res.ok === false, JSON.stringify(res));
    const tscr = await app.buildScreen(p, 'time', '');
    check('Time tab has a hero, the four skips and the speed chips',
      tscr?.activeTab === 'time' && !!tscr.detail.hero && ['t_skip_4', 't_skip_8', 't_skip_12', 't_skip_24'].every(id => tscr.actions.some(a => a.id === id && a.confirm)) && tscr.actions.some(a => a.id === 't_speed' && a.chips),
      JSON.stringify(tscr?.actions?.map(a => a.id)));
    check('Weather tab carries the nine tabs', screen?.tabs?.length === 9 && screen.activeTab === 'weather');

    // The festive dressing: on and off through the verb and the tab, and it ends off.
    {
      const { festiveView } = await import('./festive.js');
      const was = festiveView().active;
      r = await run('sysop festive on');
      check('sysop festive on lights the city', festiveView().active === true && /festive on|already lit/i.test(r?.message || ''), r?.message);
      const fs2 = await app.buildScreen(p, 'festive', '');
      check('Festive tab offers to take it down while it is on', fs2?.activeTab === 'festive' && fs2.actions.some(a => a.id === 'f_off'), JSON.stringify(fs2?.actions?.map(a => a.id)));
      const off = await app.handleAction(p, 'f_off', '');
      check('Festive tab: the button takes it down', festiveView().active === false && off?.actions?.some(a => a.id === 'f_on'), JSON.stringify(off?.actions?.map(a => a.id)));
      if (was) await run('sysop festive on');
    }

    // The ESP: on and off through the verb, the tab following it, and a player refused.
    // The roof tab: the button moves the roof and holds it, and auto hands it back.
    {
      const { setVenueRoof } = await import('../broadcast/index.js');
      const rs = await app.buildScreen(p, 'roof', '');
      const btn = rs?.actions?.find(a => a.id === 'r_open' || a.id === 'r_shut');
      check('Roof tab offers to open or close the roof', rs?.activeTab === 'roof' && !!btn, JSON.stringify(rs?.actions?.map(a => a.id)));
      if (btn) {
        const after = await app.handleAction(p, btn.id, '');
        check('Roof tab: the button moves it and holds it', after?.detail?.hero?.badge === 'Staff' && after.actions.some(a => a.id === (btn.id === 'r_open' ? 'r_shut' : 'r_open')), JSON.stringify(after?.detail?.hero));
      }
      r = await run('sysop roof auto');
      check('sysop roof auto hands it back to the forecast', /forecast/i.test(r?.message || ''), r?.message);
      setVenueRoof('auto');
    }
    const escr = await app.buildScreen(p, 'esp', '');
    check('ESP tab offers a lockdown while it is off', escr?.activeTab === 'esp' && escr.actions.some(a => a.id === 'e_on' && a.confirm), JSON.stringify(escr?.actions?.map(a => a.id)));
    try {
      r = await run('sysop esp on regress lockdown');
      check('sysop esp on starts the lockdown', espView().active === true && /ESP on/.test(r?.message || ''), r?.message);
      const on = await app.buildScreen(p, 'esp', '');
      check('…and the tab shows it with a way to end it', on?.detail?.hero?.badge === 'Active' && on.actions.some(a => a.id === 'e_off'), JSON.stringify(on?.detail?.hero));
      r = await run('sysop esp off');
      check('sysop esp off ends it', espView().active === false && /ESP off/.test(r?.message || ''), r?.message);
    } finally { if (espView().active) await setEsp(p, false); }
    p.role = 'player';
    r = await run('sysop esp on');
    check('sysop esp refused for a player', /unknown command/i.test(r?.message || '') && !espView().active, r?.message);
    const pe = await app.handleAction(p, 'e_on', '');
    check('the ESP tab refuses a player', pe?.view === 'error' && !espView().active, JSON.stringify(pe)?.slice(0, 120));

    // Unrest. A player gets no readout of it anywhere (systems-unrest.md, rule 2), so
    // the refusals matter as much as the tracker.
    r = await run('sysop unrest');
    check('sysop unrest refused for a player', /unknown command/i.test(r?.message || ''), r?.message);
    const pu = await app.buildScreen(p, 'unrest', '');
    check('the Unrest tab refuses a player', pu?.view === 'error', JSON.stringify(pu)?.slice(0, 120));
    const blocks = allBlocks();
    if (blocks.length) {
      p.role = 'admin';
      await ensureUnrest();
      const key = blocks[0];
      const saved = ledger.read(key);
      try {
        const city = await app.buildScreen(p, 'unrest', '');
        const cells = city?.detail?.grid?.cells || [];
        check('Unrest tab maps every block once', cells.length === blocks.length && new Set(cells.map(c => c.id)).size === blocks.length, `${cells.length} of ${blocks.length}`);
        check('…each placed on the grid and given a level', cells.every(c => c.x >= 0 && c.y >= 0 && c.x < city.detail.grid.cols && c.y < city.detail.grid.rows && [0, 1, 2, 3].includes(c.level)), JSON.stringify(cells[0]));
        let cell = await app.handleAction(p, `u_heat@${key}`, '60');
        check('a block slider sets the ledger and stays on the block', Math.round(ledger.read(key).heat) === 60 && cell?.params === key && cell.detail?.meters?.length === 4, `${ledger.read(key).heat} ${cell?.params}`);
        check('…and its mood is the band the ledger reads', cell.detail.hero.title.toLowerCase() === ledger.bandOf(key), cell.detail.hero.title);
        // Every refusal the incident gate can give has a sentence, or the tracker shows a code.
        const raw = cell.detail.rows.filter(row => /^Not now: [a-z-]+$/.test(row.value || ''));
        check('every incident refusal is said in words', !raw.length, JSON.stringify(raw[0]));
        ledger.force(key, { lit: true });
        cell = await app.handleAction(p, `u_calm@${key}`, '');
        const row = ledger.read(key);
        check('Calm it puts the block back to its baseline', row.heat === ledger.BASELINE.heat && row.grip === ledger.BASELINE.grip && row.pressure === 0 && !row.lit, JSON.stringify(row));
        r = await run(`sysop unrest ${key}`);
        check('sysop unrest <block> reads the same block', /Crackdown/.test(r?.message || '') && /Grievance/.test(r?.message || ''), r?.message);
        r = await run('sysop unrest set nowhere heat 50');
        check('sysop unrest refuses a block that does not exist', /No block/.test(r?.message || ''), r?.message);
      } finally {
        ledger.force(key, saved);
        await ledger.flush();
        p.role = 'player';
      }
    }
  } finally {
    p.role = savedRole;
  }
}
