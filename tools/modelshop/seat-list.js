// EVERY SEAT IN THE GAME, ONCE: the class, the variant that picks its interior, and the framing its own
// view sends. Read by the cockpit gates in scripts/shapes/ and by the Modelshop's seat survey, so a seat
// added to one is in the other. Plain data, no imports, because Node and the browser both load it.
//
// `view` is what the game's view adds to paintWindshield for that seat, so a survey is framed as a player
// sees it: the truck cab's own eye height and lens (cab-view.js), a boat's sea metre (boat-view.js).
const TRUCK_VIEW = { eyeH: 0.12, fovMul: 1.22 };
const S = (id, cls, o = {}) => ({ id, cls, armed: !!o.armed, trim: o.trim || null, view: o.view || null, live: o.live || null });
export const SEATS = [
  S('drake', 'drake'), S('drake-noir', 'drake', { trim: 'noir' }), S('drake-quackhawk', 'drake', { trim: 'quackhawk' }), S('drake-2076', 'drake', { trim: '2076' }),
  S('merlin', 'merlin'), S('hornet', 'hornet'), S('wolverine', 'wolverine'), S('regent', 'regent'),
  // The four trucks share a cab and fit it out by tier: Barrow, Courier, Drayman, Continental.
  S('truck-barrow', 'truck', { view: TRUCK_VIEW, live: { tier: 0 } }), S('truck', 'truck', { view: TRUCK_VIEW, live: { tier: 1 } }),
  S('truck-drayman', 'truck', { view: TRUCK_VIEW, live: { tier: 2 } }), S('truck-continental', 'truck', { view: TRUCK_VIEW, live: { tier: 3 } }),
  S('truck-hauler-2076', 'truck', { trim: 'hauler~e2076', view: TRUCK_VIEW }),
  S('truck-continental-2076', 'truck', { trim: 'continental~e2076', view: TRUCK_VIEW }),
  S('truck-drayman-2076', 'truck', { trim: 'drayman~e2076', view: TRUCK_VIEW }),
  S('truck-scrapper-2076', 'truck', { trim: 'scrapper~e2076', view: TRUCK_VIEW }),
  S('mule', 'prop'), S('mule-2076', 'prop', { trim: '2076' }),
  S('leviathan', 'heavy'), S('leviathan-2076', 'heavy', { trim: '2076' }),
  S('reaper', 'gunship'), S('reaper-2076', 'gunship', { trim: '2076' }),
  S('shrike', 'divebomber'), S('shrike-2076', 'divebomber', { trim: '2076' }),
  S('locust', 'locust'), S('locust-2076', 'locust', { trim: '2076' }),
  S('grasshopper', 'grasshopper'), S('grasshopper-2076', 'grasshopper', { trim: '2076' }),
  S('mayfly', 'ultralight'), S('mayfly-2076', 'ultralight', { trim: '2076' }),
  S('carcass', 'wreck'), S('carcass-2076', 'wreck', { trim: '2076' }),
  S('dragonfly', 'heli'), S('dragonfly-2076', 'heli', { trim: '2076' }),
  S('viper', 'heli', { armed: true }), S('viper-2076', 'heli', { armed: true, trim: '2076' }),
  S('hydro', 'hydro'), S('gamecock', 'gamecock'), S('spur', 'spur'), S('skiff', 'skiff'),
  S('bridge', 'bridge'), S('podracer', 'podracer'), S('hedgehog', 'hedgehog'), S('swift', 'swift'), S('courser', 'courser'),
];
export const seatById = (id) => SEATS.find((s) => s.id === id) || null;
// The paintWindshield fields a seat's trim travels in: the Drake's cabin trim in `drakeCab`, else `variant`.
export const seatExtra = (s) => ({ ...(s.view || {}), ...(s.trim ? (s.cls === 'drake' ? { drakeCab: { trim: s.trim }, variant: s.trim } : { variant: s.trim }) : {}) });
