// What's live in your blood right now, for whatever draws it, and whether GLASS is drawing it.
//
// drug-screen-fx.js and flight-drugfx.js write it as the server's messages arrive; altered-state.js reads it and turns
// it into the numbers gl/altered.js draws with. Its own small file because the writers are on every cold load and the
// readers belong to GLASS, and because the street's worker loads the readers and has no page to import the writers from.

export const DRUG_LIVE = {
  screen: null,          // composeDrugFx()'s answer: { screen[], intensity, palette, field, fieldIntensity, profile }
  windows: new Map(),    // 'trip' | 'intox' | 'drug' -> { profile, intensity } (flight-drugfx.js)
  glAt: -1e9,            // performance.now() when GLASS last drew a frame through gl/altered.js, on either thread
  reduced: null,         // the page's answer to 'is motion off?' (flight-drugfx.js); a worker is handed the finished state
  onGl: null,            // called when GLASS takes the effects over or hands them back (drug-screen-fx.js)
};

// GLASS is drawing the effects itself, in depth, so the CSS stand-ins over its canvas stay off.
export const glDrawsDrugs = () => performance.now() - DRUG_LIVE.glAt < 700;
