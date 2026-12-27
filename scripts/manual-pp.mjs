const REPO = 'CapGui13/KOTP';
const WORKFLOW = 'update-pp.yml';
// Pause temporaire demandée : remettre false pour réactiver le bouton MAJ.
const MANUAL_UPDATE_PAUSED = true;
const KEY = 'kotp.github.actions.token.v1';
const API = 'https://api.github.com/repos/' + REPO;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export function findRun(runs, requestId) {
  return runs.find(r => r.event === 'workflow_dispatch' && r.head_branch === 'main' &&
    r.display_title === 'MAJ PP KOTP ' + requestId) || null;
}
export function extractTimestamp(html) {
  const match = html.match(/"last_pp_update_at"\s*:\s*"([^"]+)"/);
  return match && Number.isFinite(Date.parse(match[1])) ? Date.parse(match[1]) : null;
}
export function tokenVisibility(token) {
  return { runHidden: !token };
}
export function describeGitHubError(status, method, path, detail, permissions, remaining, auth) {
  const phase = method === 'POST' && path.endsWith('/dispatches') ? 'Déclenchement' : 'Lecture';
  const safe = value => String(value || '').replaceAll(auth || '\u0000','[masqué]').replace(/(?:github_pat_|gh[pousr]_)[A-Za-z0-9_]+/g,'[masqué]').replace(/[\r\n]/g,' ').slice(0,300);
  let message = phase + ' GitHub : HTTP ' + status;
  if (detail) message += ' — ' + safe(detail);
  if (remaining === '0') message += ' — limite de requêtes atteinte.';
  else if (status === 401 || status === 403) message += ' — vérifie le token, le dépôt KOTP et Actions (lecture et écriture).';
  if (permissions) message += ' Permissions requises : ' + safe(permissions) + '.';
  return message;
}
function mount() {
  const toolbar = document.querySelector('.search-toolbar');
  if (!toolbar) return;
  const root = document.createElement('div');
  root.className = 'kotp-manual';
  root.hidden = true;
  root.innerHTML = `<div class="kotp-view-switch" role="group" aria-label="Affichage du classement" hidden><button type="button" class="kotp-view-toggle kotp-rank-toggle" aria-pressed="true" aria-label="Classement">Classement</button><button type="button" class="kotp-view-toggle kotp-watch-toggle" aria-pressed="false" aria-label="Watchlist">Watchlist <span class="kotp-watch-button-star" aria-hidden="true">★</span></button></div><button type="button" class="kotp-run" disabled hidden>MAJ</button>
    <dialog class="kotp-dialog"><form method="dialog"><h2>Configuration GitHub</h2>
      <p>Token GitHub à accès limité au seul dépôt KOTP (Actions : lecture et écriture). Ne pas utiliser un token général.</p>
      <label>Token <input type="password" autocomplete="off" spellcheck="false" aria-label="Token GitHub"></label>
      <p>Le token est conservé dans ce navigateur pour cette origine. Ne le mémorise pas sur un appareil partagé.</p>
      <div class="kotp-dialog-buttons"><button type="button" class="kotp-save">Enregistrer</button><button type="button" class="kotp-remove">Supprimer le token</button><button value="cancel">Fermer</button></div>
      <p class="kotp-config-status" role="status"></p></form></dialog>`;
  toolbar.append(root);
  const css = document.createElement('style');
  css.textContent = '.kotp-manual{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:1 1 auto;min-width:0;margin-left:auto}.kotp-manual[hidden],.kotp-manual [hidden],.kotp-status[hidden]{display:none!important}.kotp-manual button,.kotp-dialog button{font:inherit;font-size:12px;padding:7px 10px;border:1px solid var(--line);border-radius:5px;background:white;color:var(--navy);cursor:pointer}.kotp-view-switch{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;flex:0 1 232px;min-width:0}.kotp-manual .kotp-view-toggle{min-width:0;min-height:32px;font-weight:800;white-space:nowrap;text-align:center}.kotp-manual .kotp-view-toggle[aria-pressed=true]{background:var(--navy);color:white;border-color:var(--navy)}.kotp-manual .kotp-view-toggle:focus-visible{outline:2px solid #67a4d0;outline-offset:2px}.kotp-watch-button-star{font-size:.9em}.kotp-manual .kotp-run{background:var(--navy);color:white;font-weight:800;flex:0 0 auto;margin-left:auto}.kotp-manual button:disabled,.kotp-dialog button:disabled{opacity:.55;cursor:default}.kotp-manual .kotp-run:disabled{background:#626b78;color:#fff;opacity:1;border-color:#626b78;cursor:not-allowed}.kotp-dialog{max-width:min(440px,calc(100vw - 24px));border:1px solid var(--line);border-radius:8px;padding:20px;color:var(--navy)}.kotp-dialog::backdrop{background:#0007}.kotp-dialog h2{margin-top:0;font-size:18px}.kotp-dialog input{width:100%;margin:7px 0;padding:9px;font:inherit}.kotp-dialog-buttons{display:flex;gap:6px;flex-wrap:wrap}.kotp-status{padding:9px 14px;border-bottom:1px solid var(--line);font-size:13px;color:var(--navy);overflow-wrap:anywhere}.kotp-status progress{width:100%;margin-top:5px}.kotp-status a{color:inherit}@media(max-width:760px){.search-toolbar.kotp-has-token{flex-wrap:wrap}.kotp-manual{margin-left:auto}.kotp-manual button{font-size:11px;padding:6px 8px}.kotp-view-switch{flex-basis:214px;gap:5px}.kotp-manual .kotp-view-toggle{min-height:32px}}';
  document.head.append(css);
  const status = document.createElement('div');
  status.className = 'kotp-status';
  status.hidden = true;
  status.setAttribute('role','status');
  const message = document.createElement('span');
  const progress = document.createElement('progress');
  progress.hidden = true;
  const link = document.createElement('a');
  link.hidden = true; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = ' — Suivre sur GitHub';
  status.append(message, link, progress);
  toolbar.after(status);
  const run = root.querySelector('.kotp-run');
  const switcher = root.querySelector('.kotp-view-switch');
  const ranking = root.querySelector('.kotp-rank-toggle');
  const watch = root.querySelector('.kotp-watch-toggle');
  let watchActive=false;
  function setWatch(active){
    const next=!!(token&&active);
    if(next===watchActive)return;
    watchActive=next;
    ranking.setAttribute('aria-pressed',String(!watchActive));
    watch.setAttribute('aria-pressed',String(watchActive));
    window.dispatchEvent(new CustomEvent('kotp-watchlist-change',{detail:{active:watchActive}}));
  }
  ranking.addEventListener('click',()=>{if(token)setWatch(false);});
  watch.addEventListener('click',()=>{if(token)setWatch(true);});
  const dialog = root.querySelector('dialog');
  document.body.append(dialog);
  const input = dialog.querySelector('input');
  const save = dialog.querySelector('.kotp-save');
  const remove = dialog.querySelector('.kotp-remove');
  const feedback = dialog.querySelector('.kotp-config-status');
  let token = '';
  try { token = localStorage.getItem(KEY) || ''; } catch {}
  let busy = false;
  function show() {
    const visibility = tokenVisibility(token);
    root.hidden = visibility.runHidden;
    run.hidden = visibility.runHidden;
    switcher.hidden=visibility.runHidden;
    toolbar.classList.toggle('kotp-has-token', !visibility.runHidden);
    if(!token&&watchActive)setWatch(false);
    run.disabled = busy || !navigator.onLine || MANUAL_UPDATE_PAUSED;
    run.title = MANUAL_UPDATE_PAUSED ? 'MAJ temporairement désactivée' : navigator.onLine ? '' : 'MAJ impossible hors connexion';
  }
  function report(msg, working = false, url = '') {
    status.hidden = false; message.textContent = msg; progress.hidden = !working;
    link.hidden = !url; if (url) link.href = url; else link.removeAttribute('href');
  }
  async function github(path, auth, options = {}) {
    const response = await fetch(API + path, { ...options, cache:'no-store', redirect:'error',
      headers: { Accept:'application/vnd.github+json', Authorization:'Bearer ' + auth,
        'X-GitHub-Api-Version':'2022-11-28', ...(options.body ? {'Content-Type':'application/json'} : {}) } });
    if (!response.ok) {
      let detail = '';
      try { detail = (await response.json()).message || ''; } catch {}
      throw new Error(describeGitHubError(response.status, options.method || 'GET', path, detail,
        response.headers.get('x-accepted-github-permissions'), response.headers.get('x-ratelimit-remaining'), auth));
    }
    return response.status === 204 ? null : response.json();
  }
  function openConfig() {
    if (busy) return;
    input.value = ''; feedback.textContent = token ? 'Un token est enregistré. Saisis-en un autre pour le remplacer.' : '';
    dialog.showModal();
  }
  dialog.addEventListener('close', () => {
    input.value = '';
    if (location.pathname === '/KOTP/cfg') history.replaceState(history.state, '', '/KOTP/');
  });
  save.addEventListener('click', async () => {
    const candidate = input.value.trim();
    if (!candidate) { feedback.textContent = 'Saisis un token GitHub.'; return; }
    save.disabled = true; remove.disabled = true;
    try {
      await github('/actions/workflows/' + WORKFLOW, candidate);
      localStorage.setItem(KEY,candidate); token = candidate; show(); dialog.close();
    } catch (e) { feedback.textContent = e instanceof Error ? e.message : 'Impossible de vérifier ou conserver le token.'; }
    finally { save.disabled = false; remove.disabled = false; }
  });
  remove.addEventListener('click', () => {
    try { localStorage.removeItem(KEY); token = ''; show(); dialog.close(); status.hidden = true; }
    catch { feedback.textContent = 'Impossible de supprimer le token enregistré.'; }
  });
  window.addEventListener('storage', e => {
    if (e.key === KEY || e.key === null) {
      try { token = localStorage.getItem(KEY) || ''; } catch { token = ''; }
      show();
    }
  });
  window.addEventListener('online', show);
  window.addEventListener('offline', show);
  run.addEventListener('click', async () => {
    if (!token || busy || !navigator.onLine || MANUAL_UPDATE_PAUSED) return;
    busy = true; show();
    const auth = token;
    const requestId = crypto.randomUUID();
    let runUrl = 'https://github.com/' + REPO + '/actions/workflows/' + WORKFLOW;
    // Lire l'horodatage de la page actuelle sans réutiliser les données de l'ancien cache.
    const before = extractTimestamp(document.documentElement.outerHTML);
    try {
      report('Demande de MAJ envoyée à GitHub…', true, runUrl);
      await github('/actions/workflows/' + WORKFLOW + '/dispatches', auth, {
        method:'POST', body:JSON.stringify({ref:'main',inputs:{request_id:requestId}})
      });
      let tracked = null;
      const deadline = Date.now() + 55 * 60 * 1000;
      while (Date.now() < deadline) {
        if (!tracked) {
          const listing = await github('/actions/workflows/' + WORKFLOW + '/runs?event=workflow_dispatch&branch=main&per_page=30',auth);
          tracked = findRun(listing.workflow_runs || [],requestId);
        } else {
          tracked = await github('/actions/runs/' + tracked.id,auth);
        }
        if (tracked) {
          runUrl = 'https://github.com/' + REPO + '/actions/runs/' + tracked.id;
          if (tracked.status === 'completed') {
            if (tracked.conclusion !== 'success') throw new Error('MAJ terminée : ' + tracked.conclusion + '. Consulte le détail GitHub.');
            break;
          }
          report(tracked.status === 'in_progress' ? 'Récupération et contrôle des PP en cours…' : 'MAJ en attente sur GitHub…',true,runUrl);
        } else report('En attente du démarrage sur GitHub…',true,runUrl);
        await sleep(6000);
      }
      if (!tracked || tracked.status !== 'completed') {
        report('Suivi interrompu : vérifie la MAJ sur GitHub.',false,runUrl); return;
      }
      report('PP vérifiés. En attente de la publication du site…',true,runUrl);
      for (let attempt=0;attempt<36;attempt++) {
        const url = new URL('./index.html',location.href); url.searchParams.set('kotpRefresh',String(Date.now()));
        try {
          const response = await fetch(url,{cache:'no-store'});
          const current = response.ok ? extractTimestamp(await response.text()) : null;
          if (current !== null && (before === null || current > before)) {
            report('MAJ publiée. Rechargement du classement…');
            const next = new URL(location.href); next.searchParams.set('kotpRefresh',String(Date.now()));
            location.replace(next.href); return;
          }
        } catch { /* la publication peut être encore indisponible */ }
        await sleep(5000);
      }
      report('Workflow réussi. Publication du site pas encore confirmée ; recharge KOTP plus tard.',false,runUrl);
    } catch (e) {
      report('Suivi MAJ : ' + (e instanceof Error ? e.message : 'erreur inconnue') + ' Vérifie sur GitHub avant de relancer.',false,runUrl);
    } finally { busy = false; show(); }
  });
  show();
  // Accès explicite à la configuration, sans aucun bouton ni lien sur le classement.
  const configUrl = new URL(location.href);
  if (configUrl.searchParams.get('configuration') === '1') {
    history.replaceState(history.state, '', '/KOTP/cfg');
    openConfig();
  }
}
if (typeof document !== 'undefined') mount();
