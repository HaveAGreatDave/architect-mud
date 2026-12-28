// SPECTER-PD'S COLOURS: black and purple, on every unit they have (David, 2026-12-26). The precinct's officers and the
// patrols' uniforms (work-wear.js), the armour, the K9 and the scout drone (gl/bestiary.js, gl/k9-rig.js) all read this,
// so a new unit does too. The light bars stay red and blue: that's how you tell from a street away what's coming.
// The cloth is what figure-text.js makes of the words `deep purple`, so an officer dressed by their words and one dressed by
// their trade match.
export const PD = {
  black: '#1b1922',    // cloth and undersuits
  plate: '#2b2834',    // armour: black, lifted enough that its shape shows at night
  frame: '#1e1d25',    // what's under the plate
  purple: '#4b2a72',   // cloth, and the plates that say who they are: the District 9 Goons' own purple
  trim: '#7a4fb0',     // a band or an edge
  glow: '#b98bff',     // visors, chest strips, the K9's eye
};
export const pdRgb = (k) => [1, 3, 5].map((i) => parseInt(PD[k].slice(i, i + 2), 16));
