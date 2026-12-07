// Fuentes para «Generar encuesta»: textos que llegan al canal de WhatsApp y al grupo de avisos.
// Se guarda todo el texto; al generar solo se usan los que superan el largo mínimo (min_chars).
// Los mensajes seguidos de una misma persona (menos de 5 minutos entre uno y otro) se unen: así una traducción
// enviada en varias partes queda completa en una sola publicación.
const crypto = require('crypto'), db = require('../../core/db');

const JOIN_MS = 5 * 60 * 1000, KEEP_DAYS = 180, MAX = 20000;

// Texto de un mensaje de WhatsApp (escrito, o el pie de una foto, video o documento).
function textOf(msg) {
  let m = msg;
  for (let k = 0; k < 4 && m; k++) { // mensajes "envueltos": temporales, ver una vez, documento con pie
    const inner = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m.documentWithCaptionMessage?.message;
    if (!inner) break; m = inner;
  }
  if (!m) return '';
  const t = m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || m.documentMessage?.caption || '';
  return String(t).replace(/\r\n?/g, '\n').trim();
}
// Huella de un mensaje: la misma publicación puede llegar en vivo y al pedir las recientes del canal (con ids distintos).
const keyOf = (ts, text) => `${Math.floor(ts / 1000)}:${crypto.createHash('sha1').update(text).digest('hex').slice(0, 16)}`;

let queue = Promise.resolve(); // de a uno: dos partes de la misma traducción no deben crear dos publicaciones
function ingest(items) {
  const run = queue.then(() => save(items));
  queue = run.catch(e => console.error('[fuentes] No se guardó un mensaje:', e.message));
  return run;
}
// items: [{ chat, kind: 'channel'|'notices', author, ts (ms), text }]
async function save(items) {
  for (const it of items.sort((a, b) => a.ts - b.ts)) {
    const text = it.text.slice(0, MAX), key = keyOf(it.ts, text);
    if (!text) continue;
    await db.tx(async t => {
      if (await t.one('SELECT 1 FROM source_posts WHERE chat_jid=$1 AND keys @> ARRAY[$2]::text[]', [it.chat, key])) return;
      const last = await t.one('SELECT id,author_jid,last_at,char_length(text) len FROM source_posts WHERE chat_jid=$1 ORDER BY last_at DESC LIMIT 1 FOR UPDATE', [it.chat]);
      const gap = last ? it.ts - new Date(last.last_at).getTime() : Infinity;
      if (last && last.author_jid === it.author && gap >= 0 && gap <= JOIN_MS && last.len + text.length + 2 <= MAX) {
        await t.run(`UPDATE source_posts SET text=text||E'\\n\\n'||$2,keys=array_append(keys,$3),last_at=$4 WHERE id=$1`, [last.id, text, key, new Date(it.ts)]);
      } else {
        await t.run('INSERT INTO source_posts(chat_jid,kind,author_jid,keys,text,posted_at,last_at) VALUES($1,$2,$3,ARRAY[$4],$5,$6,$6)',
          [it.chat, it.kind, it.author || null, key, text, new Date(it.ts)]);
      }
    });
  }
  if (Math.random() < 0.05) await db.run(`DELETE FROM source_posts WHERE last_at < now() - interval '${KEEP_DAYS} days'`);
}

// Mensajes que llegan por Baileys (en vivo). cfg: { channel_jid, notices_jid }.
function fromMessages(messages, cfg, jidNormalizedUser) {
  const items = [];
  for (const m of messages) {
    const chat = m.key?.remoteJid;
    const kind = chat && chat === cfg.channel_jid ? 'channel' : chat && chat === cfg.notices_jid ? 'notices' : null;
    if (!kind || !m.message || m.message.protocolMessage || m.message.reactionMessage) continue;
    const text = textOf(m.message);
    if (!text) continue;
    const ts = Number(m.messageTimestamp) * 1000 || Date.now();
    const who = kind === 'channel' ? chat : m.key.participant || m.key.participantAlt;
    items.push({ chat, kind, author: who ? jidNormalizedUser(who) : null, ts, text });
  }
  return items.length ? ingest(items) : Promise.resolve();
}

// Respuesta de newsletterFetchMessages: nodos <message t=".."><plaintext>(protobuf)</plaintext></message>.
function channelNodes(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (node.tag === 'message' && Array.isArray(node.content)) {
    const plain = node.content.find(c => c?.tag === 'plaintext');
    if (plain?.content) out.push({ t: Number(node.attrs?.t) || 0, id: node.attrs?.server_id || node.attrs?.id, bytes: plain.content });
  }
  if (Array.isArray(node.content)) for (const c of node.content) channelNodes(c, out);
  return out;
}

module.exports = { textOf, keyOf, ingest, fromMessages, channelNodes };
