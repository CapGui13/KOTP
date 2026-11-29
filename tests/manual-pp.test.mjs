import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {findRun, extractTimestamp, tokenVisibility, KEY} from '../scripts/manual-pp.mjs';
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

test('configuration séparée, même clé locale et classement sans accès visible', async () => {
  const page=await readFile(new URL('../cfg/index.html',import.meta.url),'utf8');
  const cfg=await readFile(new URL('../scripts/cfg.mjs',import.meta.url),'utf8');
  const main=await readFile(new URL('../scripts/manual-pp.mjs',import.meta.url),'utf8');
  assert.equal(KEY,'kotp.github.actions.token.v1');
  assert.match(page,/type="password"/);
  assert.match(cfg,/localStorage\.setItem\(KEY,candidate\)/);
  assert.match(cfg,/localStorage\.removeItem\(KEY\)/);
  assert.doesNotMatch(main,/kotp-dialog|configuration'\)/);
});
