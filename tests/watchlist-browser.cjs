'use strict';
// Browser-only local recipe. No network except the loopback server and a synthetic GitHub GET.
// The configured membership is read from the same public snapshot as the ranking.
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),fs=require('node:fs');
const {chromium,devices}=require('playwright');
const root=path.resolve(__dirname,'..');const data=JSON.parse(fs.readFileSync(path.join(root,'index.html'),'utf8').match(/const EMBEDDED_DATA=(.*?);\n/)[1]);
const rows=data.players.filter(p=>p.license_status==='active'&&+p.series_season_id===+data.season.id&&/^1[NPKCT]H?$/.test(p.series)).sort((a,b)=>a.rank-b.rank);
const chosen=data.watchlist;
const watchIds=new Set(chosen.map(Number));assert.equal(watchIds.size,chosen.length);assert.equal(rows.filter(p=>watchIds.has(+p.person_id)).length,chosen.length);
const expected=rows.filter(p=>watchIds.has(+p.person_id)).map(p=>+p.person_id);
const externalPlayers=data.watchlist_external||[],allWatchIds=new Set([...watchIds,...externalPlayers.map(p=>+p.person_id)]);
const collator=new Intl.Collator('fr',{sensitivity:'base',numeric:true});
const watchRows=[...rows.filter(p=>watchIds.has(+p.person_id)),...externalPlayers].sort((a,b)=>b.pp_total-a.pp_total||b.pp_base-a.pp_base||collator.compare(a.first_name+' '+a.last_name,b.first_name+' '+b.last_name));
const watchExpected=watchRows.map(p=>+p.person_id);
assert.equal(new Set(watchExpected).size,expected.length+externalPlayers.length);
const fakeToken='synthetic-recipe-token-only',newToken='synthetic-recipe-token-renewed';
const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://127.0.0.1');if(!u.pathname.startsWith('/KOTP/'))return res.writeHead(404).end();let f=path.resolve(root,decodeURIComponent(u.pathname.slice(6)));if(f!==root&&!f.startsWith(root+path.sep))return res.writeHead(403).end();try{if(fs.statSync(f).isDirectory())f=path.join(f,'index.html');res.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res)}catch{res.writeHead(404).end()}});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const home=`http://127.0.0.1:${server.address().port}/KOTP/`,origin=new URL(home).origin;
 const browser=await chromium.launch({headless:true,...(process.env.PW_EXECUTABLE?{executablePath:process.env.PW_EXECUTABLE}:{}),args:['--no-sandbox']});
 let checks=0;
 function eq(a,b){assert.deepEqual(a,b);checks++}
 function ok(x,msg){assert.ok(x,msg);checks++}
 try{
 const ctx=await browser.newContext({viewport:{width:1366,height:768}});let external=0,errors=[];
 await ctx.route('**/*',r=>{if(new URL(r.request().url()).origin!==origin){external++;return r.abort('blockedbyclient')}return r.continue()});
 await ctx.addInitScript(()=>{const original=window.fetch;window.__mockGitHub=[];window.fetch=async (url,options={})=>{if(String(url).startsWith('https://api.github.com/')){window.__mockGitHub.push(options.method||'GET');if((options.method||'GET')==='GET'&&new URL(url).pathname.endsWith('/actions/workflows/update-pp.yml'))return new Response('{}',{status:200,headers:{'Content-Type':'application/json'}});throw Error('Blocked synthetic API');}return original(url,options);};});
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(home,{waitUntil:'load'});await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
 const button=page.locator('.kotp-watch-toggle'),ranking=page.locator('.kotp-rank-toggle'),run=page.locator('.kotp-run');
 const toggle=async()=>{if(await button.getAttribute('aria-pressed')==='true')await ranking.click();else await button.click();};
 const desktopIds=()=>page.locator('#ranking tbody a').evaluateAll(as=>as.map(a=>+a.href.match(/players\/(\d+)#history/)[1]));
 const mobileIds=()=>page.locator('.mobile-player a').evaluateAll(as=>as.map(a=>+a.href.match(/players\/(\d+)#history/)[1]));
 const starIds=()=>page.locator('.watchlist-star').evaluateAll(es=>es.map(e=>Number(e.closest('[data-player-id]').dataset.playerId)));
 const marksBeforeRank=()=>page.locator('.updated-today').evaluateAll(es=>es.every(e=>{const slot=e.closest('.rank-status'),value=slot?.nextElementSibling;return value?.classList.contains('rank-value')&&e.getBoundingClientRect().right<=value.getBoundingClientRect().left+1&&Math.abs(e.getBoundingClientRect().left-slot.getBoundingClientRect().left+3)<1;}));
 const marksHiddenInDualRanks=()=>page.locator('.updated-today').evaluateAll(es=>es.length>0&&es.every(e=>{const slot=e.closest('.rank-status'),line=slot?.parentElement,value=slot?.nextElementSibling;return !!slot&&value?.classList.contains('rank-value')&&getComputedStyle(slot).display==='none'&&slot.getClientRects().length===0&&Math.abs(line.getBoundingClientRect().width-value.getBoundingClientRect().width)<1;}));
 const starsAfterSeries=()=>page.locator('.watchlist-star').evaluateAll(es=>es.every(e=>{const preceding=e.closest('.watchlist-star-slot')?.previousElementSibling;return preceding?.classList.contains('iv-badge')&&e.getBoundingClientRect().left>=preceding.getBoundingClientRect().right-1;}));
 eq(await page.locator('#ranking tbody tr').count(),rows.length);ok(await button.isHidden(),'public Watchlist hidden');ok(await ranking.isHidden(),'public Classement control hidden');eq(await starIds(),[]);eq(await page.locator('.updated-today').count(),0);
 await page.goto(home+'cfg/',{waitUntil:'load'});await page.locator('.kotp-dialog[open]').waitFor();await page.getByLabel('Token GitHub').fill(fakeToken);await page.getByRole('button',{name:'Enregistrer'}).click();await page.locator('.kotp-dialog[open]').waitFor({state:'hidden'});
 await button.waitFor({state:'visible'});eq(await button.getAttribute('aria-pressed'),'false');eq(await ranking.getAttribute('aria-pressed'),'true');eq(await desktopIds(),rows.map(x=>+x.person_id));eq(await starIds(),expected);ok(await starsAfterSeries(),'stars after series on desktop');ok(await marksBeforeRank(),'checks shifted before ranks on desktop');
 const fullMarkers=await page.locator('.updated-today').count();
 // The sorted row and verification icon remain the same DOM nodes, including
 // when criterion rank and general rank are both shown.
 await page.evaluate(()=>{window.__sortRow=document.querySelector('#ranking tbody tr');window.__sortMarker=document.querySelector('.updated-today');});
 await page.locator('thead th[data-key="ic"]').click();eq((await starIds()).sort((a,b)=>a-b),[...expected].sort((a,b)=>a-b));eq(await page.locator('.updated-today').count(),fullMarkers);ok(await marksHiddenInDualRanks(),'dual-ranks checks hidden without reserving rank space');ok(await page.evaluate(()=>window.__sortRow.isConnected&&window.__sortMarker.isConnected),'row and existing marker reused');
 await page.locator('thead th[data-key="rank"]').click();eq(await desktopIds(),rows.map(x=>+x.person_id));eq(await starIds(),expected);ok(await marksBeforeRank(),'checks restored after returning to general rank');ok(await page.evaluate(()=>window.__sortRow.isConnected&&window.__sortMarker.isConnected),'row and existing marker retained after returning to general rank');
 await toggle();eq(await button.getAttribute('aria-pressed'),'true');eq(await desktopIds(),watchExpected);eq(await ranking.getAttribute('aria-pressed'),'false');eq((await ranking.textContent()).trim(),'Classement');eq(await starIds(),[]);
 const markerRows=()=>page.locator('.external-marker').evaluateAll(es=>es.map(e=>({id:Number(e.closest('[data-player-id]').dataset.playerId),after:e.previousElementSibling?.classList.contains('iv-badge'),label:e.title})));
 eq((await markerRows()).map(e=>e.id).sort((a,b)=>a-b),externalPlayers.map(p=>p.person_id).sort((a,b)=>a-b));ok((await markerRows()).every(e=>e.after&&e.label==='Hors Provence'),'external badges after series');ok(await page.locator('#externalLegend').isVisible());
 const rankBefore=await page.locator('#ranking tbody td.rank').allTextContents();eq(rankBefore,watchRows.map(p=>p.external_provence?'—':String(p.rank)));
 await page.locator('#playerSearch').fill(rows.find(x=>watchIds.has(+x.person_id)).last_name);let searched=await desktopIds();ok(searched.length>=1&&searched.every(x=>allWatchIds.has(x)));await page.locator('#playerSearch').fill('not-a-player-in-browser-test');eq(await desktopIds(),[]);await page.locator('#playerSearch').fill('');eq(await desktopIds(),watchExpected);
 await page.locator('thead th[data-key="ic"]').click();ok((await desktopIds()).every(x=>allWatchIds.has(x)));await page.locator('thead th[data-key="rank"]').click();eq(await desktopIds(),watchExpected);
 await toggle();eq(await desktopIds(),rows.map(p=>+p.person_id));eq(await ranking.getAttribute('aria-pressed'),'true');eq((await button.textContent()).trim(),'Watchlist ★');await toggle();eq(await desktopIds(),watchExpected);
 for(const width of [430,390,360,320]){await page.setViewportSize({width,height:844});eq(await mobileIds(),watchExpected);eq(await page.locator('.external-marker').count(),externalPlayers.length);eq(await starIds(),[]);ok(await marksBeforeRank(),'checks before ranks on mobile '+width);ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no page overflow '+width);ok(await button.isVisible());for(const key of ['ic','pp_gained','peak_pp','rank']){await page.locator('#mobileSort').selectOption(key);ok((await mobileIds()).every(x=>allWatchIds.has(x)));ok(key==='rank'?await marksBeforeRank():await marksHiddenInDualRanks(),'correct check visibility on mobile '+width+' '+key);ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));} }
 // Toggling must never move the button or the first surviving player on-screen.
 // Deep mobile positions use window scroll, desktop uses the table's own scroll.
 const scrollState=()=>page.evaluate(()=>{
  const mobile=innerWidth<=760,s=document.querySelector('.table-scroll'),toolbar=document.querySelector('.search-toolbar'),b=document.querySelector('.kotp-watch-toggle');
  const cut=mobile?Math.max(0,toolbar.getBoundingClientRect().bottom):document.querySelector('#ranking thead').getBoundingClientRect().bottom;
  const rows=[...document.querySelectorAll(mobile?'#mobileRanking [data-player-id]':'#ranking tbody [data-player-id]')];
  const first=rows.find(r=>r.getBoundingClientRect().bottom>cut+1),rect=b.getBoundingClientRect();
  return {id:first?.dataset.playerId,y:first?.getBoundingClientRect().top-cut,scroll:mobile?window.scrollY:s.scrollTop,left:mobile?window.scrollX:s.scrollLeft,x:rect.x,buttonY:rect.y,width:rect.width,height:toolbar.getBoundingClientRect().height};
 });
 const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const close=(a,b,msg)=>ok(Math.abs(a-b)<=1.5,msg);
 for(const [width,height] of [[320,568],[375,667],[390,844],[844,390],[820,768],[1366,768]]){
  await page.setViewportSize({width,height});if(await button.getAttribute('aria-pressed')!=='true')await toggle();
  await page.evaluate(()=>{if(innerWidth<=760)window.scrollTo(0,0);else document.querySelector('.table-scroll').scrollTo(0,0)});await settle();
  const controls=await page.evaluate(()=>{
   const r=s=>{const el=document.querySelector(s),b=el.getBoundingClientRect(),c=getComputedStyle(el);return {x:b.x,y:b.y,right:b.right,width:b.width,height:b.height,color:c.color,bg:c.backgroundColor,pressed:el.getAttribute('aria-pressed')};};
   return {full:r('.kotp-rank-toggle'),watch:r('.kotp-watch-toggle'),run:r('.kotp-run'),bar:r('.search-toolbar'),overflow:document.documentElement.scrollWidth>innerWidth};
  });
  close(controls.full.width,controls.watch.width,'equal button width '+width);close(controls.full.height,controls.watch.height,'equal height '+width);close(controls.full.y,controls.watch.y,'same line '+width);
  ok(controls.full.right<=controls.watch.x+1,'Classement precedes Watchlist '+width);ok(controls.watch.right<=controls.run.x+1,'MAJ right '+width);ok(controls.bar.right-controls.run.right<=16,'MAJ at right edge '+width);ok(!controls.overflow,'no overflow '+width);
  eq(controls.full.pressed,'false');eq(controls.watch.pressed,'true');eq(controls.full.bg,controls.watch.color);eq(controls.watch.bg,controls.full.color);
  const sameView=await scrollState(),sameIds=width<=760?await mobileIds():await desktopIds();
  await button.click();await settle();const unchanged=await scrollState();
  eq(unchanged.id,sameView.id);close(unchanged.y,sameView.y,'active Watchlist no jump '+width);close(unchanged.scroll,sameView.scroll,'active Watchlist no movement '+width);eq(width<=760?await mobileIds():await desktopIds(),sameIds);
  const topWatch=await scrollState();await toggle();await settle();let full=await scrollState();eq(await page.locator('.external-marker').count(),0);ok(await page.locator('#externalLegend').isHidden());eq((await starIds()).sort((a,b)=>a-b),[...expected].sort((a,b)=>a-b));ok(await marksBeforeRank(),'checks shifted before ranks '+width);ok(await starsAfterSeries(),'stars after series '+width);
  close(full.scroll,topWatch.scroll,'top scroll unchanged '+width);close(full.x,topWatch.x,'button x unchanged '+width);close(full.width,topWatch.width,'button width unchanged '+width);close(full.height,topWatch.height,'toolbar height unchanged '+width);close(full.buttonY,topWatch.buttonY,'button y unchanged '+width);
  const activeFull=await scrollState();await ranking.click();await settle();const noChange=await scrollState();eq(noChange.id,activeFull.id);close(noChange.scroll,activeFull.scroll,'active Classement no jump '+width);
  await toggle();await settle();
  await page.evaluate(()=>{if(innerWidth<=760)scrollTo(0,2400);else document.querySelector('.table-scroll').scrollTo(70,1500)});await settle();
  const before=await scrollState();
  const externalFirst=externalPlayers.some(p=>String(p.person_id)===before.id);
  const anchor=externalFirst?await page.evaluate(()=>{
   const mobile=innerWidth<=760,cut=mobile?Math.max(0,document.querySelector('.search-toolbar').getBoundingClientRect().bottom):document.querySelector('#ranking thead').getBoundingClientRect().bottom;
   const rows=[...document.querySelectorAll(mobile?'#mobileRanking [data-player-id]':'#ranking tbody [data-player-id]')];
   const r=rows.find(r=>r.getBoundingClientRect().bottom>cut+1&&!r.querySelector('.external-marker'));
   return {id:r?.dataset.playerId,y:r?.getBoundingClientRect().top-cut};
  }):before;
  await toggle();await settle();full=await scrollState();
  if(!externalFirst){eq(full.id,before.id);close(full.y,before.y,'same player pixel offset '+width);}else{ok(!externalPlayers.some(p=>String(p.person_id)===full.id),'external row never appears in ranking after toggle');ok(await page.locator('[data-player-id="'+anchor.id+'"]').count()===1,'nearest regional anchor persists');}
  close(full.left,before.left,'horizontal scroll preserved '+width);close(full.x,before.x,'button x unchanged deep '+width);close(full.buttonY,before.buttonY,'button y unchanged deep '+width);
  await toggle();await settle();const again=await scrollState();if(!externalFirst){eq(again.id,before.id);close(again.y,before.y,'same player round trip '+width);}else{ok(allWatchIds.has(Number(again.id)),'watchlist still anchored after external row fallback');}close(again.left,before.left,'horizontal scroll round trip '+width);
 }
 await page.setViewportSize({width:320,height:844});
 await page.evaluate(()=>window.scrollTo(0,0));await settle();
 await ctx.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await button.waitFor({state:'visible'});eq(await button.getAttribute('aria-pressed'),'false');eq(await mobileIds(),rows.map(p=>+p.person_id));await toggle();eq(await mobileIds(),watchExpected);
 await ctx.setOffline(false);const other=await ctx.newPage();await other.goto(home+'cfg/',{waitUntil:'load'});await other.locator('.kotp-dialog[open]').waitFor();await other.getByRole('button',{name:'Supprimer le token'}).click();await button.waitFor({state:'hidden'});ok(await ranking.isHidden(),'ranking hidden on token removal');eq(await page.locator('.mobile-player').count(),rows.length);eq(await page.locator('.mobile-player a').count(),0);eq(await starIds(),[]);eq(await page.locator('.updated-today').count(),0);
 await other.goto(home+'cfg/',{waitUntil:'load'});await other.getByLabel('Token GitHub').fill(newToken);await other.getByRole('button',{name:'Enregistrer'}).click();await button.waitFor({state:'visible'});eq(await button.getAttribute('aria-pressed'),'false');await toggle();eq(await mobileIds(),watchExpected);
 eq(external,0);eq(errors,[]);await ctx.close();console.log(`PASS watchlist: ${checks} checks, ${chosen.length} configured active IDs, mobile widths + rotation, offline, token removal and re-add, no external traffic.`);
 }finally{await browser.close();server.close()}
})().catch(err=>{console.error(err.message);process.exitCode=1;server.close()});
