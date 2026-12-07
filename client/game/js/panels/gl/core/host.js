// WHO HAS A CONTEXT TO LEND (docs/proposals/gl-core.md, phase 6). GLASS (gl/world.js) says where its context is;
// a view that stands in front of a paused GLASS (the kitchen, the chem bench) asks here rather than import the world,
// which a text-only client never loads. Null with no GLASS up, and then the view makes a context of its own.
let source = null;
export function setHostSource(fn) { source = typeof fn === 'function' ? fn : null; }
export function hostGL() { try { return source ? source() : null; } catch { return null; } }
