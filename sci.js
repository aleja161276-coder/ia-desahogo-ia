// Neuro Cian científica: revisa la página de autor de Igor Danilov en allatra.media (SOLO esa página) y prepara
// resúmenes fieles en español con enlace y atribución al original (licencia CC BY-NC 4.0 que declara el sitio).
const fs = require('fs');
const AUTHOR = process.env.SCI_AUTHOR || 'https://allatra.media/author/igor-danilov';
const ORIGIN = new URL(AUTHOR).origin;
const CACHE = process.env.SCI_CACHE || '/tmp/sci_cache.json';
const UA = 'NeuroCian-Ciencia/1.0 (iadesahogo@gmail.com)';
const SEED = [
 ['science/opera-neutrinos-faster-than-light-shared-error','OPERA neutrinos faster than light: shared error'],
 ['ai-tech/ai-science-responsibility-future-inquiry','Who Owns the Future of Science? The Philosophy of Responsibility in the Age of AI'],
 ['science/qt45-ribozyme-rna-self-replication','A 45-Nucleotide Ribozyme and the Problem of RNA Self-Replication'],
 ['science/how-cells-make-energy-atp','The Molecular Processes of Life: Energy Conversion and How Cells Work'],
 ['science/earths-water-from-dry-rock-and-hydrogen','A Possible Source of Water on the Growing Earth'],
 ['science/gravity-between-milligram-masses',"Newton's Law of Universal Gravitation: Milligram Masses"],
 ['science/static-electricity-contact-electrification','Static Electricity: New Research Into the Mechanisms of Contact Electrification'],
 ['science/molecular-motor-rotates-one-direction','Helical Electronic Orbitals in the Mechanism of Directional Rotation in a Molecular Motor'],
 ['science/epithelial-cells-electric-spikes-galvanin','Electrical Activity in the Epithelium: Spikes After Injury'],
 ['science/turbulence-built-from-periodic-orbits','From Periodic Orbits to the Complex Dynamics of Turbulent Flow'],
 ['environment/microplastics-reactive-water-interface','Oxidative Reactions at the Microplastic–Water Interface']
].map(([p, t]) => ({ url: ORIGIN + '/' + p, section: p.split('/')[0], title: t }));
const BAD = new Set('author authors tag tags category categories page search about contact contacts privacy terms creative-commons feed rss login'.split(' '));
let S = { updated: null, checked: null, items: [] };
try { S = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch (e) {}
const save = () => { try { fs.writeFileSync(CACHE, JSON.stringify(S)); } catch (e) {} };
const ent = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
const strip = h => ent(h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
async function get(url, ms) {
  const u = new URL(url); if (u.origin !== ORIGIN) throw new Error('fuera de la fuente permitida');
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms || 12000);
  try { const r = await fetch(url, { signal: ac.signal, headers: { 'User-Agent': UA, 'Accept': 'text/html' } }); if (!r.ok) throw new Error('HTTP ' + r.status); return (await r.text()).slice(0, 1500000); } finally { clearTimeout(t); }
}
function parseList(html) {
  const out = [], seen = new Set();
  for (const m of html.matchAll(/href=["']((?:https?:\/\/(?:www\.)?allatra\.media)?\/([a-z0-9-]+)\/([a-z0-9][a-z0-9-]{9,}))\/?["']/gi)) {
    if (BAD.has(m[2].toLowerCase()) || /^[a-z]{2}$/.test(m[2])) continue;
    const url = ORIGIN + '/' + m[2] + '/' + m[3]; if (seen.has(url)) continue; seen.add(url); out.push({ url, section: m[2] });
  }
  return out.slice(0, 20);
}
const meta = (h, k) => { const m = h.match(new RegExp('<meta[^>]+(?:property|name)=["\']' + k + '["\'][^>]*content=["\']([^"\']*)["\']', 'i')) || h.match(new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]+(?:property|name)=["\']' + k + '["\']', 'i')); return m ? ent(m[1]) : ''; };
function parseArticle(html) {
  const title = meta(html, 'og:title') || (html.match(/<title>([\s\S]*?)<\/title>/i) || [, ''])[1];
  const body = (html.match(/<article[\s\S]*?<\/article>/i) || [html])[0];
  const ps = [...body.matchAll(/<(p|h2|h3|li)[^>]*>([\s\S]*?)<\/\1>/gi)].map(m => strip(m[2])).filter(t => t.length > 40);
  return { title: strip(title).replace(/\s*[|–-]\s*ALLATRA.*$/i, ''), desc: meta(html, 'og:description') || meta(html, 'description'), date: (meta(html, 'article:published_time') || '').slice(0, 10), text: ps.join('\n').slice(0, 14000) };
}
const SYS = `Eres editora científica de "Neuro Cian científica". Recibes el TEXTO de un artículo de divulgación (en inglés) publicado por otra persona y haces un RESUMEN FIEL en español para público general.
REGLAS: usa SOLO lo que dice el texto; no agregues datos, cifras, nombres ni conclusiones que no estén; si el artículo menciona un estudio o resultado, di que es lo que "según el artículo" se reporta y no lo presentes como verdad definitiva; no exageres ("revolucionario", "prueba que"). Tono claro, curioso, sobrio.
Responde SOLO un JSON: {"titulo":"título en español, fiel","resumen":"110 a 170 palabras","puntos":["3 o 4 ideas clave, una frase cada una"],"ia":{"reto":"una frase: qué problema del tema podría abordarse con IA","ideas":["2 o 3 ideas concretas y modestas de herramientas que desarrolladores de IA podrían construir, formuladas como propuestas ('podría...'), NO como cosas que el artículo afirme"]}}`;
let busy = false;
async function refresh(gen, force) {
  if (busy) return; if (!force && S.checked && Date.now() - S.checked < 6 * 3600e3 && !S.items.some(i => i.text && !i.es)) return;
  busy = true;
  try {
    let list = [];
    try { list = parseList(await get(AUTHOR)); S.listOk = list.length > 0; } catch (e) { S.listOk = false; S.err = String(e.message).slice(0, 80); }
    if (!list.length && !S.items.length) list = SEED;
    const byUrl = new Map(S.items.map(i => [i.url, i]));
    const fresh = list.map(l => byUrl.get(l.url) || { url: l.url, section: l.section, title: (SEED.find(s => s.url === l.url) || {}).title || '', first: new Date().toISOString() });
    if (list.length) { const keep = S.items.filter(i => !list.some(l => l.url === i.url)); S.items = fresh.concat(keep).slice(0, 30); } 
    for (const it of S.items.slice(0, 12)) if (!it.text) {
      try { const a = parseArticle(await get(it.url)); if (a.title) it.title = a.title; it.desc = a.desc; it.date = a.date || it.date; it.text = a.text; } catch (e) { it.fetchErr = String(e.message).slice(0, 60); }
    }
    S.checked = Date.now(); save();
    let n = 0;
    for (const it of S.items.slice(0, 12)) {
      if (it.es || !it.text || it.text.length < 400 || n >= 4) continue;
      try { n++; const raw = await gen(SYS, 'TÍTULO ORIGINAL: ' + it.title + '\n\nTEXTO:\n' + it.text); const j = JSON.parse(raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim());
        const c = (x, k) => String(x == null ? '' : x).slice(0, k); const arr = (a, k, m) => (Array.isArray(a) ? a : []).slice(0, k).map(x => c(x, m)).filter(Boolean);
        if (j.resumen) { it.es = { titulo: c(j.titulo, 200), resumen: c(j.resumen, 1800), puntos: arr(j.puntos, 4, 300), reto: c(j.ia && j.ia.reto, 300), ideas: arr(j.ia && j.ia.ideas, 3, 300) }; it.sumAt = new Date().toISOString(); save(); }
      } catch (e) { console.error('sci resumen', String(e.message).slice(0, 80)); }
      await new Promise(r => setTimeout(r, 2500));
    }
    save();
  } finally { busy = false; }
}
const view = () => ({ source: AUTHOR, license: 'CC BY-NC 4.0', checked: S.checked ? new Date(S.checked).toISOString() : null, listOk: S.listOk !== false,
  items: S.items.slice(0, 12).map(i => ({ url: i.url, section: i.section, title: i.title, date: i.date || null, first: i.first, desc: i.desc ? i.desc.slice(0, 300) : '', es: i.es || null })) });
module.exports = { refresh, view, parseList, parseArticle, state: () => S };
