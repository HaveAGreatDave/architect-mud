// The city net's database side (phase 2): handles, posts and mail. Nothing here runs per
// keystroke. A handle is cached per player once looked up, a node's posts are loaded at its
// first dial and written through, and a player's mail on a node is read once per connect.
// The board logic in index.js takes any object with these methods, so regress hands it a
// store held in memory.
import { query } from '../../server/models/db.js';
import { giveItemById } from '../../server/engine/inventory.js';
import { getFlag, setFlag } from '../../server/engine/flags.js';

const handles = new Map();     // playerId -> shown handle, or null when they have none
const posts = new Map();       // nodeId -> [{ board, handle, subject, body, created_at }]

export const dbStore = {
  async handleOf(playerId) {
    if (handles.has(playerId)) return handles.get(playerId);
    const { rows } = await query('SELECT shown FROM net_handles WHERE player_id = $1', [playerId]);
    const h = rows[0]?.shown || null;
    handles.set(playerId, h);
    return h;
  },
  // Who has a handle, and the hash of its password. Asked once per logon.
  async findHandle(name) {
    const { rows } = await query('SELECT shown, player_id, pass_hash FROM net_handles WHERE handle = $1', [String(name).toLowerCase()]);
    return rows[0] || null;
  },
  // Claim a handle. Returns false when somebody else has it.
  async claimHandle(playerId, shown, passHash = null) {
    const { rows } = await query(
      'INSERT INTO net_handles (handle, shown, player_id, pass_hash) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING shown',
      [shown.toLowerCase(), shown, playerId, passHash]);
    if (!rows.length) return false;
    handles.set(playerId, shown);
    return true;
  },
  async postsFor(nodeId) {
    if (posts.has(nodeId)) return posts.get(nodeId);
    const { rows } = await query(
      'SELECT board, handle, subject, body, created_at FROM net_posts WHERE node_id = $1 ORDER BY created_at, id', [nodeId]);
    posts.set(nodeId, rows);
    return rows;
  },
  async addPost(nodeId, playerId, post) {
    const list = await this.postsFor(nodeId);
    const row = { ...post, created_at: Math.floor(Date.now() / 1000) };
    await query('INSERT INTO net_posts (node_id, board, player_id, handle, subject, body) VALUES ($1, $2, $3, $4, $5, $6)',
      [nodeId, post.board, playerId, post.handle, post.subject, post.body]);
    list.push(row);
    return row;
  },
  async inbox(nodeId, playerId) {
    const { rows } = await query(
      `SELECT id, from_handle, subject, body, is_read, created_at FROM net_mail
        WHERE to_player = $1 AND node_id = $2 ORDER BY created_at DESC, id DESC LIMIT 20`, [playerId, nodeId]);
    return rows;
  },
  // Send to a handle. Returns false when nobody has it.
  async sendMail(nodeId, fromHandle, toHandle, subject, body) {
    const { rows } = await query(
      `INSERT INTO net_mail (node_id, to_player, to_handle, from_handle, subject, body)
       SELECT $1, player_id, shown, $3, $4, $5 FROM net_handles WHERE handle = $2 RETURNING id`,
      [nodeId, toHandle.toLowerCase(), fromHandle, subject, body]);
    return rows.length > 0;
  },
  async markRead(id) {
    await query('UPDATE net_mail SET is_read = TRUE WHERE id = $1', [id]);
  },
  // floppies carried, not in a bag: { id, quantity, disk }
  async floppies(playerId) {
    const r = await query(
      `SELECT pi.id, pi.quantity, pi.custom_data->'disk' AS disk FROM player_inventory pi JOIN items i ON i.id = pi.item_id
        WHERE pi.player_id = $1 AND pi.container_id IS NULL AND (i.tags->>'floppy') = 'true' ORDER BY pi.id`, [playerId]);
    return r.rows;
  },
  // Write a disk onto a row. A blank from a stack splits off as its own row. Returns the row id, or null if it's gone.
  async writeDisk(playerId, rowId, disk) {
    const r = await query('UPDATE player_inventory SET quantity = quantity - 1 WHERE id = $1 AND player_id = $2 AND quantity > 1 RETURNING item_id', [rowId, playerId]);
    if (r.rows.length) {
      const row = await giveItemById(playerId, r.rows[0].item_id, 1, { stack: false, customData: { disk } });
      return row?.id ?? row ?? null;
    }
    const u = await query(`UPDATE player_inventory SET custom_data = COALESCE(custom_data, '{}'::jsonb) || jsonb_build_object('disk', $3::jsonb)
      WHERE id = $1 AND player_id = $2 RETURNING id`, [rowId, playerId, JSON.stringify(disk)]);
    return u.rows[0]?.id ?? null;
  },
  // A player's own password for a machine with a boot lock, as a hash: a player flag, read from the
  // flags hydrated at login. null until they've set one.
  async machinePass(player, furnId) {
    if (!player?.id) return null;
    return (await getFlag('player', 'net_pass:' + furnId, player)) || null;
  },
  async setMachinePass(player, furnId, hash) {
    if (player?.id) await setFlag('player', 'net_pass:' + furnId, hash, player);
  },
  forget(playerId) { handles.delete(playerId); },
};

// The same shape in memory, for regress.
export function memoryStore() {
  const hs = new Map(), byPlayer = new Map(), ps = new Map(), mail = [];
  let id = 0;
  return {
    async handleOf(p) { return byPlayer.get(p) || null; },
    async findHandle(name) { const h = hs.get(String(name).toLowerCase()); return h ? { shown: h.shown, player_id: h.p, pass_hash: h.hash } : null; },
    async claimHandle(p, shown, hash = null) { if (hs.has(shown.toLowerCase()) || byPlayer.has(p)) return false; hs.set(shown.toLowerCase(), { p, shown, hash }); byPlayer.set(p, shown); return true; },
    async postsFor(n) { if (!ps.has(n)) ps.set(n, []); return ps.get(n); },
    async addPost(n, p, post) { const row = { ...post, created_at: 0 }; (await this.postsFor(n)).push(row); return row; },
    async inbox(n, p) { return mail.filter(m => m.node_id === n && m.to_player === p).reverse(); },
    async sendMail(n, from, to, subject, body) { const h = hs.get(to.toLowerCase()); if (!h) return false; mail.push({ id: ++id, node_id: n, to_player: h.p, from_handle: from, subject, body, is_read: false }); return true; },
    async markRead(i) { const m = mail.find(x => x.id === i); if (m) m.is_read = true; },
    disks: [],
    async floppies(p) { return this.disks.filter(d => d.p === p && d.quantity > 0); },
    async writeDisk(p, rowId, disk) {
      const d = this.disks.find(x => x.id === rowId && x.p === p);
      if (!d) return null;
      if (d.quantity > 1) { d.quantity--; const n = { id: ++id, p, quantity: 1, disk }; this.disks.push(n); return n.id; }
      d.disk = disk; return d.id;
    },
    machine: new Map(),
    async machinePass(p, f) { return this.machine.get(p?.id + '|' + f) || null; },
    async setMachinePass(p, f, hash) { this.machine.set(p?.id + '|' + f, hash); },
    forget() {},
  };
}
