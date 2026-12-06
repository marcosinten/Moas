// Conexion del bot de WhatsApp: solo la superadministradora conecta, desconecta y elige el grupo.
const QRCode = require('qrcode'), db = require('../../core/db'), bot = require('./bot');
const { requireAuth, requireRole } = require('../auth/service'), { ah } = require('../../core/http');
const su = requireRole('superadmin');
exports.register = ({ app }) => {
  app.get('/api/whatsapp/status', requireAuth, ah(async (req, res) => {
    const s = bot.status(), cfg = await db.one('SELECT group_jid,group_name FROM wa_config WHERE id=1');
    const out = { status: s.status, me: s.me, error: s.error, group: cfg?.group_jid ? { id: cfg.group_jid, name: cfg.group_name } : null };
    if (req.admin.role === 'superadmin' && s.qr) out.qr = await QRCode.toDataURL(s.qr, { margin: 1, width: 280 });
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
};
