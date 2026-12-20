const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx=vm.createContext({window:{addEventListener(){}},console});
vm.runInContext(fs.readFileSync('src/group.js','utf8')+`
const ASSETS={header:'food-default',bmHeader:'building-default'};
const DB={settings:{groupSeededV1:true,dateStyle:'long'},companies:[
{id:'ais',short:'Food',stationeries:[{mode:'sections',headerImg:'food-custom'}]},
{id:'aisbm',short:'Building',stationeries:[{mode:'sections',headerImg:'building-custom'}]},
{id:'third',short:'Third',stationeries:[{mode:'sections',headerImg:'third-custom'}]},
{id:'empty',short:'No logo',stationeries:[{mode:'sections',headerImg:''}]},
{id:'full',short:'Full page',stationeries:[{mode:'fullpage',headerImg:'full-page-img'}]}
],trackers:[],groupDocs:[]};
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
function activeStationery(co){return co.stationeries[0]}
function todayISO(){return '2026-12-20'} function fdate(x){return x}
function setDynamicPrintOrientation(){} let printed=''; function printHTML(html){printed=html}
const t={id:'trk_licenses',name:'Licences',title:'Report',subtitle:'Custom details',columns:[],rows:[]};DB.trackers=[t];
`,ctx);
const run=s=>vm.runInContext(s,ctx);
let html=run("trackerUI.companyFilter='ais'; renderTrackerHeaderHTML(t,'meta')");
assert.match(html,/food-custom/);assert.doesNotMatch(html,/building-custom/);assert.match(html,/Custom details/);
html=run("trackerUI.companyFilter='aisbm'; renderTrackerHeaderHTML(t,'meta')");
assert.match(html,/building-custom/);assert.doesNotMatch(html,/food-custom/);
html=run("trackerUI.companyFilter='aisbm_legacy'; renderTrackerHeaderHTML(t,'meta')");assert.match(html,/building-custom/);
html=run("trackerUI.companyFilter='third'; renderTrackerHeaderHTML(t,'meta')");assert.match(html,/third-custom/);
html=run("trackerUI.companyFilter='empty'; renderTrackerHeaderHTML(t,'meta')");assert.match(html,/No logo/);assert.doesNotMatch(html,/food-default|building-default/);
html=run("trackerUI.companyFilter='full'; renderTrackerHeaderHTML(t,'meta')");assert.doesNotMatch(html,/full-page-img/);
html=run("trackerUI.companyFilter='all'; renderTrackerHeaderHTML(t,'meta')");
for(const name of ['food-custom','building-custom','third-custom','No logo','Full page']) assert.ok(html.includes(name));
run("trackerUI.companyFilter='aisbm'; printTrackerSheet(t,'portrait')");assert.match(run('printed'),/building-custom/);assert.doesNotMatch(run('printed'),/food-custom/);
html=run("groupDocUI.scope='aisbm'; groupDocPrintHeader({title:'Shared',companyId:'all'},{name:'Legal'})");assert.match(html,/building-custom/);assert.doesNotMatch(html,/food-custom/);
html=run("groupDocUI.scope='all'; groupDocPrintHeader({title:'Shared',companyId:'all'},{name:'Legal'})");assert.match(html,/food-custom/);assert.match(html,/third-custom/);
html=run("groupDocPrintHeader({title:'Missing',companyId:'missing'},{name:'Legal'})");assert.match(html,/missing/);assert.doesNotMatch(html,/food-custom/);
console.log('Report header tests passed');
