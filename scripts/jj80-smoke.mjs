// Erster Klangwunsch gegen einen laufenden Server: node scripts/jj80-smoke.mjs [Basis-URL]
// Sendet bis zu drei Wünsche an die KI-Route (kostet Tokens) und prüft die Antworten. Braucht keinen Schlüssel.
import { INIT, INDEX, clampParam } from '../js/jj80/jj80-params.mjs';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const stop = (msg) => { console.error(`FEHLER  ${msg}`); process.exit(1); };

const health = await fetch(`${base}/api/health`).then((r) => r.json()).catch((e) => stop(`${base} antwortet nicht mit JSON: ${e.message}`));
if (!('jj80Ai' in health)) stop('Der Server kennt die JJ-80-Route noch nicht. Er läuft auf einem älteren Stand.');
if (!health.aiEnabled) stop('ANTHROPIC_API_KEY fehlt auf dem Server.');
if (!health.jj80Ai) stop('JJ80_AI_ENABLED ist auf dem Server nicht 1.');

const wishes = [
  ['dunkler, trockener Psytrance-Bass', () => true],
  ['deutlich dunkler', (p) => p.vcf_cutoff < INIT[INDEX.vcf_cutoff]],
  ['lange, schwebende Fläche', (p) => p.env2_release > INIT[INDEX.env2_release]],
];
let odd = 0;
for (const [request, fits] of wishes) {
  const t = Date.now();
  const res = await fetch(`${base}/api/jj80/design`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ request, patch: INIT, bpm: 138 }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) stop(`„${request}“: HTTP ${res.status} ${data.error || ''}. Bei 502 Serverlog, Schlüssel und ANTHROPIC_MODEL prüfen.`);
  const bad = Object.entries(data.params || {}).filter(([k, v]) => !(k in INDEX) || clampParam(INDEX[k], v) !== v);
  if (data.generatedBy !== 'ai' || bad.length || !Object.keys(data.params || {}).length) stop(`„${request}“: unerwartete Antwort ${JSON.stringify(data).slice(0, 200)}`);
  const ok = fits(data.params);
  if (!ok) odd++;
  console.log(`${ok ? 'OK     ' : 'PRÜFEN '} „${request}“ → ${data.name} (${Object.keys(data.params).length} Regler, ${Date.now() - t} ms)\n        ${data.why}`);
}
console.log(odd ? `Technisch in Ordnung, ${odd} Ergebnis(se) klanglich prüfen.` : 'Alles in Ordnung.');
