// node tests/group_company_filter.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const app = fs.readFileSync('src/app.js','utf8');
const switchCode = app.slice(app.indexOf('function renderCompanySwitch('), app.indexOf('\nfunction render(route)'));
const context = vm.createContext({window:{addEventListener(){}}, console});
vm.runInContext(fs.readFileSync('src/group.js','utf8') + `
const DB={settings:{groupSeededV1:true,activeCompany:'ais'},companies:[{id:'ais',short:'AIS',code:'A'},{id:'third',short:'Third',code:'T'}],trackers:[],groupDocs:[
{id:'a',companyId:'ais',title:'A'}, {id:'b',companyId:'third',title:'B'},
{id:'shared',companyId:'all',title:'Shared'}, {id:'supplier',companyId:'third',supplierLegalArchive:true}
]};
const label={textContent:''}; const sel={value:'',innerHTML:'',closest(){return {querySelector(){return label}}}};
const $=()=>sel; const esc=x=>String(x); let currentRoute='group', rendered='';
function render(route){rendered=route} function saveDB(){} function freshComposer(){} function toast(){} function companyById(id){return DB.companies.find(c=>c.id===id)}
${switchCode}
`,context);
const run = code => vm.runInContext(code,context);
assert.equal(run("groupDocUI.scope='all'; filteredGroupDocs().map(d=>d.id).join(',')"),'a,b,shared');
assert.equal(run("groupDocUI.scope='third'; filteredGroupDocs().map(d=>d.id).join(',')"),'b,shared');
assert.equal(run("DB.groupDocs[1].companyId"),'third');
assert.equal(run("groupDocUI.scope='ais'; filteredGroupDocs().map(d=>d.id).join(',')"),'a,shared');
run("renderCompanySwitch('group')");
assert.match(run('sel.innerHTML'), /value="all"/);
assert.match(run('sel.innerHTML'), /value="third"/);
run("sel.value='third'; sel.onchange()");
assert.equal(run('groupDocUI.scope'),'third');
assert.equal(run('rendered'),'group');
assert.equal(run('DB.settings.activeCompany'),'ais');
assert.equal(run("docToTrackerRow({columns:[]},{companyId:'third'},{}).__companyFilterId"),'third');
assert.equal(run("companyIdFromTrackerRow({}, {__companyFilterId:'third'})"),'third');
console.log('Group company filter tests passed');
run("DB.trackers=[{id:'t',name:'T',rows:[{id:'r',groupDocId:'b'}]}];groupDocUI.scope='all';groupDocUI.tracker='t'");
assert.equal(run("filteredGroupDocs().map(d=>d.id).join(',')"),'b');
