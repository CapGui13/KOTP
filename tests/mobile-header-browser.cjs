'use strict';
// Local UI-only viewport recipe; no API/FFB/network calls.
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),fs=require('node:fs');
const {chromium,devices}=require('playwright');
const root=path.resolve(__dirname,'..'),types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://127.0.0.1');if(!u.pathname.startsWith('/KOTP/'))return res.writeHead(404).end();let f=path.resolve(root,decodeURIComponent(u.pathname.slice(6)));if(f!==root&&!f.startsWith(root+path.sep))return res.writeHead(403).end();try{if(fs.statSync(f).isDirectory())f=path.join(f,'index.html');res.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res)}catch{res.writeHead(404).end()}});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const home='http://127.0.0.1:'+server.address().port+'/KOTP/',origin=new URL(home).origin;const browser=await chromium.launch({headless:true,...(process.env.PW_EXECUTABLE?{executablePath:process.env.PW_EXECUTABLE}:{}),args:['--no-sandbox']});
let counts=0;const ok=(b,msg)=>{assert.ok(b,msg);counts++};
try{
for(const admin of [false,true]){const context=await browser.newContext({viewport:{width:1366,height:768},serviceWorkers:'block'});let external=0,errors=[];await context.route('**/*',r=>{if(new URL(r.request().url()).origin!==origin){external++;return r.abort()}return r.continue()});await context.addInitScript(admin=>{if(admin)localStorage.setItem('kotp.github.actions.token.v1','synthetic-header-recipe');},admin);const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(home,{waitUntil:'load'});await page.locator('.kotp-watch-toggle').waitFor({state:admin?'visible':'hidden'});
for(const [width,height] of [[320,568],[375,667],[390,844],[430,932],[1366,768]]){await page.setViewportSize({width,height});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const r=await page.evaluate(()=>{
  const rect=s=>{const n=document.querySelector(s),b=n.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height,right:b.right,bottom:b.bottom,client:n.clientWidth,scroll:n.scrollWidth,text:n.innerText};};
  const brand=rect('.brand'),season=rect('.season-chip'),global=rect('#globalUpdate'),partial=rect('#partialUpdateText'),divider=getComputedStyle(document.querySelector('.pp-date-divider')).display,search=rect('.search-wrap'),watch=rect('.kotp-watch-toggle');return {brand,season,global,partial,divider,search,watch,screenWidth:document.documentElement.scrollWidth,accessible:document.querySelector('.brand').getAttribute('aria-label')};
 });
 ok(r.screenWidth<=width,'page not overflow '+width);ok(r.accessible==='KOTP - King Of The Provence','full accessible title');ok(r.season.text==='2026/2027','season');ok(r.brand.right<=r.season.x,'title does not cover season');ok(r.brand.scroll<=r.brand.client+1,'title not clipped '+width+': '+JSON.stringify(r.brand));
 if(width<=760){ok(Math.abs((r.brand.y+r.brand.height/2)-(r.season.y+r.season.height/2))<2,'title and season centered together');ok(r.season.right>=width-17,'season right');ok(r.global.bottom<=r.partial.y,'dates separate');ok(r.divider==='none','no stray divider on mobile');ok(r.global.y>=r.season.bottom,'updates below headline');if(admin){ok(Math.abs(r.watch.x-r.search.x)<2,'watch left');ok(r.watch.y>=r.search.bottom,'watch below search');let x=r.watch.x,y=r.watch.y;await page.locator('.kotp-watch-toggle').click();await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));const b=await page.locator('.kotp-watch-toggle').boundingBox();ok(Math.abs(b.x-x)<2&&Math.abs(b.y-y)<2,'watch toggle no move');await page.locator('.kotp-watch-toggle').click();}}
 else {ok(Math.abs(r.global.y-r.partial.y)<3,'desktop dates same line');ok(r.divider!=='none','desktop separator retained');ok(r.brand.text==='KOTP - King Of The Provence','desktop title unchanged');if(admin)ok(r.watch.x>r.search.x,'desktop watch remains right');}
 ok(admin?await page.locator('.kotp-watch-toggle').isVisible():await page.locator('.kotp-watch-toggle').isHidden(),'visibility gated by token');
 console.log(JSON.stringify({admin,width,brand:r.brand.text,season:r.season.text,datesSeparate:r.global.bottom<=r.partial.y,watchLeft:Math.abs(r.watch.x-r.search.x)<2}));
}
ok(external===0,'no external traffic');ok(errors.length===0,'no page error '+errors.join(';'));await context.close();}
console.log(`PASS mobile header: ${counts} assertions`);}
finally{await browser.close();server.close()}
})().catch(err=>{console.error(err);server.close();process.exitCode=1;});
