import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const page=await readFile(new URL('../index.html',import.meta.url),'utf8');
const css=page.slice(page.indexOf('<style>'),page.indexOf('</style>'));
test('la colonne rang est stable dans les tris simples et doubles, admin et public',()=>{
 assert.equal([...css.matchAll(/#ranking[^{}]*col:first-child\{([^}]+)\}/g)].length,1);
 assert.match(css,/#ranking col:first-child\{width:62px!important\}/);
 assert.match(page,/<colgroup><col style="width:62px">/);
 assert.match(css,/\.mobile-ranking \.mobile-rank\{flex-basis:54px\}/);
 assert.doesNotMatch(css,/\.mobile-ranking[^{}]*\.dual-ranks[^{}]*\.mobile-rank\{[^}]*flex-basis/);
 assert.doesNotMatch(css,/\.mobile-ranking[^{}]*\.admin-marks[^{}]*\.mobile-rank\{[^}]*flex-basis/);
});
test('la coche disparaît uniquement quand les rangs doubles sont affichés, mais reste en DOM pour revenir au général',()=>{
 assert.match(css,/\.dual-ranks \.rank-status\{display:none\}/);
 assert.match(page,/class="rank-status"\s*>'\+verificationMarker\(r\)/);
 assert.match(page,/classList\.toggle\('dual-ranks',dual\)/);
 assert.match(page,/const value=cell\.querySelector\('\.rank-value'\)\|\|cell;\s*value\.innerHTML=rankHtml/);
 assert.match(page,/function usesDualRanks\(key\)\{return !\['rank','pp_total'\]\.includes\(key\);\}/);
 assert.match(page,/class="rank-general">\('\+general\+'\)<\/span>/);
});
test('en mobile les dates sont à gauche et les deux boutons aux extrémités de leur ligne',()=>{
 assert.match(css,/\.top-pp-update\{grid-column:1\/-1;grid-row:2;display:flex;flex-direction:column;align-items:flex-start;[^}]*text-align:left/);
 assert.match(css,/\.search-toolbar\.kotp-has-token \.search-wrap\{flex:1 0 100%\}/);
 assert.match(css,/\.search-toolbar\.kotp-has-token \.kotp-manual\{flex:1 0 100%;justify-content:space-between;margin-left:0\}/);
});
