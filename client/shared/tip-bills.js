// Tips as paper money: the notes a tip is paid in, and what a dancer does with them. One table for the server
// (plugins/strippers says it, plugins/roomstage plays her clip) and the client (room-bills.js throws the notes,
// room-acts.js offers the sizes). Pure.

// The notes in a wallet, largest first. The colour is the paper's, the ink the print on it.
export const BILLS = [
  { v: 100, paper: '#c9a64a', ink: '#4a3410' },
  { v: 50,  paper: '#b86a8c', ink: '#3e1426' },
  { v: 20,  paper: '#6f9a5a', ink: '#1d3412' },
  { v: 10,  paper: '#5d8fb0', ink: '#13304a' },
  { v: 5,   paper: '#a8a08a', ink: '#34301f' },
];

// The tips on a dancer's card: a couple of small notes, a fifty, a hundred, and a fan of hundreds.
export const TIP_SIZES = [10, 50, 100, 500];

// An amount as the fewest notes, largest first; anything under a five is coins and isn't drawn. At most `cap` notes.
export function billsFor(amount, cap = 24) {
  const out = [];
  let left = Math.max(0, Math.floor(amount || 0));
  for (const b of BILLS) while (left >= b.v && out.length < cap) { out.push(b); left -= b.v; }
  return out;
}

// What she does with it: small money is thrown on the stage and she bends over for it; a fifty is tucked in at her
// hip; a hundred or more she leans down over the rail for and it goes in her cleavage. With nothing left on (`bare`)
// there's no waistband to tuck it in, so a fifty goes in her cleavage too.
export function tipHow(amount, bare = false) {
  return amount >= 100 || (bare && amount >= 50) ? 'chest' : amount >= 50 ? 'hip' : 'floor';
}

// Her clip for each, and how long it runs (seconds), which the server holds her in it for.
export const TIP_CLIPS = {
  floor: { clip: 'tipPickUp', dur: 4.6 },
  hip:   { clip: 'tipTake',   dur: 3.4 },
  chest: { clip: 'tipChest',  dur: 4.0 },
};
