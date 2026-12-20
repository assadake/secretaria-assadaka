// Exécuter avec : node tests/tracker_company_docs.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = vm.createContext({window:{addEventListener(){}}, console});
vm.runInContext(fs.readFileSync('src/group.js', 'utf8') + `
const DB = {settings:{groupSeededV1:true}, companies:[{id:'ais',short:'AIS'},{id:'aisbm',short:'BM'}], trackers:[], groupDocs:[]};
const license = JSON.parse(JSON.stringify(DEFAULT_TRACKERS.find(t=>t.id==='trk_licenses')));
license.rows=[]; DB.trackers=[license];
DB.groupDocs=[
  {id:'old', category:'legal', title:'Old official document', companyId:'aisbm', docNo:'123', expiryDate:'2030-05-01'},
  {id:'excluded', category:'legal', title:'Not tracked', trackingExcluded:true},
  {id:'other', category:'contract', title:'Contract'},
  {id:'supplier', category:'legal', title:'Supplier', supplierLegalArchive:true},
  {id:'linked', category:'legal', title:'Linked elsewhere', trackerId:'trk_other',trackerRowId:'r1'},
  {id:'byrow', category:'legal', title:'Already linked by row'}
];
license.rows.push({id:'existing',groupDocId:'byrow',docType:'Existing',__companyFilterId:'ais'});
`, ctx);
const evalIn = s => vm.runInContext(s,ctx);
assert.equal(evalIn('trackerRowsWithUnlinkedDocs(license).length'), 2);
assert.equal(evalIn('trackerRowsWithUnlinkedDocs(license)[1].docType'), 'Old official document');
assert.equal(evalIn('trackerRowsWithUnlinkedDocs(license)[1].regNo'), '123');
assert.equal(evalIn('trackerRowsWithUnlinkedDocs(license)[1].expiryDate'), '2030-05-01');
assert.equal(evalIn('trackerRowsWithUnlinkedDocs(license)[1].__companyFilterId'), 'aisbm');
assert.equal(evalIn("trackerUI.companyFilter='aisbm'; filteredTrackerRows(license).length"), 1);
assert.equal(evalIn("trackerUI.companyFilter='ais'; filteredTrackerRows(license).length"), 1);
assert.equal(evalIn("trackerUI.companyFilter='all'; trackerUI.q='old official'; filteredTrackerRows(license).length"), 1);
assert.equal(evalIn("DB.trackers.push({id:'other',rows:[]}); trackerRowsWithUnlinkedDocs(DB.trackers[1]).length"), 0);
assert.equal(evalIn("license.rows.push({id:'linked-now',groupDocId:'old'}); trackerRowsWithUnlinkedDocs(license).length"), 2);
console.log('Tracker company document tests passed');
