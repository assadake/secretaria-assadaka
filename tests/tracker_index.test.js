const assert = require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const ctx=vm.createContext({window:{addEventListener(){}},console});
vm.runInContext(fs.readFileSync('src/group.js','utf8')+`
const DB={settings:{groupSeededV1:true},companies:[],trackers:[{id:'t',rows:[]}],groupDocs:[]};
for(let i=0;i<1200;i++){
 const id='d'+i, rid='r'+i;
 DB.groupDocs.push({id,trackerId:'t',trackerRowId:rid});
 DB.trackers[0].rows.push({id:rid,groupDocId:id});
}
DB.trackers[0].rows.push({id:'duplicate',groupDocId:'d5'});
`,ctx);
const run=s=>vm.runInContext(s,ctx);
assert.equal(run("withTrackerLinkIndex(()=>DB.trackers[0].rows.filter(r=>trackerLinkInfo(DB.trackers[0],r).reason).length)"),2);
assert.equal(run("withTrackerLinkIndex(()=>trackerRefsForDoc(DB.groupDocs[5]).length)"),2);
assert.equal(run('trackerLinkRenderIndex'),null);
assert.throws(()=>run('withTrackerLinkIndex(()=>{throw new Error("test")})'));
assert.equal(run('trackerLinkRenderIndex'),null);
console.log('Tracker index tests passed');
