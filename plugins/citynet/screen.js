// The city net's screen: 40 columns by 25 rows, in capitals, the way a C64 had it.
// Pure functions only, so regress can drive them without a player or a socket.

export const COLS = 40;
export const ROWS = 25;

// Wrap one paragraph to the screen's width on spaces; a word longer than a row is cut.
export function wrap(text, cols = COLS) {
  const out = [];
  for (const para of String(text ?? '').split('\n')) {
    if (!para.trim()) { out.push(''); continue; }
    if (para.length <= cols) { out.push(para); continue; }   // a short line keeps its spacing (?SYNTAX  ERROR)
    let line = '';
    for (const word of para.split(/ +/)) {
      if (!word) continue;
      if (!line) line = word;
      else if (line.length + 1 + word.length <= cols) line += ' ' + word;
      else { out.push(line); line = word; }
      while (line.length > cols) { out.push(line.slice(0, cols)); line = line.slice(cols); }
    }
    out.push(line);
  }
  return out;
}

// Append lines to a buffer and keep only what fits above the prompt, as the screen scrolls.
export function push(buf, text) {
  for (const l of wrap(String(text).toUpperCase())) buf.push(l);
  while (buf.length > ROWS - 1) buf.shift();
  return buf;
}

// A row of the menu in the board's own frame
export const rule = (ch = '-') => ch.repeat(COLS);
