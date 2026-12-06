// Convierte el "celular / usuario" de un integrante en el numero internacional que usa WhatsApp (solo digitos).
// Ej.: Ecuador "0991234567" -> "593991234567"; "+52 55 1234 5678" -> "525512345678". Un @usuario devuelve null.
const DIAL = {
  'Argentina': '54', 'Bolivia': '591', 'Brasil': '55', 'Chile': '56', 'Colombia': '57', 'Costa Rica': '506', 'Cuba': '53',
  'Ecuador': '593', 'El Salvador': '503', 'España': '34', 'Guatemala': '502', 'Haití': '509', 'Honduras': '504',
  'México': '52', 'Nicaragua': '505', 'Panamá': '507', 'Paraguay': '595', 'Perú': '51', 'Puerto Rico': '1',
  'República Dominicana': '1', 'Uruguay': '598', 'Venezuela': '58',
};
function normalizePhone(raw, country) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || /[a-z@]/i.test(s)) return null; // es un usuario, no un numero
  let d = s.replace(/\D/g, '');
  if (/^\+/.test(s)) return d.length >= 8 && d.length <= 15 ? d : null;
  if (d.startsWith('00')) { d = d.slice(2); return d.length >= 8 && d.length <= 15 ? d : null; }
  const code = DIAL[country];
  if (code && !(d.startsWith(code) && d.length >= code.length + 8)) d = code + d.replace(/^0+/, '');
  return d.length >= 8 && d.length <= 15 ? d : null;
}
// Ultimos 8 digitos: sirven para reconocer el mismo numero escrito con o sin prefijos (p. ej. Mexico 521 / 52, Argentina 549 / 54).
const tail = d => d.slice(-8);
// Busca el integrante de un numero de WhatsApp. Primero coincidencia exacta; si no, por los ultimos 8 digitos solo si es unica.
function matchPhone(pn, members) {
  if (!pn) return null;
  const exact = members.filter(m => m.wa === pn);
  if (exact.length === 1) return exact[0].id;
  if (exact.length > 1) return null;
  const near = members.filter(m => m.wa && tail(m.wa) === tail(pn));
  return near.length === 1 ? near[0].id : null;
}
// Usuario de WhatsApp: "@Ana.TXT" -> "ana.txt". Letras, numeros, punto y guion bajo. Si es un numero devuelve null.
function normalizeUsername(raw) {
  if (typeof raw !== 'string') return null;
  const u = raw.trim().replace(/^@+/, '').toLowerCase();
  return /^[a-z0-9._]{2,50}$/.test(u) && /[a-z]/.test(u) ? u : null;
}
// Busca el integrante por usuario (coincidencia exacta y unica).
function matchUsername(username, members) {
  const u = normalizeUsername(username);
  if (!u) return null;
  const found = members.filter(m => m.user === u);
  return found.length === 1 ? found[0].id : null;
}
module.exports = { normalizePhone, matchPhone, normalizeUsername, matchUsername, DIAL };
