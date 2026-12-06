// Proxy de IA de Desahogo (Gemini, plan gratuito). Tu clave NUNCA va en la página: queda aquí, en Render.
//   POST /      -> chat   {prompt, lang}  ->  {text}
//   POST /tts   -> voz    {text, lang}    ->  audio MP3 con UNA voz neuronal fija (gratis, sin tope diario): es-US-PalomaNeural en español
//   GET  /      -> {"ok":true}
// Variables en Render: GEMINI_API_KEY (obligatoria), ALLOW_ORIGIN (tu página), y opcionales:
//   TTS_ENGINE (edge = por defecto, gratis | gemini = voz de Gemini, 10 audios/día en plan gratis), VOICE_ES, VOICE_EN..., VOICE_RATE, VOICE_PITCH,
//   MODEL, TTS_MODEL, GEMINI_VOICE (Leda, Achernar, Vindemiatrix, Sulafat... o el id voice_... de tu voz propia), VOICE_STYLE, MAX_PER_HOUR, MAX_TTS_PER_HOUR
//   Voz propia y estable de Neuro Cian: pon ADMIN_TOKEN (una palabra secreta) y abre  /crear-voz?token=TU_PALABRA  una sola vez;
//   copia el id (voice_...) que aparece y ponlo en GEMINI_VOICE. Opcional: VOICE_PROMPT (descripción de la voz).
const http = require('http');
const GKEY = process.env.GEMINI_API_KEY;
const ORIGIN = process.env.ALLOW_ORIGIN || '*';
const BASE = process.env.GEMINI_BASE || 'https://generativelanguage.googleapis.com/v1beta';
const CHAT_MODEL = process.env.MODEL || 'gemini-flash-latest';
// Si Gemini está saturado (503) o sin cuota (429) en un modelo, prueba el siguiente
const MODELS = [CHAT_MODEL].concat((process.env.FALLBACK_MODELS || 'gemini-flash-lite-latest,gemini-2.5-flash').split(',').map(x => x.trim()).filter(Boolean));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TTS_MODEL = process.env.TTS_MODEL || 'gemini-3.8-flash-tts';
const VOICE = process.env.GEMINI_VOICE || 'Leda';
const STYLE = process.env.VOICE_STYLE || 'suave, cálida y tranquila, con ritmo pausado y cercano';
const MAX_CHAT = +process.env.MAX_PER_HOUR || 60;
const MAX_TTS = +process.env.MAX_TTS_PER_HOUR || 60;
const TTS_ENGINE = process.env.TTS_ENGINE || 'edge';
let edge = null;
try { edge = require('msedge-tts'); } catch (e) { console.error('msedge-tts no está instalado:', e.message); }
const EDGE_VOICES = { es: 'es-US-PalomaNeural', en: 'en-US-JennyNeural', zh: 'zh-CN-XiaoxiaoNeural', ar: 'ar-SA-ZariyahNeural', hi: 'hi-IN-SwaraNeural', ru: 'ru-RU-SvetlanaNeural' };
const EDGE_RATE = process.env.VOICE_RATE || '-6%';    // un poco más pausada
const EDGE_PITCH = process.env.VOICE_PITCH || '+3%';  // un poco más clara/joven
const xmlEsc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
function edgeSpeak(text, lang, forced) {
  return new Promise((resolve, reject) => {
    if (!edge) return reject(new Error('msedge-tts no disponible'));
    const l = EDGE_VOICES[lang] ? lang : 'es';
    const voice = forced || process.env['VOICE_' + l.toUpperCase()] || EDGE_VOICES[l];
    const t = new edge.MsEdgeTTS({ connectionTimeoutMs: 10000, synthesisTimeoutMs: 25000 });
    let finished = false; const bufs = [];
    const done = (err, buf) => { if (finished) return; finished = true; try { t.close(); } catch (e) {} err ? reject(err) : resolve(buf); };
    t.setMetadata(voice, edge.OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3).then(() => {
      const { audioStream } = t.toStream(xmlEsc(text), { rate: EDGE_RATE, pitch: EDGE_PITCH });
      audioStream.on('data', d => bufs.push(d));
      audioStream.on('error', e => done(e));
      audioStream.on('close', () => { const b = Buffer.concat(bufs); b.length ? done(null, b) : done(new Error('audio vacío')); });
    }).catch(e => done(e));
  });
}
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
  if (req.method === 'GET' && path === '/voces') {
    const V = [['es-CO-SalomeNeural','Salomé · Colombia (la actual)'],['es-MX-DaliaNeural','Dalia · México'],['es-ES-ElviraNeural','Elvira · España'],['es-AR-ElenaNeural','Elena · Argentina'],['es-US-PalomaNeural','Paloma · Estados Unidos'],['es-CL-CatalinaNeural','Catalina · Chile'],['es-PE-CamilaNeural','Camila · Perú'],['es-VE-PaolaNeural','Paola · Venezuela'],['es-CO-GonzaloNeural','Gonzalo · Colombia (hombre)']];
    const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Voces</title><body style="font-family:sans-serif;max-width:560px;margin:20px auto;padding:0 14px"><h2>Elige la voz de Neuro Cian</h2><p>Pulsa play en cada una (la primera tarda un poco). Dime el nombre de la que te guste.</p>' + V.map(v => '<p><b>' + v[1] + '</b><br><audio controls preload="none" src="/probar-voz?voz=' + v[0] + '"></audio></p>').join('') + '</body>';
    res.writeHead(200, { ...H, 'Content-Type': 'text/html; charset=utf-8' }); return res.end(html);
  }
  if (req.method === 'GET' && path === '/probar-voz') {
    const q = new URL(req.url, 'http://x').searchParams;
    const txt = (q.get('texto') || 'Hola, soy Neuro Cian. Te escucho con calma. Cuéntame qué te pasa, sin prisa, y terminamos cada frase juntas.').slice(0, 600);
    edgeSpeak(txt, q.get('lang') || 'es', /^[a-z]{2}-[A-Z]{2}-[A-Za-z]+Neural$/.test(q.get('voz') || '') ? q.get('voz') : null).then(mp3 => { console.log('probar-voz ok', mp3.length, 'bytes'); res.writeHead(200, { ...H, 'Content-Type': 'audio/mpeg' }); res.end(mp3); })
      .catch(e => { console.error('probar-voz error:', e.message); res.writeHead(500, { ...H, 'Content-Type': 'text/plain; charset=utf-8' }); res.end('La voz neuronal falla en el servidor: ' + e.message); });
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
        if (TTS_ENGINE === 'edge') {
          try {
            const mp3 = await edgeSpeak(text, String(body.lang || 'es'));
            console.log('tts edge ok', text.length, 'car ->', mp3.length, 'bytes');
            res.writeHead(200, { ...H, 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' });
            return res.end(mp3);
          } catch (e) { console.error('tts edge:', e.message); throw new Error('tts edge'); }
        }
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
        if (!r.ok) {
          console.error('tts', r.status, JSON.stringify(j).slice(0, 300));
          if (r.status === 429) { res.writeHead(429, H); return res.end('{"error":"cuota de voz agotada"}'); }
          throw new Error('tts ' + r.status);
        }
        const audios = [];
        (j.steps || []).forEach(s => { if (s.type === 'model_output') (s.content || []).forEach(c => { if (c.type === 'audio' && c.data) audios.push(c.data); }); });
        const b64 = audios[audios.length - 1];
        if (!b64) { console.error('tts sin audio', JSON.stringify(j).slice(0, 300)); throw new Error('sin audio'); }
        res.writeHead(200, { ...H, 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' });
        return res.end(Buffer.from(b64, 'base64'));
      }
      const { prompt } = body;
      if (typeof prompt !== 'string' || !prompt) throw new Error('sin prompt');
      let text = null;
      for (const model of MODELS) {
        const g = await fetch(`${BASE}/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'x-goog-api-key': GKEY, 'content-type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 2048 } })
        });
        const gj = await g.json();
        if (g.ok) {
          text = ((gj.candidates && gj.candidates[0] && gj.candidates[0].content.parts) || []).map(c => c.text || '').join('');
          const fin = gj.candidates && gj.candidates[0] && gj.candidates[0].finishReason;
          if (text && fin === 'MAX_TOKENS') { const k = Math.max(text.lastIndexOf('. '), text.lastIndexOf('? '), text.lastIndexOf('! '), text.lastIndexOf('.'), text.lastIndexOf('?'), text.lastIndexOf('!')); if (k > 20) text = text.slice(0, k + 1); console.error('chat cortado por límite, recortado a la última frase'); }
          if (text) break;
          continue;
        }
        console.error('chat', model, g.status, JSON.stringify(gj).slice(0, 200));
        if (![429, 500, 503, 504].includes(g.status)) break;   // error que no se arregla cambiando de modelo
        await sleep(600);
      }
      if (!text) throw new Error('chat sin respuesta');
      res.writeHead(200, H); res.end(JSON.stringify({ text }));
    } catch (e) {
      console.error('error:', e.message);
      res.writeHead(500, H); res.end('{"error":"server"}');
    }
  });
}).listen(+process.env.PORT || 8788, () => console.log('Proxy IA listo'));
