const fs=require('node:fs'),vm=require('node:vm');
const {test}=require('node:test'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/../index.html','utf8');
const keys=[6,5,4].flatMap(r=>[4,3,2,1,0].map(a=>`r${r}_${a?'a'+a:'base'}`));
function setup(){
 const elements=new Map();
 for(const match of html.matchAll(/<[^>]+id="([^"]+)"[^>]*>/g)){
  const classes=new Set((match[0].match(/class="([^"]*)"/)?.[1]||'').split(' '));
  elements.set(match[1],{value:'',classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)}});
 }
 elements.get('charForm').reset=()=>{for(const element of elements.values())element.value='';};
 let official=null,writes=[];
 const ctx=vm.createContext({characters:[],isAdmin:true,document:{getElementById:id=>elements.get(id),querySelectorAll:()=>[]},
  getOfficialPrestigeForName:()=>official,prestigeSync:{get:()=>official},getCharTierTags:c=>c.tierTags||[],renderFormTagInputs(){},
  persistChanges:()=>writes.push(JSON.parse(JSON.stringify(ctx.characters))),renderPrestigeView(){},renderFilterBars(){},renderBoard(){},sortGameTags:x=>x});
 const a=html.indexOf('    const PRESTIGE_FORM_KEYS ='),b=html.indexOf('    function setPrestigeFormValues',a);
 vm.runInContext(html.slice(a,b),ctx);
 for(const name of ['setPrestigeFormValues','autoLookupPrestigeByName','refreshPrestigeForm','getCharPrestige','openFormModal','closeFormModal','submitCharForm']){
  const start=html.indexOf('    function '+name+'('),end=html.indexOf('\n    }',start)+6;
  assert.ok(start>=0&&end>start,name);vm.runInContext(html.slice(start,end),ctx);
 }
 return {ctx,e:id=>elements.get(id),official:v=>{official=v},writes};
}
test('add, save and reopen preserve all 15 prestige values',()=>{
 const s=setup();s.ctx.openFormModal();
 const values=Object.fromEntries(keys.map((k,i)=>[k,60000+i]));s.official(values);
 s.e('charName').value='Ebony Maw';s.e('charClass').value='Mistico';s.ctx.autoLookupPrestigeByName('Ebony Maw');
 for(const key of keys)assert.equal(Number(s.e('p_'+key).value),values[key]);
 s.ctx.submitCharForm({preventDefault(){}});
 assert.equal(s.writes.length,1);assert.deepEqual(s.writes[0][0].prestige,values);
 s.official(null);s.ctx.openFormModal(s.ctx.characters[0].id);
 for(const key of keys)assert.equal(Number(s.e('p_'+key).value),values[key]);
 s.e('p_r6_a4').value='75000';s.e('p_r5_a3').value='54000';s.e('p_r4_a4').value='48000';
 s.ctx.submitCharForm({preventDefault(){}});
 assert.equal(s.writes[1][0].prestige.r6_a4,75000);assert.equal(s.writes[1][0].prestige.r5_a3,54000);assert.equal(s.writes[1][0].prestige.r4_a4,48000);
 s.ctx.openFormModal();for(const key of keys)assert.equal(s.e('p_'+key).value,'');
});
test('legacy and incomplete records leave missing ranks empty; changing a lookup clears old automatic values',()=>{
 const s=setup();s.ctx.characters=[{id:'old',name:'Legacy',clase:'Mistico',prestige:{r5_base:39010,r4_a1:35540}}];
 s.ctx.openFormModal('old');assert.equal(s.e('p_r6_base').value,'');assert.equal(s.e('p_r5_base').value,39010);
 s.official({r6_base:45660,r5_a2:45500});s.ctx.autoLookupPrestigeByName('Ebony Maw');
 assert.equal(s.e('p_r4_a1').value,'');assert.equal(s.e('p_r6_base').value,45660);
 s.official(null);s.ctx.autoLookupPrestigeByName('Unlisted');for(const key of keys)assert.equal(s.e('p_'+key).value,'');
});
test('late source refresh fills the open form without overwriting manual input',()=>{
 const s=setup();s.ctx.openFormModal();s.e('charName').value='Ebony Maw';
 s.official({r6_a4:62110,r5_a2:45500});s.ctx.refreshPrestigeForm();assert.equal(s.e('p_r6_a4').value,62110);
 s.e('p_r6_a4').value='70000';vm.runInContext('prestigeFormDirty = true',s.ctx);
 s.official({r6_a4:63000});s.ctx.refreshPrestigeForm();assert.equal(s.e('p_r6_a4').value,'70000');
});
test('visitor cannot open or submit the admin form',()=>{
 const s=setup();s.ctx.isAdmin=false;s.ctx.openFormModal();s.ctx.submitCharForm({preventDefault(){}});
 assert.equal(s.writes.length,0);assert.equal(s.ctx.characters.length,0);assert.equal(s.e('formModal').classList.contains('hidden'),true);
});
