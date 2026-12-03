const fs=require('node:fs'),vm=require('node:vm');
const {test}=require('node:test'),assert=require('node:assert/strict');
for(const repo of ['tierlistmcocnuevo']) {
 function setup(){
  const html=fs.readFileSync(`${__dirname}/../index.html`,'utf8');
  const start=html.indexOf('    const statsDocRef =');
  const end=html.indexOf(repo==='tierlistmcocnuevo'?'    const OFFICIAL_MCOC_GG_RAW':'    function handleSortChange',start);
  const elements=new Map();const get=id=>{if(!elements.has(id))elements.set(id,{innerText:'',innerHTML:'',classList:{add(){},remove(){}},setAttribute(k,v){this[k]=v}});return elements.get(id)};
  let snapshot,error,stopped=0,sets=[],fail=false,deleted=0,storage=new Map();
  const ref={set:async data=>{sets.push(data);if(fail)throw {code:'permission-denied'}},onSnapshot:(opts,next,err)=>{snapshot=next;error=err;return ()=>{stopped++}},delete:async()=>{deleted++}};
  assert.match(html.slice(start,end),/collection\('analytics'\)\.doc\('stats'\)/);
  const ctx=vm.createContext({characters:[{id:"c_old",name:"Hulk"}],isAdmin:false,console:{warn(){}},confirm:()=>true,document:{getElementById:get},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},db:{collection:()=>({doc:()=>ref})},firebase:{firestore:{FieldValue:{increment:n=>({increment:n}),serverTimestamp:()=>({serverTimestamp:true})}}}});
  vm.runInContext(html.slice(start,end),ctx);
  return {ctx,get,sets,storage,fail:v=>{fail=v},snapshot:doc=>snapshot(doc),error:e=>error(e),stops:()=>stopped,deletes:()=>deleted};
 }
 test(repo+': failed visits retry; successful visits deduplicate; admins excluded',async()=>{
  const s=setup();s.fail(true);assert.equal(await s.ctx.trackEvent('visit'),false);assert.equal(s.storage.size,0);
  s.fail(false);assert.equal(await s.ctx.trackEvent('visit'),true);assert.equal(s.storage.size,1);
  assert.equal(await s.ctx.trackEvent('visit'),false);assert.equal(s.sets.length,2);
  const field=repo==='tierlistmcocnuevo'?'visitsTierList':'visitsPrestigio';assert.equal(s.sets[1][field].increment,1);
  s.ctx.isAdmin=true;assert.equal(await s.ctx.trackEvent('char_click','Hulk'),false);assert.equal(s.sets.length,2);
 });
 test(repo+': blocked storage does not prevent counts; nested counters are atomic',async()=>{
  const s=setup();s.ctx.sessionStorage={getItem(){throw Error()},setItem(){throw Error()}};
  await Promise.all([s.ctx.trackEvent('visit'),s.ctx.trackEvent('visit')]);assert.equal(s.sets.length,1);
  await s.ctx.trackEvent('char_click','Mr. Knight');assert.equal(s.sets[1].charClicks['Mr_ Knight'].increment,1);assert.equal(s.sets[1].totalCharClicks.increment,1);
  await s.ctx.trackEvent('yt_click','Hulk');assert.equal(s.sets[2].ytClicks.Hulk.increment,1);
  await s.ctx.trackEvent('filter_use','Clase: Mutante');assert.equal(s.sets[3].filterUses['Clase: Mutante'].increment,1);
 });
 test(repo+': legacy counters merge, labels escape, data refreshes live',()=>{
  const s=setup();s.ctx.isAdmin=true;s.ctx.openAnalyticsModal();assert.equal(s.get('statTotalVisits').innerText,'—');
  s.snapshot({exists:true,metadata:{fromCache:false},data:()=>({totalVisits:9,tierlistViews:1,visitsTierList:4,visitsPrestigio:3,visitsPrestige:2,totalCharClicks:8,charViews:{c_old:2},charClicks:{'Hulk':2,'<img>':1},'charClicks.Hulk':5})});
  assert.equal(s.get('statTotalVisits').innerText,'10');assert.match(s.get('statVisitsBreakdown').innerText,/Prestigio: 5/);assert.match(s.get('statTopCharsList').innerHTML,/9 clics/);assert.match(s.get('statTopCharsList').innerHTML,/&lt;img&gt;/);assert.doesNotMatch(s.get('statTopCharsList').innerHTML,/<img>/);
  s.snapshot({exists:true,metadata:{fromCache:false},data:()=>({totalVisits:10})});assert.equal(s.get('statTotalVisits').innerText,'10');
  s.ctx.loadAnalyticsData();assert.equal(s.stops(),1);s.ctx.closeAnalyticsModal();assert.equal(s.stops(),2);assert.equal(s.get('statTotalVisits').innerText,'—');
  s.snapshot({exists:true,data:()=>({totalVisits:999})});assert.equal(s.get('statTotalVisits').innerText,'—');
 });
 test(repo+': permission errors never appear as zero; empty versus cached data distinguished',()=>{
  const s=setup();s.ctx.isAdmin=true;s.ctx.openAnalyticsModal();s.error({code:'permission-denied'});
  assert.equal(s.get('statTotalVisits').innerText,'—');assert.match(s.get('analyticsLoadStatus').innerText,/denegado/);assert.equal(s.get('analyticsLoadStatus').role,'alert');
  s.ctx.loadAnalyticsData();s.snapshot({exists:false,metadata:{fromCache:true}});assert.equal(s.get('statTotalVisits').innerText,'—');
  s.snapshot({exists:false,metadata:{fromCache:false}});assert.equal(s.get('statTotalVisits').innerText,'0');assert.match(s.get('analyticsLoadStatus').innerText,/No hay estadísticas/);
 });
 test(repo+': visitors cannot read or reset analytics',()=>{
  const s=setup();s.ctx.openAnalyticsModal();s.ctx.loadAnalyticsData();s.ctx.resetAnalyticsStats();assert.equal(s.deletes(),0);assert.equal(s.get('analyticsLoadStatus').innerText,'');
 });
}
