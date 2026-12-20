const assert = require('node:assert/strict');
const fs = require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync('src/app.js','utf8');
const take=(a,b)=>app.slice(app.indexOf(a),app.indexOf(b,app.indexOf(a)));
const ctx=vm.createContext({console,setTimeout,clearTimeout});
vm.runInContext(`
let DB={marker:'old'},DB_REV=1,SYNC_PENDING=false,SYNC_BACKGROUND_LOADING=false,SYNC_POLLING=false,SYNC_WRITE_GENERATION=0,SYNC_WRITES_IN_FLIGHT=0;
let API_ON=true,SYNC_TIMER=null,currentRoute='group',modal=false,renderCount=0,badges=0,requests=[];
let document={hidden:false,activeElement:null,querySelector:()=>modal?{}:null};
let resolveState=null;
let apiFetch=async(method,path)=>{requests.push(path); if(path==='api/rev')return {rev:2}; if(path==='api/state') return new Promise(resolve=>{resolveState=resolve});};
function updateSyncBadge(){badges++} function refreshTemplateRegistry(){} function ensureStationeries(){} function crEnsure(){} async function syncInitialGroupSeedIfNeeded(){} function render(){renderCount++} function onAuthLost(){}
${take('function recordServerWrite(', '/* حفظ/حذف وثيقة واحدة')}
${take('async function reloadState(', 'function updateSyncBadge()')}
${take('function syncInteractionActive(', '/* ---------------- شاشة كلمة المرور')}
`,ctx);
const run=s=>vm.runInContext(s,ctx);
const state={rev:2,settings:{},companies:[],employees:[],letters:[],credits:[],groupDocs:[],trackers:[],counter:{}};
(async()=>{
  run('modal=true'); await run('pollSync()');
  assert.equal(run('SYNC_PENDING'),true); assert.equal(run('requests.filter(x=>x==="api/state").length'),0);
  run('modal=false'); const pending=run('pollSync()'); await Promise.resolve();
  assert.equal(run('requests.filter(x=>x==="api/state").length'),1);
  await run('pollSync()'); assert.equal(run('requests.filter(x=>x==="api/rev").length'),2);
  run('modal=true'); ctx.result=state; run('resolveState(result)'); await pending;
  assert.equal(run('DB.marker'),'old'); assert.equal(run('renderCount'),0); assert.equal(run('SYNC_PENDING'),true);
  run('modal=false'); const pending2=run('pollSync()'); await Promise.resolve(); run('SYNC_WRITE_GENERATION++'); run('resolveState(result)'); await pending2;
  assert.equal(run('DB.marker'),'old'); assert.equal(run('SYNC_PENDING'),true);
  const pending3=run('pollSync()'); await Promise.resolve(); run('resolveState(result)'); await pending3;
  assert.equal(run('DB_REV'),2); assert.equal(run('SYNC_PENDING'),false); assert.equal(run('renderCount'),1);
  run('recordServerWrite(5)'); assert.equal(run('SYNC_PENDING'),true); assert.equal(run('DB_REV'),5);
  run('recordServerWrite(6)'); assert.equal(run('SYNC_PENDING'),true);
  run("currentRoute='new'"); assert.equal(run('syncInteractionActive()'),true);
  run("currentRoute='group';document.activeElement={tagName:'INPUT'}"); assert.equal(run('syncInteractionActive()'),true);
  run('document.activeElement=null;document.hidden=true'); assert.equal(run('syncInteractionActive()'),true);
  console.log('Sync refresh tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
