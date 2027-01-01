import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import { parseEmbedded, serializeEmbedded, applyGains, updateDocument, makeFfbClient, renewedForSeason, shouldSkipScheduledUpdate, extractSeries, ivWithdrawal } from '../scripts/update-pp.mjs';
const data=()=>({mode:'provence',season:{id:38,label:'2026/2027'},count:2,generated_at:'2026-10-31T20:00:00Z',province:{},players:[
  {person_id:17, first_name:'Zoé',last_name:'Z',pp_base:125,pp_withdrawal:-31,pp_gained:5,pp_total:99,ic:89,rank:2,license_status:'active',series:'1T',series_season_id:38},
  {person_id:18, first_name:'Anne',last_name:'A',pp_base:250,pp_withdrawal:-62,pp_gained:10,pp_total:198,ic:95,rank:1,license_status:'active',series:'1C',series_season_id:38}
]});
const html=()=>`<!doctype html><script>\n/*__RANKING_STALKING_DATA_START__*/\nconst EMBEDDED_DATA=${JSON.stringify(data())};\n/*__RANKING_STALKING_DATA_END__*/\n</script>`;
test('lecture du snapshot du HTML',()=>{assert.equal(parseEmbedded(html()).data.count,2)});
test('calcul bilans, total et rangs sans altérer PP Base',()=>{
 const d=data();applyGains(d,new Map([[17,100],[18,2]]),'2026-11-01T22:59:00.000Z');
 assert.equal(d.players[0].pp_total,194);assert.equal(d.players[0].pp_season,69);assert.equal(d.players[0].rank,1);
 assert.equal(d.players[1].pp_base,250);assert.equal(d.players[1].pp_total,190);assert.equal(d.province.last_pp_update_at,'2026-11-01T22:59:00.000Z');
 assert.equal(d.players[0].pp_history[0].gained,100);
});
test('sérialisation et comptage sans duplication',()=>{const updated=serializeEmbedded(html(),data());assert.equal(parseEmbedded(updated).data.count,2);assert.equal(updated.split('const EMBEDDED_DATA=').length,2)});
test('une saison différente bloque la publication',async()=>{
 await assert.rejects(()=>updateDocument(html(),{api:{currentSeason:async()=>({id:39}),ranking:async()=>({iv:{ppSeason:99}})}}),/Saison FFB différente/);
});
test('une erreur sur un joueur bloque la publication',async()=>{
 await assert.rejects(()=>updateDocument(html(),{api:{currentSeason:async()=>({id:38}),ranking:async pid=> pid===17?{iv:{ppSeason:1}}:({iv:{}})}}),/invalides\/indisponibles/);
});
test('un classement FFB complet peut être publié',async()=>{
 const res=await updateDocument(html(),{api:{currentSeason:async()=>({id:38}),ranking:async pid=>({iv:{ppSeason:pid===17?200:1}})},now:'2026-11-01T22:59:00.000Z'});
 assert.equal(res.count,2);assert.equal(parseEmbedded(res.html).data.players[0].pp_total,294);
});

test('ajustement PP négatif FFB accepté si le total concorde',async()=>{
 const result=await updateDocument(html(),{api:{
   currentSeason:async()=>({id:38}),
   ranking:async pid=>pid===17?{iv:{ppSeason:-4,ppTotal:90}}:{iv:{ppSeason:1,ppTotal:189}}
 }});
 const joueur=parseEmbedded(result.html).data.players.find(p=>p.person_id===17);
 assert.equal(joueur.pp_gained,-4);
 assert.equal(joueur.pp_total,90);
 assert.equal(joueur.pp_season,-35);
});
test('ajustement PP négatif FFB rejeté si le total ne concorde pas',async()=>{
 await assert.rejects(()=>updateDocument(html(),{api:{
   currentSeason:async()=>({id:38}),
   ranking:async pid=>pid===17?{iv:{ppSeason:-4,ppTotal:999}}:{iv:{ppSeason:1,ppTotal:189}}
 }}),/non confirmés par le total FFB/);
});

test('le véritable HTML contient aussi les noms des délimiteurs dans son code',()=>{
 const nested=html()+'<script>const marker=\'/*__RANKING_STALKING_DATA_START__*/\';</script>';
 assert.equal(parseEmbedded(nested).data.count,2);
});
test('la connexion échoue sans clé Firebase injectée par le workflow',async()=>{
  await assert.rejects(()=>makeFfbClient({email:'test@example.fr',password:'simulation',firebaseApiKey:''}),/FFB_FIREBASE_API_KEY/);
});

test('la page publique reste en lecture seule, sans clé ni connexion',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const data=parseEmbedded(html).data;
 assert.equal(data.players.length,data.count);
 assert.ok(data.players.some(p=>p.pp_base===0 && p.license_status==='active' && /^1[NPKCT]H$/.test(p.series)));
 assert.equal(/AIza[0-9A-Za-z_-]{25,}/.test(html),false);
 assert.equal(html.includes('identitytoolkit.googleapis.com'),false);
 assert.equal(html.includes('loginModal'),false);
});

test('licence renouvelée en saison courante : le joueur redevient visible',async()=>{
 const h=html().replace('"license_status":"active"','"license_status":"non_renewed"');
 const res=await updateDocument(h,{api:{
   currentSeason:async()=>({id:38}),
   ranking:async()=>({iv:{ppSeason:4}}),
   registration:async()=>[{seasonId:38,isLicensee:true}]
 }});
 const players=parseEmbedded(res.html).data.players;
 assert.equal(players[0].license_status,'active');
});
test('licence non renouvelée et statut FFB ambigu : rester masqué',async()=>{
 const h=html().replace('"license_status":"active"','"license_status":"non_renewed"');
 const res=await updateDocument(h,{api:{
   currentSeason:async()=>({id:38}),
   ranking:async()=>({iv:{ppSeason:4}}),
   registration:async()=>[{seasonId:37,isLicensee:true},{seasonId:38,isLicensee:false}]
 }});
 assert.equal(parseEmbedded(res.html).data.players[0].license_status,'non_renewed');
 assert.equal(renewedForSeason([{seasonId:38}],38),false);
});
test('erreur de consultation de licence : statut masqué conservé',async()=>{
 const h=html().replace('"license_status":"active"','"license_status":"non_renewed"');
 const res=await updateDocument(h,{api:{
   currentSeason:async()=>({id:38}),
   ranking:async()=>({iv:{ppSeason:4}}),
   registration:async()=>{throw new Error('FFB indisponible')}
 }});
 assert.equal(parseEmbedded(res.html).data.players[0].license_status,'non_renewed');
});

test('les licences non renouvelées ne prennent aucun rang et les rangs visibles se suivent',()=>{
 const d=data();
 d.players[1].license_status='non_renewed';
 applyGains(d,new Map([[17,1],[18,200]]),'2026-11-01T23:00:00.000Z');
 assert.equal(d.players[1].rank,null);
 assert.equal(d.players[0].rank,1);
 assert.equal(d.players.length,2);
});
test('un joueur redevenu actif retrouve un rang au prochain calcul',()=>{
 const d=data();
 d.players[1].license_status='non_renewed';
 applyGains(d,new Map([[17,1],[18,200]]));
 assert.equal(d.players[1].rank,null);
 d.players[1].license_status='active';
 applyGains(d,new Map([[17,1],[18,200]]));
 assert.equal(d.players[1].rank,1);
 assert.equal(d.players[0].rank,2);
});

const lastPP = timestamp => ({province:{last_pp_update_at:timestamp}});
test('MAJ du dimanche réussie : sauter uniquement la prochaine exécution automatique', () => {
  assert.equal(shouldSkipScheduledUpdate(lastPP('2026-11-29T08:00:00Z'),'2026-11-29T19:00:00Z'),true);
  assert.equal(shouldSkipScheduledUpdate(lastPP('2026-11-29T08:00:00Z'),'2026-12-06T19:00:00Z'),false);
});
test('samedi soir et dimanche en heure de Paris : limite hiver', () => {
  assert.equal(shouldSkipScheduledUpdate(lastPP('2026-11-28T22:59:59Z'),'2026-11-29T19:00:00Z'),false);
  assert.equal(shouldSkipScheduledUpdate(lastPP('2026-11-28T23:00:00Z'),'2026-11-29T19:00:00Z'),true);
});
test('limite dimanche en heure d’été', () => {
  assert.equal(shouldSkipScheduledUpdate(lastPP('2026-07-04T21:59:59Z'),'2026-07-05T18:00:00Z'),false);
  assert.equal(shouldSkipScheduledUpdate(lastPP('2026-07-04T22:00:00Z'),'2026-07-05T18:00:00Z'),true);
});
test('workflow retardé au lundi : ne pas refaire les PP déjà publiés dimanche', () => {
  assert.equal(shouldSkipScheduledUpdate(lastPP('2026-11-29T18:00:00Z'),'2026-11-30T00:30:00Z'),true);
  assert.equal(shouldSkipScheduledUpdate(lastPP('2026-11-28T18:00:00Z'),'2026-11-30T00:30:00Z'),false);
});
test('absence de MAJ publiée ou date incohérente : ne pas sauter', () => {
  for (const data of [{},lastPP('invalid'),lastPP('2026-11-29T20:00:00Z'),{generated_at:'2026-11-29T08:00:00Z'}]) {
    assert.equal(shouldSkipScheduledUpdate(data,'2026-11-29T19:00:00Z'),false);
  }
});

test('IV FFB : séries normales et hors quota, indépendantes de l’IC',()=>{
 for (const [iv,series] of [[100,'1N'],[92,'1P'],[84,'1C'],[76,'1K'],[68,'1T'],[72,'1KH'],[60,'2PR'],[20,'NC']]){
   assert.equal(extractSeries({iv:{iv},ic:77}),series);
 }
 assert.equal(extractSeries({iv:{series:'1K'},ic:100}),'1K');
 assert.equal(extractSeries({iv:{ppSeason:15},ic:77}),null);
 assert.equal(extractSeries({ic:100}),null);
});
test('la MAJ conserve les IV connus et enregistre uniquement les séries FFB identifiées',async()=>{
 const h=html();
 const res=await updateDocument(h,{api:{
   currentSeason:async()=>({id:38}),
   ranking:async pid=>pid===17?{iv:{ppSeason:8,iv:76}}:{iv:{ppSeason:2}}
 }});
 const rows=parseEmbedded(res.html).data.players;
 assert.equal(rows.find(p=>p.person_id===17).series,'1K');
 assert.equal(rows.find(p=>p.person_id===17).series_season_id,38);
 assert.equal(rows.find(p=>p.person_id===18).series,'1C');
});
test('IV desktop et mobile : position, pictogramme, absence de classement fictif',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const block=page.slice(page.indexOf('const ivSuits ='),page.indexOf('let historyLinksEnabled'));
 const render=new Function('data',block+'; return ivBadge;')({season:{id:38}});
 const badge=render({series:'1K',series_season_id:38});
 assert.match(badge,/iv-badge iv-k/);
 assert.match(badge,/1<svg/);
 assert.equal(render({ic:77}),'');
 assert.equal(render({series:'1K',series_season_id:37}),'');
 assert.ok(page.includes('class="player-name">${historyName(r,shownName)}</span><span class="player-badges">${ivBadge(r)}${watchlistMarker(r)}'));
 assert.ok(page.includes('class="mobile-club" title="${esc(r.club_name)}">${esc(r.club_name)}</span>${ivBadge(r)}'));
});

test('IV officiel : honoraires à zéro PP admis, non-première série et non-renouvelés masqués',()=>{
 const d=data();d.players[0].pp_base=0;d.players[0].pp_withdrawal=0;d.players[0].series='1TH';d.players[1].series='2PR';applyGains(d,new Map([[17,0],[18,10]]));assert.equal(d.players[0].rank,1);assert.equal(d.players[1].rank,null);d.players[0].license_status='non_renewed';applyGains(d,new Map([[17,0],[18,10]]));assert.equal(d.players[0].rank,null);
});
test('filtre public IV officiel sans minimum de PP',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8');const d=parseEmbedded(page).data;const line=page.split('\n').find(l=>l.startsWith('const list = data.players.filter('));const list=new Function('data','clubNames',line+';return list;')(d,new Map());assert.equal(list.length,d.players.filter(p=>p.license_status==='active'&&Number(p.series_season_id)===Number(d.season.id)&&/^1[NPKCT]H?$/.test(p.series)).length);assert.ok(list.some(p=>p.pp_base===0));assert.ok(list.every(p=>/^1[NPKCT]H?$/.test(p.series)));assert.ok(!list.some(p=>p.license_status!=='active'));
});

test('Double rang : critère puis général, indépendant de la recherche et du sens du tri',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const block=page.slice(page.indexOf('const baseComparator='),page.indexOf('const ivSuits ='));
 const {criterionRanks,rankHtml,compareBy}=new Function('collator','displayName','num','esc','sortKey','sortDir',block+';return {criterionRanks,rankHtml,compareBy};')(new Intl.Collator('fr'),r=>r.first_name,String,String,'pp_gained',1);
 const rows=[{person_id:1,rank:1,pp_total:1000,pp_base:900,pp_gained:8,first_name:'A'},{person_id:2,rank:2,pp_total:950,pp_base:800,pp_gained:40,first_name:'B'},{person_id:3,rank:3,pp_total:900,pp_base:700,pp_gained:40,first_name:'C'}];
 const ranks=criterionRanks(rows,'pp_gained');
 assert.deepEqual([...ranks.entries()],[[2,1],[3,2],[1,3]]);
 assert.match(rankHtml(rows[1],ranks,'pp_gained'),/rank-criterion">1<\/span><span class="rank-general">\(2\)/);
 assert.match(rankHtml(rows[1],ranks,'pp_gained',true),/rank-general">\(2\)/);
 assert.equal(rankHtml(rows[1],ranks,'pp_total'),'2');
 assert.equal(rankHtml(rows[1],ranks,'rank',true),'2.');
 assert.ok(compareBy(rows[0],rows[1],'pp_gained',1)<0);
 assert.ok(page.includes('cachedCriterionRanks(sortKey)'));
 assert.ok(page.includes('ordered.map(r=>rowHtml(r,ranks))'));
 assert.ok(page.includes('ordered.map(r=>mobileRowHtml(r,ranks))'));
});

test('Peak PP : classement de carrière, zéro valide, données absentes en dernier',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const block=page.slice(page.indexOf('const baseComparator='),page.indexOf('const ivSuits ='));
 const {criterionRanks,rankHtml,compareBy,knownPeak}=new Function('collator','displayName','num','esc','sortKey','sortDir',block+';return {criterionRanks,rankHtml,compareBy,knownPeak};')(new Intl.Collator('fr'),r=>r.first_name,String,String,'peak_pp',-1);
 const rows=[{person_id:1,rank:1,pp_total:1000,peak_pp:1000,first_name:'A'},{person_id:2,rank:2,pp_total:900,peak_pp:2000,first_name:'B'},{person_id:3,rank:3,pp_total:0,peak_pp:0,first_name:'C'},{person_id:4,rank:4,peak_pp:null,first_name:'D'}];
 const ranks=criterionRanks(rows,'peak_pp');
 assert.deepEqual([...ranks.entries()],[[2,1],[1,2],[3,3]]);
 assert.match(rankHtml(rows[1],ranks,'peak_pp'),/rank-criterion">1<\/span><span class="rank-general">\(2\)/);
 assert.ok(knownPeak(rows[2]));
 assert.ok(!knownPeak(rows[3]));
 assert.equal(compareBy(rows[3],rows[2],'peak_pp',1),1);
 assert.equal(compareBy(rows[3],rows[2],'peak_pp',-1),1);
 assert.ok(page.includes('data-key="peak_pp"'));
 assert.ok(page.includes('value="peak_pp"'));
 assert.ok(page.includes("!['rank','ic','pp_gained','peak_pp'].includes(sortKey)"));
 assert.ok(page.includes('class="peak-cell"'));
 assert.ok(page.includes('class="mobile-peak"'));
});

test('Étoile Peak PP : égalité avec PP Base ou PP Total et historique carrière vérifié',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const block=page.slice(page.indexOf('const baseComparator='),page.indexOf('const ivSuits ='));
 const {isAtCareerPeak,peakHtml}=new Function('collator','displayName','num','esc','sortKey','sortDir',block+';return {isAtCareerPeak,peakHtml};')(new Intl.Collator('fr'),r=>r.first_name,String,String,'peak_pp',-1);
 const r={peak_pp:100,pp_base:100,peak_pp_history_complete:true,peak_pp_history_through_season_id:38};
 assert.ok(isAtCareerPeak(r,38));
 assert.ok(!isAtCareerPeak(r,39));
 assert.ok(!isAtCareerPeak({...r,peak_pp_history_complete:false},38));
 assert.ok(!isAtCareerPeak({...r,pp_base:99},38));
 assert.ok(isAtCareerPeak({...r,pp_base:99,pp_total:100},38));
 assert.ok(isAtCareerPeak({...r,pp_total:75},38));
 assert.ok(!isAtCareerPeak({...r,pp_base:99,pp_total:98},38));
 assert.ok(!isAtCareerPeak({...r,pp_base:null,pp_total:null,peak_pp:0},38));
 assert.match(peakHtml({...r,pp_base:99,pp_total:100},38),/peak-best-star.*★/);
 assert.ok(!isAtCareerPeak({...r,pp_base:null,peak_pp:0},38));
 assert.ok(isAtCareerPeak({...r,pp_base:0,peak_pp:0},38));
 assert.match(peakHtml(r,38),/peak-best-star.*★/);
 assert.doesNotMatch(peakHtml({...r,pp_base:99},38),/★/);
 assert.ok(page.includes('class="peak-cell">\${peakHtml(r,data.season.id)}'));
 assert.ok(page.includes('class="mobile-peak">Peak PP <b>\${peakHtml(r,data.season.id)}'));
});

 test('Liens historiques FFB réservés au mode admin',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const block=page.slice(page.indexOf('let historyLinksEnabled='),page.indexOf('function rowHtml'));
 const render=new Function(block+';return (enabled,r)=>{historyLinksEnabled=enabled;return historyName(r,"Cabanes");};')();
 assert.equal(render(false,{person_id:8003}),'Cabanes');
 assert.match(render(true,{person_id:8003}),/https:\/\/www\.ffbridge\.fr\/admin\/5401200\/directories\/players\/8003#history/);
 assert.equal(render(true,{person_id:'invalid'}),'Cabanes');
 assert.ok(page.includes('class="mobile-name-text" title="${esc(displayName(r))}">${historyName(r,shownName)}'));
 });

test('barème IV et arrondi fédéral',()=>{
 for(const [b,w] of [[0,0],[999,-249],[1000,-250],[1018,-254],[1144,-290],[1966,-538],[2000,-550],[2712,-794],[3825,-1226],[5000,-1750],[6000,-2100]]) assert.equal(ivWithdrawal(b),w);
 const d=data();d.players[0].pp_withdrawal=-1;applyGains(d,new Map([[17,10],[18,10]]));assert.equal(d.players[0].pp_withdrawal,-31);assert.equal(d.players[0].pp_total,104);
});
test('total officiel positif incohérent bloque la publication',async()=>{
 await assert.rejects(()=>updateDocument(html(),{api:{currentSeason:async()=>({id:38}),ranking:async()=>({iv:{ppSeason:10,ppTotal:999}})}}),/non confirmés par le total FFB/);
});

test('Intégrité du classement publié : identifiants, barème, totaux, historiques et rangs',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const {data:d}=parseEmbedded(page);
 const sid=Number(d.season.id);
 assert.equal(d.count,d.players.length);
 assert.equal(new Set(d.players.map(p=>Number(p.person_id))).size,d.players.length);
 const collator=new Intl.Collator('fr',{sensitivity:'base',numeric:true});
 const name=p=>`${p.first_name||''} ${p.last_name||''}`.trim();
 const sorted=[...d.players].sort((a,b)=>b.pp_total-a.pp_total||b.pp_base-a.pp_base||collator.compare(name(a),name(b)));
 let rank=0;
 for(const p of sorted){
   const id=String(p.person_id);
   for(const k of ['pp_base','pp_withdrawal','pp_gained','pp_total','pp_season']) assert.ok(Number.isSafeInteger(p[k]),id+' '+k);
   assert.equal(p.pp_withdrawal,ivWithdrawal(p.pp_base),id+' abattement');
   assert.equal(p.pp_total,p.pp_base+p.pp_withdrawal+p.pp_gained,id+' total');
   assert.equal(p.pp_season,p.pp_withdrawal+p.pp_gained,id+' solde');
   const h=p.pp_history.filter(h=>Number(h.season_id)===sid);
   assert.equal(h.length,1,id+' historique saison');
   assert.deepEqual([h[0].pp,h[0].withdrawal,h[0].gained,h[0].total,h[0].missing],[p.pp_base,p.pp_withdrawal,p.pp_gained,p.pp_total,false],id+' historique');
   const active=p.license_status==='active'&&Number(p.series_season_id)===sid&&/^1[NPKCT]H?$/.test(p.series);
   assert.equal(p.rank,active?++rank:null,id+' rang');
 }
 assert.equal(d.province.active_count,rank);
});

test('Le classement distingue la date globale et la date partielle',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.match(page,/last_partial_pp_update_at/);
 assert.match(page,/MAJ globale : /);
 assert.match(page,/MAJ partielle : /);
 assert.match(page,/Date\.parse\(partialAt\)>Date\.parse\(globalAt\)/);
});
test('Le cache de navigation ne masque pas une réponse réseau valide',async()=>{
 const source=await readFile(new URL('../sw.js',import.meta.url),'utf8');
 const {runInNewContext}=await import('node:vm');
 const handlers={};let response;let fail=false;
 const saved={offline:true};
 const cache={put:async()=>{throw Error('quota')},match:async()=>saved};
 runInNewContext(source,{URL,Set,self:{registration:{scope:'https://example.test/KOTP/'},location:{origin:'https://example.test'},addEventListener:(n,f)=>handlers[n]=f},caches:{open:async()=>cache},fetch:async()=>{if(fail)throw Error('offline');return response},Response:{error:()=>({error:true})}});
 const navigate=()=>{let result;handlers.fetch({request:{method:'GET',mode:'navigate',url:'https://example.test/KOTP/'},respondWith:p=>result=p});return result};
 response={ok:true,clone:()=>({})};assert.equal(await navigate(),response);
 response={ok:false,status:503};assert.equal(await navigate(),saved);
 response={ok:false,status:404};assert.equal(await navigate(),response);
 fail=true;assert.equal(await navigate(),saved);
});

test('Coche admin : journal persistant entre deux MAJ globales',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const d=parseEmbedded(page).data;
 const block=page.slice(page.indexOf('const ivSuits ='),page.indexOf('function render(){'));
 const make=snapshot=>new Function('data','num','esc','seasonFmt','icClass','totalClass','rankHtml','displayName','peakHtml','sortKey',block+';return {verificationStatus,verificationMarker,row(r,admin,mobile){historyLinksEnabled=admin;return (mobile?mobileRowHtml:rowHtml)(r,new Map())},admin(v){historyLinksEnabled=v},watch(v){watchlistView=v},watchlistMarker};')(snapshot,String,String,String,()=>'',()=>'',r=>String(r.rank),r=>r.first_name+' '+r.last_name,()=>'', 'rank');
 const ids=[392,1838,2318,2919,3652,3941,4323,4402,5404,5806,6241,6890,6979,7032,7033,7210,7280,7439,7748,7749,7909,8003,8044,8389,9346,10483,10488,11060,11466,13587,14173,15501,15533,15535,15536,15727,15733,16195,16216,16237,16710,17021,17347,18972,19137,19158,19195,19213,19225,19316,19368,19372,19397,19444,19446,19485,19647,19704,19818,20539,22012,22059,27361,30648,30855,30918,33323,35134,36153,36625,37548,37577,38922,42566,43053,50918,57919,59004,66626,70658,73576,75595,76742,76746,78218,78555,88594,88655,114173,114509,114703,115205,115461,119108,123129,125199,125203,125240,127871,130921,130962,131073,131691,131715,131785,134019,134049,134252,152815,165183,168123,169121,170033,176097,189957,201825,222888];
 assert.equal(new Set(ids).size,117);
 const reference='2026-12-07T17:53:50.062Z';
 const historical={...structuredClone(d),season:{id:38},province:{last_pp_update_at:reference},players:[...ids,168650,1].map(id=>({person_id:id,first_name:'Prénom',last_name:'Nom',rank:1,license_status:'active',series:'1N',series_season_id:38,club_name:'Club',ic:90,pp_base:100,pp_withdrawal:-25,pp_gained:5,pp_total:80,pp_season:-20}))};
 const ui=make(historical);
 const pp=historical.players.filter(p=>ui.verificationStatus(p)?.kind==='pp');
 const licenses=historical.players.filter(p=>ui.verificationStatus(p)?.kind==='license');
 assert.deepEqual(pp.map(p=>p.person_id),ids);
 assert.deepEqual(licenses.map(p=>p.person_id),[168650]);
 assert.deepEqual(ui.verificationStatus(pp[0]),{day:'2026-12-22',kind:'pp'});
 assert.equal(ui.verificationStatus({...pp[0],series:'2P'}).kind,'pp');
 assert.equal(ui.verificationStatus({...pp[0],series:'invalid'}),null);
 assert.equal(ui.verificationStatus({...pp[0],series_season_id:37}),null);
 assert.equal(ui.verificationStatus({...pp[0],license_status:'not_renewed'}),null);
 ui.admin(true);
 assert.equal(historical.players.filter(p=>ui.verificationMarker(p)).length,118);
 ui.admin(false);
 assert.equal(historical.players.filter(p=>ui.verificationMarker(p)).length,0);
 for(const mobile of [false,true]){
  assert.match(ui.row(pp[0],true,mobile),/class="rank-status"><span class="updated-today" role="img" aria-label="PP vérifiés le 22\/12\/2026"[^]*?<span class="rank-value">1<\/span>/);
  assert.match(ui.row(licenses[0],true,mobile),/aria-label="Licence et fiche vérifiées le 22\/12\/2026"/);
  assert.doesNotMatch(ui.row(pp[0],false,mobile),/class="updated-today"/);
  assert.doesNotMatch(ui.row(historical.players.at(-1),true,mobile),/class="updated-today"/);
 }
 const actualUi=make(d);
 const watchSet=new Set(d.watchlist.map(Number));
 const eligibleWatch=d.players.filter(p=>p.license_status==='active'&&+p.series_season_id===+d.season.id&&/^1[NPKCT]H?$/.test(p.series));
 for(const mobile of [false,true]){
  actualUi.watch(false);
  for(const player of eligibleWatch){
   const publicHtml=actualUi.row(player,false,mobile);assert.doesNotMatch(publicHtml,/class="(?:updated-today|watchlist-star)"/);
   const adminHtml=actualUi.row(player,true,mobile);assert.equal(adminHtml.includes('class="watchlist-star"'),watchSet.has(+player.person_id));
   assert.equal(adminHtml.includes('class="rank-status"><span class="updated-today"'),!!actualUi.verificationStatus(player));
   if(watchSet.has(+player.person_id)){
    assert.match(adminHtml,mobile?/mobile-club-line[^]*?iv-badge[^]*?watchlist-star/:/player-name[^]*?player-badges[^]*?iv-badge[^]*?watchlist-star/);
    actualUi.watch(true);const filtered=actualUi.row(player,true,mobile);assert.doesNotMatch(filtered,/class="watchlist-star"/);assert.match(filtered,/class="watchlist-star-slot">/);actualUi.watch(false);
   }
  }
 }
 const eligible=p=>p.license_status==='active'&&Number(p.series_season_id)===Number(d.season.id)&&/^(?:1[NPKCT]H?|[234](?:PR|[PKCT])H?|2MH|2H|3H|NC)$/.test(String(p.series||''));
 if(Number(d.season.id)===38&&Date.parse(d.province.last_pp_update_at)===Date.parse(reference))assert.deepEqual(d.players.filter(p=>actualUi.verificationStatus(p)).map(p=>p.person_id),d.players.filter(p=>eligible(p)&&[...ids,168650,7296,19119,19160,19313,22533,76725,98484,139874,169872,9222,34535,81504,123262,125454,170204,...[13588,15509,19218,28734,49072,105397,125599,131790,131892,134038,137711,170073,182583,200285],...[15776,53874,131172,119057,19118,73998,123291],...[19521,17469,20823,136386,58138,141015,76623],...[5462,20720,26890,10559,95618,68823,54143,21284,395,19288,43436,17484,8755,186,16343,18139,135394,95100,76747,13392,168531,94785,89475,12981,3619,43233,3308,19472,202141,803,140143,17471,131439,41905,8396,264523,14396,20367]].includes(p.person_id)).map(p=>p.person_id));
 // A partial update does not clear the journal; a new attested global timestamp does.
 historical.province.last_partial_pp_update_at='2026-12-23T09:00:00Z';
 assert.equal(historical.players.filter(p=>ui.verificationStatus(p)).length,118);
 historical.province.last_pp_update_at='2027-01-03T11:00:00Z';
 assert.equal(historical.players.filter(p=>ui.verificationStatus(p)).length,0);
 historical.province.last_pp_update_at=reference;historical.season.id=39;
 assert.equal(historical.players.filter(p=>ui.verificationStatus(p)).length,0);
 const rewritten=serializeEmbedded(page,d);
 assert.equal(rewritten.slice(rewritten.indexOf('let historyLinksEnabled='),rewritten.indexOf('function rowHtml')),page.slice(page.indexOf('let historyLinksEnabled='),page.indexOf('function rowHtml')));
});

test('Lot manuel du 23 décembre : les 38 relevés PP restent cohérents',async()=>{const page=await readFile(new URL('../index.html',import.meta.url),'utf8');const d=parseEmbedded(page).data;const baseline='2026-12-07T17:53:50.062Z';if(Number(d.season.id)!==38||d.province.last_pp_update_at!==baseline)return;const rows=[[5462,368,92,50,326],[20720,412,103,34,343],[26890,394,98,18,314],[10559,307,76,82,313],[95618,364,91,37,310],[68823,388,97,7,298],[54143,375,93,13,295],[21284,355,88,15,282],[395,364,91,0,273],[19288,361,90,0,271],[43436,350,87,11,274],[17484,344,86,12,270],[8755,355,88,0,267],[186,312,78,45,279],[16343,320,80,25,265],[18139,312,78,30,264],[135394,331,82,14,263],[95100,304,76,45,273],[76747,332,83,8,257],[13392,307,76,26,257],[168531,350,87,-6,257],[94785,335,83,0,252],[89475,328,82,4,250],[12981,318,79,11,250],[3619,327,81,0,246],[43233,320,80,6,246],[3308,279,69,36,246],[19472,235,58,64,241],[202141,313,78,0,235],[803,312,78,0,234],[140143,310,77,0,233],[17471,292,73,10,229],[131439,286,71,16,231],[41905,296,74,5,227],[8396,299,74,0,225],[264523,296,74,0,222],[14396,295,73,0,222],[20367,273,68,15,220]];for(const [id,b,w,g,t] of rows){const p=d.players.find(p=>p.person_id===id);assert.deepEqual([p.pp_base,p.pp_withdrawal,p.pp_gained,p.pp_total,p.pp_season],[b,-w,g,t,g-w]);assert.deepEqual(p.pp_history.find(h=>h.season_id===38),{season_id:38,pp:b,withdrawal:-w,gained:g,total:t,missing:false});}const markerLine=page.match(/'2026-12-23':\{season:38,globalAt:[^,]+,pp:(\[[^\]]+\]),license:/);assert(markerLine);assert.deepEqual(JSON.parse(markerLine[1]),[...new Set([...rows.map(r=>r[0]),...[15776,53874,131172,119057,19118,73998,123291],...[19521,17469,20823,136386,58138,141015,76623]])].sort((a,b)=>a-b));});

test('Lot manuel suivant du 23 décembre : les 7 relevés PP restent cohérents',async()=>{const page=await readFile(new URL('../index.html',import.meta.url),'utf8');const d=parseEmbedded(page).data;const baseline='2026-12-07T17:53:50.062Z';if(Number(d.season.id)!==38||d.province.last_pp_update_at!==baseline)return;const rows=[[19521,100,25,44,119],[17469,175,43,4,136],[20823,187,46,13,154],[136386,197,49,14,162],[58138,201,50,24,175],[141015,195,48,21,168],[76623,238,59,26,205]];for(const [id,b,w,g,t] of rows){const p=d.players.find(p=>p.person_id===id);assert.deepEqual([p.pp_base,p.pp_withdrawal,p.pp_gained,p.pp_total,p.pp_season],[b,-w,g,t,g-w]);assert.deepEqual(p.pp_history.find(h=>h.season_id===38),{season_id:38,pp:b,withdrawal:-w,gained:g,total:t,missing:false});}});


test('Lot PP du 23 décembre : sept relevés vérifiés, peak historique Brasseur',async()=>{const page=await readFile(new URL('../index.html',import.meta.url),'utf8');const d=parseEmbedded(page).data;const baseline='2026-12-07T17:53:50.062Z';if(Number(d.season.id)!==38||d.province.last_pp_update_at!==baseline)return;const rows=[[15776,274,68,14,220],[53874,269,67,10,212],[131172,277,69,2,210],[119057,240,60,29,209],[19118,251,62,20,209],[73998,245,61,26,210],[123291,278,69,1,210]];for(const [id,b,w,g,t] of rows){const p=d.players.find(p=>p.person_id===id);assert.deepEqual([p.pp_base,p.pp_withdrawal,p.pp_gained,p.pp_total,p.pp_season],[b,-w,g,t,g-w]);assert.deepEqual(p.pp_history.find(h=>h.season_id===38),{season_id:38,pp:b,withdrawal:-w,gained:g,total:t,missing:false});}const br=d.players.find(p=>p.person_id===31543);assert.equal(br.peak_pp,250);assert.equal(br.peak_pp_season_id,null);});

test('Priorité Peak : records récents devant, Peak décroissant, autres et retour inchangés',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8'),d=parseEmbedded(page).data;
 const block=page.slice(page.indexOf('const baseComparator='),page.indexOf('const ivSuits ='));
 const {compareWithPeakPriority,compareBy,isAtCareerPeak}=new Function('collator','displayName','num','esc','sortKey','sortDir',block+';return {compareWithPeakPriority,compareBy,isAtCareerPeak};')(new Intl.Collator('fr'),r=>`${r.first_name} ${r.last_name}`,String,String,'rank',1);
 const rows=d.players.filter(p=>p.license_status==='active'&&+p.series_season_id===+d.season.id&&/^1[NPKCT]H?$/.test(p.series));
 for(const [key,dir] of [['rank',1],['ic',-1],['peak_pp',1],['pp_gained',-1]]){
  const normal=[...rows].sort((a,b)=>compareBy(a,b,key,dir));
  const expected=[...normal.filter(r=>isAtCareerPeak(r,d.season.id)).sort((a,b)=>compareBy(a,b,'peak_pp',-1)),...normal.filter(r=>!isAtCareerPeak(r,d.season.id))];
  assert.deepEqual([...rows].sort((a,b)=>compareWithPeakPriority(a,b,key,dir,true,d.season.id)),expected);
  assert.deepEqual([...rows].sort((a,b)=>compareWithPeakPriority(a,b,key,dir,false,d.season.id)),normal);
 }
});

// The watchlist is a selection of player IDs, not copied player records.
test('la watchlist est conservée à l’identique par la MAJ PP',async()=>{
 const base=data();base.watchlist=[18];const source=serializeEmbedded(html(),base);
 const res=await updateDocument(source,{api:{currentSeason:async()=>({id:38}),ranking:async()=>({iv:{ppSeason:3}})}});
 assert.deepEqual(parseEmbedded(res.html).data.watchlist,[18]);
});
test('les IDs de watchlist sont valides et uniques dans le snapshot',async()=>{
 const d=parseEmbedded(await readFile(new URL('../index.html',import.meta.url),'utf8')).data;
 const ids=new Set(d.players.map(p=>Number(p.person_id)));
 assert.ok(d.watchlist.length>0);assert.equal(new Set(d.watchlist).size,d.watchlist.length);
 assert.ok(d.watchlist.every(id=>Number.isSafeInteger(id)&&ids.has(id)));
});

test('Lot manuel du 26 décembre : neuf PP confirmés et cochés',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8'),d=parseEmbedded(page).data;
 if(Number(d.season.id)!==38||d.province.last_pp_update_at!=='2026-12-07T17:53:50.062Z')return;
 const rows=[[19313,257,-64,8,201],[139874,205,-51,29,183],[98484,195,-48,7,154],[22533,125,-31,0,94],[19160,318,-79,0,239],[169872,288,-72,0,216],[7296,274,-68,14,220],[19119,277,-69,3,211],[76725,279,-69,0,210]];
 for(const [id,b,w,g,t] of rows){const p=d.players.find(p=>p.person_id===id);assert.deepEqual([p.pp_base,p.pp_withdrawal,p.pp_gained,p.pp_total,p.pp_season],[b,w,g,t,g+w]);}
 const marker=page.match(/'2026-12-26':\{season:38,globalAt:[^,]+,pp:(\[[^\]]+\]),license:/);
 assert(marker);assert.deepEqual(JSON.parse(marker[1]),[7296,19119,19160,19313,22533,76725,98484,139874,169872]);
 const martine=d.players.find(p=>p.person_id===7296);assert.equal(martine.rank,154);assert.equal(martine.peak_pp,415);assert.deepEqual(martine.pp_history.find(h=>h.season_id===38),{season_id:38,pp:274,withdrawal:-68,gained:14,total:220,missing:false});
});

test('Lot manuel du 29 décembre : six fiches, deux gains de 3 PP',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8'),d=parseEmbedded(page).data;
 if(Number(d.season.id)!==38||d.province.last_pp_update_at!=='2026-12-07T17:53:50.062Z')return;
 const rows=[[170204,277,-69,0,208,167],[34535,274,-68,1,207,168],[9222,274,-68,0,206,169],[123262,220,-55,44,209,166],[81504,234,-58,27,203,171],[125454,265,-66,0,199,176]];
 for(const [id,b,w,g,t,r] of rows){
  const p=d.players.find(p=>p.person_id===id);
  assert.deepEqual([p.pp_base,p.pp_withdrawal,p.pp_gained,p.pp_total,p.pp_season,p.rank],[b,w,g,t,w+g,r]);
  assert.deepEqual(p.pp_history.find(h=>h.season_id===38),{season_id:38,pp:b,withdrawal:w,gained:g,total:t,missing:false});
 }
 const marker=page.match(/'2026-12-29':\{season:38,globalAt:[^,]+,pp:(\[[^\]]+\]),license:/);
 assert(marker);assert.deepEqual(JSON.parse(marker[1]),[9222,34535,81504,123262,125454,170204]);
 assert.equal(d.province.last_update_scope.type,'pp-partial');assert.equal(d.count,391);
});

test('Métadonnées du 29 décembre : 49 fiches documentées et trois bilans historiques récupérés',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8'),d=parseEmbedded(page).data;
 if(Number(d.season.id)!==38||d.province.last_pp_update_at!=='2026-12-07T17:53:50.062Z')return;
 assert.equal(d.players.length,391);
 for(const p of d.players){assert.equal(p.metadata_verified,true);assert.ok(['female','male'].includes(p.gender));assert.ok(p.age_category&&p.senior_status);}
 for(const [name,rank,net] of [['DUMON',6,-6],['ISOARD',7,73],['LAUGIER',69,-35]]){const p=d.players.find(p=>p.rank===rank);assert.equal(p.last_name,name);assert.equal(p.previous_season_net,net);const h=p.pp_history.find(h=>h.season_id===37);assert.equal(h.gained+h.withdrawal,net);}
 assert.deepEqual(d.players.filter(p=>p.rank!=null&&p.previous_season_net==null).map(p=>p.person_id),[31543]);
});

test('Bilans historiques PP 2025/2026 : relevés manuels du 29 décembre',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8'),d=parseEmbedded(page).data;
 if(Number(d.season.id)!==38||d.province.last_pp_update_at!=='2026-12-07T17:53:50.062Z')return;
 const rows=[[113137,0,0,0,0],[41730,6,-1,0,5],[19184,9,-2,0,7],[19176,9,-2,0,7],[19531,9,-2,0,7],[8545,15,-3,0,12],[123249,18,-4,0,14],[7911,27,-6,0,21],[37851,33,-8,0,25],[1276,33,-8,0,25],[19022,41,-10,0,31],[50636,45,-11,0,34],[89261,45,-11,0,34],[76739,48,-12,0,36],[20915,48,-12,0,36],[212714,51,-12,0,39],[6915,51,-12,0,39],[6648,64,-16,0,48],[8127,66,-16,0,50],[13496,67,-16,0,51],[19248,114,-28,0,86],[47761,68,-17,0,51],[15495,75,-18,0,57],[19217,81,-20,0,61],[2640,85,-21,0,64],[11670,87,-21,0,66],[24963,88,-22,0,66],[19261,93,-23,0,70],[20713,91,-22,0,69],[37469,97,-24,0,73],[27931,99,-24,0,75],[16358,98,-24,0,74],[7971,114,-28,0,86],[16226,116,-29,0,87],[19686,108,-27,7,88],[37429,136,-34,0,102],[19582,141,-35,0,106],[43283,82,-20,44,106],[54903,134,-33,6,107],[5347,112,-28,13,97],[48083,119,-29,9,99],[13146,127,-31,19,115],[19149,155,-38,0,117],[9365,124,-31,21,114],[139199,159,-39,0,120],[20706,127,-31,27,123],[19521,121,-30,9,100],[16685,111,-27,0,84]];
 for(const [id,b,w,g,t] of rows){const p=d.players.find(p=>p.person_id===id);assert.equal(p.pp_base,t);assert.equal(p.previous_season_net,w+g);assert.equal(p.previous_status,'ok');assert.deepEqual(p.pp_history.filter(h=>h.season_id===37),[{season_id:37,pp:b,withdrawal:w,gained:g,total:t,missing:false}]);assert.equal(b+w+g,t);}
});

test('Lot manuel du 31 décembre : 14 fiches vérifiées et reclassement du gain de 11 PP',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8'),d=parseEmbedded(page).data;
 if(Number(d.season.id)!==38||d.province.last_pp_update_at!=='2026-12-07T17:53:50.062Z')return;
 const rows=[[15509,263,-65,0,198],[125599,229,-57,28,200],[137711,240,-60,7,187],[182583,241,-60,0,181],[28734,197,-49,32,180],[19218,227,-56,0,171],[13588,225,-56,0,169],[200285,181,-45,7,143],[134038,186,-46,0,140],[49072,185,-46,0,139],[131892,167,-41,4,130],[131790,165,-41,0,124],[105397,155,-38,3,120],[170073,129,-32,35,132]];
 for(const [id,b,w,g,t] of rows){
   const p=d.players.find(p=>p.person_id===id);
   assert.deepEqual([p.pp_base,p.pp_withdrawal,p.pp_gained,p.pp_total,p.pp_season],[b,w,g,t,w+g]);
   assert.deepEqual(p.pp_history.filter(h=>h.season_id===38),[{season_id:38,pp:b,withdrawal:w,gained:g,total:t,missing:false}]);
 }
 const marker=page.match(/'2026-12-31':\{season:38,globalAt:'2026-12-07T17:53:50.062Z',pp:(\[[^\]]+\]),license:\[\]\}/);
 assert(marker);assert.deepEqual(JSON.parse(marker[1]),rows.map(r=>r[0]).sort((a,b)=>a-b));
 const c=new Intl.Collator('fr',{sensitivity:'base',numeric:true}),name=p=>[p.first_name,p.last_name].join(' ');
 const ranked=d.players.filter(p=>p.license_status==='active'&&+p.series_season_id===38&&/^1[NPKCT]H?$/.test(p.series)).sort((a,b)=>b.pp_total-a.pp_total||b.pp_base-a.pp_base||c.compare(name(a),name(b)));
 assert.equal(ranked.length,381);ranked.forEach((p,i)=>assert.equal(p.rank,i+1));
 assert.deepEqual(ranked.slice(174,180).map(p=>p.person_id),[125599,125454,15509,11538,125110,19249]);
 assert.equal(d.count,391);assert.equal(d.watchlist.length,70);
 assert.equal(d.province.last_update_scope.type,'pp-partial');
});

test('Hors Provence : six fiches distinctes, données régionales et rangs préservés',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8'),d=parseEmbedded(page).data;
 const external=d.watchlist_external;
 assert.equal(external.length,6);
 assert.equal(new Set(external.map(p=>p.person_id)).size,6);
 for(const p of external){
  assert.ok(p.external_provence);assert.equal(p.rank,null);assert.ok(!d.players.some(r=>r.person_id===p.person_id));
  assert.equal(p.pp_base+p.pp_withdrawal+p.pp_gained,p.pp_total);assert.equal(p.pp_withdrawal+p.pp_gained,p.pp_season);
  assert.ok(p.peak_pp>=p.pp_base&&p.peak_pp>=p.pp_total);
  assert.equal(p.series_season_id,d.season.id);
 }
 const base=data();base.watchlist_external=external;const source=serializeEmbedded(html(),base);
 const res=await updateDocument(source,{api:{currentSeason:async()=>({id:38}),ranking:async()=>({iv:{ppSeason:3}})}});
 assert.deepEqual(parseEmbedded(res.html).data.watchlist_external,external);
});
