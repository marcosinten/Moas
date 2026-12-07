// Encuestas que el bot envia al grupo de WhatsApp.
// draft (borrador) -> sent (el bot anota los votos) -> closed («Recibir respuestas»: se asigna 1 punto por integrante que voto).
const db = require('../../core/db'), v = require('../../core/validate'), bot = require('../whatsapp/bot');
const { normalizePhone, matchPhone, normalizeUsername, matchUsername } = require('../../core/phone');
const { requireAuth } = require('../auth/service'), { ah } = require('../../core/http');
const { sourceFor } = require('../generate'), card = require('./card');
const TZ = process.env.RANKING_TZ || 'America/Guayaquil';

const fail = (res, code, error) => res.status(code).json({ error });
function parse(b) {
  const e = [], question = v.clean(b.question, 255);
  if (!question) e.push('Escribe la pregunta (máx. 255 caracteres)');
  const raw = Array.isArray(b.options) ? b.options : [];
  const options = raw.map(o => v.clean(o, 100)).filter(Boolean);
  if (options.length !== raw.length) e.push('Cada opción debe tener texto (máx. 100 caracteres)');
  else if (options.length < 2 || options.length > 12) e.push('La encuesta necesita entre 2 y 12 opciones');
  else if (new Set(options.map(o => o.toLocaleLowerCase('es'))).size !== options.length) e.push('Hay opciones repetidas');
  let correct = null;
  if (b.correct_option !== null && b.correct_option !== undefined && b.correct_option !== '') {
    correct = Number(b.correct_option);
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) e.push('Respuesta correcta no válida');
  }
  return { e, question, options, correct };
}

// Decide a quien pertenece cada voto: primero las cuentas vinculadas a mano, luego el celular registrado
// y, si no coincide ningun numero, el usuario de WhatsApp (para quien registro su @usuario).
// "names": usuarios de los participantes del grupo leidos por el bot (lid / numero -> usuario).
async function tally(x, poll, names = new Map()) {
  // En serie: dentro de una transaccion se usa una sola conexion.
  const votes = await x.all('SELECT voter_jid,voter_pn,voter_lid,voter_username,options FROM poll_votes WHERE poll_id=$1', [poll.id]);
  const members = await x.all('SELECT id,phone,country FROM members WHERE phone IS NOT NULL');
  const ids = await x.all('SELECT jid,member_id,ignored FROM wa_identities');
  const book = members.map(m => ({ id: m.id, wa: normalizePhone(m.phone, m.country), user: normalizeUsername(m.phone) })).filter(m => m.wa || m.user);
  const known = new Map(ids.map(i => [i.jid, i]));
  const counts = poll.options.map(() => 0), rows = [], who = new Set();
  let voted = 0, identified = 0, unidentified = 0, ignored = 0;
  for (const vt of votes) {
    const opts = Array.isArray(vt.options) ? vt.options : [];
    const user = vt.voter_username || names.get(vt.voter_jid) || (vt.voter_lid && names.get(vt.voter_lid))
      || (vt.voter_pn && names.get(vt.voter_pn + '@s.whatsapp.net')) || null;
    if (!opts.length) { rows.push({ jid: vt.voter_jid, counted: false, member: null, ignored: false, user }); continue; }
    voted++; opts.forEach(i => { if (counts[i] !== undefined) counts[i]++; });
    const k = known.get(vt.voter_jid) || (vt.voter_lid && known.get(vt.voter_lid)) || (vt.voter_pn && known.get(vt.voter_pn + '@s.whatsapp.net'));
    let member = null, ign = false;
    if (k) { ign = k.ignored; member = k.ignored ? null : k.member_id; }
    else member = matchPhone(vt.voter_pn, book) || matchUsername(user, book);
    if (ign) ignored++; else if (member) { identified++; who.add(member); } else unidentified++;
    rows.push({ jid: vt.voter_jid, counted: true, member, ignored: ign, user });
  }
  return { rows, summary: { voted, identified, members: who.size, unidentified, ignored, counts } };
}

const LIST = `SELECT p.id,p.question,p.options,p.correct_option,p.status,p.created_by,p.created_at,p.sent_at,p.closed_at,p.answer_sent_at,p.results_sent_at,p.source,
  c.display_name creator_name,s.display_name sender_name,
  (SELECT count(*) FROM poll_votes pv WHERE pv.poll_id=p.id AND jsonb_array_length(pv.options)>0)::int votes_now,
  (SELECT count(DISTINCT pv.member_id) FROM poll_votes pv WHERE pv.poll_id=p.id AND pv.counted AND pv.member_id IS NOT NULL)::int points_given,
  (SELECT count(*) FROM poll_votes pv WHERE pv.poll_id=p.id AND pv.counted AND pv.member_id IS NULL AND NOT pv.ignored)::int unidentified
  FROM polls p JOIN admins c ON c.id=p.created_by LEFT JOIN admins s ON s.id=p.sent_by`;
const getPoll = id => db.one(LIST + ' WHERE p.id=$1', [id]);

// Respuesta correcta elegida al publicar: número de opción, 'none' (encuesta de opinión) o, si no se indica, la guardada.
function pickCorrect(raw, poll) {
  if (raw === undefined || raw === '') return Number.isInteger(poll.correct_option) ? poll.correct_option : null;
  if (raw === 'none') return null;
  const c = Number(raw);
  return Number.isInteger(c) && c >= 0 && c < poll.options.length ? c : false;
}
// Votos por opción contados al recibir las respuestas (incluye cuentas descartadas: es el resultado de la votación).
async function resultsImage(poll, correct) {
  const counts = poll.options.map(() => 0);
  for (const r of await db.all('SELECT options FROM poll_votes WHERE poll_id=$1 AND counted', [poll.id]))
    for (const i of r.options || []) if (counts[i] !== undefined) counts[i]++;
  const brand = (await db.one('SELECT brand FROM wa_config WHERE id=1'))?.brand;
  const date = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ }).format(new Date(poll.closed_at));
  return { ...card.render({ question: poll.question, options: poll.options, correct_option: correct }, counts, { brand, date }), counts };
}
function caption(poll, counts, correct) {
  const total = counts.reduce((a, b) => a + b, 0), pct = n => total ? Math.round(n * 100 / total) : 0;
  const votes = `🗳️ ${total} ${total === 1 ? 'voto' : 'votos'}`;
  if (correct !== null) return `📊 *Resultados*\n${poll.question}\n\n✅ Respuesta correcta: *${poll.options[correct]}*\n${votes}${total ? ` · ${pct(counts[correct])}% acertó` : ''}`;
  if (!total) return `📊 *Resultados*\n${poll.question}\n\nEsta vez nadie votó 🥺`;
  const max = Math.max(...counts), top = poll.options.filter((_, i) => counts[i] === max);
  return `📊 *Resultados*\n${poll.question}\n\n💗 La comunidad eligió: *${top.join('* y *')}* (${pct(max)}%)\n${votes}`;
}
const sending = new Set(); // evita que dos administradoras envien la misma encuesta a la vez

exports.register = ({ app }) => {
  app.get('/api/polls', requireAuth, ah(async (req, res) => {
    const hist = req.query.history === '1';
    const rows = await db.all(LIST + (hist ? " WHERE p.status='closed' ORDER BY p.closed_at DESC LIMIT 200"
      : " WHERE p.status<>'closed' ORDER BY (p.status='sent') DESC, COALESCE(p.sent_at,p.created_at) DESC"));
    for (const p of rows) p.can_delete = req.admin.role === 'superadmin' || p.created_by === req.admin.id;
    res.json(rows);
  }));

  app.post('/api/polls', requireAuth, ah(async (req, res) => {
    const p = parse(req.body); if (p.e.length) return fail(res, 400, p.e.join('. '));
    const source = await sourceFor(req.body.source) ?? null;
    const r = await db.one('INSERT INTO polls(question,options,correct_option,created_by,source) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [p.question, JSON.stringify(p.options), p.correct, req.admin.id, source && JSON.stringify(source)]);
    if (source?.type === 'post') await db.run('UPDATE source_posts SET used=used+1 WHERE id=$1', [source.post_id]);
    res.status(201).json({ id: r.id });
  }));

  app.patch('/api/polls/:id', requireAuth, ah(async (req, res) => {
    const id = v.id(req.params.id), poll = id && await getPoll(id); if (!poll) return fail(res, 404, 'No existe');
    if (poll.status !== 'draft') return fail(res, 409, 'La encuesta ya se envió: no se puede editar');
    const p = parse(req.body); if (p.e.length) return fail(res, 400, p.e.join('. '));
    const source = await sourceFor(req.body.source); // undefined: se conserva la fuente que tenía
    await db.run(`UPDATE polls SET question=$1,options=$2,correct_option=$3${source === undefined ? '' : ',source=$5'} WHERE id=$4 AND status='draft'`,
      [p.question, JSON.stringify(p.options), p.correct, id, ...(source === undefined ? [] : [source && JSON.stringify(source)])]);
    res.json({ ok: true });
  }));

  app.delete('/api/polls/:id', requireAuth, ah(async (req, res) => {
    const id = v.id(req.params.id), poll = id && await getPoll(id); if (!poll) return fail(res, 404, 'No existe');
    if (!(req.admin.role === 'superadmin' || poll.created_by === req.admin.id)) return fail(res, 403, 'Solo quien la creó o la superadmin puede eliminarla');
    await db.run('DELETE FROM polls WHERE id=$1', [id]); res.json({ ok: true });
  }));

  // «Enviar al grupo»: el bot publica la encuesta en ese momento.
  app.post('/api/polls/:id/send', requireAuth, ah(async (req, res) => {
    const id = v.id(req.params.id), poll = id && await getPoll(id); if (!poll) return fail(res, 404, 'No existe');
    if (poll.status !== 'draft') return fail(res, 409, 'Esta encuesta ya se envió');
    const gid = await bot.groupJid(); if (!gid) return fail(res, 409, 'Todavía no se eligió el grupo del bot. Pide a la superadmin que lo configure.');
    if (sending.has(id)) return fail(res, 409, 'La encuesta se está enviando');
    sending.add(id);
    try {
      let sent;
      try { sent = await bot.sendPoll(gid, poll.question, poll.options); }
      catch (e) { if (e.expose) throw e; console.error('Envio de encuesta:', e); return fail(res, 502, 'WhatsApp no aceptó el envío. Inténtalo otra vez en un momento.'); }
      await db.run("UPDATE polls SET status='sent',sent_by=$1,sent_at=now(),group_jid=$2,wa_msg_id=$3,wa_message=$4 WHERE id=$5",
        [req.admin.id, gid, sent.id, sent.raw, id]);
      res.json({ ok: true });
    } finally { sending.delete(id); }
  }));

  // Vista previa de «Recibir respuestas»: cuantas votaron y cuantas se pudieron identificar, sin guardar nada.
  app.get('/api/polls/:id/preview', requireAuth, ah(async (req, res) => {
    const id = v.id(req.params.id), poll = id && await getPoll(id); if (!poll) return fail(res, 404, 'No existe');
    if (poll.status !== 'sent') return fail(res, 409, 'Solo se pueden recibir respuestas de una encuesta enviada');
    const gid = (await db.one('SELECT group_jid FROM polls WHERE id=$1', [id])).group_jid;
    res.json((await tally(db, poll, await bot.usernames(gid))).summary);
  }));

  // «Recibir respuestas»: foto de los votos en este momento. Asigna los puntos y cierra la encuesta.
  app.post('/api/polls/:id/close', requireAuth, ah(async (req, res) => {
    const id = v.id(req.params.id); if (!id) return fail(res, 404, 'No existe');
    // Usuarios del grupo: se leen antes de la transaccion (es una consulta a WhatsApp).
    const names = await bot.usernames((await db.one('SELECT group_jid FROM polls WHERE id=$1', [id]))?.group_jid);
    const out = await db.tx(async t => {
      const poll = await t.one('SELECT id,options,status FROM polls WHERE id=$1 FOR UPDATE', [id]);
      if (!poll) return { code: 404, error: 'No existe' };
      if (poll.status !== 'sent') return { code: 409, error: 'Las respuestas de esta encuesta ya se recibieron' };
      const { rows, summary } = await tally(t, poll, names);
      if (rows.length) await t.run(`UPDATE poll_votes pv SET counted=u.c,member_id=u.m,ignored=u.i,voter_username=COALESCE(u.n,pv.voter_username) FROM
        unnest($2::text[],$3::bool[],$4::int[],$5::bool[],$6::text[]) AS u(j,c,m,i,n) WHERE pv.poll_id=$1 AND pv.voter_jid=u.j`,
      [id, rows.map(r => r.jid), rows.map(r => r.counted), rows.map(r => r.member), rows.map(r => r.ignored), rows.map(r => r.user)]);
      await t.run("UPDATE polls SET status='closed',closed_at=now(),closed_by=$1 WHERE id=$2", [req.admin.id, id]);
      return { summary };
    });
    if (out.error) return fail(res, out.code, out.error);
    res.json(out.summary);
  }));

  // Imagen de resultados (vista previa en el panel). ?correct=N marca esa opción como correcta; ?correct=none, ninguna.
  app.get('/api/polls/:id/results.png', requireAuth, ah(async (req, res) => {
    const id = v.id(req.params.id), poll = id && await getPoll(id); if (!poll) return fail(res, 404, 'No existe');
    if (poll.status !== 'closed') return fail(res, 409, 'Primero pulsa «Recibir respuestas»');
    const c = pickCorrect(req.query.correct, poll); if (c === false) return fail(res, 400, 'Respuesta correcta no válida');
    const img = await resultsImage(poll, c);
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }).send(img.png);
  }));

  // «Publicar resultados»: el bot envía la imagen al grupo, respondiendo a la encuesta. No cambia los puntos.
  app.post('/api/polls/:id/results', requireAuth, ah(async (req, res) => {
    const id = v.id(req.params.id), poll = id && await getPoll(id); if (!poll) return fail(res, 404, 'No existe');
    if (poll.status !== 'closed') return fail(res, 409, 'Primero pulsa «Recibir respuestas»');
    const c = pickCorrect(req.body.correct_option === null ? 'none' : req.body.correct_option, poll);
    if (c === false) return fail(res, 400, 'Respuesta correcta no válida');
    const ref = await db.one('SELECT group_jid,wa_msg_id FROM polls WHERE id=$1', [id]);
    const img = await resultsImage(poll, c);
    try { await bot.sendImage(ref.group_jid, img, caption(poll, img.counts, c), ref.wa_msg_id); }
    catch (e) { if (e.expose) throw e; console.error('Envio de resultados:', e); return fail(res, 502, 'WhatsApp no aceptó la imagen. Inténtalo otra vez en un momento.'); }
    await db.run('UPDATE polls SET correct_option=$1,results_sent_at=now(),answer_sent_at=CASE WHEN $1::int IS NULL THEN answer_sent_at ELSE now() END WHERE id=$2', [c, id]);
    res.json({ ok: true });
  }));

  // Votos de cuentas que no coinciden con ningún celular registrado, agrupados por cuenta de WhatsApp.
  app.get('/api/polls/unidentified', requireAuth, ah(async (req, res) => {
    res.json(await db.all(`SELECT pv.voter_jid,max(pv.voter_pn) voter_pn,max(pv.voter_username) voter_username,count(*)::int polls,max(p.closed_at) last_at,
        (array_agg(p.question ORDER BY p.closed_at DESC))[1] last_question,
        (SELECT n.name FROM wa_names n WHERE n.jid=pv.voter_jid OR n.jid=max(pv.voter_lid) OR n.jid=max(pv.voter_pn)||'@s.whatsapp.net' ORDER BY n.updated_at DESC LIMIT 1) name
      FROM poll_votes pv JOIN polls p ON p.id=pv.poll_id
      WHERE pv.counted AND pv.member_id IS NULL AND NOT pv.ignored GROUP BY pv.voter_jid ORDER BY max(p.closed_at) DESC LIMIT 300`));
  }));

  // Vincula una cuenta de WhatsApp a un integrante (recibe sus puntos y se recuerda), o la descarta (p. ej. una administradora).
  app.post('/api/polls/identify', requireAuth, ah(async (req, res) => {
    const jid = typeof req.body.voter_jid === 'string' && req.body.voter_jid.length <= 120 ? req.body.voter_jid : null;
    const ignore = req.body.ignore === true, member = ignore ? null : v.id(req.body.member_id);
    if (!jid || (!ignore && !member)) return fail(res, 400, 'Elige un integrante');
    if (member && !(await db.one('SELECT 1 FROM members WHERE id=$1', [member]))) return fail(res, 404, 'El integrante no existe');
    const n = await db.tx(async t => {
      const alias = await t.one('SELECT max(voter_pn) pn,max(voter_lid) lid FROM poll_votes WHERE voter_jid=$1', [jid]);
      const keys = [...new Set([jid, alias?.lid, alias?.pn && alias.pn + '@s.whatsapp.net'].filter(Boolean))];
      for (const k of keys) await t.run(`INSERT INTO wa_identities(jid,member_id,ignored) VALUES($1,$2,$3)
        ON CONFLICT(jid) DO UPDATE SET member_id=EXCLUDED.member_id,ignored=EXCLUDED.ignored`, [k, member, ignore]);
      return (await t.run('UPDATE poll_votes SET member_id=$2,ignored=$3 WHERE voter_jid=$1 AND counted AND member_id IS NULL AND NOT ignored',
        [jid, member, ignore])).rowCount;
    });
    res.json({ updated: n });
  }));
};
