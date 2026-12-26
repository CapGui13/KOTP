import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const page=await readFile(new URL('../index.html',import.meta.url),'utf8');

test('le tri réutilise les lignes et ne retouche le rang que si le critère change',()=>{
 const block=page.slice(page.indexOf('let renderedSortKey=null'),page.indexOf('function render(){'));
 const fixture=ids=>{
  let writes=0,appends=0,fragments=0;
  const rows=ids.map(id=>({dataset:{playerId:String(id)},marker:{id},rank:{html:'old rank',set innerHTML(x){this.html=x;writes++}},querySelector(selector){assert.ok(['td.rank','.mobile-rank'].includes(selector));return this.rank;}}));
  const container={children:[...rows],appendChild(part){this.children=part.children;appends++}};
  const document={createDocumentFragment(){fragments++;return {children:[],appendChild(node){this.children.push(node)}}}};
  const route=new Function('document','rankWithMarker',block+';return {reorderRows,set(key){renderedSortKey=key}};')(document,(r,ranks,key,mobile)=>`rank:${r.person_id}:${ranks.get(r.person_id)}:${key}:${mobile}`);
  return {rows,container,route,stats:()=>({writes,appends,fragments})};
 };
 for(const mobile of [false,true]){
  const f=fixture([1,2,3]),ranks=new Map([[1,1],[2,2],[3,3]]),players=[3,1,2].map(person_id=>({person_id}));
  f.route.set('rank');
  assert.equal(f.route.reorderRows(f.container,players,ranks,'rank',mobile),true);
  assert.deepEqual(f.stats(),{writes:0,appends:1,fragments:1});
  assert.equal(f.container.children[0],f.rows[2]);
  assert.equal(f.container.children[1],f.rows[0]);
  assert.equal(f.container.children[2],f.rows[1]);
  assert.equal(f.container.children[0].marker,f.rows[2].marker);
  f.route.set('rank');assert.equal(f.route.reorderRows(f.container,players.slice().reverse(),ranks,'pp_gained',mobile),true);
  assert.deepEqual(f.stats(),{writes:3,appends:2,fragments:2});
  assert.equal(f.rows[2].rank.html,`rank:3:3:pp_gained:${mobile}`);
  assert.equal(f.route.reorderRows(f.container,players.slice(1),ranks,'rank',mobile),false);
  assert.equal(f.route.reorderRows(f.container,[...players.slice(0,2),{person_id:99}],ranks,'rank',mobile),false);
  assert.deepEqual(f.stats(),{writes:3,appends:2,fragments:2});
 }
});
test('le cache de rang est spécifique au critère et ne dépend pas du filtre ni du sens',()=>{
 const block=page.slice(page.indexOf('const criterionRankCache='),page.indexOf('const criterionLabels='));
 let calls=0;const api=new Function('list','criterionRanks',block+';return cachedCriterionRanks;')([],(_,key)=>{calls++;return new Map([[99,key]])});
 const a=api('rank'),b=api('pp_gained');assert.equal(api('rank'),a);assert.equal(api('pp_gained'),b);assert.equal(calls,2);assert.notEqual(a,b);
});
