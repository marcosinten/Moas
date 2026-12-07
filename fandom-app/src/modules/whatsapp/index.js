// Conexion del bot de WhatsApp: solo la superadministradora conecta, desconecta y elige el grupo,
// el canal y el grupo de avisos (fuentes de «Generar encuesta»).
const QRCode = require('qrcode'), db = require('../../core/db'), v = require('../../core/validate'), bot = require('./bot'), ai = require('../../core/ai');
const { requireAuth, requireRole } = require('../auth/service'), { ah } = require('../../core/http');
const su = requireRole('superadmin');
const CFG = 'SELECT group_jid,group_name,channel_jid,channel_name,notices_jid,notices_name,min_chars,brand FROM wa_config WHERE id=1';
const pair = (id, name) => id ? { id, name } : null;
exports.register = ({ app }) => {
  app.get('/api/whatsapp/status', requireAuth, ah(async (req, res) => {
    const s = bot.status(), cfg = await db.one(CFG);
    const out = { status: s.status, me: s.me, error: s.error, group: pair(cfg?.group_jid, cfg?.group_name) };
    if (req.admin.role === 'superadmin') {
      Object.assign(out, { channel: pair(cfg.channel_jid, cfg.channel_name), notices: pair(cfg.notices_jid, cfg.notices_name),
        min_chars: cfg.min_chars, brand: cfg.brand, ai: ai.status() });
      if (s.qr) out.qr = await QRCode.toDataURL(s.qr, { margin: 1, width: 280 });
    }
    res.json(out);
  }));
  app.post('/api/whatsapp/connect', requireAuth, su, ah(async (req, res) => { await bot.start(); res.json(bot.status()); }));
  app.post('/api/whatsapp/logout', requireAuth, su, ah(async (req, res) => { await bot.logout(); res.json({ ok: true }); }));
  app.get('/api/whatsapp/groups', requireAuth, su, ah(async (req, res) => res.json(await bot.groups())));
  app.put('/api/whatsapp/group', requireAuth, su, ah(async (req, res) => {
    const g = (await bot.groups()).find(x => x.id === req.body.id);
    if (!g) return res.status(400).json({ error: 'El bot no está en ese grupo' });
    await db.run('UPDATE wa_config SET group_jid=$1,group_name=$2,updated_by=$3,updated_at=now() WHERE id=1', [g.id, g.name.slice(0, 120), req.admin.id]);
    res.json({ id: g.id, name: g.name });
  }));

  // Canal de WhatsApp: se pega su enlace; el bot lo sigue y lee sus publicaciones recientes.
  app.put('/api/whatsapp/channel', requireAuth, su, ah(async (req, res) => {
    const ch = await bot.followChannel(req.body.link);
    await db.run('UPDATE wa_config SET channel_jid=$1,channel_name=$2,updated_by=$3,updated_at=now() WHERE id=1', [ch.id, ch.name, req.admin.id]);
    let read = 0;
    try { read = await bot.fetchChannel(ch.id); } catch (e) { console.warn('[fuentes] No se pudo leer el canal:', e.message); }
    res.json({ ...ch, read });
  }));
  app.delete('/api/whatsapp/channel', requireAuth, su, ah(async (req, res) => {
    await db.run('UPDATE wa_config SET channel_jid=NULL,channel_name=NULL,updated_by=$1,updated_at=now() WHERE id=1', [req.admin.id]);
    res.json({ ok: true });
  }));
  // Grupo de avisos: el bot guarda los textos que se escriban ahí desde ahora (WhatsApp no le da los mensajes anteriores).
  app.put('/api/whatsapp/notices', requireAuth, su, ah(async (req, res) => {
    if (req.body.id === null) {
      await db.run('UPDATE wa_config SET notices_jid=NULL,notices_name=NULL,updated_by=$1,updated_at=now() WHERE id=1', [req.admin.id]);
      return res.json({ ok: true });
    }
    const g = (await bot.groups()).find(x => x.id === req.body.id);
    if (!g) return res.status(400).json({ error: 'El bot no está en ese grupo' });
    await db.run('UPDATE wa_config SET notices_jid=$1,notices_name=$2,updated_by=$3,updated_at=now() WHERE id=1', [g.id, g.name.slice(0, 120), req.admin.id]);
    res.json({ id: g.id, name: g.name });
  }));
  // Largo mínimo de los textos que sirven para generar encuestas y firma de la imagen de resultados.
  app.put('/api/whatsapp/settings', requireAuth, su, ah(async (req, res) => {
    const min = Number(req.body.min_chars), brand = v.clean(req.body.brand, 40);
    if (!Number.isInteger(min) || min < 50 || min > 5000) return res.status(400).json({ error: 'El largo mínimo debe estar entre 50 y 5000 caracteres' });
    if (!brand) return res.status(400).json({ error: 'Escribe la firma de la imagen (máx. 40 caracteres)' });
    await db.run('UPDATE wa_config SET min_chars=$1,brand=$2,updated_by=$3,updated_at=now() WHERE id=1', [min, brand, req.admin.id]);
    res.json({ min_chars: min, brand });
  }));
};
