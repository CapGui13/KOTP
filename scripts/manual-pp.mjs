const REPO = 'CapGui13/KOTP';
const WORKFLOW = 'update-pp.yml';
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
  return { configHidden: Boolean(token), runHidden: !token, manageHidden: !token };
}
function mount() {
  const toolbar = document.querySelector('.search-toolbar');
  if (!toolbar) return;
  const root = document.createElement('div');
  root.className = 'kotp-manual';
  root.innerHTML = `<button type="button" class="kotp-config" aria-label="Configuration du token GitHub" title="Configuration GitHub">Configuration</button>
    <button type="button" class="kotp-run" hidden>MAJ</button>
    <dialog class="kotp-dialog"><form method="dialog"><h2>Configuration GitHub</h2>
      <p>Token GitHub à accès limité au seul dépôt KOTP (Actions : lecture et écriture). Ne pas utiliser un token général.</p>
      <label>Token <input type="password" autocomplete="off" spellcheck="false" aria-label="Token GitHub"></label>
      <p>Le token est conservé dans ce navigateur pour cette origine. Ne le mémorise pas sur un appareil partagé.</p>
      <div class="kotp-dialog-buttons"><button type="button" class="kotp-save">Enregistrer</button><button type="button" class="kotp-remove">Supprimer le token</button><button value="cancel">Fermer</button></div>
      <p class="kotp-config-status" role="status"></p></form></dialog>`;
  toolbar.append(root);
  const manage = document.createElement('a');
  manage.href = '#'; manage.className = 'kotp-token-manage'; manage.textContent = 'Gérer le token'; manage.hidden = true;
  const page = toolbar.closest('main');
  (page || toolbar.parentElement).append(manage);
  const css = document.createElement('style');
  css.textContent = '.kotp-manual{display:flex;align-items:center;gap:8px;flex-shrink:0}.kotp-manual [hidden],.kotp-status[hidden]{display:none!important}.kotp-manual button{font:inherit;font-size:12px;padding:7px 10px;border:1px solid var(--line);border-radius:5px;background:white;color:var(--navy);cursor:pointer}.kotp-manual .kotp-run{background:var(--navy);color:white;font-weight:800}.kotp-manual button:disabled{opacity:.55;cursor:default}.kotp-dialog{max-width:min(440px,calc(100vw - 24px));border:1px solid var(--line);border-radius:8px;padding:20px;color:var(--navy)}.kotp-dialog::backdrop{background:#0007}.kotp-dialog h2{margin-top:0;font-size:18px}.kotp-dialog input{width:100%;margin:7px 0;padding:9px;font:inherit}.kotp-dialog-buttons{display:flex;gap:6px;flex-wrap:wrap}.kotp-status{padding:9px 14px;border-bottom:1px solid var(--line);font-size:13px;color:var(--navy);overflow-wrap:anywhere}.kotp-status progress{width:100%;margin-top:5px}.kotp-status a{color:inherit}.kotp-token-manage{display:block;width:fit-content;margin:12px 0 0 auto;font-size:11px;color:var(--muted);text-decoration:underline;text-underline-offset:2px}.kotp-token-manage[hidden]{display:none!important}.kotp-token-manage[aria-disabled=true]{opacity:.5;pointer-events:none}@media(max-width:760px){.search-toolbar{flex-wrap:wrap}.kotp-manual{margin-left:auto}.kotp-manual button{font-size:11px;padding:6px 8px}}';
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
  const config = root.querySelector('.kotp-config');
  const run = root.querySelector('.kotp-run');
  const dialog = root.querySelector('dialog');
  const input = dialog.querySelector('input');
  const save = dialog.querySelector('.kotp-save');
  const remove = dialog.querySelector('.kotp-remove');
  const feedback = dialog.querySelector('.kotp-config-status');
  let token = '';
  try { token = localStorage.getItem(KEY) || ''; } catch {}
  let busy = false;
  function show() {
    const visibility = tokenVisibility(token);
    config.hidden = visibility.configHidden;
    run.hidden = visibility.runHidden;
    manage.hidden = visibility.manageHidden;
    run.disabled = busy; config.disabled = busy;
    manage.setAttribute('aria-disabled', String(busy));
    manage.tabIndex = busy ? -1 : 0;
  }
  function report(msg, working = false, url = '') {
    status.hidden = false; message.textContent = msg; progress.hidden = !working;
    link.hidden = !url; if (url) link.href = url; else link.removeAttribute('href');
  }
  async function github(path, auth, options = {}) {
    const response = await fetch(API + path, { ...options, cache:'no-store', redirect:'error',
      headers: { Accept:'application/vnd.github+json', Authorization:'Bearer ' + auth,
        'X-GitHub-Api-Version':'2022-11-28', ...(options.body ? {'Content-Type':'application/json'} : {}) } });
    if (!response.ok) throw new Error('GitHub : HTTP ' + response.status +
      (response.status === 401 || response.status === 403 ? ' — vérifie le token et ses permissions.' : ''));
    return response.status === 204 ? null : response.json();
  }
  function openConfig() {
    if (busy) return;
    input.value = ''; feedback.textContent = token ? 'Un token est enregistré. Saisis-en un autre pour le remplacer.' : '';
    dialog.showModal();
  }
  config.addEventListener('click', openConfig);
  manage.addEventListener('click', e => { e.preventDefault(); openConfig(); });
  dialog.addEventListener('close', () => { input.value = ''; });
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
  run.addEventListener('click', async () => {
    if (!token || busy) return;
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
}
if (typeof document !== 'undefined') mount();
