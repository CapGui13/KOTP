import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const source=await readFile(new URL('../sw.js',import.meta.url),'utf8');
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const ROOT='https://example.test/KOTP/', modulePath='scripts/manual-pp.mjs';
function fixture(){
 const handlers={},store=new Map(),adds=[],writes=[],network=[];let online=true,reply={ok:true,status:200,clone(){return this}},quota=false;
 const absolute=r=>new URL(typeof r==='string'?r:r.url,ROOT).href;
 const cache={async addAll(paths){for(const p of paths){adds.push(p);store.set(absolute(p),{cached:p})}},async put(r,v){if(quota)throw Error('quota');writes.push(absolute(r));store.set(absolute(r),v)},async match(r){return store.get(absolute(r))}};
 const ctx={URL,Set,self:{registration:{scope:ROOT},location:{origin:new URL(ROOT).origin},addEventListener:(n,f)=>handlers[n]=f,skipWaiting:async()=>{}},caches:{open:async()=>cache},fetch:async r=>{network.push(absolute(r));if(!online)throw Error('offline');return reply},Response:{error:()=>({error:true}),redirect:url=>({redirect:url})}};
 runInNewContext(source,ctx);
 const fetch=(path,mode='same-origin')=>{let result;handlers.fetch({request:{method:'GET',mode,url:new URL(path,ROOT).href},respondWith:p=>result=p});return result};
 return {adds,writes,network,store,fetch,install:()=>{let p;handlers.install({waitUntil:x=>p=x});return p},offline:()=>online=false,online:()=>online=true,setReply:v=>reply=v,quota:()=>quota=true};
}
test('installation précharge exactement le module public annoncé par le HTML',async()=>{const f=fixture();await f.install();const module=html.match(/src="\.\/(scripts\/manual-pp\.mjs\?v=\d+)"/)[1];assert.ok(f.adds.includes('./'+module));assert.ok(f.store.has(ROOT+module));assert.equal(f.adds.filter(x=>x.includes('manual-pp')).length,1);assert.ok(!f.adds.some(x=>x.includes('cfg')))});
test('module hors ligne : version exacte et jamais de substitution ancienne',async()=>{const f=fixture();await f.install();const current=f.adds.find(x=>x.includes('manual-pp')).replace('./','');f.offline();assert.equal((await f.fetch(current)).cached,'./'+current);assert.deepEqual(await f.fetch(modulePath+'?v=999'),{error:true});assert.equal(f.writes.length,0)});
test('module réseau prioritaire, réponse fraîche malgré quota et erreur 404 non masquée',async()=>{const f=fixture();await f.install();const current=f.adds.find(x=>x.includes('manual-pp'));f.quota();const response={ok:true,status:200,clone(){return this}};f.setReply(response);assert.equal(await f.fetch(current),response);f.setReply({ok:false,status:404});assert.equal((await f.fetch(current)).status,404);f.setReply({ok:false,status:503});assert.equal((await f.fetch(current)).cached,current)});
test('configuration explicite hors ligne sans contamination du cache principal',async()=>{const f=fixture();await f.install();await f.fetch('?configuration=1','navigate');assert.equal(f.writes.length,0);f.offline();assert.equal((await f.fetch('cfg/','navigate')).redirect,ROOT+'?configuration=1');assert.equal((await f.fetch('cfg','navigate')).redirect,ROOT+'?configuration=1');assert.equal((await f.fetch('?configuration=1','navigate')).cached,'./');assert.equal(f.writes.length,0)});
