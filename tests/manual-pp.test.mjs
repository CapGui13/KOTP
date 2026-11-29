import test from 'node:test';
import assert from 'node:assert/strict';
import {findRun, extractTimestamp, tokenVisibility} from '../scripts/manual-pp.mjs';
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

test('Configuration et MAJ sont mutuellement exclusives', () => {
  assert.deepEqual(tokenVisibility(''), {configHidden:false,runHidden:true,manageHidden:true});
  assert.deepEqual(tokenVisibility('token-test'), {configHidden:true,runHidden:false,manageHidden:false});
});
