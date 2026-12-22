#!/usr/bin/env node
/**
 * KOTP 1.19.0 — actualisation hebdomadaire des seuls PP gagnés.
 * Aucun secret n'est écrit dans le fichier publié ni dans les journaux.
 * En cas d'erreur (réseau, FFB, joueur, changement de saison), rien n'est publié.
 */
import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const START = '/*__RANKING_STALKING_DATA_START__*/';
const END = '/*__RANKING_STALKING_DATA_END__*/';
const DEFAULT_PROXY = 'https://ranking-stalking-proxy.vercel.app';
const CONCURRENCY = 3;
const MAX_ATTEMPTS = 4;
const wait = ms => new Promise(r => setTimeout(r, ms));
const int = v => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number.isInteger(Number(v)) ? Number(v) : null;

export function parseEmbedded(html) {
  const a = html.indexOf(START), b = html.indexOf(END);
  if (a < 0 || b <= a) {
    throw new Error('Délimiteurs EMBEDDED_DATA absents ou dupliqués');
  }
  const inner = html.slice(a + START.length, b);
  const m = inner.match(/^\s*const EMBEDDED_DATA\s*=\s*([\s\S]*?)\s*;\s*$/);
  if (!m) throw new Error('Bloc EMBEDDED_DATA illisible');
  let data;
  try { data = JSON.parse(m[1]); } catch { throw new Error('Données intégrées invalides'); }
  if (!Array.isArray(data?.players) || !data.season?.id) throw new Error('Base KOTP invalide');
  return { data, start: a, end: b + END.length };
}

export function serializeEmbedded(html, data) {
  const { start, end } = parseEmbedded(html);
  const next = `${START}\nconst EMBEDDED_DATA=${JSON.stringify(data)};\n${END}`;
  return html.slice(0, start) + next + html.slice(end);
}

function validate(data) {
  if (data.mode !== 'provence') throw new Error('Fichier hors Provence');
  if (data.players.length < 1) throw new Error('Classement vide');
  const ids = new Set();
  for (const r of data.players) {
    if (!Number.isSafeInteger(Number(r.person_id)) || Number(r.person_id) <= 0 || ids.has(Number(r.person_id))) throw new Error('Identifiant joueur absent ou en double');
    if (!Number.isInteger(int(r.pp_base)) || int(r.pp_base) < 0 || int(r.pp_withdrawal) === null) throw new Error('PP Base ou abattement non valide');
    ids.add(Number(r.person_id));
  }
  if (data.count && Number(data.count) !== data.players.length) throw new Error('Compteur / joueurs incohérents');
}

class ApiError extends Error {
  constructor(status, context) { super(`${context}: HTTP ${status}`); this.status = status; }
}

export async function makeFfbClient({ email, password, firebaseApiKey = process.env.FFB_FIREBASE_API_KEY, fetchImpl = fetch, proxy = DEFAULT_PROXY, pause = wait }) {
  if (!email || !email.includes('@') || !password) throw new Error('Configurer les secrets FFB_EMAIL (adresse e-mail) et FFB_PASSWORD');
  const apiKey = typeof firebaseApiKey === 'string' ? firebaseApiKey.trim() : '';
  if (!apiKey) throw new Error('Configurer le secret FFB_FIREBASE_API_KEY dans GitHub Actions');
  let token = '', refreshToken = '', expiry = 0, easi = '';

  async function request(url, opts = {}, context = 'API') {
    let last;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const res = await fetchImpl(url, { ...opts, signal: AbortSignal.timeout(30000) });
        if (!res.ok) throw new ApiError(res.status, context);
        return await res.json();
      } catch (e) {
        last = e;
        const temporary = !(e instanceof ApiError) || [408, 425, 429, 500, 502, 503, 504].includes(e.status);
        if (!temporary || attempt === MAX_ATTEMPTS) break;
        await pause(Math.min(12000, 700 * 2 ** (attempt - 1)));
      }
    }
    throw last;
  }

  async function signin() {
    const data = await request('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(apiKey), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true, clientType: 'CLIENT_TYPE_WEB' })
    }, 'Authentification FFB');
    if (!data?.idToken || !data?.refreshToken) throw new Error('Connexion FFB : jetons manquants');
    token = data.idToken; refreshToken = data.refreshToken;
    expiry = Date.now() + Math.max(60, Number(data.expiresIn) || 3600) * 1000 - 60000;
    easi = '';
  }

  async function ensureToken() {
    if (token && Date.now() < expiry) return;
    if (!refreshToken) return signin();
    const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken });
    const data = await request('https://securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(apiKey), {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString()
    }, 'Renouvellement FFB');
    if (!data?.id_token) throw new Error('Impossible de renouveler la session FFB');
    token = data.id_token; refreshToken = data.refresh_token || refreshToken;
    expiry = Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000 - 60000;
    easi = '';
  }

  async function call(base, path, params = {}, bearer = null) {
    await ensureToken();
    const doCall = async tok => request(proxy.replace(/\/$/, '') + '/api/ffb', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
      body: JSON.stringify({ base, path, params })
    }, `FFB ${base}/${path}`);
    try { return await doCall(bearer || token); }
    catch (e) {
      if (e.status !== 401) throw e;
      // Le jeton FFB est devenu invalide pendant la lecture : renouveler puis retenter.
      expiry = 0; await ensureToken(); return doCall(token);
    }
  }

  async function easiToken() {
    if (easi) return easi;
    const data = await call('lancelot', 'users/me/easi-token');
    easi = typeof data === 'string' ? data : data?.token || data?.easi_token || data?.easiToken || '';
    return easi;
  }

  async function ranking(pid, seasonId) {
    const path = `api/persons/${pid}/ranking-page`, params = { seasonId };
    let error;
    try { return await call('www', path, params); }
    catch (e) { error = e; }
    // En cas de 401/403 sur www, l'API accepte parfois le jeton EASI.
    if ([401, 403].includes(error?.status)) {
      try {
        const et = await easiToken();
        if (et) {
          // Essayer l'ancien jeton directement, puis le jeton EASI, sans écraser la session.
          return await request(proxy.replace(/\/$/, '') + '/api/ffb', {
            method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + et },
            body: JSON.stringify({ base: 'www', path, params })
          }, 'FFB classement EASI');
        }
      } catch { /* lancelot est une alternative existante dans KOTP */ }
    }
    try { return await call('lancelot', `persons/${pid}/ranking-page`, params); }
    catch { throw error; }
  }

  async function registration(pid) {
    // Historique FFB, consulté uniquement pour les licences actuellement masquées.
    return call('www', `api/persons/${pid}/registrations`);
  }

  await signin();
  return {
    currentSeason: () => call('lancelot', 'seasons/current'),
    ranking,
    registration
  };
}

function updateHistory(row, sid, base, withdrawal, gained, total) {
  const history = Array.isArray(row.pp_history) ? row.pp_history : [];
  const entry = { season_id: sid, pp: base, withdrawal, gained, total, missing: false };
  const i = history.findIndex(h => int(h?.season_id) === sid);
  if (i >= 0) history[i] = entry; else history.push(entry);
  history.sort((a, b) => Number(b.season_id) - Number(a.season_id));
  row.pp_history = history;
  const peak = int(row.peak_pp);
  if (peak === null || base > peak || total > peak) {
    const next = Math.max(base, total);
    row.peak_pp = next;
    row.peak_pp_season_id = next === base ? Math.max(1, sid - 1) : sid;
  }
}

// IV : taux de 25 % à 35 %, progressif entre 1000 et 5000 PP.
// Calcul entier pour éviter les erreurs d'arrondi flottant aux seuils.
export function ivWithdrawal(base) {
  if (!Number.isSafeInteger(base) || base < 0) throw new Error('PP Base invalide');
  return -Math.floor(base * Math.min(14000, Math.max(10000, base + 9000)) / 40000) || 0;
}

export function applyGains(data, gains, now = new Date().toISOString()) {
  validate(data);
  if (!(gains instanceof Map) || gains.size !== data.players.length) throw new Error('MAJ incomplète, publication refusée');
  const sid = Number(data.season.id);
  for (const r of data.players) {
    const base = int(r.pp_base), withdrawal = ivWithdrawal(base);
    r.pp_withdrawal = withdrawal;
    const gained = int(gains.get(Number(r.person_id)));
    if (gained === null) throw new Error('PP de saison absents/incohérents pour un joueur');
    const total = base + withdrawal + gained;
    if (!Number.isSafeInteger(total) || total < 0) throw new Error('PP Total invalide');
    r.pp_gained = gained;
    r.pp_season = withdrawal + gained;
    r.pp_total = total;
    r.current_status = 'ok'; r.status = 'ok';
    updateHistory(r, sid, base, withdrawal, gained, total);
  }
  const c = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
  const disp = r => `${r.first_name || ''} ${r.last_name || ''}`.trim();
  const ranked = [...data.players].sort((a, b) => b.pp_total - a.pp_total || b.pp_base - a.pp_base || c.compare(disp(a), disp(b)));
  let visibleRank = 0;
  ranked.forEach(row => {
    // Un non-renouvelé reste dans l'archive mais ne prend aucune place au classement.
    row.rank = row.license_status === 'active' && Number(row.series_season_id) === sid && /^1[NPKCT]H?$/.test(String(row.series || '')) ? ++visibleRank : null;
  });
  data.count = data.players.length;
  data.generated_at = now; data.state_updated_at = now;
  data.province = data.province || {};
  data.province.active_count = visibleRank;
  data.province.non_renewed_count = data.players.filter(p => p.license_status === 'non_renewed').length;
  data.province.last_pp_update_at = now;
  data.province.last_failed_pp_ids = [];
  data.province.last_update_scope = { type: 'pp-global', players: data.players.length, at: now };
  data.cache_meta = data.cache_meta || {}; data.cache_meta.pp_at = now;
  return data;
}

/**
 * Ne démasque un joueur que si la FFB confirme explicitement une licence
 * active pour la saison courante. Une donnée ambiguë ne change rien.
 */
export function renewedForSeason(payload, seasonId) {
  const sid = Number(seasonId);
  const records = Array.isArray(payload) ? payload
    : Array.isArray(payload?.registrations) ? payload.registrations
    : Array.isArray(payload?.items) ? payload.items
    : Array.isArray(payload?.data) ? payload.data : [];
  for (const r of records) {
    if (!r || typeof r !== 'object') continue;
    const season = Number(r.seasonId ?? r.season_id ?? r.season?.id);
    if (season !== sid) continue;
    if (r.isLicensee === true || r.licensee === true || r.isActive === true ||
        r.active === true || ['active', 'renewed', 'valid'].includes(String(r.licenseStatus ?? r.license_status ?? r.status ?? '').toLowerCase())) {
      return true;
    }
  }
  return false;
}

const label=value=>typeof value==="string"?value.trim():typeof value?.name==="string"?value.name.trim():typeof value?.label==="string"?value.label.trim():"";
const valid=new Set(["1N","1P","1C","1K","1T","2PR","2P","2C","2K","2T","3PR","3P","3C","3K","3T","4PR","4P","4C","4K","4T","NC","1NH","1PH","1CH","1KH","1TH","2PRH","2MH","2H","3H"]);
export function seriesCode(value){
 const raw=typeof value==="string"?value:label(value);
 const s=raw.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/Œ/g,"OE").trim();
 if(valid.has(s))return s;
 const hqAliases={NH:"1NH",PH:"1PH",CH:"1CH",KH:"1KH",TH:"1TH",PRH:"2PRH"};if(hqAliases[s])return hqAliases[s];
 const cleanHQ=s.replace(/\s*(?:HORS\s+QUOTA|HQ)\s*$/,"H");
 const fullHQ=cleanHQ.match(/^([123])(?:ERE|RE|EME|E)?\s*(?:SERIE\s*)?(NATIONALE?|PIQUES?|COEURS?|CARREAUX?|TREFLES?|PROMOTION|MAJEURE)?\s*H$/);
 if(fullHQ){const rank=fullHQ[1],label=fullHQ[2]||"";const kind=label.startsWith("NATIONAL")?"N":label.startsWith("PIQUE")?"P":label.startsWith("COEUR")?"C":label.startsWith("CARREAU")?"K":label.startsWith("TREFLE")?"T":label==="PROMOTION"?"PR":label==="MAJEURE"?"M":"";const code=rank+kind+"H";if(valid.has(code))return code;}
 if(/^(?:NOUVEAU(?:\s+LICENCIE)?|NON\s+CLASSE)$/.test(s))return "NC";
 const aliases={"1N H":"1NH","1P H":"1PH","1C H":"1CH","1K H":"1KH","1T H":"1TH","2PR H":"2PRH","2 MAJEURE H":"2MH","2E MAJEUREH":"2MH"};if(aliases[cleanHQ])return aliases[cleanHQ];if(valid.has(cleanHQ))return cleanHQ;
 const m=s.match(/^([1-4])(?:ERE|RE|EME|E)?\s*(?:SERIE\s*)?([NPKCT]|PROMOTION|NATIONAL(?:E)?|PIQUES?|COEURS?|CARREAUX?|TREFLES?|[♠♥♦♣])$/);
 if(!m)return null;
 const suffix=({"♠":"P","♥":"C","♦":"K","♣":"T",PROMOTION:"PR",NATIONAL:"N",NATIONALE:"N",PIQUE:"P",PIQUES:"P",COEUR:"C",COEURS:"C",CARREAU:"K",CARREAUX:"K",TREFLE:"T",TREFLES:"T"})[m[2]]||m[2];
 return valid.has(m[1]+suffix)?m[1]+suffix:null;
}
// Barème fédéral IV : séries ordinaires et hors quota ; ne jamais utiliser IC.
const ivSeries={100:"1N",92:"1P",84:"1C",76:"1K",68:"1T",60:"2PR",56:"2P",52:"2C",48:"2K",44:"2T",40:"3PR",38:"3P",36:"3C",34:"3K",32:"3T",30:"4PR",28:"4P",26:"4C",24:"4K",22:"4T",20:"NC",96:"1NH",88:"1PH",80:"1CH",72:"1KH",64:"1TH",58:"2PRH",50:"2MH",42:"2H",31:"3H"};
export function extractSeries(p){
 const explicit=[p?.series,p?.classification,p?.iv?.seriesLabel,p?.iv?.name,p?.iv?.code,p?.iv?.abbreviation,p?.season?.ranking?.series,p?.serie,p?.seriesLabel,p?.ranking?.series,p?.iv?.series,p?.iv?.label,p?.iv?.classification,p?.classification?.label,p?.person?.series,p?.person?.iv?.series].map(seriesCode).find(Boolean);
 if(explicit)return explicit;
 const v=[p?.iv?.iv,p?.iv?.index,p?.iv?.indice,p?.iv?.valueIndex,p?.iv?.value,p?.iv,p?.valueIndex,p?.indiceValeur,p?.person?.iv?.iv,p?.person?.iv,p?.season?.ranking?.iv?.iv,p?.season?.ranking?.iv,p?.ranking?.iv?.iv,p?.ranking?.iv].find(x=>(typeof x==="number"||typeof x==="string")&&String(x).trim()!==""&&Object.hasOwn(ivSeries,Number(x)));
 return v==null?null:ivSeries[Number(v)];
}

export async function updateDocument(html, options) {
  const { data } = parseEmbedded(html);
  validate(data);
  const api = options.api || await makeFfbClient({ ...options, html });
  const season = await api.currentSeason();
  if (!Number.isInteger(int(season?.id)) || Number(season.id) !== Number(data.season.id)) {
    throw new Error(`Saison FFB différente : base ${data.season.id}, FFB ${season?.id ?? 'inconnue'}. Nouvelle base nécessaire, fichier inchangé.`);
  }
  const ids = data.players.map(p => Number(p.person_id));
  const gains = new Map();
  const seriesByPerson = new Map();
  let i = 0, success = 0;
  const workers = Array.from({ length: Math.min(CONCURRENCY, ids.length) }, async () => {
    while (i < ids.length) {
      const pid = ids[i++];
      const rank = await api.ranking(pid, Number(season.id));
      const gained = int(rank?.iv?.ppSeason);
      if (gained === null) throw new Error(`PP de saison invalides/indisponibles : personne ${pid}`);
      if (gained < 0 || int(rank?.iv?.ppTotal) !== null) {
        // La FFB peut publier un ajustement négatif. Ne l'accepter que si
        // son total officiel confirme la somme base + abattement + saison.
        const joueur = data.players.find(p => Number(p.person_id) === pid);
        const expectedTotal = Number(joueur.pp_base) + ivWithdrawal(Number(joueur.pp_base)) + gained;
        const ffbTotal = int(rank?.iv?.ppTotal);
        if (!Number.isSafeInteger(expectedTotal) || expectedTotal < 0 || ffbTotal !== expectedTotal) {
          throw new Error(`PP saison négatifs ou total non confirmés par le total FFB : personne ${pid}`);
        }
        if (gained < 0) console.log(`PP saison négatifs confirmés FFB : personne ${pid}, ${gained} PP`);
      }
      gains.set(pid, gained);
      const series = extractSeries(rank?.data ?? rank);
      if (series) seriesByPerson.set(pid, series);
      success++;
      if (success % 50 === 0 || success === ids.length) console.log(`PP vérifiés : ${success}/${ids.length}`);
    }
  });
  await Promise.all(workers);
  if (gains.size !== ids.length) throw new Error('MAJ incomplète, fichier inchangé');
  // Vérifier les renouvellements après les PP, mais avant toute publication.
  // Les erreurs ponctuelles ne rendent jamais un joueur visible par erreur.
  const masked = data.players.filter(p => p.license_status === 'non_renewed');
  let renewed = 0, unverified = 0;
  for (const p of masked) {
    try {
      if (typeof api.registration !== 'function') { unverified++; continue; }
      const registration = await api.registration(Number(p.person_id));
      if (renewedForSeason(registration, Number(season.id))) {
        p.license_status = 'active';
        p.license_verified_at = options.now || new Date().toISOString();
        renewed++;
      }
    } catch {
      unverified++;
    }
  }
  console.log(`Licences masquées vérifiées : ${masked.length}, renouvelées : ${renewed}, indisponibles : ${unverified}`);
  for (const p of data.players) {
    const series = seriesByPerson.get(Number(p.person_id));
    if (series) { p.series = series; p.series_season_id = Number(season.id); }
  }
  console.log(`IV FFB identifiés : ${seriesByPerson.size}/${ids.length}`);
  applyGains(data, gains, options.now || new Date().toISOString());
  return { html: serializeEmbedded(html, data), count: gains.size, generated_at: data.generated_at };
}

// Calendrier civil de Paris, indépendant du fuseau du serveur GitHub.
const parisDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'
});
function parisDay(date) {
  const parts = Object.fromEntries(parisDayFormatter.formatToParts(date).map(p => [p.type, p.value]));
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
}
export function shouldSkipScheduledUpdate(data, now = new Date()) {
  const last = data?.province?.last_pp_update_at;
  if (typeof last !== 'string' || !last) return false;
  const lastMs = Date.parse(last);
  const nowMs = new Date(now).getTime();
  if (!Number.isFinite(lastMs) || !Number.isFinite(nowMs) || lastMs > nowMs) return false;
  const today = parisDay(new Date(nowMs));
  const sunday = today - new Date(today).getUTCDay() * 86400000;
  // Un lancement GitHub retardé après minuit ne refait pas non plus une MAJ
  // déjà publiée le dimanche (ou plus récemment).
  return parisDay(new Date(lastMs)) >= sunday;
}

async function main() {
  const file = resolve(process.argv[2] || 'index.html');
  const dryRun = process.argv.includes('--dry-run');
  const html = await readFile(file, 'utf8');
  if (process.argv.includes('--scheduled-check')) {
    const { data } = parseEmbedded(html);
    console.log('skip=' + shouldSkipScheduledUpdate(data));
    return;
  }
  const result = await updateDocument(html, { email: process.env.FFB_EMAIL, password: process.env.FFB_PASSWORD });
  if (!dryRun) {
    const temp = file + '.pending';
    try { await writeFile(temp, result.html, 'utf8'); await rename(temp, file); }
    catch (e) { await rm(temp, { force: true }); throw e; }
  }
  console.log(`${dryRun ? 'Simulation' : 'Actualisation'} terminée : ${result.count} joueurs / ${result.generated_at}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(e => { console.error('KOTP : ' + (e?.message || String(e))); process.exitCode = 1; });
}