// Bot de WhatsApp (Baileys): se conecta como "dispositivo vinculado" de un numero propio del grupo.
// Envia las encuestas, anota los votos que llegan y publica los resultados. Lee el canal y el grupo de avisos (fuentes de «Generar encuesta»).
// La sesion se guarda en la base (tabla wa_session): un reinicio del servidor no obliga a escanear el QR otra vez.
const crypto = require('crypto'), db = require('../../core/db'), sources = require('./sources');

let B = null; // modulo baileys (ESM: se carga con import())
const lib = async () => B || (B = await import('baileys'));

const st = { sock: null, status: 'off', qr: null, me: null, error: null, retry: 0, timer: null, wanted: false };
const names = new Map(); // ultimo nombre guardado por jid, para no escribir en la base con cada mensaje

// Registro de Baileys: solo avisos y errores con texto, en una linea.
const say = fn => (o, m) => { const t = typeof o === 'string' ? o : m || o?.msg || o?.err?.message || o?.error?.message; if (t) fn('[whatsapp]', t); };
const quiet = { level: 'warn', child() { return quiet; }, trace() {}, debug() {}, info() {}, warn: say(console.warn), error: say(console.error) };

async function authState() {
  const { initAuthCreds, BufferJSON, proto, makeCacheableSignalKeyStore } = await lib();
  const parse = v => JSON.parse(v, BufferJSON.reviver), str = v => JSON.stringify(v, BufferJSON.replacer);
  const row = await db.one("SELECT value FROM wa_session WHERE key='creds'");
  const creds = row ? parse(row.value) : initAuthCreds();
  const keys = {
    async get(type, ids) {
      const out = {};
      if (!ids.length) return out;
      const rows = await db.all('SELECT key,value FROM wa_session WHERE key=ANY($1::text[])', [ids.map(id => `${type}:${id}`)]);
      for (const r of rows) {
        let v = parse(r.value);
        if (type === 'app-state-sync-key' && v) v = proto.Message.AppStateSyncKeyData.fromObject(v);
        out[r.key.slice(type.length + 1)] = v;
      }
      return out;
    },
    async set(data) {
      const up = [], val = [], del = [];
      for (const type in data) for (const id in data[type]) {
        const v = data[type][id], k = `${type}:${id}`;
        if (v) { up.push(k); val.push(str(v)); } else del.push(k);
      }
      if (up.length) await db.run(`INSERT INTO wa_session(key,value) SELECT * FROM unnest($1::text[],$2::text[])
        ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`, [up, val]);
      if (del.length) await db.run('DELETE FROM wa_session WHERE key=ANY($1::text[])', [del]);
    },
    async clear() { await db.run("DELETE FROM wa_session WHERE key<>'creds'"); },
  };
  return {
    state: { creds, keys: makeCacheableSignalKeyStore(keys, quiet) },
    saveCreds: () => db.run(`INSERT INTO wa_session(key,value) VALUES('creds',$1) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`, [str(creds)]),
  };
}

const clearSession = () => db.run('DELETE FROM wa_session');
const hasSession = async () => !!(await db.one("SELECT 1 FROM wa_session WHERE key='creds' AND value LIKE '%\"me\"%'"));
const groupJid = async () => (await db.one('SELECT group_jid FROM wa_config WHERE id=1'))?.group_jid || null;

// Mensaje guardado de una encuesta: WhatsApp lo pide para descifrar los votos y para reenviarlo si un telefono no lo recibio.
async function storedMessage(id) {
  const { BufferJSON, proto } = await lib();
  const r = id && await db.one('SELECT wa_message FROM polls WHERE wa_msg_id=$1', [id]);
  if (!r) return null;
  const m = JSON.parse(r.wa_message, BufferJSON.reviver);
  return { key: m.key, message: proto.Message.fromObject(m.message) };
}

let starting = null;
const start = () => starting || (starting = connect().finally(() => { starting = null; }));
async function connect() {
  if (st.sock) return;
  st.wanted = true; clearTimeout(st.timer);
  const L = await lib();
  const { state, saveCreds } = await authState();
  st.status = state.creds.me ? 'connecting' : 'qr-wait'; st.error = null; st.qr = null;
  const sock = L.makeWASocket({
    auth: state, logger: quiet, browser: L.Browsers.macOS('Chrome'), markOnlineOnConnect: false,
    syncFullHistory: false, shouldSyncHistoryMessage: () => false,
    getMessage: async key => (await storedMessage(key.id))?.message,
  });
  st.sock = sock;
  sock.ev.on('creds.update', () => saveCreds().catch(e => console.error('[whatsapp] No se guardo la sesion:', e.message)));
  sock.ev.on('connection.update', u => onConnection(sock, state, u).catch(e => console.error('[whatsapp]', e.message)));
  sock.ev.on('messages.update', list => onUpdates(list).catch(e => console.error('[whatsapp] Voto no guardado:', e.message)));
  sock.ev.on('messages.upsert', ({ messages }) => onMessages(messages).catch(() => {}));
}

async function onConnection(sock, state, { connection, lastDisconnect, qr }) {
  if (sock !== st.sock) return;
  const L = await lib();
  if (qr) { st.status = 'qr'; st.qr = qr; }
  if (connection === 'open') {
    st.status = 'open'; st.qr = null; st.retry = 0; st.error = null;
    const id = sock.user?.id ? L.jidNormalizedUser(sock.user.id) : null;
    st.me = id ? { number: id.split('@')[0], name: sock.user.name || sock.user.verifiedName || null } : null;
  }
  if (connection !== 'close') return;
  st.sock = null; st.qr = null;
  const code = lastDisconnect?.error?.output?.statusCode;
  console.warn('[whatsapp] Conexion cerrada:', code || '-', lastDisconnect?.error?.message || '');
  if (code === L.DisconnectReason.loggedOut || code === L.DisconnectReason.forbidden) {
    await clearSession(); Object.assign(st, { status: 'off', me: null, wanted: false, error: 'Se cerró la sesión desde el teléfono. Vuelve a conectar el bot.' });
    return;
  }
  if (!state.creds.me && code !== L.DisconnectReason.restartRequired) {
    // Nadie escaneo el QR a tiempo: no se reintenta solo.
    Object.assign(st, { status: 'off', wanted: false, error: 'El código QR expiró. Pulsa «Conectar» para generar otro.' });
    return;
  }
  if (!st.wanted) { st.status = 'off'; return; }
  st.status = 'connecting';
  const wait = code === L.DisconnectReason.restartRequired ? 0 : Math.min(60, 2 ** st.retry++) * 1000;
  st.timer = setTimeout(() => start().catch(e => { st.error = e.message; st.status = 'off'; }), wait);
}

// Votos: Baileys ya los descifra y los entrega como "pollUpdates" sobre el mensaje de la encuesta.
async function onUpdates(list) {
  for (const { key, update } of list) {
    if (!update?.pollUpdates?.length) continue;
    const poll = await db.one("SELECT id,options FROM polls WHERE wa_msg_id=$1 AND status='sent'", [key.id]);
    if (!poll) continue;
    const hashes = new Map(poll.options.map((o, i) => [crypto.createHash('sha256').update(Buffer.from(o)).digest('hex'), i]));
    for (const u of update.pollUpdates) {
      const k = u.pollUpdateMessageKey;
      if (!k || k.fromMe) continue;
      const who = await voter(k);
      if (!who) continue;
      const opts = (u.vote?.selectedOptions || []).map(h => hashes.get(Buffer.from(h).toString('hex'))).filter(i => i !== undefined);
      await db.run(`INSERT INTO poll_votes(poll_id,voter_jid,voter_pn,voter_lid,voter_username,options,vote_ts) VALUES($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT(poll_id,voter_jid) DO UPDATE SET options=EXCLUDED.options,vote_ts=EXCLUDED.vote_ts,updated_at=now(),
          voter_pn=COALESCE(EXCLUDED.voter_pn,poll_votes.voter_pn),voter_lid=COALESCE(EXCLUDED.voter_lid,poll_votes.voter_lid),
          voter_username=COALESCE(EXCLUDED.voter_username,poll_votes.voter_username)
        WHERE NOT poll_votes.counted AND poll_votes.vote_ts<=EXCLUDED.vote_ts`,
      [poll.id, who.jid, who.pn, who.lid, who.username, JSON.stringify(opts), Number(u.senderTimestampMs) || Date.now()]);
    }
  }
}

// Identifica a quien voto: su numero (pn) y su id interno de WhatsApp (lid), cuando el grupo oculta los numeros.
async function voter(k) {
  const L = await lib();
  let pn = null, lid = null;
  for (const j of [k.participant, k.participantAlt, k.remoteJid]) {
    if (!j) continue;
    const n = L.jidNormalizedUser(j);
    if (!pn && L.isPnUser(n)) pn = n;
    if (!lid && L.isLidUser(n)) lid = n;
  }
  if (!pn && lid && st.sock) {
    try { const p = await st.sock.signalRepository.lidMapping.getPNForLID(lid); if (p) pn = L.jidNormalizedUser(p); } catch {}
  }
  if (!pn && !lid) return null;
  const num = pn ? pn.split('@')[0] : null;
  const username = typeof k.participantUsername === 'string' && k.participantUsername ? k.participantUsername.replace(/^@+/, '').toLowerCase().slice(0, 60) : null;
  return { jid: pn || lid, pn: num, lid, username };
}

// Guarda el nombre que cada persona muestra en el grupo (ayuda a reconocer los votos sin identificar)
// y los textos del canal y del grupo de avisos (fuentes de «Generar encuesta»).
async function onMessages(messages) {
  const L = await lib(), cfg = await db.one('SELECT group_jid,channel_jid,notices_jid FROM wa_config WHERE id=1') || {};
  const gid = cfg.group_jid;
  if (cfg.channel_jid || cfg.notices_jid) sources.fromMessages(messages, cfg, L.jidNormalizedUser).catch(() => {});
  for (const m of messages) {
    if (!gid || m.key?.remoteJid !== gid || m.key.fromMe || !m.pushName) continue;
    for (const j of [m.key.participant, m.key.participantAlt]) {
      if (!j) continue;
      const jid = L.jidNormalizedUser(j);
      if (names.get(jid) === m.pushName) continue;
      names.set(jid, m.pushName);
      await db.run(`INSERT INTO wa_names(jid,name) VALUES($1,$2) ON CONFLICT(jid) DO UPDATE SET name=EXCLUDED.name,updated_at=now()`, [jid, m.pushName.slice(0, 100)]);
    }
  }
}

function ready() {
  if (!st.sock || st.status !== 'open') { const e = new Error('El bot de WhatsApp no está conectado. Pide a la superadmin que lo conecte.'); e.status = 409; e.expose = true; throw e; }
  return st.sock;
}
async function sendPoll(gid, question, options) {
  const { BufferJSON } = await lib();
  const msg = await ready().sendMessage(gid, { poll: { name: question, values: options, selectableCount: 1 } });
  if (!msg?.key?.id) throw new Error('WhatsApp no confirmó el envío');
  return { id: msg.key.id, raw: JSON.stringify({ key: msg.key, message: msg.message }, BufferJSON.replacer) };
}
// Imagen (PNG) con pie de foto, opcionalmente citando la encuesta. thumb: miniatura JPEG que WhatsApp muestra mientras descarga.
async function sendImage(gid, { png, thumb, width, height }, caption, quotedId) {
  const quoted = await storedMessage(quotedId).catch(() => null);
  await ready().sendMessage(gid, { image: png, mimetype: 'image/png', caption, jpegThumbnail: thumb, width, height }, quoted ? { quoted } : undefined);
}
// Canal de WhatsApp a partir de su enlace (https://whatsapp.com/channel/CODIGO): lo busca y lo sigue.
async function followChannel(link) {
  const code = String(link || '').trim().match(/(?:whatsapp\.com\/channel\/|^)([A-Za-z0-9]{10,40})\/?(?:\?.*)?$/)?.[1];
  if (!code) { const e = new Error('Pega el enlace del canal (empieza con https://whatsapp.com/channel/…)'); e.status = 400; e.expose = true; throw e; }
  const sock = ready();
  let meta;
  try { meta = await sock.newsletterMetadata('invite', code); } catch { meta = null; }
  if (!meta?.id) { const e = new Error('No se encontró ese canal. Revisa el enlace.'); e.status = 404; e.expose = true; throw e; }
  try { await sock.newsletterFollow(meta.id); } catch (e) { console.warn('[whatsapp] Seguir canal:', e.message); } // ya lo seguía
  const name = meta.thread_metadata?.name?.text || meta.name || 'Canal';
  return { id: meta.id, name: String(name).slice(0, 120) };
}
// Pide al canal sus últimas publicaciones y las guarda como fuentes. Devuelve cuántas leyó.
async function fetchChannel(jid, count = 40) {
  if (!jid || !st.sock || st.status !== 'open') return 0;
  const { proto } = await lib();
  const res = await st.sock.newsletterFetchMessages(jid, count);
  const items = [];
  for (const n of sources.channelNodes(res)) {
    try {
      const msg = proto.Message.decode(Buffer.from(n.bytes)), text = sources.textOf(msg);
      if (text) items.push({ chat: jid, kind: 'channel', author: jid, ts: (n.t || Math.floor(Date.now() / 1000)) * 1000, text });
    } catch {}
  }
  await sources.ingest(items);
  return items.length;
}
async function sendText(gid, text, quotedId) {
  const quoted = await storedMessage(quotedId).catch(() => null);
  await ready().sendMessage(gid, { text }, quoted ? { quoted } : undefined);
}
// Usuarios de WhatsApp de los participantes del grupo (por lid y por numero). Si el bot no esta conectado devuelve un mapa vacio.
async function usernames(gid) {
  const out = new Map();
  if (!gid || !st.sock || st.status !== 'open') return out;
  try {
    const L = await lib(), meta = await st.sock.groupMetadata(gid);
    for (const p of meta.participants || []) {
      if (!p.username) continue;
      const u = p.username.replace(/^@+/, '').toLowerCase();
      for (const j of [p.id, p.lid, p.phoneNumber]) if (j) out.set(L.jidNormalizedUser(j), u);
    }
  } catch (e) { console.warn('[whatsapp] No se pudo leer el grupo:', e.message); }
  return out;
}
async function groups() {
  const all = await ready().groupFetchAllParticipating();
  return Object.values(all).map(g => ({ id: g.id, name: g.subject || 'Grupo sin nombre', size: g.participants?.length || g.size || 0 }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
async function logout() {
  st.wanted = false; clearTimeout(st.timer);
  const s = st.sock; st.sock = null;
  if (s) { try { await s.logout(); } catch {} try { s.end(undefined); } catch {} }
  await clearSession();
  Object.assign(st, { status: 'off', qr: null, me: null, error: null, retry: 0 });
}
const status = () => ({ status: st.status, qr: st.qr, me: st.me, error: st.error });
// Al arrancar el servidor: si ya habia una sesion guardada, reconecta solo.
async function boot() { if (await hasSession()) await start(); }
function stop() { st.wanted = false; clearTimeout(st.timer); try { st.sock?.end(undefined); } catch {} st.sock = null; }

module.exports = { start, boot, stop, logout, status, sendPoll, sendText, sendImage, followChannel, fetchChannel, groups, groupJid, usernames, onUpdates, voter };
