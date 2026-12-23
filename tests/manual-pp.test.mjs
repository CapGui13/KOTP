import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {findRun, extractTimestamp, tokenVisibility, describeGitHubError} from '../scripts/manual-pp.mjs';
test('identifie uniquement la demande manuelle exacte', () => {
  const runs=[{event:'schedule',head_branch:'main',display_title:'MAJ PP KOTP id'},{event:'workflow_dispatch',head_branch:'other',display_title:'MAJ PP KOTP id'},{event:'workflow_dispatch',head_branch:'main',display_title:'MAJ PP KOTP id',id:42}];
  assert.equal(findRun(runs,'id').id,42);
  assert.equal(findRun(runs,'other'),null);
});
test('date de publication valide uniquement', () => {
  assert.equal(extractTimestamp('{"last_pp_update_at":"2026-11-23T00:08:20.421Z"}'),Date.parse('2026-11-23T00:08:20.421Z'));
  assert.equal(extractTimestamp('{"last_pp_update_at":"invalid"}'),null);
  assert.equal(extractTimestamp(''),null);
});

test('MAJ est masqué sans token et visible avec token', () => {
  assert.deepEqual(tokenVisibility(''), {runHidden:true});
  assert.deepEqual(tokenVisibility('token-test'), {runHidden:false});
});

test('cfg ouvre la fenêtre au-dessus du classement et ne change pas la clé locale', async () => {
  const page=await readFile(new URL('../cfg/index.html',import.meta.url),'utf8');
  const main=await readFile(new URL('../scripts/manual-pp.mjs',import.meta.url),'utf8');
  assert.match(page,/location\.replace\('\/KOTP\/\?configuration=1'\)/);
  assert.match(main,/dialog\.showModal\(\)/);
  assert.match(main,/history\.replaceState\(history\.state, '', '\/KOTP\/cfg'\)/);
  assert.match(main,/history\.replaceState\(history\.state, '', '\/KOTP\/'\)/);
  assert.match(main,/kotp\.github\.actions\.token\.v1/);
  assert.doesNotMatch(main,/kotp-config"|kotp-token-manage/);
});

test('diagnostic 403 distingue le lancement et masque les tokens', () => {
  const msg=describeGitHubError(403,'POST','/actions/workflows/update-pp.yml/dispatches','Resource not accessible by personal access token github_pat_FAKE123','actions=write','10','github_pat_FAKE123');
  assert.match(msg,/Déclenchement GitHub : HTTP 403/);
  assert.match(msg,/Resource not accessible/);
  assert.match(msg,/actions=write/);
  assert.doesNotMatch(msg,/FAKE123/);
});

test('la MAJ est désactivée hors ligne et ne peut pas déclencher une requête',async()=>{
 const main=await readFile(new URL('../scripts/manual-pp.mjs',import.meta.url),'utf8');
 assert.match(main,/run\.disabled = busy \|\| !navigator\.onLine/);
 assert.match(main,/if \(!token \|\| busy \|\| !navigator\.onLine \|\| MANUAL_UPDATE_PAUSED\) return;/);
 assert.match(main,/addEventListener\('online', show\)/);
 assert.match(main,/addEventListener\('offline', show\)/);
});

test('la pause MAJ est active même en ligne',async()=>{const main=await readFile(new URL('../scripts/manual-pp.mjs',import.meta.url),'utf8');assert.match(main,/const MANUAL_UPDATE_PAUSED = true/);assert.match(main,/run\.disabled = busy \|\| !navigator\.onLine \|\| MANUAL_UPDATE_PAUSED/);assert.match(main,/if \(!token \|\| busy \|\| !navigator\.onLine \|\| MANUAL_UPDATE_PAUSED\) return;/);});
