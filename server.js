// Proxy de IA de Desahogo (Gemini, plan gratuito). Tu clave NUNCA va en la página: queda aquí, en Render.
//   POST /      -> chat   {prompt, lang}  ->  {text}
//   POST /tts   -> voz    {text, lang}    ->  audio WAV (voz de Neuro Cian con una voz preconstruida de Gemini)
//   GET  /      -> {"ok":true}
// Variables en Render: GEMINI_API_KEY (obligatoria), ALLOW_ORIGIN (tu página), y opcionales:
//   MODEL, TTS_MODEL, GEMINI_VOICE (Leda, Achernar, Vindemiatrix, Sulafat... o el id voice_... de tu voz propia), VOICE_STYLE, MAX_PER_HOUR, MAX_TTS_PER_HOUR
//   Voz propia y estable de Neuro Cian: pon ADMIN_TOKEN (una palabra secreta) y abre  /crear-voz?token=TU_PALABRA  una sola vez;
//   copia el id (voice_...) que aparece y ponlo en GEMINI_VOICE. Opcional: VOICE_PROMPT (descripción de la voz).
const http = require('http');
const GKEY = process.env.GEMINI_API_KEY;
const ORIGIN = process.env.ALLOW_ORIGIN || '*';
const BASE = process.env.GEMINI_BASE || 'https://generativelanguage.googleapis.com/v1beta';
const CHAT_MODEL = process.env.MODEL || 'gemini-flash-latest';
const TTS_MODEL = process.env.TTS_MODEL || 'gemini-3.8-flash-tts';
const VOICE = process.env.GEMINI_VOICE || 'Leda';
const STYLE = process.env.VOICE_STYLE || 'suave, cálida y tranquila, con ritmo pausado y cercano';
const MAX_CHAT = +process.env.MAX_PER_HOUR || 60;
const MAX_TTS = +process.env.MAX_TTS_PER_HOUR || 60;
const ADMIN = process.env.ADMIN_TOKEN;
const VOICE_PROMPT = process.env.VOICE_PROMPT || 'Una joven de unos 25 años, de voz suave, cálida y serena, con acento latinoamericano neutro; cercana, tranquilizadora y paciente.';
const hitsChat = new Map(), hitsTts = new Map();

function limited(map, ip, max) {
  const n = Date.now(), a = (map.get(ip) || []).filter(t => n - t < 3600e3);
  a.push(n); map.set(ip, a);
  return a.length > max;
}

http.createServer((req, res) => {
  const H = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Content-Type', 'Content-Type': 'application/json' };
  const path = (req.url || '/').split('?')[0];
  if (req.method === 'OPTIONS') { res.writeHead(204, H); return res.end(); }
  if (req.method === 'GET' && path === '/crear-voz') {
    const token = new URL(req.url, 'http://x').searchParams.get('token');
    if (!ADMIN || token !== ADMIN || !GKEY) { res.writeHead(403, H); return res.end('{"error":"no autorizado (revisa ADMIN_TOKEN)"}'); }
    fetch(`${BASE}/voices`, {
      method: 'POST',
      headers: { 'x-goog-api-key': GKEY, 'content-type': 'application/json' },
      body: JSON.stringify({ store: true, voice: { model: TTS_MODEL, type: 'prompted', display_name: 'Neuro Cian', prompted: { input: VOICE_PROMPT } } })
    }).then(r => r.json().then(j => ({ ok: r.ok, status: r.status, j })))
      .then(({ ok, status, j }) => {
        if (!ok) { console.error('crear-voz', status, JSON.stringify(j).slice(0, 300)); res.writeHead(500, H); return res.end(JSON.stringify({ error: 'no se pudo crear', detalle: j.error || j })); }
        res.writeHead(200, H); res.end(JSON.stringify({ id: j.id, siguiente: 'Copia este id y ponlo en la variable GEMINI_VOICE de Render' }));
      })
      .catch(e => { console.error('crear-voz', e.message); res.writeHead(500, H); res.end('{"error":"server"}'); });
    return;
  }
  if (req.method === 'GET') { res.writeHead(200, H); return res.end('{"ok":true}'); }
  if (req.method !== 'POST') { res.writeHead(404, H); return res.end('{}'); }
  // Render va detrás de un proxy: la IP real del visitante viene en x-forwarded-for
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
  const isTts = path === '/tts';
  if (limited(isTts ? hitsTts : hitsChat, ip, isTts ? MAX_TTS : MAX_CHAT)) { res.writeHead(429, H); return res.end('{"error":"rate"}'); }
  let d = ''; req.on('data', c => { d += c; if (d.length > 30000) req.destroy(); });
  req.on('end', async () => {
    try {
      if (!GKEY) throw new Error('falta GEMINI_API_KEY');
      const body = JSON.parse(d);
      if (isTts) {
        const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 900);
        if (!text) throw new Error('texto vacío');
        const r = await fetch(`${BASE}/interactions`, {
          method: 'POST',
          headers: { 'x-goog-api-key': GKEY, 'content-type': 'application/json' },
          body: JSON.stringify({
            model: TTS_MODEL,
            input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style: STYLE }] }] }],
            response_format: { type: 'audio' },
            generation_config: { speech_config: [{ voice: VOICE }] }
          })
        });
        const j = await r.json();
        if (!r.ok) { console.error('tts', r.status, JSON.stringify(j).slice(0, 300)); throw new Error('tts ' + r.status); }
        const audios = [];
        (j.steps || []).forEach(s => { if (s.type === 'model_output') (s.content || []).forEach(c => { if (c.type === 'audio' && c.data) audios.push(c.data); }); });
        const b64 = audios[audios.length - 1];
        if (!b64) { console.error('tts sin audio', JSON.stringify(j).slice(0, 300)); throw new Error('sin audio'); }
        res.writeHead(200, { ...H, 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' });
        return res.end(Buffer.from(b64, 'base64'));
      }
      const { prompt } = body;
      if (typeof prompt !== 'string' || !prompt) throw new Error('sin prompt');
      const g = await fetch(`${BASE}/models/${CHAT_MODEL}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': GKEY, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 500 } })
      });
      const gj = await g.json();
      if (!g.ok) { console.error('chat', g.status, JSON.stringify(gj).slice(0, 300)); throw new Error('chat ' + g.status); }
      const text = ((gj.candidates && gj.candidates[0] && gj.candidates[0].content.parts) || []).map(c => c.text || '').join('');
      res.writeHead(200, H); res.end(JSON.stringify({ text }));
    } catch (e) {
      console.error('error:', e.message);
      res.writeHead(500, H); res.end('{"error":"server"}');
    }
  });
}).listen(+process.env.PORT || 8788, () => console.log('Proxy IA listo'));
