const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('src/group.js','utf8');
const helper=source.slice(source.indexOf('async function persistNewLinkedRow('),source.indexOf('/* ---------- نافذة إضافة / تعديل سطر',source.indexOf('async function persistNewLinkedRow(')));
const ctx=vm.createContext({console});
vm.runInContext(`let LINKED_INFLIGHT=new Set();let API_ON=true,DB={trackers:[{id:'t',rows:[]}],groupDocs:[]},DB_REV=0; let fail=false;
function saveDB(){} function onAuthLost(){} function recordServerWrite(rev){DB_REV=rev}
async function apiFetch(method,path,body){if(fail)throw new Error('network');return {ok:true,tracker:{id:body.trackerId,rows:[body.row]},rev:7}}
${helper}`,ctx);
const run=s=>vm.runInContext(s,ctx);
(async()=>{
  run('fail=true'); await assert.rejects(run("persistNewLinkedRow(DB.trackers[0],{id:'r'},{id:'d'})"));
  assert.equal(run('DB.trackers[0].rows.length'),0); assert.equal(run('DB.groupDocs.length'),0);
  run('fail=false'); await run("persistNewLinkedRow(DB.trackers[0],{id:'r'},{id:'d'})");
  assert.equal(run('DB.trackers[0].rows[0].groupDocId'),'d');
  assert.equal(run('DB.groupDocs[0].trackerRowId'),'r'); assert.equal(run('DB_REV'),7);
  console.log('Linked creation tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
