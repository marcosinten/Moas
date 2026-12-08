// Servicios externos de «Generar encuesta», en sus planes gratuitos:
// - Gemini (Google AI Studio): escribe la encuesta. Variable GEMINI_API_KEY.
// - Tavily: busca en internet lo que comenta el fandom. Variable TAVILY_API_KEY (opcional).
const { GoogleGenAI } = require('@google/genai');

const err = (status, message) => Object.assign(new Error(message), { status, expose: true });
const MODELS = () => [...new Set([process.env.GEMINI_MODEL || 'gemini-3.8-flash', process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite'])];

let client = null;
function gemini() {
  if (!process.env.GEMINI_API_KEY) throw err(409, 'Falta la clave de Gemini (GEMINI_API_KEY). Pide a quien administra Render que la agregue.');
  return client || (client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { timeout: 60000, ...(process.env.GEMINI_BASE_URL ? { baseUrl: process.env.GEMINI_BASE_URL } : {}) } }));
}

// Pide a Gemini una respuesta JSON que cumpla "schema". Si el modelo principal está saturado o sin cupo, prueba el de respaldo.
// Si los dos modelos están saturados (error pasajero de Google), espera unos segundos y prueba una vez más.
const RETRY_MS = Number(process.env.GEMINI_RETRY_MS) || 6000;
const busy = e => [500, 503, 504].includes(e?.status);
async function askJSON(req) {
  try { return await askOnce(req); }
  catch (e) {
    if (!busy(e.cause)) throw e;
    console.warn(`[ia] Gemini saturado: reintento en ${RETRY_MS / 1000} s`);
    await new Promise(r => setTimeout(r, RETRY_MS));
    return askOnce(req);
  }
}
async function askOnce({ system, prompt, schema }) {
  const models = MODELS();
  for (let k = 0; k < models.length; k++) {
    try {
      const r = await gemini().models.generateContent({ model: models[k], contents: prompt,
        config: { systemInstruction: system, responseMimeType: 'application/json', responseJsonSchema: schema, temperature: 0.9 } });
      const text = r.text;
      if (!text) throw err(502, 'La IA no devolvió ninguna encuesta (puede que el tema se haya bloqueado). Prueba con otro tema.');
      try { return JSON.parse(text); } catch { throw err(502, 'La IA devolvió una respuesta incompleta. Prueba otra vez.'); }
    } catch (e) {
      if (e.expose) throw e;
      const s = e.status;
      console.warn(`[ia] Gemini (${models[k]}):`, s || '-', e.message?.slice(0, 200));
      if (k < models.length - 1 && [404, 429, 500, 503, 504].includes(s)) continue;
      if (s === 429) throw err(429, 'Se acabó por ahora el cupo gratuito de Gemini. Prueba en un rato o mañana.');
      if (s === 400 && /api key/i.test(e.message || '') || s === 401 || s === 403) throw err(502, 'La clave de Gemini no es válida. Revisa GEMINI_API_KEY en Render.');
      throw Object.assign(err(502, 'Gemini está saturado o no respondió. Prueba otra vez en un momento.'), { cause: e });
    }
  }
}

// Busca en internet con Tavily. Devuelve null si no hay clave o si falla (la encuesta se genera igual, sin fuentes).
async function search(query, max = 6) {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return null;
  try {
    const r = await fetch((process.env.TAVILY_BASE_URL || 'https://api.tavily.com') + '/search', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, search_depth: 'basic', max_results: max, topic: 'general' }), signal: AbortSignal.timeout(25000) });
    if (!r.ok) { console.warn('[ia] Tavily:', r.status, (await r.text().catch(() => '')).slice(0, 200)); return null; }
    const j = await r.json();
    return (j.results || []).filter(x => x?.url && x?.content).slice(0, max)
      .map(x => ({ title: String(x.title || x.url).slice(0, 150), url: String(x.url).slice(0, 500), content: String(x.content).slice(0, 1500) }));
  } catch (e) { console.warn('[ia] Tavily:', e.message); return null; }
}

const status = () => ({ gemini: !!process.env.GEMINI_API_KEY, tavily: !!process.env.TAVILY_API_KEY });
module.exports = { askJSON, search, status };
