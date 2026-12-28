// Who's speaking, for the voice.
//
// The client voices a line off the speaker's name (npc-bubbles.js), and a name alone doesn't say whether they're a man
// or a woman: without it the voice was a coin flip on the name, wrong for about half the city. A room walked in GLASS
// told it, and so did a conversation, but a line heard in the street, over a card table or in a room that's text only
// said nothing, and some twenty places build one by hand. So every message is read on its way out (server/index.js)
// and a spoken line gets its speaker's sex:
//
//   <span class="speech-line" data-sex="male">Jerry Rosenberg says, "..."</span>
//   { type: 'say', message: 'Mara says, "..."', sex: 'female' }
//
// Sync and query-free. A name nobody has is left alone, and the voice picks for itself.
import { world } from './world.js';

const SPOKEN = /(<span class="speech-line"(?:(?!data-sex)[^>])*)>([^<]+)/g;
const SAYS = /^\s*(.+?) \w+(?: to [^,"]+)?, (?:"|&quot;)/, SCREENPLAY = /^\s*([^:"]+): /;
const plain = (s) => s.replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// Names are unique across NPCs (content:lint). A player's is their handle.
export function sexOfName(name) {
  const n = String(name || '').trim();
  if (!n) return null;
  for (const npc of world.npcs.values()) if (npc.name === n) return npc.sex || null;
  for (const p of world.players.values()) if (p?.handle === n) return p.biological_sex || null;
  return null;
}

const speakerOf = (text) => { const m = SAYS.exec(text) || SCREENPLAY.exec(text); return m ? plain(m[1]) : null; };
const attr = (sex) => (/^[a-z]+$/.test(sex || '') ? sex : null);

// The message as it's sent: itself when nobody's speaking, or a copy that says who is.
export function markSpeaker(message) {
  const s = message?.message;
  if (typeof s !== 'string') return message;
  if (message.type === 'say') {
    const sex = message.sex ? null : attr(sexOfName(speakerOf(s)));
    return sex ? { ...message, sex } : message;
  }
  if (!s.includes('class="speech-line"')) return message;
  const out = s.replace(SPOKEN, (all, open, text) => {
    const sex = attr(sexOfName(speakerOf(text)));
    return sex ? `${open} data-sex="${sex}">${text}` : all;
  });
  return out === s ? message : { ...message, message: out };
}
