// Imagen de resultados de una encuesta (PNG) para que el bot la publique en el grupo.
// Estilo kawaii pastel: fondo rosado con corazones, la pregunta en una ventana retro y cada opción con su corazón numerado.
// Se dibuja como SVG y se convierte a PNG con resvg (sin navegador ni librerías nativas que compilar).
const fs = require('fs'), path = require('path');
const { Resvg } = require('@resvg/resvg-js');
const opentype = require('opentype.js');
const { parse: findEmoji } = require('@twemoji/parser');
const jpeg = require('jpeg-js');

const FONT_DIR = path.join(__dirname, '..', '..', '..', 'assets', 'fonts');
const FILES = { 500: 'Fredoka-Medium.ttf', 600: 'Fredoka-SemiBold.ttf', 700: 'Fredoka-Bold.ttf' };
const EMOJI_DIR = path.dirname(require.resolve('@twemoji/svg/1f430.svg'));
let fonts = null; // se cargan la primera vez que se dibuja una imagen
const load = () => fonts || (fonts = Object.fromEntries(Object.entries(FILES).map(([w, f]) => {
  const buf = fs.readFileSync(path.join(FONT_DIR, f));
  return [w, opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))];
})));

const W = 1080;
const C = {
  bg: '#FDEFF4', dots: '#FFFFFF', pink: '#F4B3CF', pinkDeep: '#EE8DB8', heartFill: '#FCE3EE',
  ink: '#5D5466', soft: '#9C93A4', line: '#BDB5BC', bar: '#FFF8FB', bar2: '#FBE7F0', white: '#FFFFFF',
  ok: '#7CCFA9',
};
// Pasteles para las barras: rosa, lavanda, menta, celeste, durazno, manteca.
const PASTEL = ['#F8C3DA', '#D8C9F6', '#BDEBD8', '#BEDFF6', '#FFD6B5', '#FFEEA6'];
const HEART = 'M50 90C22 70 0 52 0 28 0 12 12 0 27 0 37 0 45 5 50 14 55 5 63 0 73 0 88 0 100 12 100 28 100 52 78 70 50 90Z';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Parte un texto en trozos de texto y emojis (los emojis se dibujan como imágenes de Twemoji).
const emojiCache = new Map();
function emojiData(url) {
  const code = url.split('/').pop();
  if (emojiCache.has(code)) return emojiCache.get(code);
  let data = null;
  try { data = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(EMOJI_DIR, code)).toString('base64'); } catch {}
  emojiCache.set(code, data);
  return data;
}
function pieces(text) {
  const out = []; let at = 0;
  for (const e of findEmoji(text)) {
    if (e.indices[0] > at) out.push({ t: text.slice(at, e.indices[0]) });
    const data = emojiData(e.url);
    if (data) out.push({ e: data }); // emoji desconocido: se omite
    at = e.indices[1];
  }
  if (at < text.length) out.push({ t: text.slice(at) });
  return out.map(p => p.t !== undefined ? { t: p.t.replace(/[️‍]/g, '') } : p).filter(p => p.e || p.t);
}
const EM = 1.12; // ancho de un emoji, en "em"
function measure(text, size, weight) {
  const f = load()[weight];
  return pieces(text).reduce((w, p) => w + (p.e ? size * EM : f.getAdvanceWidth(p.t, size, { kerning: true })), 0);
}
// Dibuja una línea (texto + emojis). anchor: 'start' | 'middle' | 'end'.
function line(text, x, y, size, weight, fill, anchor = 'start') {
  const w = measure(text, size, weight);
  let cx = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  const f = load()[weight], out = [];
  for (const p of pieces(text)) {
    if (p.e) {
      const s = size * 1.02;
      out.push(`<image href="${p.e}" x="${(cx + size * 0.05).toFixed(1)}" y="${(y - size * 0.86).toFixed(1)}" width="${s.toFixed(1)}" height="${s.toFixed(1)}"/>`);
      cx += size * EM;
    } else {
      out.push(`<text x="${cx.toFixed(1)}" y="${y.toFixed(1)}" font-family="Fredoka" font-weight="${weight}" font-size="${size}" fill="${fill}" xml:space="preserve">${esc(p.t)}</text>`);
      cx += f.getAdvanceWidth(p.t, size, { kerning: true });
    }
  }
  return out.join('');
}
// Reparte un texto en líneas que quepan en "max" px. Corta palabras larguísimas si hace falta.
function wrap(text, size, weight, max) {
  const words = String(text).trim().split(/\s+/), lines = [];
  let cur = '';
  for (let w of words) {
    while (measure(w, size, weight) > max && w.length > 1) { // palabra sin espacios más ancha que la línea
      let n = w.length; while (n > 1 && measure(w.slice(0, n), size, weight) > max) n--;
      if (cur) { lines.push(cur); cur = ''; }
      lines.push(w.slice(0, n)); w = w.slice(n);
    }
    const next = cur ? cur + ' ' + w : w;
    if (cur && measure(next, size, weight) > max) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}
// Recorta con «…» para que quepa en una línea.
function clip(text, size, weight, max) {
  if (measure(text, size, weight) <= max) return text;
  let s = [...text];
  while (s.length > 1 && measure(s.join('').trimEnd() + '…', size, weight) > max) s.pop();
  return s.join('').trimEnd() + '…';
}

const heart = (cx, cy, size, fill, stroke, sw) =>
  `<path d="${HEART}" transform="translate(${(cx - size / 2).toFixed(1)} ${(cy - size * 0.45).toFixed(1)}) scale(${(size / 100).toFixed(4)})" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${(sw * 100 / size).toFixed(2)}" stroke-linejoin="round"` : ''}/>`;

/**
 * poll: { question, options[], correct_option (o null) }, counts: votos por opción (mismo orden), opts: { brand, date }
 * Devuelve { png, thumb (jpeg pequeño), width, height }.
 */
function render(poll, counts, { brand = 'alw_ txt dinámicas', date = '' } = {}) {
  load();
  const total = counts.reduce((a, b) => a + b, 0);
  const correct = Number.isInteger(poll.correct_option) ? poll.correct_option : null;
  // Opciones de la más votada a la menos votada; los empates comparten puesto.
  const rows = poll.options.map((o, i) => ({ o, i, n: counts[i] || 0 })).sort((a, b) => b.n - a.n || a.i - b.i);
  let rank = 0; rows.forEach((r, k) => { if (k === 0 || r.n !== rows[k - 1].n) rank = k + 1; r.rank = rank; r.pct = total ? Math.round(r.n * 100 / total) : 0; });
  const top = total ? rows.filter(r => r.n === rows[0].n).map(r => r.i) : [];

  // Pregunta: letra más pequeña cuanto más larga, hasta 4 líneas.
  const winX = 96, winW = W - 2 * winX, qMax = winW - 120;
  let qSize = 50, qLines = wrap(poll.question, qSize, 600, qMax);
  while (qLines.length > 3 && qSize > 34) { qSize -= 4; qLines = wrap(poll.question, qSize, 600, qMax); }
  if (qLines.length > 4) { qLines = qLines.slice(0, 4); qLines[3] = clip(qLines[3] + ' …', qSize, 600, qMax); }
  const qLH = qSize * 1.28;

  // Medidas verticales. La altura crece con el número de opciones (de 1350 a 1920 px).
  const brandY = 92, titleY = 232, winY = 300, barH = 54;
  const bodyH = Math.max(150, qLines.length * qLH + 84);
  const winH = barH + bodyH, subY = winY + winH + 112;
  const n = rows.length, foot = 96;
  const wantRow = n <= 4 ? 132 : n <= 6 ? 116 : 100;
  let H = Math.min(1920, Math.max(1350, subY + 44 + n * wantRow + foot));
  const rowH = Math.min(wantRow, (H - foot - (subY + 44)) / n);
  const boxH = Math.round(rowH * 0.66), hs = Math.round(boxH * 1.42), fsz = Math.max(24, Math.round(boxH * 0.4));
  H = Math.round(H);

  const s = [];
  s.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  s.push(`<defs><pattern id="dots" width="120" height="120" patternUnits="userSpaceOnUse">
    ${heart(30, 30, 24, C.dots)}${heart(90, 90, 24, C.dots)}</pattern>
    <filter id="soft" x="-10%" y="-10%" width="120%" height="140%"><feDropShadow dx="0" dy="6" stdDeviation="0" flood-color="#E9C6D6" flood-opacity="1"/></filter></defs>`);
  s.push(`<rect width="${W}" height="${H}" fill="${C.bg}"/><rect width="${W}" height="${H}" fill="url(#dots)" opacity=".9"/>`);

  // Firma y título
  s.push(line(brand, W / 2, brandY, 36, 600, C.soft, 'middle'));
  const title = 'Resultados', tSize = 128, tW = measure(title, tSize, 700), tx = W / 2 - 46;
  s.push(`<g filter="url(#soft)">${line(title, tx, titleY, tSize, 700, C.pink, 'middle')}</g>`);
  const hx = tx + tW / 2 + 70, hy = titleY - 52;
  s.push(`<g transform="rotate(10 ${hx} ${hy})">${heart(hx, hy, 132, C.pink)}
    ${line(String(total), hx, hy + 12, total > 99 ? 40 : 50, 700, C.white, 'middle')}
    ${line(total === 1 ? 'voto' : 'votos', hx, hy + 40, 22, 600, C.white, 'middle')}</g>`);

  // Ventana retro con la pregunta
  const wy = winY;
  s.push(`<rect x="${winX}" y="${wy}" width="${winW}" height="${winH}" rx="6" fill="${C.bar2}" stroke="${C.line}" stroke-width="6"/>`);
  s.push(`<rect x="${winX + 14}" y="${wy + 12}" width="${winW - 28}" height="${barH - 18}" fill="${C.bar2}" stroke="${C.line}" stroke-width="4"/>`);
  s.push(line('pregunta.txt', winX + 30, wy + barH - 15, 22, 600, C.soft));
  for (let k = 0; k < 3; k++) {
    const bx = winX + winW - 34 - (2 - k) * 36 - 18, by = wy + 16, b = 26;
    s.push(`<rect x="${bx}" y="${by}" width="${b}" height="${b}" fill="${C.white}" stroke="${C.line}" stroke-width="3"/>`);
    if (k === 0) s.push(`<path d="M${bx + 7} ${by + 18}h12" stroke="${C.line}" stroke-width="3" stroke-linecap="round"/>`);
    if (k === 1) s.push(`<rect x="${bx + 7}" y="${by + 7}" width="12" height="12" fill="none" stroke="${C.line}" stroke-width="3"/>`);
    if (k === 2) s.push(`<path d="M${bx + 8} ${by + 8}l10 10M${bx + 18} ${by + 8}l-10 10" stroke="${C.line}" stroke-width="3" stroke-linecap="round"/>`);
  }
  const by0 = wy + barH;
  s.push(`<rect x="${winX + 14}" y="${by0}" width="${winW - 28}" height="${bodyH - 14}" fill="${C.white}" stroke="${C.line}" stroke-width="4"/>`);
  const q0 = by0 + (bodyH - 14) / 2 - (qLines.length * qLH) / 2 + qSize * 0.82;
  qLines.forEach((l, k) => s.push(line(l, W / 2, q0 + k * qLH, qSize, 600, C.ink, 'middle')));

  // Subtítulo
  const sub = correct !== null ? '¿Acertaron?' : top.length > 1 ? '¡Empate!' : 'La comunidad eligió';
  s.push(`<g filter="url(#soft)">${line(sub, W / 2, subY, 86, 700, C.pink, 'middle')}</g>`);

  // Filas: corazón con el puesto + barra con el porcentaje
  const heartX = winX + hs / 2 - 6, boxX = winX + hs + 10, boxW = W - winX - boxX;
  rows.forEach((r, k) => {
    const cy = subY + 44 + rowH * k + rowH / 2, y = cy - boxH / 2;
    const win = top.includes(r.i), ok = r.i === correct;
    const color = PASTEL[k % PASTEL.length];
    s.push(heart(heartX, cy, hs, win ? C.pink : C.heartFill, win ? null : C.pink, 5));
    s.push(line(String(r.rank), heartX, cy + hs * 0.13, Math.round(hs * 0.36), 700, win ? C.white : C.pink, 'middle'));
    s.push(`<rect x="${boxX}" y="${y}" width="${boxW}" height="${boxH}" fill="${C.bar}" stroke="${ok ? C.ok : C.line}" stroke-width="${ok ? 6 : 5}"/>`);
    const fw = Math.round((boxW - 10) * r.n / Math.max(1, total));
    if (fw > 0) s.push(`<rect x="${boxX + 5}" y="${y + 5}" width="${fw}" height="${boxH - 10}" fill="${color}"/>`);
    const pctTxt = `${r.pct}%`, pW = measure('100%', fsz, 700) + 26;
    const label = clip(r.o, fsz, 600, boxW - pW - 34 - (ok ? fsz * 1.3 : 0));
    s.push(line(label, boxX + 20, cy + fsz * 0.35, fsz, 600, C.ink));
    s.push(line(pctTxt, boxX + boxW - 18, cy + fsz * 0.35, fsz, 700, C.ink, 'end'));
    if (ok) { // marca de respuesta correcta
      const cx = boxX + 20 + measure(label, fsz, 600) + fsz * 0.75, r2 = fsz * 0.52;
      s.push(`<circle cx="${cx.toFixed(1)}" cy="${cy}" r="${r2.toFixed(1)}" fill="${C.ok}"/>`);
      s.push(`<path d="M${(cx - r2 * 0.45).toFixed(1)} ${cy}l${(r2 * 0.32).toFixed(1)} ${(r2 * 0.34).toFixed(1)} ${(r2 * 0.6).toFixed(1)} ${(-r2 * 0.66).toFixed(1)}" fill="none" stroke="#fff" stroke-width="${(r2 * 0.26).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
  });

  // Pie: fecha
  if (date) s.push(line(date, W / 2, H - 44, 28, 500, C.soft, 'middle'));
  s.push('</svg>');

  const svg = s.join('\n'), opts = { font: { fontFiles: Object.values(FILES).map(f => path.join(FONT_DIR, f)), loadSystemFonts: false, defaultFontFamily: 'Fredoka' } };
  const png = new Resvg(svg, opts).render().asPng();
  const small = new Resvg(svg, { ...opts, fitTo: { mode: 'width', value: 72 } }).render();
  const thumb = jpeg.encode({ data: flatten(small.pixels), width: small.width, height: small.height }, 60).data;
  return { png, thumb, width: W, height: H, svg };
}
// resvg entrega RGBA con alfa premultiplicado; la imagen es opaca, así que basta con fijar el alfa.
function flatten(px) { const out = Buffer.from(px); for (let i = 3; i < out.length; i += 4) out[i] = 255; return out; }

module.exports = { render };
