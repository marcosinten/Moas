'use strict';
/* Encuestas por WhatsApp, conexión del bot y ranking de puntos.
   Usa las utilidades de app.js (h, api, icon, toast, ask, go, flip...), que ya existen cuando se pintan estas vistas. */

const fdt = iso => iso ? new Date(iso).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const pts = n => `${n} ${plural(n, 'punto', 'puntos')}`;
const thisMonth = () => TODAY().slice(0, 7);

/* ═════════ Encuestas ═════════ */
const P = { hist: false, list: [], wa: null, reload: null };
const POLL_STATE = {
  draft: ['Borrador', 'b-warn', 'pencil'],
  sent: ['Recibiendo votos', 'b-aqua', 'hourglass'],
  closed: ['Respuestas recibidas', 'b-ok', 'circle-check'],
};

async function renderPolls(el) {
  const su = S.me.role === 'superadmin';
  const grid = h('div', { class: 'grid', style: '--min:320px' }), count = h('span', { class: 'count-pill' }), botBox = h('div');
  const unidBtn = h('button', { class: 'btn', hidden: true, onclick: openUnidentified });
  async function load() {
    const [list, wa, unid] = await Promise.all([
      api('GET', `/api/polls?history=${P.hist ? 1 : 0}`), api('GET', '/api/whatsapp/status'), api('GET', '/api/polls/unidentified'),
    ]);
    if (!el.isConnected) return;
    P.list = list; P.wa = wa; count.textContent = list.length;
    fill(botBox, botBanner(wa, su));
    unidBtn.hidden = !unid.length;
    fill(unidBtn, icon('user-x'), 'Votos sin identificar', h('span', { class: 'count-pill' }, unid.length));
    const cards = list.map(pollCard);
    flip(grid, () => grid.replaceChildren(...cards));
    if (!cards.length) grid.replaceChildren(h('div', { style: 'grid-column:1/-1' }, P.hist
      ? emptyState('history', 'Todavía no hay historial', 'Aquí quedan las encuestas cuyas respuestas ya recibiste.')
      : emptyState('chart-bar', 'No hay encuestas pendientes', 'Prepara la pregunta y sus opciones. Cuando quieras, el bot la envía al grupo.',
        h('button', { class: 'btn primary', onclick: () => openPoll() }, icon('plus'), 'Nueva encuesta'))));
  }
  P.reload = () => S.view === 'polls' ? load().catch(x => toast(x.message, 'err')) : null;
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Ver' },
    h('button', { 'aria-pressed': String(!P.hist), onclick: () => { P.hist = false; go('polls'); } }, icon('calendar-days'), 'Activas'),
    h('button', { 'aria-pressed': String(P.hist), onclick: () => { P.hist = true; go('polls'); } }, icon('history'), 'Historial'));
  put(el,
    h('div', { class: 'head' }, h('div', { class: 'titlebox' }, h('span', { class: 'tile-ic' }, icon('chart-bar')), h('h1', {}, 'Encuestas', count))),
    botBox,
    h('div', { class: 'toolbar glass' }, seg, h('span', { class: 'sp' }), unidBtn,
      h('button', { class: 'btn primary', onclick: () => openPoll() }, icon('plus'), 'Nueva encuesta')),
    grid);
  await load();
}

function botBanner(wa, su) {
  const conf = su ? h('button', { class: 'btn', onclick: openBot }, icon('smartphone'), wa.status === 'open' ? (wa.group ? 'Configurar' : 'Elegir grupo') : 'Conectar') : null;
  if (wa.status === 'open' && wa.group) return h('div', { class: 'banner glass bot-on' }, h('span', { class: 'live', 'aria-hidden': 'true' }),
    h('span', { class: 'grow' }, h('strong', {}, 'Bot conectado.'), ` Envía las encuestas a «${wa.group.name}».`), conf);
  const text = wa.status === 'open' ? 'El bot está conectado, pero falta elegir el grupo.'
    : ['connecting', 'qr-wait'].includes(wa.status) ? 'El bot se está conectando…'
    : 'El bot de WhatsApp no está conectado. Puedes preparar encuestas, pero no enviarlas.';
  return h('div', { class: 'banner glass' }, icon('triangle-alert'),
    h('span', { class: 'grow' }, text, su ? null : ' Pide a la superadmin que lo configure.'), conf);
}

function pollCard(p) {
  const [label, tone, ic] = POLL_STATE[p.status];
  const busy = fn => async ev => { const b = ev.currentTarget; b.disabled = true; try { await fn(); } catch (x) { toast(x.message, 'err'); } finally { b.disabled = false; } };
  const meta = p.status === 'draft' ? [h('span', {}, icon('user'), 'Creada por ' + p.creator_name)]
    : p.status === 'sent' ? [h('span', {}, icon('send'), `Enviada ${fdt(p.sent_at)}`), h('span', {}, icon('vote'), `${p.votes_now} ${plural(p.votes_now, 'voto anotado', 'votos anotados')}`)]
    : [h('span', {}, icon('trophy'), `${pts(p.points_given)} ${plural(p.points_given, 'asignado', 'asignados')}`), h('span', {}, icon('calendar'), fdt(p.closed_at))];
  const acts = p.status === 'draft' ? [
    h('button', { class: 'btn', onclick: () => openPoll(p) }, icon('pencil'), 'Editar'),
    h('button', { class: 'btn primary', onclick: busy(() => sendPoll(p)) }, icon('send'), 'Enviar al grupo'),
  ] : p.status === 'sent' ? [
    h('button', { class: 'btn primary', onclick: busy(() => receivePoll(p)) }, icon('inbox'), 'Recibir respuestas'),
    h('button', { class: 'btn', onclick: () => openAnswer(p) }, icon('check'), 'Publicar respuesta'),
  ] : p.answer_sent_at ? [] : [h('button', { class: 'btn', onclick: () => openAnswer(p) }, icon('check'), 'Publicar respuesta')];
  const c = h('article', { class: 'card poll' },
    h('div', { class: 'top' }, h('span', { class: 'kind' }, icon('chart-bar')), h('h3', {}, p.question),
      p.can_delete ? h('div', { class: 'card-actions' }, h('button', { class: 'icon-btn danger', 'aria-label': 'Eliminar encuesta', title: 'Eliminar', onclick: () => delPoll(p) }, icon('trash-2'))) : null),
    h('ol', { class: 'opts' }, p.options.map((o, i) => h('li', { class: i === p.correct_option ? 'is-correct' : null },
      h('span', {}, o), i === p.correct_option ? h('span', { class: 'tag' }, icon('check'), 'Correcta') : null))),
    h('div', { class: 'badges' }, h('span', { class: 'badge ' + tone }, icon(ic), label),
      p.answer_sent_at ? h('span', { class: 'badge' }, icon('check-check'), 'Respuesta publicada') : null,
      p.unidentified ? h('button', { class: 'badge b-warn as-btn', onclick: openUnidentified }, icon('user-x'), `${p.unidentified} sin identificar`) : null),
    h('div', { class: 'meta' }, meta),
    acts.length ? h('div', { class: 'actions' }, acts) : null);
  c.dataset.key = String(p.id);
  return c;
}

async function sendPoll(p) {
  const g = P.wa?.group?.name;
  if (!await ask({ title: 'Enviar al grupo', ic: 'send', ok: 'Enviar ahora',
    body: [g ? `El bot publicará la encuesta en «${g}» en este momento.` : 'El bot publicará la encuesta en el grupo en este momento.', `«${p.question}»`] })) return;
  await api('POST', `/api/polls/${p.id}/send`);
  toast('Encuesta enviada al grupo'); P.reload();
}

async function receivePoll(p) {
  const s = await api('GET', `/api/polls/${p.id}/preview`);
  const line = (ic, text, tone) => h('p', { class: 'sum-line' + (tone ? ' ' + tone : '') }, icon(ic), text);
  const ok = await ask({ title: 'Recibir respuestas', ic: 'inbox', ok: 'Recibir y cerrar', body: [
    s.voted ? line('vote', `${s.voted} ${plural(s.voted, 'persona votó', 'personas votaron')} hasta ahora.`) : line('vote', 'Nadie ha votado todavía.'),
    line('trophy', `${s.members} ${plural(s.members, 'integrante recibe', 'integrantes reciben')} 1 punto de participación.`, 'ok'),
    s.unidentified ? line('user-x', `${s.unidentified} ${plural(s.unidentified, 'voto no coincide', 'votos no coinciden')} con ningún celular ni usuario registrado. Podrás asignarlos después.`, 'warn') : null,
    s.ignored ? line('ban', `${s.ignored} ${plural(s.ignored, 'voto descartado', 'votos descartados')} (cuentas que no son integrantes).`) : null,
    h('p', {}, 'La encuesta se cierra: los votos que lleguen después no cuentan.'),
  ].filter(Boolean) });
  if (!ok) return;
  const r = await api('POST', `/api/polls/${p.id}/close`);
  toast(`Respuestas recibidas: ${pts(r.members)} ${plural(r.members, 'asignado', 'asignados')}`);
  if (r.unidentified) toast(`${r.unidentified} ${plural(r.unidentified, 'voto quedó', 'votos quedaron')} sin identificar`, 'info');
  P.reload();
}

async function delPoll(p) {
  const closed = p.status === 'closed';
  if (!await ask({ danger: true, ok: 'Eliminar', ic: 'trash-2', title: 'Eliminar encuesta', body: [`«${p.question}»`,
    closed ? 'También se quitan del ranking los puntos que dio. Esta acción no se puede deshacer.'
      : p.status === 'sent' ? 'Se borra del panel y de sus votos anotados. El mensaje que ya está en el grupo no se borra.' : 'Esta acción no se puede deshacer.'] })) return;
  try { await api('DELETE', '/api/polls/' + p.id); toast('Encuesta eliminada'); P.reload(); } catch (x) { toast(x.message, 'err'); }
}

/* Formulario: pregunta + opciones (2 a 12) + respuesta correcta opcional */
const PF = { poll: null, correct: null };
function openPoll(p) {
  PF.poll = p || null; PF.correct = p ? p.correct_option : null;
  $('#poll-title').textContent = p ? 'Editar encuesta' : 'Nueva encuesta';
  $('#poll-q').value = p?.question || '';
  const box = $('#poll-opts'); box.replaceChildren();
  for (const o of (p?.options || ['', ''])) addPollOption(o);
  errOf($('#poll-form')).textContent = '';
  $('#poll-dlg').showModal(); $('#poll-q').focus();
}
function syncPollOptions() {
  const rows = $$('#poll-opts .opt-row');
  rows.forEach((r, i) => {
    const inp = $('input', r), name = inp.value.trim() || `opción ${i + 1}`;
    inp.setAttribute('aria-label', `Opción ${i + 1}`); inp.placeholder = `Opción ${i + 1}`;
    const ok = $('.correct', r); ok.setAttribute('aria-pressed', String(PF.correct === i)); ok.setAttribute('aria-label', `Marcar «${name}» como respuesta correcta`);
    $('.rm', r).disabled = rows.length <= 2;
  });
  $('#poll-add').disabled = rows.length >= 12;
}
function addPollOption(value = '') {
  const row = h('div', { class: 'opt-row' });
  const index = () => $$('#poll-opts .opt-row').indexOf(row);
  put(row,
    h('button', { type: 'button', class: 'icon-btn correct', title: 'Respuesta correcta', onclick: () => { const i = index(); PF.correct = PF.correct === i ? null : i; syncPollOptions(); } }, icon('check')),
    h('input', { class: 'input', maxlength: 100, value, autocomplete: 'off', oninput: syncPollOptions }),
    h('button', { type: 'button', class: 'icon-btn rm', 'aria-label': 'Quitar opción', title: 'Quitar opción', onclick: () => {
      const i = index(); if (PF.correct === i) PF.correct = null; else if (PF.correct > i) PF.correct--;
      row.remove(); syncPollOptions(); $$('#poll-opts input').at(Math.max(0, i - 1))?.focus();
    } }, icon('x')));
  $('#poll-opts').append(row); syncPollOptions();
  return row;
}
$('#poll-add').onclick = () => $('input', addPollOption()).focus();
$('#poll-form').addEventListener('submit', async e => {
  e.preventDefault();
  const send = e.submitter?.value === 'send', f = e.currentTarget, err = errOf(f), btns = $$('button[type=submit]', f);
  err.textContent = ''; btns.forEach(b => b.disabled = true);
  try {
    const body = { question: $('#poll-q').value, options: $$('#poll-opts input').map(i => i.value), correct_option: PF.correct };
    let id = PF.poll?.id;
    if (id) await api('PATCH', '/api/polls/' + id, body); else id = (await api('POST', '/api/polls', body)).id;
    $('#poll-dlg').close();
    if (send) {
      try { await api('POST', `/api/polls/${id}/send`); toast('Encuesta enviada al grupo'); }
      catch (x) { toast('Se guardó como borrador. ' + x.message, 'err'); }
    } else toast(PF.poll ? 'Cambios guardados' : 'Borrador guardado');
    P.hist = false; S.view === 'polls' ? P.reload() : go('polls');
  } catch (x) { err.textContent = x.message; } finally { btns.forEach(b => b.disabled = false); }
});

/* Publicar la respuesta correcta en el grupo */
let answering = null;
function openAnswer(p) {
  answering = p;
  $('#answer-q').textContent = p.question;
  $('#answer-opts').replaceChildren(...p.options.map((o, i) => h('label', { class: 'chk' },
    h('input', { type: 'radio', name: 'answer', value: i, checked: i === p.correct_option }), o)));
  errOf($('#answer-form')).textContent = '';
  $('#answer-dlg').showModal();
}
$('#answer-form').addEventListener('submit', e => { e.preventDefault(); submitting(e.currentTarget, async () => {
  const c = $('#answer-opts input:checked'); if (!c) throw new Error('Elige la respuesta correcta.');
  await api('POST', `/api/polls/${answering.id}/answer`, { correct_option: Number(c.value) });
  $('#answer-dlg').close(); toast('Respuesta publicada en el grupo'); P.reload();
}); });

/* Votos sin identificar: se vinculan a un integrante (y se recuerda) o se descartan */
async function openUnidentified() {
  let list, members;
  try { [list, members] = await Promise.all([api('GET', '/api/polls/unidentified'), api('GET', '/api/members')]); }
  catch (x) { return toast(x.message, 'err'); }
  const box = $('#unid-list'), d = $('#unid-dlg');
  const options = () => [new Option('Elige al integrante…', ''), ...members.map(m => new Option(m.nickname + (m.country ? ` · ${m.country}` : ''), m.id))];
  const draw = () => box.replaceChildren(...(list.length ? list.map(row) : [h('p', { class: 'txt' }, 'No quedan votos sin identificar.')]));
  function row(u) {
    const select = h('select', { class: 'input', 'aria-label': `Integrante para ${u.name || 'esta cuenta'}` }, options());
    const act = fn => async ev => { const b = ev.currentTarget; b.disabled = true;
      try { await fn(); list = list.filter(x => x !== u); draw(); P.reload(); } catch (x) { toast(x.message, 'err'); b.disabled = false; } };
    return h('div', { class: 'unid' },
      h('div', { class: 'who' }, h('strong', {}, u.name || 'Sin nombre en WhatsApp'),
        u.voter_pn || u.voter_username ? h('span', { class: 'num' }, [u.voter_pn ? '+' + u.voter_pn : null, u.voter_username ? '@' + u.voter_username : null].filter(Boolean).join(' · '))
          : h('span', { class: 'num-hidden' }, 'Número y usuario ocultos por WhatsApp'),
        h('small', {}, `Votó en ${u.polls} ${plural(u.polls, 'encuesta', 'encuestas')} · última: «${u.last_question}»`)),
      h('div', { class: 'pick-row' }, select,
        h('button', { class: 'btn primary', onclick: act(async () => {
          if (!select.value) { select.focus(); throw new Error('Elige a qué integrante pertenece.'); }
          const r = await api('POST', '/api/polls/identify', { voter_jid: u.voter_jid, member_id: Number(select.value) });
          toast(`Vinculado: ${pts(r.updated)} ${plural(r.updated, 'sumado', 'sumados')}`);
        }) }, icon('link'), 'Vincular'),
        h('button', { class: 'btn ghost', title: 'No es integrante (por ejemplo, una administradora)', onclick: act(async () => {
          await api('POST', '/api/polls/identify', { voter_jid: u.voter_jid, ignore: true }); toast('Cuenta descartada', 'info');
        }) }, 'Descartar')));
  }
  draw(); d.showModal();
}

/* ═════════ Conexión del bot (superadmin) ═════════ */
let botTimer = null;
async function openBot() {
  const d = $('#wa-dlg'), body = $('#wa-body');
  let last = '', groups = null;
  const draw = async () => {
    let wa; try { wa = await api('GET', '/api/whatsapp/status'); } catch (x) { body.replaceChildren(h('p', { class: 'form-err' }, x.message)); return; }
    const key = wa.status + (wa.qr || '') + (wa.group?.id || '') + (wa.error || '');
    if (key === last || !d.open) return; last = key;
    if (wa.status === 'open') {
      if (!groups) { try { groups = await api('GET', '/api/whatsapp/groups'); } catch (x) { groups = []; wa.error = 'No se pudo leer la lista de grupos: ' + x.message; } }
      const sel = h('select', { class: 'input', 'aria-label': 'Grupo' }, new Option('Elige el grupo…', ''), ...groups.map(g => new Option(`${g.name} (${g.size})`, g.id)));
      sel.value = wa.group?.id || '';
      body.replaceChildren(
        wa.error ? h('p', { class: 'form-err' }, wa.error) : null,
        h('p', { class: 'bot-state ok' }, h('span', { class: 'live', 'aria-hidden': 'true' }), `Conectado como +${wa.me?.number || '…'}${wa.me?.name ? ` (${wa.me.name})` : ''}`),
        h('label', { class: 'field' }, h('span', {}, 'Grupo donde se envían las encuestas'), sel),
        groups.length ? null : h('p', { class: 'txt' }, 'Este número todavía no está en ningún grupo. Agrégalo al grupo y vuelve a abrir esta ventana.'),
        h('div', { class: 'actions' },
          h('button', { class: 'btn primary', onclick: async ev => { if (!sel.value) return sel.focus(); const b = ev.currentTarget; b.disabled = true;
            try { await api('PUT', '/api/whatsapp/group', { id: sel.value }); b.replaceChildren(icon('circle-check'), 'Grupo guardado'); P.reload(); }
            catch (x) { b.replaceChildren(icon('save'), 'Guardar grupo'); body.prepend(h('p', { class: 'form-err' }, x.message)); } finally { b.disabled = false; } } }, icon('save'), 'Guardar grupo'),
          h('button', { class: 'btn danger', onclick: async () => {
            const open = (await api('GET', '/api/polls').catch(() => [])).filter(p => p.status === 'sent').length;
            if (!await ask({ danger: true, ok: 'Desconectar', ic: 'smartphone', title: 'Desconectar el bot', body: [
              'El bot dejará de enviar encuestas y de anotar votos. Para volver a conectarlo, o conectar otro número, habrá que escanear un QR nuevo.',
              open ? h('p', { class: 'sum-line warn' }, icon('triangle-alert'), `Hay ${open} ${plural(open, 'encuesta recibiendo votos', 'encuestas recibiendo votos')}. Pulsa «Recibir respuestas» antes de cambiar de número: los votos que lleguen después no se podrán leer.`) : null,
              'Los puntos, el ranking y las cuentas vinculadas no cambian.'].filter(Boolean) })) return;
            try { await api('POST', '/api/whatsapp/logout'); P.reload(); } catch (x) { body.prepend(h('p', { class: 'form-err' }, x.message)); return; }
            groups = null; last = ''; draw(); } }, 'Desconectar')));
    } else if (wa.status === 'qr') {
      body.replaceChildren(
        h('ol', { class: 'qr-steps' }, h('li', {}, 'En el teléfono del bot abre WhatsApp.'), h('li', {}, 'Entra en Dispositivos vinculados › Vincular un dispositivo.'), h('li', {}, 'Escanea este código.')),
        h('img', { class: 'qr', src: wa.qr, alt: 'Código QR para vincular el bot', width: 240, height: 240 }),
        h('p', { class: 'txt' }, 'El código cambia cada pocos segundos; esta ventana lo actualiza sola.'));
    } else if (wa.status === 'off') {
      body.replaceChildren(
        wa.error ? h('p', { class: 'form-err' }, wa.error) : null,
        h('p', { class: 'txt' }, 'Usa un número exclusivo para el bot (por ejemplo, un chip aparte), no el de una administradora. Ese número debe estar dentro del grupo.'),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: async ev => { const b = ev.currentTarget; b.disabled = true;
          try { await api('POST', '/api/whatsapp/connect'); last = ''; draw(); } catch (x) { body.prepend(h('p', { class: 'form-err' }, x.message)); b.disabled = false; } } }, icon('smartphone'), 'Conectar')));
    } else body.replaceChildren(h('p', { class: 'bot-state' }, h('span', { class: 'live wait', 'aria-hidden': 'true' }), 'Conectando con WhatsApp…'));
  };
  clearInterval(botTimer);
  if (!d.open) d.showModal();
  body.replaceChildren(h('p', { class: 'bot-state' }, 'Cargando…'));
  await draw();
  botTimer = setInterval(() => d.open ? draw() : clearInterval(botTimer), 2500);
}
$('#wa-dlg').addEventListener('close', () => { clearInterval(botTimer); P.reload?.(); });

/* ═════════ Ranking ═════════ */
const R = { mode: 'month', month: null, year: null, cat: 'total' };
const RCAT = { total: 'General', polls: 'Encuestas', dynamics: 'Dinámicas' };
const monthLabel = m => { const [y, mm] = m.split('-').map(Number); const s = new Date(y, mm - 1, 1).toLocaleDateString('es', { month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); };
const shiftMonth = (m, n) => { const [y, mm] = m.split('-').map(Number), d = new Date(y, mm - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

async function renderRanking(el) {
  R.month ||= thisMonth(); R.year ||= Number(TODAY().slice(0, 4));
  const list = h('ol', { class: 'rank' }), kpis = h('div', { class: 'kpis' }), label = h('h2', { class: 'period', 'aria-live': 'polite' });
  const prev = h('button', { class: 'icon-btn', 'aria-label': R.mode === 'month' ? 'Mes anterior' : 'Año anterior', onclick: () => move(-1) }, icon('chevron-left'));
  const next = h('button', { class: 'icon-btn', 'aria-label': R.mode === 'month' ? 'Mes siguiente' : 'Año siguiente', onclick: () => move(1) }, icon('chevron-right'));
  let data = null;
  function move(n) { if (R.mode === 'month') R.month = shiftMonth(R.month, n); else R.year += n; load(); }
  async function load() {
    const q = R.mode === 'month' ? 'month=' + R.month : 'year=' + R.year;
    label.textContent = R.mode === 'month' ? monthLabel(R.month) : 'Año ' + R.year;
    next.disabled = R.mode === 'month' ? R.month >= thisMonth() : R.year >= Number(TODAY().slice(0, 4));
    data = await api('GET', '/api/ranking?' + q);
    if (!el.isConnected) return;
    fill(kpis, h('div', { class: 'kpi' }, h('b', {}, data.totals.polls), h('span', {}, plural(data.totals.polls, 'encuesta', 'encuestas'))),
      h('div', { class: 'kpi' }, h('b', {}, data.totals.dynamics), h('span', {}, plural(data.totals.dynamics, 'dinámica', 'dinámicas'))));
    draw(false);
  }
  function draw(animate) {
    const key = R.cat, rows = data.rows.filter(r => r[key] > 0).sort((a, b) => b[key] - a[key] || a.nickname.localeCompare(b.nickname, 'es'));
    let pos = 0;
    const items = rows.map((r, i) => {
      if (i === 0 || r[key] !== rows[i - 1][key]) pos = i + 1; // empates comparten puesto
      const detail = key === 'polls' ? `${r.polls} ${plural(r.polls, 'encuesta votada', 'encuestas votadas')}`
        : key === 'dynamics' ? `${r.dynamics_count} ${plural(r.dynamics_count, 'dinámica', 'dinámicas')}`
        : [r.polls ? `${r.polls} ${plural(r.polls, 'encuesta', 'encuestas')}` : null, r.dynamics_count ? `${r.dynamics_count} ${plural(r.dynamics_count, 'dinámica', 'dinámicas')} (${pts(r.dynamics)})` : null].filter(Boolean).join(' · ');
      return h('li', { class: 'rank-row' + (pos <= 3 ? ' top' : '') + (r.active ? '' : ' off'), 'data-key': String(r.id) },
        h('span', { class: 'pos', 'aria-label': `Puesto ${pos}` }, pos), avatar(r.nickname),
        h('div', { class: 'who' }, h('h3', { title: r.nickname }, r.nickname + (r.active ? '' : ' (baja)')),
          h('div', { class: 'meta' }, r.country ? h('span', {}, icon('globe'), r.country) : null, h('span', {}, detail))),
        h('span', { class: 'score' }, h('b', {}, r[key]), plural(r[key], 'punto', 'puntos')));
    });
    const paint = () => list.replaceChildren(...items);
    animate ? flip(list, paint) : paint();
    if (!items.length) list.replaceChildren(h('li', { class: 'rank-empty' }, emptyState('trophy', 'Todavía no hay puntos',
      `${R.mode === 'month' ? 'En este mes' : 'En este año'} nadie ha sumado puntos${key === 'total' ? '' : ' en ' + RCAT[key].toLowerCase()}.`)));
  }
  const seg = (cur, opts, set) => h('div', { class: 'seg', role: 'group' }, Object.entries(opts).map(([k, t]) =>
    h('button', { 'aria-pressed': String(cur() === k), onclick: ev => { if (cur() === k) return; set(k); $$('button', ev.currentTarget.parentElement).forEach(b => b.setAttribute('aria-pressed', String(b === ev.currentTarget))); } }, t)));
  const modeSeg = seg(() => R.mode, { month: 'Mensual', year: 'Anual' }, k => { R.mode = k; go('ranking'); });
  modeSeg.setAttribute('aria-label', 'Periodo');
  const catSeg = seg(() => R.cat, RCAT, k => { R.cat = k; draw(true); });
  catSeg.setAttribute('aria-label', 'Categoría');
  put(el,
    h('div', { class: 'head' }, h('div', { class: 'titlebox' }, h('span', { class: 'tile-ic' }, icon('trophy')), h('h1', {}, 'Ranking'))),
    h('div', { class: 'toolbar glass rank-bar' }, modeSeg, h('div', { class: 'period-nav' }, prev, label, next), h('span', { class: 'sp' }), catSeg),
    h('p', { class: 'rank-note' }, 'Encuestas: 1 punto por cada encuesta votada. Dinámicas: los puntos que vale cada una.'),
    kpis, list);
  await load();
}
