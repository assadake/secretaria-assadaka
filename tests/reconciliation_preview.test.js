const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx=vm.createContext({window:{addEventListener(){}},console});
vm.runInContext(fs.readFileSync('src/group.js','utf8')+`
const DB={settings:{groupSeededV1:true},companies:[],trackers:[{id:'t',name:'Tracking',rows:[
{id:'r1',groupDocId:'d1',__companyFilterId:'ais'},
{id:'r2',__companyFilterId:'ais'},
{id:'r3',groupDocId:'d2',__companyFilterId:'ais'},
{id:'r4',groupDocId:'d2',__companyFilterId:'ais'},
{id:'r5',__companyFilterId:'aisbm'}]}],groupDocs:[
{id:'d1',companyId:'ais',trackerId:'t',trackerRowId:'r1'},
{id:'d2',companyId:'ais',trackerId:'t',trackerRowId:'r3'},
{id:'d3',companyId:'all'},
{id:'d4',companyId:'ais',trackerId:'t',trackerRowId:'missing'},
{id:'supplier',companyId:'ais',supplierLegalArchive:true}
]};`,ctx);
const run=s=>vm.runInContext(s,ctx);
const before=run('JSON.stringify(DB)');
const result=run("withTrackerLinkIndex(()=>groupReconciliationSummary('ais'))");
assert.equal(result.documents,4);
assert.equal(result.unlinked,1);
assert.equal(result.broken,1);
assert.equal(result.conflicts,1);
assert.equal(result.trackers[0].rows,4);
assert.equal(result.trackers[0].linked,1);
assert.equal(result.trackers[0].missing,1);
assert.equal(result.trackers[0].conflicts,2);
assert.equal(run('JSON.stringify(DB)'),before);
console.log('Reconciliation preview tests passed');
