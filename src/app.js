/* ============================================================
   نظام المراسلات وأرشفة الخطابات — السكرتارية
   ============================================================ */
const STORE_KEY = 'sirr_secretariat_v2';
const APP_VER = '1.9.8';

/* ============================================================
   وضع التشغيل: خادم مشترك (API) أو ملف محلي (localStorage)
   ============================================================ */
let API_ON = false;            // true = archive partagée via le serveur
let API_NEEDS_LOGIN = false;   // le serveur exige un mot de passe
let API_STORAGE = 'local';     // 'postgres' | 'sqlite' | 'local'
let API_CLOUD = false;         // true = hébergé sur Render / Cloud
let DB_REV = 0;                // révision serveur (détection de changements)
let SYNC_TIMER = null;
let SYNC_PENDING = false;
let SYNC_BACKGROUND_LOADING = false;
let SYNC_POLLING = false;
let SYNC_WRITE_GENERATION = 0;
let SYNC_WRITES_IN_FLIGHT = 0;

async function apiFetch(method, path, body){
  const opt = { method, headers:{'Content-Type':'application/json'}, credentials:'same-origin', cache:'no-store' };
  if(body !== undefined) opt.body = JSON.stringify(body);
  const writing = method !== 'GET' && method !== 'HEAD';
  if(writing){ SYNC_WRITE_GENERATION++; SYNC_WRITES_IN_FLIGHT++; }
  try {
  const r = await fetch(path, opt);
  if(r.status === 401){
    const j = await r.json().catch(()=>({}));
    if(j.needsLogin) API_NEEDS_LOGIN = true;
    return { __status:401, ...j };
  }
  if(r.status === 429){
    const j = await r.json().catch(()=>({}));
    return { __status:429, ok:false, ...j };
  }
  if(!r.ok) throw new Error('HTTP ' + r.status);
  return await r.json();
  } finally { if(writing) SYNC_WRITES_IN_FLIGHT--; }
}
function serverModeLabel(){
  return API_ON ? (API_NEEDS_LOGIN ? 'مشترك • محمي بكلمة مرور' : 'مشترك على الشبكة') : 'محلي (هذا المتصفح)';
}

const DEFAULT_COMPANIES = [
  {
    id:'ais', active:true, layout:'ais',
    name:'شركة الصداقة المثالية لصناعة المشروبات والمواد الغذائية',
    short:'الصداقة المثالية', code:'AIS', nameEn:'Al-Sadaqa Al-Mithalia',
    address:'خلف مسجد أبو بكر الصديق، شارع اليبيبا، طرابلس – ليبيا',
    phone:'094 400 4002 – 091 000 1833', web:'www.ais.ly', email:'info@ais.ly',
    signTitle:'رئيس مجلس الإدارة', signName:'',
    refLabel:'الرقم', headerImg:'', footerImg:'', watermarkImg:'',
  },
  {
    id:'aisbm', active:true, layout:'aisbm',
    name:'شركة الصداقة المثالية لاستيراد مواد البناء والمواد الصحية',
    short:'الصداقة المثالية — مواد البناء', code:'AIS-BM', nameEn:'AIS Building Materials',
    address:'طرابلس – ليبيا', phone:'+218 91 315 0095',
    web:'www.assadaka.ly', email:'info@assadaka.ly',
    signTitle:'المدير العام', signName:'',
    refLabel:'الرقم الاشاري', headerImg:'', footerImg:'', watermarkImg:'', useWatermark:true,
  },
];

const DEFAULT_DB = {
  version:3,
  settings:{ city:'طرابلس', dateStyle:'long', showStamp:true, showWatermark:true, activeCompany:'ais', customTemplates:[], templateTextReplacements:[], templateContentOverrides:[], supplierOrderColumns:null, articlesSeededV1:false },
  companies: DEFAULT_COMPANIES,
  employees:[],
  articles:[],
  letters:[],
  credits:[],
  groupDocs:[],
  trackers:[],
  counter:{},
};

/* ---------------- التخزين ---------------- */
let storageOK = true;
let DB = loadDB();
function loadDB(){
  try{
    const raw = localStorage.getItem(STORE_KEY);
    if(!raw){
      const init = structuredClone(DEFAULT_DB);
      ensureStationeriesOn(init);
      if(typeof crEnsure === 'function') crEnsure(init);
      ensureGroupDefaultsOn(init);
      if(typeof ensureArticlesOn === 'function' && ensureArticlesOn(init)){
        try{ localStorage.setItem(STORE_KEY, JSON.stringify(init)); }catch(e){}
      }
      return init;
    }
    const db = JSON.parse(raw);
    db.settings = Object.assign({}, DEFAULT_DB.settings, db.settings||{});
    db.companies = (db.companies && db.companies.length) ? db.companies : structuredClone(DEFAULT_COMPANIES);
    /* ترحيل: استبدال الشركة الثانية المؤقتة بالبيانات الحقيقية */
    if((db.version||1) < 3){
      const placeholder = db.companies.find(c=>c.id==='co2');
      if(placeholder){
        const real = structuredClone(DEFAULT_COMPANIES[1]);
        Object.assign(placeholder, real, {
          headerImg: placeholder.headerImg||'', footerImg: placeholder.footerImg||'',
        });
        placeholder.id = 'aisbm';
        db.letters.forEach ? db.letters.forEach(l=>{ if(l.companyId==='co2'){ l.companyId='aisbm'; l.companyShort=real.short; } }) : null;
        db.employees.forEach ? db.employees.forEach(e=>{ if(e.companyId==='co2') e.companyId='aisbm'; }) : null;
        if(db.settings.activeCompany==='co2') db.settings.activeCompany='aisbm';
      }
      db.settings.showWatermark = true;
      db.version = 3;
    }
    db.companies.forEach(c=>{ if(c.layout===undefined) c.layout = c.id==='ais' ? 'ais':'aisbm'; });
    db.employees = db.employees||[]; db.articles = db.articles||[]; db.letters = db.letters||[];
    db.credits = db.credits||[]; db.groupDocs = db.groupDocs||[]; db.trackers = db.trackers||[]; db.counter = db.counter||{};
    ensureStationeriesOn(db);
    if(typeof crEnsure === 'function') crEnsure(db);
    ensureGroupDefaultsOn(db);
    if(typeof ensureArticlesOn === 'function' && ensureArticlesOn(db)){
      try{ localStorage.setItem(STORE_KEY, JSON.stringify(db)); }catch(e){}
    }
    return db;
  }catch(e){
    console.warn('التخزين غير متاح (وضع المعاينة)', e);
    storageOK = false;
    const fb = structuredClone(DEFAULT_DB);
    ensureStationeriesOn(fb);
    if(typeof crEnsure === 'function') crEnsure(fb);
    ensureGroupDefaultsOn(fb);
    if(typeof ensureArticlesOn === 'function') ensureArticlesOn(fb);
    return fb;
  }
}

/* نماذج خطابات يضيفها المستخدم + قواعد لتعديل العبارات الثابتة دون تعديل البرنامج */
function customFieldLines(fields){
  return (fields||[]).filter(f=>f.k!=='date').map(f=>`${f.label||''}${f.type==='employee'?' [موظف]':''}${f.req?' *':''}`).join('\n');
}
function parseCustomFieldLines(raw){
  return String(raw||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map((source,i)=>{
    const req = /\*\s*$/.test(source);
    let line=source.replace(/\*\s*$/,'').trim();
    const isEmployee=/\s*\[موظف\]\s*$/i.test(line);
    if(isEmployee) line=line.replace(/\s*\[موظف\]\s*$/i,'').trim();
    return {k:'f'+(i+1), label:line, type:isEmployee?'employee':'text', req};
  });
}
function customInterpolate(text, values, ctx, fields=[]){
  return String(text||'').replace(/\{\{\s*([\w-]+)\s*\}\}/g, (all,key)=>{
    if(key==='company') return ctx.company?.name || '';
    if(key==='companyShort') return ctx.company?.short || '';
    if(key==='date') return fdate(values.date || todayISO(), DB.settings.dateStyle);
    const employeeToken=key.match(/^(f\d+)_(name|position|department|nationalId|hireDate|phone)$/);
    const fieldKey=employeeToken ? employeeToken[1] : key;
    const field=fields.find(f=>f.k===fieldKey && f.type==='employee');
    if(field){
      const emp=DB.employees.find(e=>e.id===values[fieldKey]);
      if(!emp) return '................';
      const attribute=employeeToken ? employeeToken[2] : 'name';
      return emp[attribute] || '................';
    }
    const value=values[key];
    return value===undefined || value===null || value==='' ? '................' : String(value);
  });
}
const TPL_SOURCES = [
  {id:'internal', name:'نماذج الشركة الداخلية', icon:'🏢'},
  {id:'bank', name:'نماذج المصارف والبنوك', icon:'🏦'},
  {id:'group', name:'نماذج المجموعة (AIS)', icon:'👥'},
  {id:'external', name:'نماذج خارجية ومورّدين', icon:'✉️'},
];
function tplSourceOf(t){
  if(!t) return 'internal';
  if(t.src && TPL_SOURCES.some(x=>x.id===t.src)) return t.src;
  if(t.cat==='lc') return 'bank';
  if(t.cat==='group') return 'group';
  if(t.cat==='ext') return 'external';
  return 'internal';
}
function runtimeCustomTemplate(data){
  const fields = Array.isArray(data.fields) ? data.fields.map(f=>({...f})) : [];
  if(!fields.some(f=>f.k==='date')) fields.push({k:'date', type:'date', label:'تاريخ الخطاب'});
  return {
    id:data.id, cat:CATS.some(c=>c.id===data.cat)?data.cat:'ext', src:data.src||'', icon:data.icon||'✉️',
    code:data.code||'CUS', name:data.name||'نموذج مخصص', desc:data.desc||'نموذج خطاب مخصص',
    fields, personKey:data.personKey||'', isCustom:true, active:data.active!==false,
    subject:(v,ctx)=>customInterpolate(data.subjectText||data.name,v,ctx,fields),
    to:(v,ctx)=>data.toText ? `<div class="l-to">${esc(customInterpolate(data.toText,v,ctx,fields))}</div>` : '',
    body:(v,ctx)=>String(data.bodyText||'').split(/\n\s*\n/).filter(Boolean).map(p=>`<p>${esc(customInterpolate(p,v,ctx,fields)).replace(/\n/g,'<br>')}</p>`).join(''),
    closing:(v,ctx)=>customInterpolate(data.closingText||'وتفضلوا بقبول فائق الاحترام والتقدير',v,ctx,fields),
  };
}
function refreshTemplateRegistry(){
  if(!DB || !DB.settings) return;
  if(!Array.isArray(DB.settings.customTemplates)) DB.settings.customTemplates=[];
  if(!Array.isArray(DB.settings.templateTextReplacements)) DB.settings.templateTextReplacements=[];
  if(!Array.isArray(DB.settings.templateContentOverrides)) DB.settings.templateContentOverrides=[];
  const builtinIds = new Set(TEMPLATES.map(t=>t.id));
  Object.keys(TPL_BY_ID).forEach(id=>{ if(!builtinIds.has(id)) delete TPL_BY_ID[id]; });
  DB.settings.customTemplates.forEach(item=>{
    if(item && item.id && !builtinIds.has(item.id)) TPL_BY_ID[item.id]=runtimeCustomTemplate(item);
  });
}
function allTemplates(includeInactive=true){
  const custom=(DB.settings.customTemplates||[]).filter(t=>includeInactive || t.active!==false).map(t=>TPL_BY_ID[t.id]||runtimeCustomTemplate(t));
  return [...TEMPLATES,...custom];
}
function applyFixedTextRules(value, templateId, isHTML=false){
  let out=String(value??'');
  for(const rule of (DB.settings.templateTextReplacements||[])){
    if(!rule.from || (rule.templateId!=='*' && rule.templateId!==templateId)) continue;
    const from=isHTML?esc(rule.from):rule.from;
    const to=isHTML?esc(rule.to||''):String(rule.to||'');
    out=out.split(from).join(to);
  }
  return out;
}
function templateContentOverride(templateId){
  return (DB.settings.templateContentOverrides||[]).find(x=>x.templateId===templateId) || null;
}
function applyRecipientHonorific(toHTML,values={}){
  const honorific=Object.prototype.hasOwnProperty.call(values,'_recipientHonorific')?String(values._recipientHonorific||''):'— المحترمين';
  return String(toHTML||'').replace(/\s+—\s*المحترمين/g,honorific?` ${esc(honorific)}`:'');
}
function editableTemplateBody(text, tpl, values, ctx){
  return String(text||'').split(/\n\s*\n/).filter(Boolean)
    .map(p=>`<p>${esc(customInterpolate(p,values,ctx,tpl.fields||[])).replace(/\n/g,'<br>')}</p>`).join('');
}

refreshTemplateRegistry();
let saveTimer=null;
let storageWarned = false;
function saveDB(now){
  if(API_ON) return;              // الوضع المشترك: تُحفظ كل وثيقة عبر الـ API
  clearTimeout(saveTimer);
  if(!storageOK){
    if(!storageWarned){ storageWarned = true; toast('وضع المعاينة: لن تُحفظ البيانات بعد إغلاق الصفحة','err'); }
    return;
  }
  const run = ()=>{ try{ localStorage.setItem(STORE_KEY, JSON.stringify(DB)); }catch(e){ toast('تعذّر الحفظ: مساحة التخزين ممتلئة','err'); } };
  now ? run() : saveTimer=setTimeout(run,150);
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);

// A write can advance past another user's revision. Keep that update pending
// rather than declaring a partially stale local snapshot fully synchronized.
function recordServerWrite(rev){
  if(typeof rev !== 'number') return;
  if(rev > DB_REV + 1) SYNC_PENDING = true;
  DB_REV = Math.max(DB_REV, rev);
  if(SYNC_PENDING) updateSyncBadge();
}

/* حفظ/حذف وثيقة واحدة (خادم أو محلي) */
async function persistDoc(kind, obj){
  if(!API_ON){ saveDB(true); return obj; }
  try{
    const res = await apiFetch('POST','api/doc',{kind, data:obj, minimal:true});
    if(res && res.__status === 401){ onAuthLost(); return obj; }
    if(res && res.data){ if(!obj.id) obj.id = res.data.id; recordServerWrite(res.rev); }
    return obj;
  }catch(e){ toast('تعذّر الحفظ على الخادم — تحقّق من الشبكة','err'); throw e; }
}
async function persistDelete(kind, id){
  if(!API_ON){ saveDB(true); return; }
  try{
    const res = await apiFetch('POST','api/doc/delete',{kind, id});
    if(res && res.__status === 401){ onAuthLost(); return; }
    if(res && res.rev){ recordServerWrite(res.rev); }
  }catch(e){ toast('تعذّر الحذف على الخادم','err'); }
}
const THEME_STORAGE_KEY = 'aisThemeMode';
function isDarkTheme(){ return document.documentElement.getAttribute('data-theme') === 'dark'; }
function applyThemeMode(mode, save){
  const dark = mode === 'dark';
  if (dark) document.documentElement.setAttribute('data-theme', 'dark');
  else document.documentElement.removeAttribute('data-theme');
  try { localStorage.setItem(THEME_STORAGE_KEY, dark ? 'dark' : 'light'); } catch(e) {}
  const btn = document.getElementById('themeToggle');
  if (btn) { btn.textContent = dark ? '☀️' : '🌙'; btn.title = dark ? 'الوضع الفاتح' : 'الوضع الداكن'; }
  if (save && typeof persistSettings === 'function' && DB && DB.settings && DB.settings.themeMode !== (dark ? 'dark' : 'light')) {
    const r = persistSettings({themeMode: dark ? 'dark' : 'light'});
    if (r && typeof r.catch === 'function') r.catch(() => {});
  }
}
function initThemeMode(){
  let mode = null;
  if (DB && DB.settings && DB.settings.themeMode) mode = DB.settings.themeMode;
  if (!mode) { try { mode = localStorage.getItem(THEME_STORAGE_KEY); } catch(e) {} }
  if (!mode) mode = isDarkTheme() ? 'dark' : 'light';
  applyThemeMode(mode === 'dark' ? 'dark' : 'light', false);
}
async function persistSettings(patch){
  Object.assign(DB.settings, patch);
  if('customTemplates' in patch || 'templateTextReplacements' in patch || 'templateContentOverrides' in patch) refreshTemplateRegistry();
  if(!API_ON){ saveDB(true); return; }
  try{
    const res = await apiFetch('POST','api/settings',{patch});
    if(res && res.__status === 401){ onAuthLost(); return; }
    if(res && res.settings) DB.settings = Object.assign(DB.settings, res.settings);
    if(res && res.rev){ recordServerWrite(res.rev); }
  }catch(e){ toast('تعذّر حفظ الإعدادات على الخادم','err'); }
}
function onAuthLost(){
  API_NEEDS_LOGIN = true;
  showLoginOverlay('انتهت الجلسة — يُرجى إعادة إدخال كلمة المرور');
}

/* ---------------- أدوات ---------------- */
const $  = (s,r=document)=>r.querySelector(s);
const $$ = (s,r=document)=>[...r.querySelectorAll(s)];
const todayISO = () => new Date().toISOString().slice(0,10);
function toast(msg, kind='ok'){
  const t = $('#toast'); t.textContent = msg; t.className = 'show ' + (kind==='err'?'err':'');
  clearTimeout(t._h); t._h = setTimeout(()=>{ t.className=''; }, 2800);
}
const companyById = id => DB.companies.find(c=>c.id===id) || DB.companies[0];
const activeCompany = () => companyById(DB.settings.activeCompany);
/* ============================================================
   نماذج الترويسة (Papeterie) — يمكن أن يكون للشركة أكثر من نموذج
   ============================================================ */
function defaultAssetsFor(layout){
  const isBM = layout === 'aisbm';
  return {
    header: isBM ? ASSETS.bmHeader : ASSETS.header,
    footer: isBM ? ASSETS.bmFooter : ASSETS.footer,
    watermark: isBM ? ASSETS.bmWatermark : '',
  };
}
function legacyStationery(co){
  return {
    id: 'std-' + co.id, name: 'الترويسة الأساسية', mode: 'sections',
    layout: co.layout || 'ais',
    headerImg: co.headerImg || '', footerImg: co.footerImg || '',
    watermarkImg: co.watermarkImg || '',
    useWatermark: co.useWatermark !== false,
    padTop: 45, padBottom: 45,
  };
}
/* يضمن وجود قائمة نماذج لكل شركة (ترحيل تلقائي للبيانات القديمة) */
function ensureStationeriesOn(db){
  let changed = false;
  (db.companies || []).forEach(co=>{
    if(!Array.isArray(co.stationeries) || !co.stationeries.length){
      co.stationeries = [legacyStationery(co)];
      co.activeStationeryId = co.stationeries[0].id;
      changed = true;
    }
    co.stationeries.forEach(st=>{
      if(!st.mode) st.mode = 'sections';
      if(!st.layout) st.layout = co.layout || 'ais';
      if(st.padTop === undefined) st.padTop = 45;
      if(st.padBottom === undefined) st.padBottom = 45;
      if(st.useWatermark === undefined) st.useWatermark = true;
    });
    if(!co.activeStationeryId || !co.stationeries.some(s2=>s2.id===co.activeStationeryId)){
      co.activeStationeryId = co.stationeries[0].id; changed = true;
    }
  });
  return changed;
}
function ensureStationeries(){ return ensureStationeriesOn(DB); }
function stationeriesOf(co){ ensureStationeries(); return co.stationeries; }
function activeStationery(co){
  const list = stationeriesOf(co);
  return list.find(x=>x.id === co.activeStationeryId) || list[0];
}
function stationeryAssets(co, std){
  std = std || activeStationery(co);
  const d = defaultAssetsFor(std.layout || co.layout);
  return {
    header: std.headerImg || d.header,
    footer: std.footerImg || d.footer,
    watermark: std.watermarkImg || d.watermark,
    custom: { header: !!std.headerImg, footer: !!std.footerImg, watermark: !!std.watermarkImg },
    fullpage: std.mode === 'fullpage' ? (std.headerImg || '') : '',
  };
}
function companyAssets(co){ return stationeryAssets(co); }
function employeesOf(coId){ return DB.employees.filter(e=>!e.companyId || e.companyId===coId); }

/* ترقيم تلقائي — الصيغة قابلة للتعديل من الإعدادات */
const REF_PATTERN_DEFAULT = '{c}/{t}/{y}/{n:04d}';
const REF_PRESETS = [
  { p:'{c}/{t}/{y}/{n:04d}', label:'AIS/SHA/2026/0001 (الافتراضي)' },
  { p:'{c}-{t}-{y}-{n:03d}', label:'AIS-SHA-2026-001' },
  { p:'{c}/{y}/{n:04d}',     label:'AIS/2026/0001' },
  { p:'{y}/{n:04d}',         label:'2026/0001' },
  { p:'{c}/{t}/{mm}-{y}/{n:03d}', label:'AIS/SHA/10-2026/001 (شهري)' },
  { p:'{n:04d}/{y}',         label:'0001/2026' },
];
function refPattern(){ return (DB.settings.refPattern || REF_PATTERN_DEFAULT).trim() || REF_PATTERN_DEFAULT; }
function formatRef(pattern, ctx){
  return String(pattern || REF_PATTERN_DEFAULT)
    .replace(/\{c\}/g, ctx.c ?? '')
    .replace(/\{t\}/g, ctx.t ?? '')
    .replace(/\{y\}/g, String(ctx.y ?? new Date().getFullYear()))
    .replace(/\{yy\}/g, String(ctx.y ?? new Date().getFullYear()).slice(-2))
    .replace(/\{mm\}/g, String(ctx.m ?? 1).padStart(2,'0'))
    .replace(/\{n(?::0?(\d+)d)?\}/g, (m, w)=>{ const n = String(ctx.n ?? 1); return w ? n.padStart(parseInt(w,10),'0') : n; });
}
function nextSerial(tplCode){
  const year = new Date().getFullYear();
  const key = `${DB.settings.activeCompany}|${tplCode}|${year}`;
  const n = (DB.counter[key]||0) + 1;
  return { key, n, year };
}
function refFor(tplCode, n){
  const now = new Date();
  return formatRef(refPattern(), { c:activeCompany().code, t:tplCode, y:now.getFullYear(), m:now.getMonth()+1, n });
}
function buildRef(tplCode){
  const {n} = nextSerial(tplCode);
  return refFor(tplCode, n);
}
function peekRef(tplCode){ return composerState.serverRef || buildRef(tplCode); }

/* consume un numéro côté serveur (atomique, multi-postes) */
async function commitRef(tplCode){
  const code = activeCompany().code;
  if(API_ON){
    try{
      const res = await apiFetch('POST','api/counter',{
        name:`${code}|${tplCode}|${new Date().getFullYear()}`,
        pattern: refPattern()
      });
      if(res && res.ref){ recordServerWrite(res.rev); return res.ref; }
    }catch(e){ /* repli local */ }
  }
  const {key,n} = nextSerial(tplCode); DB.counter[key]=n;
  return refFor(tplCode, n);
}

/* lit le prochain numéro (sans le consommer) pour l'aperçu */
async function refreshPreviewRef(){
  if(!API_ON) return;
  const tpl = TPL_BY_ID[composerState.tplId];
  if(!tpl || composerState.editingId) return;
  try{
    const res = await apiFetch('GET', `api/next-ref?company=${encodeURIComponent(activeCompany().code)}&tpl=${encodeURIComponent(tpl.code)}&pattern=${encodeURIComponent(refPattern())}`);
    if(res && res.ref && composerState.tplId === tpl.id && !composerState.editingId){
      composerState.serverRef = res.ref;
      updatePreview();
      const hint = $('#refHint'); if(hint) hint.innerHTML = `سيُسجَّل الرقم المرجعي تلقائياً: <b>${esc(res.ref)}</b>`;
    }
  }catch(e){}
}

/* ---------------- بناء ورقة الخطاب ---------------- */
function renderSheetHTML(tpl, v, opts={}){
  const co = opts.company || activeCompany();
  const st = DB.settings;
  const ref = opts.ref || '';
  const english = tpl.language==='en';
  const isoDate=toISO(v.date||todayISO());
  const dateStr = english ? toLatinDigits(isoDate.split('-').reverse().join('/')) : fdate(isoDate, st.dateStyle);
  const std = opts.stationery || activeStationery(co);
  const a = stationeryAssets(co, std);
  const lay = std.layout || co.layout || 'ais';
  const cityTxt = st.city ? `${st.city}، في ` : 'في ';
  const isBM = lay === 'aisbm';
  const refLabel = co.refLabel || 'الرقم';
  const fullpage = !!a.fullpage;

  const metaHTML = english
    ? `<div class="l-meta l-meta-en" dir="ltr" style="display:block;width:100%;text-align:right;direction:ltr"><div><b>Date:</b> ${esc(dateStr)}</div><div class="ref"><b>Ref:</b> ${esc(toLatinDigits(ref || '..............................'))}</div></div>`
    : isBM
      ? `<div class="l-meta l-meta-bm">
           <div class="row"><span class="k">التاريخ :</span><span class="v">${dateStr}</span></div>
           <div class="row"><span class="k">${esc(refLabel)} :</span><span class="v ref">${esc(ref || '..............................')}</span></div>
         </div>`
      : `<div class="l-meta">
           <div>${esc(cityTxt)}${dateStr}</div>
           ${ref? `<div class="ref">الرقم: ${esc(ref)}</div>`:''}
         </div>`;

  const contentOverride=templateContentOverride(tpl.id);
  const headSource=contentOverride?.headText
    ? `<div class="l-to">${esc(customInterpolate(contentOverride.headText,v,{company:co},tpl.fields||[])).replace(/\n/g,'<br>')}</div>`
    : (tpl.head ? tpl.head(v,{company:co}) : '');
  const headHTML = applyFixedTextRules(headSource, tpl.id, true);
  const toSource=(!tpl.noTo && contentOverride?.toText)
    ? `<div class="l-to">${esc(customInterpolate(contentOverride.toText,v,{company:co},tpl.fields||[])).replace(/\n/g,'<br>')}</div>`
    : ((!tpl.noTo && tpl.to) ? tpl.to(v,{company:co}) : '');
  const subjSource=contentOverride?.subjectText
    ? customInterpolate(contentOverride.subjectText,v,{company:co},tpl.fields||[])
    : (tpl.subject ? tpl.subject(v,{company:co}) : '');
  const bodySource=contentOverride?.bodyText
    ? editableTemplateBody(contentOverride.bodyText,tpl,v,{company:co})
    : (tpl.id==='free' ? richTextOutputHTML(v.body||'') : (tpl.body ? tpl.body(v,{company:co}) : ''));
  const closingSource=contentOverride?.closingText
    ? customInterpolate(contentOverride.closingText,v,{company:co},tpl.fields||[])
    : (tpl.id==='free' && Object.prototype.hasOwnProperty.call(v,'closing')
      ? String(v.closing||'')
      : (tpl.closing ? tpl.closing(v,{company:co}) : 'وتفضلوا بقبول فائق الاحترام والتقدير'));
  const toHTML=applyFixedTextRules(applyRecipientHonorific(toSource,v),tpl.id,true);
  const subj=applyFixedTextRules(subjSource,tpl.id);
  const bodyHTML=applyFixedTextRules(bodySource,tpl.id,true);
  const closing=applyFixedTextRules(closingSource,tpl.id);
  const isFreeLetter=tpl.id==='free';
  const alignValue=(key,fallback)=>['right','center','left','justify'].includes(v[key])?v[key]:fallback;
  const gapValue=(key,fallback,max=60)=>{const parsed=Number(v[key]);return Number.isFinite(parsed)?Math.min(max,Math.max(0,parsed)):fallback;};
  const recipientHTML=isFreeLetter&&toHTML?`<div class="letter-layout-recipient" style="text-align:${alignValue('recipientAlign','right')};margin-bottom:${gapValue('recipientGap',5,40)}mm">${toHTML}</div>`:toHTML;
  const subjectHTML=subj?`<div class="l-subject"${isFreeLetter?` style="text-align:${alignValue('subjectAlign','right')};margin-bottom:${gapValue('subjectGap',6,40)}mm"`:''}>${english?'Subject:':'الموضوع:'} ${esc(subj)}</div>`:'';
  const bodyWidth=['100%','90%','75%','60%'].includes(v.bodyWidth)?v.bodyWidth:'100%';
  const bodyPosition=alignValue('bodyAlign','justify'),bodyMargin=bodyPosition==='left'?'0 auto 0 0':bodyPosition==='center'?'0 auto':'0 0 0 auto';
  const bodyHTMLForSheet=isFreeLetter?`<div class="l-body letter-layout-body" style="width:${bodyWidth};margin:${bodyMargin};text-align:${bodyPosition};--body-indent:${gapValue('bodyIndent',8,40)}mm;margin-bottom:${gapValue('bodyGap',0,40)}mm">${bodyHTML}</div>`:`<div class="l-body">${bodyHTML}</div>`;
  const closingHTML=closing&&(tpl.id!=='memo'&&tpl.id!=='handover_vehicle')?`<p class="mt14"${isFreeLetter?` style="text-align:${alignValue('closingAlign','right')};margin-top:${gapValue('closingGap',14,50)}mm"`:''}>${esc(closing)}</p>`:'';
  const attach   = v.attach ? `<p class="mt8"><b>المرفقات:</b> ${esc(v.attach)}</p>` : '';

  const signatureHTML=co.signatureImg&&v._includeSignature!==false?`<img class="letter-signature-image" src="${esc(co.signatureImg)}" alt="توقيع معتمد">`:'';
  const stampHTML=st.showStamp&&v._includeStamp!==false&&co.stampImg
    ? `<img class="letter-stamp-image" src="${esc(co.stampImg)}" alt="الختم الرسمي">`
    : '';
  const sign = tpl.customSign
    ? tpl.customSign(v, {company:co})
    : (tpl.id==='free')
      ? (()=>{
          const title=Object.prototype.hasOwnProperty.call(v,'signTitle')?String(v.signTitle||''):(co.signTitle||'الإدارة العامة');
          const name=Object.prototype.hasOwnProperty.call(v,'signName')?String(v.signName||''):(co.signName||'المفوض العام للشركة');
          const signPosition=alignValue('signAlign','right'),justify=signPosition==='left'?'flex-end':signPosition==='center'?'center':'flex-start';
          const signWidth=gapValue('signWidth',55,160),signatureGap=gapValue('signatureGap',16,50),signGap=gapValue('signGap',12,60);
          const block=title||name||signatureHTML?`<div class="blk" style="width:${signWidth}mm;min-width:0;text-align:center"><div class="t">${title?esc(title):''}</div><div class="space" style="height:${signatureGap}mm">${signatureHTML}</div><div class="nm">${name?esc(name):''}</div></div>`:'';
          return block||stampHTML?`<div class="l-sign letter-free-sign" style="margin-top:${signGap}mm;justify-content:${justify}">${block}${stampHTML}</div>`:'';
        })()
      : (tpl.id==='memo')
        ? `<div class="l-sign"><div class="blk"><div class="t">${esc(co.signTitle||'')}</div><div class="space">${signatureHTML}</div><div class="nm">${esc(co.signName||'الاسم / التوقيع')}</div></div></div>`
        : `<div class="l-sign"><div class="blk"><div class="t">${esc(co.signTitle||'الإدارة العامة')}</div><div class="space">${signatureHTML}</div><div class="nm">${esc(co.signName||'الاسم / التوقيع والختم')}</div></div>${stampHTML}</div>`;

  const useDualGroup = !!(tpl.dualLogo || lay === 'group');
  const showWM = (std.useWatermark !== false) && st.showWatermark !== false && a.watermark && !fullpage;
  const wmHTML = showWM ? `<div class="watermark wm-img"><img src="${a.watermark}" alt=""></div>` : '';

  const inner = `
      <div class="sheet-inner">
        ${metaHTML}
        ${headHTML}
        ${recipientHTML}
        ${subjectHTML}
        ${bodyHTMLForSheet}
        ${closingHTML}
        ${attach}
        ${sign}
      </div>`;
  const printableInner=english?toLatinDigits(inner):inner;

  if(fullpage){
    const pt = Number(std.padTop ?? 45), pb = Number(std.padBottom ?? 45);
    return `
    <div class="sheet first-page sheet-fullpage" data-layout="${esc(lay)}">
      <img class="page-bg" src="${a.fullpage}" alt="">
      <div class="sheet-content" style="padding-top:${pt}mm;padding-bottom:${pb}mm">
        ${printableInner}
      </div>
    </div>`;
  }

  if(useDualGroup && !std.headerImg){
    return `
    <div class="sheet first-page" data-layout="group">
      ${renderSheetDualBannerHTML()}
      ${wmHTML}
      <div class="sheet-content">
        ${printableInner}
      </div>
      ${std.footerImg ? `<div class="lh-foot"><img src="${a.footer}" alt=""></div>` : renderSheetDualFooterHTML()}
    </div>`;
  }

  return `
  <div class="sheet first-page" data-layout="${esc(lay)}">
    <div class="lh-head"><img src="${a.header}" alt=""></div>
    ${wmHTML}
    <div class="sheet-content">
      ${printableInner}
    </div>
    <div class="lh-foot"><img src="${a.footer}" alt=""></div>
  </div>`;
}

/* ---------------- الطباعة / PDF ---------------- */
let lastPrintHTML = '';
function whenImagesReady(root){
  const imgs = [...root.querySelectorAll('img')];
  return Promise.all(imgs.map(img=>{
    if(img.complete) return Promise.resolve();
    return new Promise(res=>{ img.onload = img.onerror = res; });
  }));
}
function printHTML(html){
  lastPrintHTML = html;
  const pa = $('#printArea');
  pa.innerHTML = html;
  pa.querySelectorAll('.sheet').forEach(adaptPadding);
  document.body.classList.add('printing');
  whenImagesReady(pa).then(()=>{
    pa.querySelectorAll('.sheet').forEach(adaptPadding);
    setTimeout(()=>window.print(), 80);
  });
}
window.addEventListener('afterprint', ()=>{
  document.body.classList.remove('printing');
  const pa = $('#printArea'); if(pa) pa.innerHTML='';
});

/* ---------------- التنقل ---------------- */
const ROUTES = {
  dash:{title:'لوحة التحكم', sub:'نظرة عامة على المراسلات والأرشيف ومتابعة المجموعة'},
  new:{title:'خطاب جديد', sub:'اختر النموذج، املأ البيانات، ثم أرشِف أو اطبع'},
  archive:{title:'الأرشيف', sub:'الخطابات الصادرة وملفات الموردين والوثائق الواردة'},
  credits:{title:'الاعتمادات البنكية', sub:'الاعتمادات المستندية لاستيراد البضائع بالسعر الرسمي لمصرف ليبيا المركزي — القرار موافقة أو رفض كاملاً، التغطية النقدية 100% بالدينار'},
  trackers:{title:'جداول المتابعة اليومية', sub:'متابعة السيارات، التراخيص، الإقامات، الشحنات والمراجعات اليومية بترويسات الشركات'},
  supplierTracking:{title:'متابعة الموردين', sub:'جدول مستقل لمتابعة ملفات الشراء والتوريد وحالات التسليم'},
  supplierDocs:{title:'وثائق الموردين', sub:'أرشيف مستندات الموردين، منظّم حسب المورد وملف العملية'},
  articles:{title:'قاعدة الأصناف', sub:'أصناف ومقالات الشركة: الباركود، الصورة، الأبعاد والوزن، التغليف والسعر الافتراضي — لتعبئة الطلبيات تلقائياً'},
  group:{title:'وثائق الشركات', sub:'أرشيف وثائق كل شركة على حدة: السجلات، العقود، التعميمات واللوائح — تُطبع بحسب شعار الشركة وترويستها'},

  employees:{title:'الموظفون', sub:'قائمة الموظفين لتعبئة الخطابات تلقائياً'},
  companies:{title:'الشركات', sub:'بيانات الشركات والترويسة والتوقيع'},
  settings:{title:'الإعدادات والنسخ الاحتياطي', sub:'التفضيلات، التصدير والاستيراد'},
};
let currentRoute = 'dash';
let creditOpenId = '';      // ملف الاعتماد المفتوح حالياً (إن وُجد)
let composerState = { tplId:null, values:{}, editingId:null, ref:null };

function freeLetterValues(values={}, company=activeCompany()){
  const next={...values};
  if(!Object.prototype.hasOwnProperty.call(next,'closing'))next.closing='وتفضلوا بقبول فائق الاحترام والتقدير';
  if(!Object.prototype.hasOwnProperty.call(next,'signTitle'))next.signTitle=company.signTitle||'الإدارة العامة';
  if(!Object.prototype.hasOwnProperty.call(next,'signName'))next.signName=company.signName||'المفوض العام للشركة';
  const defaults={recipientAlign:'right',recipientGap:5,subjectAlign:'right',subjectGap:6,bodyAlign:'justify',bodyIndent:8,bodyWidth:'100%',bodyGap:0,closingAlign:'right',closingGap:14,signAlign:'right',signGap:12,signWidth:55,signatureGap:16};
  for(const [key,value] of Object.entries(defaults))if(!Object.prototype.hasOwnProperty.call(next,key))next[key]=value;
  return next;
}
function freshComposer(tplId){
  const id=tplId || composerState.tplId || 'att_work';
  const values={date:todayISO(),_recipientHonorific:'— المحترمين'};
  if(id==='free')Object.assign(values,freeLetterValues({},activeCompany()));
  if(id==='supplier_order_ar'){
    values.currency='LYD';
    values.items=[emptyOrderArItem()];
    values.columns=resolveOrderArColumns(values);
  }
  composerState = { tplId:id, values, editingId:null, ref:null };
}
function go(route, params){
  const [name, arg] = String(route).split('/');
  currentRoute = name;
  if(name==='new'){
    if(arg && arg!==composerState.tplId) freshComposer(arg);
    else if(!composerState.tplId) freshComposer(arg||'att_work');
  }
  render(route, params);
  window.scrollTo({top:0,behavior:'instant'});
  if(API_ON && SYNC_PENDING && name !== 'new') requestBackgroundSync().catch(()=>{});
}

function renderCompanySwitch(routeName=''){
  const sel = $('#coSwitch');
  if(!sel) return;
  const label=sel.closest('.co-switch')?.querySelector('.lbl');
  if(routeName==='group'){
    if(label) label.textContent='فلترة الوثائق:';
    sel.innerHTML = `<option value="all" ${groupDocUI.scope==='all'?'selected':''}>كل الشركات</option>` +
      DB.companies.map(c=>`<option value="${esc(c.id)}" ${c.id===groupDocUI.scope?'selected':''}>${esc(c.short)} — ${esc(c.code)}</option>`).join('');
    sel.onchange=()=>{groupDocUI.scope=sel.value;render(currentRoute);};
    return;
  }
  if(routeName==='trackers'){
    if(label) label.textContent='فلترة الجدول:';
    const filters=trackerCompanyFilters().map(c=>[c.id,c.label]);
    sel.innerHTML=filters.map(([id,title])=>`<option value="${id}" ${id===trackerUI.companyFilter?'selected':''}>${esc(title)}</option>`).join('');
    sel.onchange=()=>{trackerUI.companyFilter=sel.value;render(currentRoute);};
    return;
  }
  if(label) label.textContent='الشركة:';
  sel.innerHTML = DB.companies.map(c=>`<option value="${c.id}" ${c.id===DB.settings.activeCompany?'selected':''}>${esc(c.short)} — ${esc(c.code)}</option>`).join('');
  sel.onchange = ()=>{
    DB.settings.activeCompany = sel.value; saveDB(true);
    freshComposer(composerState.tplId);
    render(currentRoute);
    toast('الشركة النشطة: ' + companyById(sel.value).short);
  };
}
function render(route){
  const name = String(route||currentRoute).split('/')[0];
  renderCompanySwitch(name);
  $$('.nav a').forEach(a=>a.classList.toggle('active', a.dataset.route===name));
  const meta = ROUTES[name] || ROUTES.dash;
  $('#pageTitle').textContent = meta.title;
  $('#pageSub').textContent = meta.sub;
  const box = $('#view');
  if(name==='dash') box.innerHTML = viewDash();
  else if(name==='new') box.innerHTML = viewComposer();
  else if(name==='archive') box.innerHTML = viewArchive();
  else if(name==='credits'){
    const cid = String(route||currentRoute).split('/')[1] || '';
    if(cid){ creditOpenId = cid; box.innerHTML = viewCredit(cid); }
    else { creditOpenId = ''; box.innerHTML = viewCredits(); }
  }
  else if(name==='trackers') box.innerHTML = viewTrackers();
  else if(name==='supplierTracking') box.innerHTML = viewSupplierTrackingPage();
  else if(name==='supplierDocs') box.innerHTML = viewSupplierDocumentsPage();
  else if(name==='group') box.innerHTML = viewGroupDocs();
  else if(name==='articles') box.innerHTML = typeof viewArticles==='function' ? viewArticles() : '';
  else if(name==='employees') box.innerHTML = viewEmployees();
  else if(name==='companies') box.innerHTML = viewCompanies();
  else if(name==='settings') box.innerHTML = viewSettings();
  bindView(name);
}

/* ============================================================
   لوحة التحكم
   ============================================================ */
function viewDash(){
  const L = DB.letters;
  const y = new Date().getFullYear(), m = new Date().getMonth();
  const thisMonth = L.filter(l=>{ const d=new Date(l.createdAt); return d.getFullYear()===y && d.getMonth()===m; }).length;
  const archived = L.filter(l=>l.status==='archived').length;
  const company = activeCompany();
  const recent = [...L].sort((a,b)=>b.createdAt-a.createdAt).slice(0,7);
  const byTpl = {};
  L.forEach(l=> byTpl[l.tplName] = (byTpl[l.tplName]||0)+1);
  const topTpls = Object.entries(byTpl).sort((a,b)=>b[1]-a[1]).slice(0,5);
  const maxTop = topTpls.length? topTpls[0][1] : 1;

  return `
  <div class="stats">
    <div class="stat"><div class="ico">📚</div><div><div class="v">${L.length}</div><div class="l">إجمالي الخطابات في الأرشيف</div></div></div>
    <div class="stat green"><div class="ico">✅</div><div><div class="v">${archived}</div><div class="l">خطابات مُعتمدة ومؤرشفة</div></div></div>
    <div class="stat gold" style="cursor:pointer" data-go="trackers"><div class="ico">📊</div><div><div class="v">${(DB.trackers||[]).length}</div><div class="l">جداول المتابعة النشطة</div></div></div>
    <div class="stat red" style="cursor:pointer" data-go="group"><div class="ico">🗂️</div><div><div class="v">${(DB.groupDocs||[]).length}</div><div class="l">وثائق المجموعة المشتركة</div></div></div>
  </div>

  ${renderDashGroupAlertsHTML()}

  ${(()=>{ crEnsure(DB); const all = DB.credits||[]; if(!all.length) return '';
    const cs = creditStats(all);
    const attention = all.filter(d=>creditHealth(d).level==='danger' && d.stage!=='close' && d.decision!=='rejected').slice(0,4);
    return `<div class="card" style="margin-bottom:16px">
      <div class="card-h"><h3>🏦 الاعتمادات المستندية لاستيراد البضائع</h3>
        <span class="badge blue">${cs.active} اعتماد جارٍ</span>
        ${cs.late? `<span class="badge red">${cs.late} يحتاج تدخلاً</span>`:''}
        <div class="spacer"></div>
        <button class="btn btn-sm btn-primary" data-go="credits">فتح منطقة الاعتمادات ←</button>
      </div>
      ${attention.length? `<div class="small muted mb10">اعتمادات تحتاج متابعة (مهلة جمركي / انتهاء صلاحية):</div>
      ${attention.map(d=>`<div class="flex" style="justify-content:space-between;border-bottom:1px dashed var(--line);padding:7px 0;flex-wrap:wrap">
        <span><b>${esc(d.supplierName||'المستفيد')}</b> <span class="small muted">${esc(d.goodsDesc||'')} · ${esc(d.currency||'USD')} ${fnum(d.amountFX)}</span></span>
        <span class="badge red">${esc(creditHealth(d).label)}</span>
        <button class="btn btn-sm" data-go="credits/${esc(d.id)}">متابعة ←</button>
      </div>`).join('')}`
      : `<div class="small muted">لا توجد اعتمادات متأخرة — ${cs.approved} مُوافق عليه، ${cs.pending} قيد الدراسة حتى الآن.</div>`}
    </div>`;
  })()}

  <div style="display:grid;grid-template-columns:1.6fr 1fr;gap:16px" class="dash-grid">
    <div class="card pad0">
      <div class="card-h" style="padding:16px 18px 0;margin-bottom:10px">
        <h3>أحدث الخطابات</h3><div class="spacer"></div>
        <button class="btn btn-sm" data-go="archive">عرض الأرشيف كاملاً ←</button>
      </div>
      ${recent.length ? `
      <div class="table-wrap">
        <table class="tbl">
          <thead><tr><th>الرقم</th><th>النموذج</th><th>المعني</th><th>التاريخ</th><th></th></tr></thead>
          <tbody>
          ${recent.map(l=>`<tr>
            <td class="ref">${esc(l.ref)}</td>
            <td>${esc(l.tplName)}<div class="sub">${esc(l.tplCatName||'')}</div></td>
            <td>${esc(l.person||'—')}</td>
            <td class="small muted">${fdate(toISO(l.createdAt),'short')}</td>
            <td><div class="row-actions"><button class="btn btn-sm" data-open="${l.id}">عرض</button></div></td>
          </tr>`).join('')}
          </tbody>
        </table>
      </div>` : `<div class="empty"><span class="big">📄</span>لا توجد خطابات بعد — ابدأ بإنشاء خطاب جديد</div>`}
    </div>

    <div style="display:flex;flex-direction:column;gap:16px">
      <div class="card">
        <div class="card-h"><h3>خطاب جديد</h3></div>
        <div class="small muted mb10">اختر النموذج المناسب وابدأ مباشرة:</div>
        <div style="display:flex;flex-direction:column;gap:7px">
          ${['att_work','att_salary','mission','leave','letter','supplier_order_ar'].map(id=>{
            const t = TPL_BY_ID[id]; if(!t) return '';
            return `<button class="btn" style="justify-content:flex-start" data-new="${t.id}"><span>${t.icon}</span> ${t.name}</button>`;
          }).join('')}
        </div>
        <div class="hr"></div>
        <button class="btn btn-primary" style="width:100%;justify-content:center" data-go="new">كل النماذج (${allTemplates(false).length}) ←</button>
      </div>

      <div class="card">
        <div class="card-h"><h3>الشركة النشطة</h3></div>
        <div class="pill-co mb10">${esc(company.short)} — ${esc(company.code)}</div>
        <div class="small muted" style="line-height:1.8">
          ${esc(company.address||'—')}<br>
          ${esc(company.phone||'')}<br>
          ${esc(company.email||'')} ${company.web? '· '+esc(company.web):''}
        </div>
        <button class="btn btn-sm mt14" data-go="companies">تغيير / تعديل الشركات</button>
      </div>

      ${topTpls.length? `<div class="card">
        <div class="card-h"><h3>أكثر النماذج استخداماً</h3></div>
        ${topTpls.map(([n,c])=>`
          <div style="margin-bottom:9px">
            <div class="flex" style="justify-content:space-between;font-size:12.5px"><span>${esc(n)}</span><b>${c}</b></div>
            <div style="height:6px;background:#eef1f7;border-radius:6px;margin-top:3px"><div style="height:6px;border-radius:6px;background:linear-gradient(90deg,#12305f,#2b62b8);width:${Math.round(c/maxTop*100)}%"></div></div>
          </div>`).join('')}
      </div>`:''}
    </div>
  </div>`;
}

/* ============================================================
   إنشاء خطاب
   ============================================================ */
function openComposer(tplId, record){
  if(record){
    let values={...record.values,_archiveSupplier:record.values?._archiveSupplier||record.supplierName||''};
    if(!Object.prototype.hasOwnProperty.call(values,'_recipientHonorific'))values._recipientHonorific='— المحترمين';
    if(record.tplId==='free')values=freeLetterValues(values);
    composerState = { tplId:record.tplId, values, editingId:record.id, ref:record.ref };
  }else{
    freshComposer(tplId);
  }
}
function supplierOrderItemsHTML(items){
  const rows=(Array.isArray(items)&&items.length?items:[{}]);
  return `<div class="field span2"><label>بنود طلب الشراء / عرض السعر <span class="req">*</span></label>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>Supplier Code</th><th>Description (EN)</th><th>Quantity</th><th>Unit price (اختياري)</th><th></th></tr></thead><tbody>${rows.map((x,i)=>`<tr class="po-item-row"><td>${i+1}</td><td><input data-po-field="code" value="${esc(x.code||'')}" placeholder="Supplier SKU / code" style="min-width:130px"></td><td><input data-po-field="description" value="${esc(x.description||'')}" placeholder="Item description in English" style="min-width:230px"></td><td><input data-po-field="quantity" type="number" min="0" step="any" value="${esc(x.quantity||'')}" style="width:90px"></td><td><input data-po-field="unitPrice" type="number" min="0" step="any" value="${esc(x.unitPrice||'')}" style="width:110px"></td><td><button type="button" class="btn btn-sm btn-red" data-po-remove="${i}" title="حذف البند">✕</button></td></tr>`).join('')}</tbody></table></div>
    <div class="field mt8"><label>إدراج جدول من Word أو Excel</label><textarea id="poTablePaste" rows="3" placeholder="انسخ خلايا الجدول من Word أو Excel ثم الصقها هنا (الكود، الوصف، الكمية، السعر اختيارياً)."></textarea><div class="flex mt8"><button type="button" class="btn btn-sm" data-po-import-table>إدراج الجدول الملصوق</button><label class="btn btn-sm" style="margin:0">استيراد CSV<input id="poTableFile" type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" style="display:none"></label><button type="button" class="btn btn-sm" data-po-add>+ إضافة بند يدوياً</button></div></div>
    <div class="small muted mt8">يمكنك لصق خلايا محددة من Word أو Excel مباشرة؛ أو استيراد جدول CSV. أدخل رمز الصنف والوصف والكمية؛ السعر اختياري.</div></div>`;
}
function parseSupplierTableText(text){
  const lines=String(text||'').split(/\r?\n/).filter(line=>line.trim()); if(!lines.length) return [];
  const first=lines[0], delimiter=first.includes('\t')?'\t':(first.includes(';')?';':',');
  const parseLine=line=>{const cells=[];let value='',quoted=false;for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'){if(quoted&&line[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}else if(ch===delimiter&&!quoted){cells.push(value.trim());value='';}else value+=ch;}cells.push(value.trim());return cells;};
  let matrix=lines.map(parseLine),header=matrix[0].map(x=>x.toLowerCase());
  const hasHeader=header.some(x=>/(code|sku|description|quantity|\bqty\b|price|رمز|كود|وصف|الكمية|السعر)/i.test(x));
  let map={code:0,description:1,quantity:2,unitPrice:3};
  if(hasHeader){
    const find=pattern=>header.findIndex(x=>pattern.test(x));
    map={code:find(/code|sku|رمز|كود/),description:find(/description|item|product|وصف|الصنف/),quantity:find(/quantity|\bqty\b|الكمية|عدد/),unitPrice:find(/unit.?price|price|السعر/)};
    matrix=matrix.slice(1);
  }
  return matrix.map(c=>({code:c[map.code]||'',description:c[map.description]||'',quantity:toLatinDigits(c[map.quantity]||''),unitPrice:map.unitPrice>=0?toLatinDigits(c[map.unitPrice]||''):''})).filter(x=>x.code||x.description||x.quantity||x.unitPrice);
}
function importSupplierTable(text){
  const items=parseSupplierTableText(text);
  if(!items.length){toast('لم يتم العثور على صفوف في الجدول','err');return;}
  const values=currentValues(); values.items=items; composerState.values=values; render('new'); toast(`تم إدراج ${items.length} بنداً`);
}
function viewComposer(){
  const tpl = TPL_BY_ID[composerState.tplId] || allTemplates(false)[0];
  if(!composerState.tplId) composerState.tplId = tpl.id;
  const v = composerState.values;
  const ref = composerState.editingId ? composerState.ref : peekRef(tpl.code);

  return `
  <div class="workbench">
    <div class="panel panel-sticky no-print">
      <div class="panel-h"><h3>النموذج</h3><div class="spacer"></div>
        <span class="badge blue">${esc(activeCompany().short)}</span>
      </div>

      <details class="tpl-picker">
        <summary>تغيير النموذج <span class="small muted">— ${esc(tpl.name)}</span></summary>
        <div class="tpl-picker-list">${CATS.map(cat=>{
          const ts=allTemplates(false).filter(t=>t.cat===cat.id); if(!ts.length) return '';
          return `<section class="tpl-category"><div class="tpl-category-title">${esc(cat.icon)} ${esc(cat.name)}</div><div class="tpl-grid">${ts.map(t=>`
            <button type="button" class="tpl ${t.id===tpl.id?'active':''}" data-tpl="${esc(t.id)}" title="${esc(t.desc)}">
              <span class="ti">${esc(t.icon)}</span><span class="tn">${esc(t.name)}</span>
            </button>`).join('')}</div></section>`;
        }).join('')}</div>
      </details>

      <div class="current-template">
        <div class="current-template-name">${esc(tpl.icon)} ${esc(tpl.name)}</div>
        <div class="small muted">${esc(tpl.desc)}</div>
        <span class="badge ${CATS.find(c=>c.id===tpl.cat).color}">${esc(CATS.find(c=>c.id===tpl.cat).name)}</span>
        ${!tpl.isCustom?`<button type="button" class="btn btn-sm template-content-launch" data-template-content-edit="${esc(tpl.id)}">${templateContentOverride(tpl.id)?'✏️ تعديل النص المخصص':'✏️ تعديل النص الافتراضي'}</button>`:''}
      </div>

      <div class="hr"></div>
      <form id="letterForm" class="grid2" onsubmit="return false">
        ${tpl.fields.map(f=>fieldHTML(f, v[f.k] ?? '')).join('')}
        ${tpl.id==='supplier_order'?supplierOrderItemsHTML(v.items):''}
        ${tpl.id==='supplier_order_ar'&&typeof supplierOrderArItemsHTML==='function'?supplierOrderArItemsHTML(v):''}
        ${tpl.to&&!tpl.noTo?`<div class="field span2"><label>عبارة الاحترام بعد اسم الجهة المستلمة (اتركها فارغة لحذفها)</label><input name="_recipientHonorific" value="${esc(v._recipientHonorific??'— المحترمين')}" placeholder="مثال: — المحترمين"></div>`:''}
        <div class="field span2"><label>المورد المرتبط بالخطاب (اختياري — لتصنيفه في أرشيف الموردين)</label><input name="_archiveSupplier" list="supplierNameOptions" value="${esc(v._archiveSupplier||v.supplierName||'')}" placeholder="اختر أو اكتب اسم المورد"><datalist id="supplierNameOptions">${supplierNames().map(n=>`<option value="${esc(n)}">`).join('')}</datalist></div>
        ${activeCompany().signatureImg||activeCompany().stampImg?`<div class="field span2 letter-auth-controls"><label>التوقيع والختم في هذا الخطاب</label><div class="flex">${activeCompany().signatureImg?`<label class="letter-auth-option"><input type="checkbox" name="_includeSignature" ${v._includeSignature!==false?'checked':''}> إدراج التوقيع</label>`:''}${activeCompany().stampImg&&DB.settings.showStamp!==false?`<label class="letter-auth-option"><input type="checkbox" name="_includeStamp" ${v._includeStamp!==false?'checked':''}> إدراج صورة الختم</label>`:''}</div><small class="muted">تُدار الصور من صفحة الشركات، وتُحفظ هذه الخيارات مع الخطاب.</small></div>`:''}
      </form>

      <div class="actions">
        <button class="btn btn-sm" data-act="letter-document-import">📤 استيراد مستند</button>
        <input id="letterDocumentInput" type="file" accept="image/*,.pdf,.docx,.xlsx,.csv,.txt" hidden>
        <button class="btn btn-primary" data-act="archive">💾 أرشفة الخطاب</button>
        <button class="btn btn-gold" data-act="pdf">🖨️ طباعة / PDF</button>
        <button class="btn btn-sm" data-act="word">📝 تصدير Word</button>
        ${(tpl.id==='supplier_order'||tpl.id==='supplier_order_ar')?'<button class="btn btn-gold" data-act="archive-download">💾 حفظ وأرشفة + تحميل PDF</button><button class="btn btn-sm" data-act="blank-model">⬇ تحميل نموذج فارغ PDF</button>':''}
      </div>
      <div class="actions" style="border-top:none;margin-top:8px;padding-top:0">
        <button class="btn btn-sm" data-act="draft">حفظ كمسودة</button>
        <button class="btn btn-sm" data-act="reset">خطاب جديد (تفريغ)</button>
        ${composerState.editingId? `<button class="btn btn-sm btn-red" data-act="cancel-edit">إلغاء التعديل</button>`:''}
      </div>
      <div class="small muted mt8" style="text-align:center" id="refHint">
        ${composerState.editingId? `تعديل الخطاب رقم <b>${esc(ref)}</b>` : `سيُسجَّل الرقم المرجعي تلقائياً: <b>${esc(ref)}</b>`}
      </div>
    </div>

    <div class="preview-wrap">
      <div class="preview-bar no-print">
        <span class="dot"></span> معاينة مباشرة — مقاس A4
        <div class="spacer"></div>
        <button class="btn btn-sm" data-act="pdf">تحميل PDF</button>
      </div>
      <div class="preview-stage" id="preview"><div class="sheet-holder">${renderSheetHTML(tpl, v, {ref})}</div></div>
    </div>
  </div>`;
}

function hasRichTextMarkup(value){return /<(?:p|div|br|strong|b|em|i|u|s|strike|span|ul|ol|li|blockquote|font)\b/i.test(String(value||''));}
function sanitizeRichTextHTML(value){
  if(typeof DOMParser==='undefined')return esc(value||'');
  const parsed=new DOMParser().parseFromString(`<div>${String(value||'')}</div>`,'text/html');
  const root=parsed.body.firstElementChild;
  const allowed=new Set(['P','DIV','BR','B','STRONG','I','EM','U','S','STRIKE','SPAN','UL','OL','LI','BLOCKQUOTE','FONT']);
  const sizeMap={1:'8pt',2:'10pt',3:'12pt',4:'14pt',5:'18pt',6:'24pt',7:'36pt'};
  const clean=node=>{
    if(node.nodeType===3)return esc(node.nodeValue||'');
    if(node.nodeType!==1)return '';
    const tag=node.tagName;
    if(['SCRIPT','STYLE','IFRAME','OBJECT','SVG','MATH','TEMPLATE'].includes(tag))return '';
    const children=[...node.childNodes].map(clean).join('');
    if(!allowed.has(tag))return children;
    if(tag==='BR')return '<br>';
    const styles=[];
    const align=(node.style?.textAlign||node.getAttribute('align')||'').toLowerCase();
    if(['left','right','center','justify'].includes(align))styles.push(`text-align:${align}`);
    let fontSize=(node.style?.fontSize||'').trim();
    if(tag==='FONT'&&!fontSize&&sizeMap[node.getAttribute('size')])fontSize=sizeMap[node.getAttribute('size')];
    if(/^(?:[8-9]|[1-6][0-9]|7[0-2])(?:px|pt)$/.test(fontSize))styles.push(`font-size:${fontSize}`);
    const fontMap={'cairo':'Cairo, sans-serif','arial':'Arial, sans-serif','tahoma':'Tahoma, sans-serif','times new roman':'Times New Roman, serif','traditional arabic':'Traditional Arabic, serif'};
    const rawFont=(node.style?.fontFamily||node.getAttribute('face')||'').replace(/[\"']/g,'').split(',')[0].trim().toLowerCase();
    if(fontMap[rawFont])styles.push(`font-family:${fontMap[rawFont]}`);
    const rawColor=(node.style?.color||node.getAttribute('color')||'').trim().toLowerCase();
    const hexColor=rawColor.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
    const rgbColor=rawColor.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/);
    if(hexColor)styles.push(`color:${rawColor}`);
    else if(rgbColor&&rgbColor.slice(1).every(value=>Number(value)<=255))styles.push(`color:#${rgbColor.slice(1).map(value=>Number(value).toString(16).padStart(2,'0')).join('')}`);
    const style=styles.length?` style="${styles.join(';')}"`:'';
    return `<${tag.toLowerCase()}${style}>${children}</${tag.toLowerCase()}>`;
  };
  return [...root.childNodes].map(clean).join('');
}
function richTextEditorContent(value){
  const text=String(value||'');
  if(hasRichTextMarkup(text))return sanitizeRichTextHTML(text);
  return text.split(/\r?\n/).map(line=>line?esc(line):'<br>').join('<br>');
}
function richTextOutputHTML(value){
  const text=String(value||'');
  if(hasRichTextMarkup(text))return sanitizeRichTextHTML(text);
  return text.split(/\r?\n/).map(line=>line.trim()?`<p class="indent">${esc(line)}</p>`:'<p>&nbsp;</p>').join('');
}
function fieldHTML(f, val){
  const req = f.req? '<span class="req"> *</span>' : '';
  const span = f.span===2? 'span2' : '';
  if(f.type==='employee'){
    const list = employeesOf(DB.settings.activeCompany);
    return `<div class="field span2">
      <label>${esc(f.label)}${req}</label>
      <select name="${esc(f.k)}" data-emp-select="${esc(f.k)}">
        <option value="">${list.length?'— إدخال يدوي —':'— لا يوجد موظفون مسجلون لهذه الشركة —'}</option>
        ${list.map(e=>`<option value="${esc(e.id)}" ${val===e.id?'selected':''}>${esc(e.name)}${e.position? ' — '+esc(e.position):''}</option>`).join('')}
      </select>
    </div>`;
  }
  if(f.type==='layout-heading'){
    return `<div class="field span2 letter-layout-heading"><div class="hr"></div><h3>${esc(f.label)}</h3><p class="small muted">اضبط محاذاة كل جزء والمسافات وعرض كتلة التوقيع. تظهر التغييرات مباشرة في المعاينة ويمكن تعديلها قبل الحفظ.</p></div>`;
  }
  if(f.type==='richtext'){
    return `<div class="field span2 rich-text-field"><label>${esc(f.label)}${req}</label>
      <div class="rich-editor-toolbar no-print" role="toolbar" aria-label="تنسيق نص الخطاب">
        <select data-rich-font aria-label="نوع الخط" title="نوع الخط"><option value="">نوع الخط</option><option value="Cairo">Cairo</option><option value="Arial">Arial</option><option value="Tahoma">Tahoma</option><option value="Times New Roman">Times New Roman</option><option value="Traditional Arabic">Traditional Arabic</option></select>
        <select data-rich-size aria-label="حجم الخط" title="حجم الخط"><option value="2">10</option><option value="3" selected>12</option><option value="4">14</option><option value="5">18</option><option value="6">24</option><option value="7">36</option></select>
        <label class="rich-color-picker" title="لون النص">A<input type="color" data-rich-color value="#1f2937" aria-label="لون النص"></label>
        <button type="button" data-rich-command="bold" title="عريض"><b>ع</b></button><button type="button" data-rich-command="italic" title="مائل"><i>م</i></button><button type="button" data-rich-command="underline" title="تحته خط"><u>س</u></button><button type="button" data-rich-command="strikeThrough" title="يتوسطه خط"><s>ش</s></button>
        <span class="rich-toolbar-sep"></span>
        <button type="button" data-rich-command="justifyRight" title="محاذاة لليمين">☰<small>يمين</small></button><button type="button" data-rich-command="justifyCenter" title="توسيط">☰<small>وسط</small></button><button type="button" data-rich-command="justifyLeft" title="محاذاة لليسار">☰<small>يسار</small></button><button type="button" data-rich-command="justifyFull" title="ضبط النص من الجانبين">▤<small>ضبط</small></button>
        <span class="rich-toolbar-sep"></span>
        <button type="button" data-rich-command="indent" title="زيادة الإزاحة">⇥</button><button type="button" data-rich-command="outdent" title="تقليل الإزاحة">⇤</button>
        <button type="button" data-rich-command="insertUnorderedList" title="قائمة نقطية">• قائمة</button><button type="button" data-rich-command="insertOrderedList" title="قائمة مرقمة">1. قائمة</button>
        <button type="button" data-rich-command="removeFormat" title="إزالة التنسيق">مسح التنسيق</button>
      </div>
      <div class="rich-editor-surface" contenteditable="true" role="textbox" aria-multiline="true" dir="rtl" data-rich-editor="${esc(f.k)}" data-placeholder="اكتب نص الخطاب وحدد جزءاً منه لتنسيقه">${richTextEditorContent(val)}</div></div>`;
  }
  if(f.type==='textarea'){
    return `<div class="field span2"><label>${esc(f.label)}${req}</label>
      <textarea name="${f.k}" rows="${f.rows||4}" placeholder="${esc(f.ph||'')}">${esc(val)}</textarea></div>`;
  }
  if(f.type==='select'){
    return `<div class="field"><label>${esc(f.label)}${req}</label>
      <select name="${f.k}">${(f.options||[]).map(o=>{const value=typeof o==='object'?o.value:o,label=typeof o==='object'?o.label:o;return `<option value="${esc(value)}" ${String(value)===String(val)?'selected':''}>${esc(label)}</option>`}).join('')}</select></div>`;
  }
  const type = f.type||'text';
  const numericAttrs=type==='number'?`step="${Number(f.step)||1}" min="${Number.isFinite(Number(f.min))?Number(f.min):0}" max="${Number.isFinite(Number(f.max))?Number(f.max):999}" inputmode="decimal"`:'';
  return `<div class="field ${span}"><label>${esc(f.label)}${req}</label>
    <input type="${type}" name="${f.k}" value="${esc(val)}" placeholder="${esc(f.ph||'')}" ${numericAttrs}></div>`;
}

/* ============================================================
   الأرشيف
   ============================================================ */
let archiveFilter = { q:'', tpl:'', company:'', from:'', to:'' };
let archiveSection='letters';
let supplierArchiveMode='received';
let supplierArchiveFilter='';
let supplierArchiveSearch='';
let supplierArchiveTypeFilter='';
let supplierArchiveFolderFilters={};
let supplierArchiveOpenFolder='';
let supplierArchiveOpenDossier='';
let supplierArchiveSupplierTab={};
let supplierArchiveFinanceFilter='';
const SUPPLIER_DOSSIER_TYPES=[
  {id:'lc',label:'اعتماد مستندي'},
  {id:'cash',label:'نقدي'},
];
const SUPPLIER_DELIVERY_STATUSES=[
  {id:'quote',label:'طلب عرض أسعار'},
  {id:'ordered',label:'تم تأكيد أمر الشراء'},
  {id:'finance',label:'إجراء مصرفي / دفع'},
  {id:'shipped',label:'تم الشحن'},
  {id:'customs',label:'تخليص جمركي'},
  {id:'delivered',label:'تم الاستلام'},
  {id:'closed',label:'مكتمل / مغلق'},
];
const SUPPLIER_DOC_NATURES=[
  {id:'quote_request',label:'طلب عرض أسعار',icon:'📨'},
  {id:'quotation',label:'عرض أسعار / فاتورة مبدئية',icon:'🧾'},
  {id:'invoice',label:'فاتورة تجارية / فاتورة عرض أسعار',icon:'📄'},
  {id:'purchase',label:'أمر شراء / طلب',icon:'🛒'},
  {id:'bank',label:'مستندات مصرفية / اعتماد',icon:'🏦'},
  {id:'shipping',label:'مستندات شحن / بوليصة',icon:'🚚'},
  {id:'customs',label:'مستندات جمركية',icon:'🛃'},
  {id:'payment',label:'إيصال / مستند مالي',icon:'💳'},
  {id:'final_receipt',label:'استلام نهائي / محضر استلام',icon:'📦'},
  {id:'certificate',label:'شهادة / ترخيص',icon:'📜'},
  {id:'contract',label:'عقد / اتفاقية',icon:'🤝'},
  {id:'commercial_registry',label:'السجل التجاري',icon:'🏢'},
  {id:'chamber_commerce',label:'شهادة غرفة التجارة',icon:'🏛️'},
  {id:'tax_registration',label:'شهادة التسجيل الضريبي',icon:'🧾'},
  {id:'business_license',label:'رخصة مزاولة النشاط',icon:'📜'},
  {id:'company_statute',label:'عقد التأسيس / النظام الأساسي',icon:'⚖️'},
  {id:'legal_authorization',label:'تفويض قانوني',icon:'✍️'},
  {id:'other',label:'أخرى',icon:'📄'},
];
const SUPPLIER_LEGAL_DOC_NATURE_IDS=['commercial_registry','chamber_commerce','tax_registration','business_license','company_statute','legal_authorization','certificate','contract'];
const SUPPLIER_LEGAL_DOC_NATURES=SUPPLIER_DOC_NATURES.filter(n=>SUPPLIER_LEGAL_DOC_NATURE_IDS.includes(n.id));
function supplierDocNatureSelect(selected='',attrs='',includeAll=true,natures=SUPPLIER_DOC_NATURES){
  return `<select ${attrs}>${includeAll?'<option value="">كل أنواع الوثائق</option>':''}${natures.map(n=>`<option value="${n.id}" ${n.id===selected?'selected':''}>${n.icon} ${esc(n.label)}</option>`).join('')}</select>`;
}
function supplierLegalArchiveRecord(supplierName){
  const key=String(supplierName||'').trim().toLowerCase();
  return (DB.groupDocs||[]).find(d=>d.supplierLegalArchive&&String(d.supplierName||'').trim().toLowerCase()===key)||null;
}
function supplierLegalDocsFor(supplierName,dossiers=[]){
  const docs=[];const profile=supplierLegalArchiveRecord(supplierName);
  (profile?.documents||[]).forEach(file=>docs.push({file,record:profile}));
  dossiers.filter(d=>String(d.supplierName||'').trim().toLowerCase()===String(supplierName||'').trim().toLowerCase()).forEach(record=>{
    (record.documents||[]).filter(file=>SUPPLIER_LEGAL_DOC_NATURE_IDS.includes(file.nature||'other')).forEach(file=>docs.push({file,record}));
  });
  const q=String(supplierArchiveSearch||'').trim().toLowerCase();
  const type=supplierArchiveTypeFilter||'';
  return docs.filter(({file})=>(!type||file.nature===type)&&(!q||String(supplierName||'').toLowerCase().includes(q)||`${file.title||''} ${file.fileName||''} ${file.nature||''}`.toLowerCase().includes(q)));
}
function supplierDossierTypeLabel(id){return SUPPLIER_DOSSIER_TYPES.find(x=>x.id===id)?.label||'غير محدد';}
function supplierDeliveryStatusLabel(id){return SUPPLIER_DELIVERY_STATUSES.find(x=>x.id===id)?.label||'غير محدد';}
function supplierDeliveryStatusSelect(selected='',attrs=''){
  return `<select ${attrs}><option value="">غير محدد</option>${SUPPLIER_DELIVERY_STATUSES.map(x=>`<option value="${x.id}" ${x.id===selected?'selected':''}>${esc(x.label)}</option>`).join('')}</select>`;
}
function supplierDossierTypeSelect(selected='',attrs='',includeBlank=true){
  return `<select ${attrs}>${includeBlank?'<option value="">غير محدد</option>':''}${SUPPLIER_DOSSIER_TYPES.map(x=>`<option value="${x.id}" ${x.id===selected?'selected':''}>${esc(x.label)}</option>`).join('')}</select>`;
}
function supplierNames(){
  const names=[];
  (DB.groupDocs||[]).filter(d=>d.supplierDelivery||d.supplierLegalArchive).forEach(d=>names.push(d.supplierName));
  (DB.letters||[]).forEach(l=>names.push(l.supplierName||l.values?._archiveSupplier||l.values?.supplierName));
  return [...new Set(names.map(x=>String(x||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
}
function renderSupplierLegalArchive(supplier,legalEntries){
  return `<div class="supplier-legal-archive">
    <div class="toolbar no-print supplier-folder-toolbar"><span class="small muted">الوثائق القانونية تخص المورد نفسه، ويمكن الرجوع إليها من أي ملف عملية.</span><div class="spacer"></div><span class="badge blue">${legalEntries.length} وثيقة</span><button class="btn btn-primary btn-sm" data-supplier-legal-add="${esc(supplier)}">+ إضافة وثائق قانونية</button></div>
    ${legalEntries.length?`<div class="table-wrap"><table class="tbl"><thead><tr><th>نوع الوثيقة</th><th>اسم الوثيقة</th><th>مرجعها السابق</th><th>الحجم</th><th>إجراء</th></tr></thead><tbody>${legalEntries.map(({file,record})=>`<tr>
      <td>${supplierDocNatureSelect(file.nature||'commercial_registry',`data-supplier-file-category="${esc(record.id)}" data-supplier-file-id="${esc(file.id)}"`,false,SUPPLIER_LEGAL_DOC_NATURES)}</td>
      <td>${esc(file.title||file.fileName||'—')}<div class="small muted">${esc(file.fileName||'')}</div></td>
      <td>${record.supplierDelivery?esc(supplierDossierDisplayName(record)):'ملف الوثائق القانونية للمورد'}</td>
      <td>${file.size?`${(file.size/1024).toFixed(0)} ك.ب`:'—'}</td>
      <td><button class="btn btn-sm" data-supplier-file="${esc(record.id)}" data-supplier-file-id="${esc(file.id)}">فتح / تنزيل</button></td>
    </tr>`).join('')}</tbody></table></div>`:'<div class="empty supplier-dossier-empty"><span class="big">⚖️</span>لا توجد وثائق قانونية مؤرشفة لهذا المورد بعد. أضف السجل التجاري أو شهادة غرفة التجارة أو التسجيل الضريبي هنا مرة واحدة للمورد.</div>'}
  </div>`;
}
function archiveSectionTabs(){return `<div class="flex mb14 no-print" style="flex-wrap:wrap"><button class="btn ${archiveSection==='letters'?'btn-primary':''}" data-archive-section="letters">📨 الخطابات الصادرة</button><button class="btn ${archiveSection==='suppliers'?'btn-primary':''}" data-archive-section="suppliers">📦 ملفات الموردين</button><button class="btn ${archiveSection==='models'?'btn-primary':''}" data-archive-section="models">🧩 النماذج والمصادر</button></div>`;}
let archiveModelSrc = 'all';
let archiveModelQ = '';
function viewArchiveModels(){
  const all = allTemplates(true);
  const bySrc = src => all.filter(t => tplSourceOf(t) === src);
  const counts = { all: all.length };
  TPL_SOURCES.forEach(x => { counts[x.id] = bySrc(x.id).length; });
  const shownSources = archiveModelSrc === 'all' ? TPL_SOURCES.map(x => x.id) : [archiveModelSrc];
  const cardHTML = t => {
    const cat = CATS.find(c => c.id === t.cat);
    const inactive = t.isCustom && t.active === false;
    return `<div class="model-card" data-model-card data-search="${esc(`${t.name} ${t.code || ''} ${t.desc || ''}`.toLowerCase())}">
      <div class="model-card-top"><span class="model-card-ic">${esc(t.icon || '✉️')}</span>
        <div class="model-card-main"><b>${esc(t.name)}</b><div class="small muted">${esc(cat ? cat.name : '')} · <span dir="ltr">${esc(t.code || '')}</span>${t.isCustom ? ' · <span class="badge blue">مخصص</span>' : ''}${inactive ? ' <span class="badge red">متوقف</span>' : ''}</div></div></div>
      ${t.desc ? `<div class="small muted model-card-desc">${esc(t.desc)}</div>` : ''}
      <div class="flex" style="gap:7px;flex-wrap:wrap;margin-top:auto">
        <button class="btn btn-sm btn-primary" data-model-use="${esc(t.id)}" ${inactive ? 'disabled' : ''}>✎ استخدام النموذج</button>
        <button class="btn btn-sm" data-model-preview="${esc(t.id)}">👁 معاينة</button>
        ${t.isCustom ? `<button class="btn btn-sm" data-model-edit="${esc(t.id)}">✏️ تعديل</button>` : ''}
      </div>
    </div>`;
  };
  const sections = shownSources.map(srcId => {
    const list = bySrc(srcId);
    if (!list.length) return '';
    const meta = TPL_SOURCES.find(x => x.id === srcId);
    return `<div class="model-folder">
      <div class="model-folder-h"><span>${meta.icon}</span><h3>${esc(meta.name)}</h3><span class="badge grey">${list.length}</span></div>
      <div class="model-grid">${list.map(cardHTML).join('')}</div>
    </div>`;
  }).join('');
  return `
  ${archiveSectionTabs()}
  <div class="card">
    <div class="card-h"><h3>🧩 مكتبة النماذج</h3><div class="spacer"></div><span class="small muted">مجمّعة في مجلدات حسب المصدر — «استخدام النموذج» يفتحه في محرّر خطاب جديد</span></div>
    <div class="toolbar no-print">
      <div class="search"><span class="mg">🔍</span><input id="modelQ" placeholder="بحث باسم النموذج أو الرمز..." value="${esc(archiveModelQ)}"></div>
    </div>
    <div class="model-src-pills no-print">
      <button class="btn btn-sm ${archiveModelSrc === 'all' ? 'btn-primary' : ''}" data-model-src="all">📚 الكل (${counts.all})</button>
      ${TPL_SOURCES.map(x => `<button class="btn btn-sm ${archiveModelSrc === x.id ? 'btn-primary' : ''}" data-model-src="${esc(x.id)}">${x.icon} ${esc(x.name)} (${counts[x.id]})</button>`).join('')}
    </div>
    ${sections || `<div class="empty"><span class="big">🧩</span>لا توجد نماذج في هذا المصدر بعد — أضف نموذجاً مخصصاً من الإعدادات وحدّد مصدره</div>`}
  </div>`;
}
function bindArchiveModelsTab(){
  $$('[data-model-src]').forEach(b => b.onclick = () => { archiveModelSrc = b.dataset.modelSrc; render('archive'); });
  $$('[data-model-use]').forEach(b => b.onclick = () => { openComposer(b.dataset.modelUse); go('new'); });
  $$('[data-model-preview]').forEach(b => b.onclick = () => previewTemplate(b.dataset.modelPreview));
  $$('[data-model-edit]').forEach(b => b.onclick = () => templateEditorModal(b.dataset.modelEdit));
  const mq = $('#modelQ');
  if (mq) mq.oninput = () => {
    archiveModelQ = mq.value;
    const q = archiveModelQ.trim().toLowerCase();
    $$('[data-model-card]').forEach(card => { card.style.display = !q || card.dataset.search.includes(q) ? '' : 'none'; });
  };
}
function previewTemplate(tplId){
  const tpl = TPL_BY_ID[tplId]; if(!tpl) return;
  const bg = $('#modalBg');
  const values = { date: typeof todayISO === 'function' ? todayISO() : '' };
  bg.innerHTML = `<div class="modal" style="max-width:900px">
    <div class="modal-h"><h3>${esc(tpl.icon || '')} ${esc(tpl.name)}</h3><div class="spacer"></div>
      <button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b" style="background:#5b6b86;padding:14px">
      <div style="zoom:.66">${renderSheetHTML(tpl, values, {ref:'معاينة', company:activeCompany()})}</div>
    </div>
    <div class="modal-f">
      <button class="btn btn-gold" data-puse>✎ استخدام هذا النموذج</button>
      <div class="spacer"></div>
      <span class="small muted">معاينة فارغة بالقيم الافتراضية فقط</span>
    </div>
  </div>`;
  bg.classList.add('open');
  const close = bg.querySelector('[data-close]'); if (close) close.onclick = () => bg.classList.remove('open');
  const use = bg.querySelector('[data-puse]'); if (use) use.onclick = () => { bg.classList.remove('open'); openComposer(tplId); go('new'); };
}
function viewArchive(){
  if(archiveSection==='suppliers') return viewSupplierArchive();
  if(archiveSection==='models') return viewArchiveModels();
  const all = [...DB.letters].sort((a,b)=>b.createdAt-a.createdAt);
  const rows = all.filter(l=>{
    const q = archiveFilter.q.trim();
    if(q && !(`${l.ref} ${l.tplName} ${l.person} ${l.subject||''} ${l.supplierName||l.values?._archiveSupplier||''}`.includes(q))) return false;
    if(archiveFilter.tpl && l.tplId!==archiveFilter.tpl) return false;
    if(archiveFilter.company && l.companyId!==archiveFilter.company) return false;
    const d = toISO(l.createdAt);
    if(archiveFilter.from && d < archiveFilter.from) return false;
    if(archiveFilter.to && d > archiveFilter.to) return false;
    return true;
  });
  return `
  ${archiveSectionTabs()}
  <div class="card pad0">
    <div style="padding:16px 18px 0">
      <div class="toolbar no-print">
        <div class="search"><span class="mg">🔍</span>
          <input id="fq" placeholder="بحث بالرقم المرجعي، الاسم، الموضوع..." value="${esc(archiveFilter.q)}">
        </div>
        <select id="ftpl">
          <option value="">كل النماذج</option>
          ${allTemplates().map(t=>`<option value="${esc(t.id)}" ${archiveFilter.tpl===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}
        </select>
        <select id="fco">
          <option value="">كل الشركات</option>
          ${DB.companies.map(c=>`<option value="${c.id}" ${archiveFilter.company===c.id?'selected':''}>${esc(c.short)}</option>`).join('')}
        </select>
        <input type="date" id="ffrom" value="${archiveFilter.from}" title="من تاريخ">
        <input type="date" id="fto" value="${archiveFilter.to}" title="إلى تاريخ">
        <button class="btn btn-sm" data-act="csv">⬇ تصدير السجل CSV</button>
        <button class="btn btn-sm" data-act="clear-filter">مسح الفلاتر</button>
      </div>
      <div class="small muted" style="margin-bottom:8px">${rows.length} خطاب من أصل ${all.length}</div>
    </div>
    ${rows.length ? `
    <div class="table-wrap">
      <table class="tbl">
        <thead><tr>
          <th>الرقم المرجعي</th><th>النموذج</th><th>المعني / الموضوع</th><th>الشركة</th><th>تاريخ الإنشاء</th><th>الحالة</th><th style="text-align:left">إجراءات</th>
        </tr></thead>
        <tbody>
        ${rows.map(l=>`<tr>
          <td class="ref">${esc(l.ref)}</td>
          <td>${esc(l.tplName)}<div class="sub">${esc(l.tplCatName||'')}</div></td>
          <td><b>${esc(l.person||'—')}</b>${l.subject? `<div class="sub">${esc(l.subject)}</div>`:''}</td>
          <td class="small">${esc(l.companyShort||'')}</td>
          <td class="small muted">${fdate(toISO(l.createdAt),'short')}</td>
          <td><span class="badge ${l.status==='archived'?'green':'gold'}">${l.status==='archived'?'مؤرشف':'مسودة'}</span></td>
          <td><div class="row-actions">
            <button class="btn btn-sm btn-icon" data-open="${l.id}" title="عرض">👁</button>
            <button class="btn btn-sm btn-icon" data-edit="${l.id}" title="تعديل">✏️</button>
            <button class="btn btn-sm btn-icon" data-print="${l.id}" title="طباعة">🖨</button>
            <button class="btn btn-sm btn-icon" data-word="${l.id}" title="تصدير Word">W</button>
            <button class="btn btn-sm btn-icon" data-del="${l.id}" title="حذف">🗑</button>
          </div></td>
        </tr>`).join('')}
        </tbody>
      </table>
    </div>` : `<div class="empty"><span class="big">🗂️</span>${all.length? 'لا نتائج مطابقة للبحث' : 'الأرشيف فارغ — أنشئ خطاباً جديداً وسيُحفظ هنا تلقائياً'}</div>`}
  </div>`;
}
function supplierDossierDisplayName(record){
  if(record?.dossierName) return String(record.dossierName);
  if(record?.deliveryRef) return `ملف توريد ${record.deliveryRef}`;
  if(record?.deliveryDate) return `ملف توريد ${record.deliveryDate}`;
  return `ملف قديم ${String(record?.id||'').slice(-6)}`;
}
function renderSupplierTrackingList(records){
  if(!records.length) return `<div class="empty"><span class="big">🚚</span>لا توجد ملفات مطابقة. أنشئ ملف شراء أو توريد أولاً من تبويب الوثائق.</div>`;
  return `<div class="table-wrap supplier-tracking-table-wrap"><table class="tbl supplier-tracking-table"><thead><tr><th>المورد / الشركة</th><th>اسم الملف</th><th>الوضع المالي</th><th>مرجع الاعتماد / الدفع</th><th>مرحلة التسليم</th><th>التسليم المتوقع</th><th>الاستلام الفعلي</th><th>مرجع الشحنة</th><th>ملاحظات</th><th>إجراء</th></tr></thead><tbody>${records.map(d=>`<tr data-supplier-track-card="${esc(d.id)}">
    <td><b>${esc(d.supplierName||'—')}</b><div class="small muted">${esc(companyById(d.companyId).short)}</div></td>
    <td>${esc(supplierDossierDisplayName(d))}</td>
    <td>${supplierDossierTypeSelect(d.financeType||'',`data-track-field="financeType"`,false)}</td>
    <td><input data-track-field="financeRef" value="${esc(d.financeRef||'')}" placeholder="مرجع مالي" aria-label="مرجع الاعتماد أو الدفع"></td>
    <td>${supplierDeliveryStatusSelect(d.deliveryStatus||'',`data-track-field="deliveryStatus"`)}</td>
    <td><input type="date" data-track-field="expectedDeliveryDate" value="${esc(d.expectedDeliveryDate||'')}" aria-label="موعد التسليم المتوقع"></td>
    <td><input type="date" data-track-field="actualDeliveryDate" value="${esc(d.actualDeliveryDate||'')}" aria-label="تاريخ الاستلام الفعلي"></td>
    <td><input data-track-field="deliveryRef" value="${esc(d.deliveryRef||'')}" placeholder="مرجع الشحنة" aria-label="مرجع الشحنة"></td>
    <td><input data-track-field="deliveryNotes" value="${esc(d.deliveryNotes||'')}" placeholder="ملاحظات" aria-label="ملاحظات المتابعة"></td>
    <td><div class="row-actions supplier-track-actions"><button class="btn btn-sm btn-primary" data-supplier-track-save="${esc(d.id)}">حفظ</button><button class="btn btn-sm" data-supplier-dossier-mode="${esc(d.id)}" title="تغيير الوضع أو المرحلة">تغيير الوضع</button><button class="btn btn-sm" data-supplier-dossier-print="${esc(d.id)}" title="طباعة التقرير">🖨</button></div></td>
  </tr>`).join('')}</tbody></table></div>`;
}
function supplierDossierModeModal(dossier){
  if(!dossier)return;
  const bg=$('#modalBg');
  bg.innerHTML=`<div class="modal" style="max-width:520px"><div class="modal-h"><h3>🔄 تغيير نوع الملف وحالته</h3><div class="spacer"></div><button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b"><p class="small muted">الملف: <b>${esc(supplierDossierDisplayName(dossier))}</b> — المورد: ${esc(dossier.supplierName||'—')}</p>
      <div class="grid2"><div class="field"><label>نوع الملف المالي</label>${supplierDossierTypeSelect(dossier.financeType||'',`id="supplierDossierModeType"`,false)}</div>
      <div class="field"><label>مرحلة الملف والتسليم</label>${supplierDeliveryStatusSelect(dossier.deliveryStatus||'',`id="supplierDossierModeStatus"`)}</div></div>
    </div><div class="modal-f"><button class="btn btn-primary" data-supplier-mode-save>💾 حفظ التغيير</button><button class="btn" data-close>إلغاء</button></div></div>`;
  bg.classList.add('open');$$('[data-close]',bg).forEach(b=>b.onclick=()=>bg.classList.remove('open'));
  $('[data-supplier-mode-save]',bg).onclick=async event=>{
    const saveButton=event.currentTarget;
    const type=$('#supplierDossierModeType',bg).value,status=$('#supplierDossierModeStatus',bg).value;
    if(!type||!status)return toast('اختر نوع الملف ومرحلة التسليم','err');
    const previous={financeType:dossier.financeType,deliveryStatus:dossier.deliveryStatus,updatedAt:dossier.updatedAt};
    dossier.financeType=type;dossier.deliveryStatus=status;dossier.updatedAt=Date.now();saveButton.disabled=true;
    try{await persistDoc('group_doc',dossier);bg.classList.remove('open');render(currentRoute);toast('تم تحديث نوع الملف ومرحلة التسليم');}
    catch(err){Object.assign(dossier,previous);saveButton.disabled=false;toast('تعذّر حفظ التغيير','err');}
  };
}
function printSupplierDossierReport(dossier){
  if(!dossier)return;
  const co=companyById(dossier.companyId);
  const docs=(dossier.documents||[]).filter(file=>!SUPPLIER_LEGAL_DOC_NATURE_IDS.includes(file.nature||'other'));
  const natureLabel=id=>SUPPLIER_DOC_NATURES.find(x=>x.id===id)?.label||'أخرى';
  const html=`<div class="sheet first-page" data-layout="${esc(co.layout||'ais')}">
    ${renderCompanyHeaderHTML(co,{title:'تقرير متابعة ملف مورد وتسليم',subtitle:supplierDossierDisplayName(dossier),metaLine:`تاريخ التقرير: ${todayISO()} · المورد: ${dossier.supplierName||'—'}`})}
    <div class="sheet-content">
      <h3 style="color:#12305f;margin:0 0 10px">بيانات الملف والمتابعة</h3>
      <table class="ex-tbl supplier-report-table"><tbody>
        <tr><th>اسم المورد</th><td>${esc(dossier.supplierName||'—')}</td><th>اسم الملف</th><td>${esc(supplierDossierDisplayName(dossier))}</td></tr>
        <tr><th>نوع الملف</th><td>${esc(supplierDossierTypeLabel(dossier.financeType))}</td><th>رقم الاعتماد / مرجع الدفع</th><td dir="ltr">${esc(dossier.financeRef||'—')}</td></tr>
        <tr><th>مرجع الشراء / الشحنة</th><td dir="ltr">${esc(dossier.deliveryRef||'—')}</td><th>الشركة المستلمة</th><td>${esc(co.short||'—')}</td></tr>
        <tr><th>مرحلة الملف</th><td>${esc(supplierDeliveryStatusLabel(dossier.deliveryStatus))}</td><th>موعد التسليم المتوقع</th><td dir="ltr">${esc(dossier.expectedDeliveryDate||'—')}</td></tr>
        <tr><th>تاريخ الاستلام الفعلي</th><td dir="ltr">${esc(dossier.actualDeliveryDate||'—')}</td><th>تاريخ فتح الملف</th><td dir="ltr">${esc(dossier.deliveryDate||'—')}</td></tr>
        <tr><th>ملاحظات الملف</th><td colspan="3" style="white-space:pre-line">${esc(dossier.deliveryNotes||dossier.notes||'—')}</td></tr>
      </tbody></table>
      <h3 style="color:#12305f;margin:18px 0 8px">قائمة وثائق الملف (${docs.length})</h3>
      ${docs.length?`<table class="ex-tbl supplier-report-table"><thead><tr><th>م</th><th>طبيعة الوثيقة</th><th>عنوان الوثيقة</th><th>اسم الملف</th><th>الحجم</th></tr></thead><tbody>${docs.map((f,i)=>`<tr><td>${i+1}</td><td>${esc(natureLabel(f.nature))}</td><td>${esc(f.title||f.fileName||'—')}</td><td>${esc(f.fileName||'—')}</td><td>${f.size?`${(f.size/1024).toFixed(0)} ك.ب`:'—'}</td></tr>`).join('')}</tbody></table>`:'<div class="small muted">لا توجد وثائق مرفقة حتى الآن.</div>'}
      <div class="report-sign-row" style="margin-top:22px"><div class="sbox">إعداد ومتابعة المورد<div class="sline">الاسم والتوقيع</div></div><div class="sbox">المراجعة المالية / الجمركية<div class="sline">الاسم والتوقيع</div></div><div class="sbox">اعتماد الإدارة<div class="sline">التوقيع والختم</div></div></div>
    </div>
  </div>`;
  printHTML(html);
}
function viewSupplierArchive(showArchiveTabs=true,showModes=true){
  const names=supplierNames();
  const selected=supplierArchiveFilter;
  const q=supplierArchiveSearch.trim().toLowerCase();
  const rawReceived=(DB.groupDocs||[]).filter(d=>d.supplierDelivery).sort((a,b)=>(b.deliveryDate||'').localeCompare(a.deliveryDate||''));
  const trackingDossiers=rawReceived.filter(d=>{
    const supplier=String(d.supplierName||'').trim();
    if(selected&&supplier!==selected) return false;
    if(supplierArchiveFinanceFilter&&(d.financeType||'')!==supplierArchiveFinanceFilter) return false;
    const text=`${supplier} ${supplierDossierDisplayName(d)} ${d.deliveryRef||''} ${d.financeRef||''} ${d.deliveryStatus||''}`.toLowerCase();
    return !q||text.includes(q);
  });
  const folderData={};
  rawReceived.forEach(d=>{
    const supplier=String(d.supplierName||'').trim()||'مورد غير محدد';
    if(selected&&supplier!==selected) return;
    const dossierName=supplierDossierDisplayName(d);
    const meta=`${supplier} ${dossierName} ${d.deliveryRef||''} ${d.notes||''} ${d.deliveryDate||''}`.toLowerCase();
    const metadataMatches=!q||meta.includes(q);
    const files=(d.documents||[]).filter(f=>{
      const nature=f.nature||'other';
      if(supplierArchiveTypeFilter&&nature!==supplierArchiveTypeFilter) return false;
      return metadataMatches||!q||`${f.title||''} ${f.fileName||''}`.toLowerCase().includes(q);
    });
    if((supplierArchiveTypeFilter&&!files.length)||(!metadataMatches&&!files.length)) return;
    (folderData[supplier] ||= []).push({dossier:d,dossierName,files});
  });
  const suppliers=[...new Set([...Object.keys(folderData),...names])].filter(name=>!selected||name===selected).filter(name=>!q||name.toLowerCase().includes(q)||folderData[name]||supplierLegalDocsFor(name,rawReceived).length).sort((a,b)=>a.localeCompare(b));
  const dossierCount=suppliers.reduce((n,name)=>n+(folderData[name]||[]).length,0);
  const receivedDocCount=suppliers.reduce((n,name)=>n+(folderData[name]||[]).reduce((m,x)=>m+x.files.filter(f=>!SUPPLIER_LEGAL_DOC_NATURE_IDS.includes(f.nature||'other')).length,0),0);
  const legalDocCount=suppliers.reduce((n,name)=>n+supplierLegalDocsFor(name,rawReceived).length,0);
  const issued=(DB.letters||[]).filter(l=>{
    const name=String(l.supplierName||l.values?._archiveSupplier||l.values?.supplierName||'').trim();
    if(!name||(selected&&name!==selected)) return false;
    return !q||`${name} ${l.ref||''} ${l.tplName||''} ${l.subject||''}`.toLowerCase().includes(q);
  }).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
  const sectionTabs=showArchiveTabs?archiveSectionTabs():'';
  const modeTabs=showModes?`<div class="flex mb14 no-print">
    <button class="btn ${supplierArchiveMode==='received'?'btn-primary':''}" data-supplier-mode="received">📥 الملفات والوثائق</button>
    <button class="btn ${supplierArchiveMode==='tracking'?'btn-primary':''}" data-supplier-mode="tracking">🚚 متابعة الموردين والتسليم</button>
    <button class="btn ${supplierArchiveMode==='issued'?'btn-primary':''}" data-supplier-mode="issued">📤 الوثائق الصادرة من الخطابات</button>
  </div>`:'';
  return `${sectionTabs}${modeTabs}
    <div class="card">
      <div class="card-h"><h3>${supplierArchiveMode==='received'?'📁 ملفات الشراء والتوريد للموردين':supplierArchiveMode==='tracking'?'🚚 متابعة ملفات الموردين والتسليم':'📤 الخطابات الصادرة للموردين'}</h3><div class="spacer"></div>
        ${supplierArchiveMode==='received'?'<button class="btn btn-primary btn-sm" data-supplier-delivery-new>+ إنشاء ملف شراء / توريد</button>':supplierArchiveMode==='tracking'?'<button class="btn btn-primary btn-sm" data-supplier-delivery-new>+ إنشاء ملف للمتابعة</button>':''}
      </div>
      <div class="toolbar no-print supplier-archive-filters">
        <div class="search"><span class="mg">🔍</span><input id="supplierArchiveSearch" placeholder="بحث بالمورد أو اسم الملف أو المرجع أو الوثيقة..." value="${esc(supplierArchiveSearch)}"></div>
        <label class="small">المورد</label>
        <select id="supplierArchiveFilter"><option value="">كل الموردين</option>${names.map(n=>`<option value="${esc(n)}" ${n===selected?'selected':''}>${esc(n)}</option>`).join('')}</select>
        ${supplierArchiveMode==='received'?`<label class="small">طبيعة الوثيقة</label>${supplierDocNatureSelect(supplierArchiveTypeFilter,'id="supplierArchiveTypeFilter"')}`:''}
        ${supplierArchiveMode==='tracking'?`<label class="small">نوع الملف</label><select id="supplierArchiveFinanceFilter"><option value="">كل الأنواع</option>${SUPPLIER_DOSSIER_TYPES.map(x=>`<option value="${x.id}" ${supplierArchiveFinanceFilter===x.id?'selected':''}>${esc(x.label)}</option>`).join('')}</select>`:''}
        <span class="small muted">${supplierArchiveMode==='received'?`${dossierCount} ملف توريد · ${receivedDocCount} وثيقة عمليات · ${legalDocCount} وثيقة قانونية · ${suppliers.length} مورد`:supplierArchiveMode==='tracking'?`${trackingDossiers.length} ملف للمتابعة`:`${issued.length} خطاب مرتبط`}</span>
      </div>
      ${supplierArchiveMode==='received' ? (suppliers.length?suppliers.map(supplier=>{
        const entries=folderData[supplier]||[];
        const supplierDocCount=entries.reduce((n,x)=>n+x.files.filter(f=>!SUPPLIER_LEGAL_DOC_NATURE_IDS.includes(f.nature||'other')).length,0);
        const legalEntries=supplierLegalDocsFor(supplier,rawReceived);
        const supplierTab=supplierArchiveSupplierTab[supplier]||'operations';
        const supplierOpen=supplierArchiveOpenFolder===supplier||(!supplierArchiveOpenFolder&&(selected===supplier||suppliers.length===1));
        return `<details class="supplier-folder" data-supplier-folder="${esc(supplier)}" ${supplierOpen?'open':''}>
          <summary><span class="folder-icon">🏢</span><b>${esc(supplier)}</b><span class="badge blue">${entries.length} ملف عملية</span><span class="badge grey">${supplierDocCount} وثيقة عمليات</span><span class="badge gold">${legalEntries.length} وثيقة قانونية</span></summary>
          <div class="supplier-folder-body">
            <div class="supplier-folder-tabs no-print">
              <button class="btn btn-sm ${supplierTab==='operations'?'btn-primary':''}" data-supplier-folder-name="${esc(supplier)}" data-supplier-folder-tab="operations">📁 ملفات العمليات (${entries.length})</button>
              <button class="btn btn-sm ${supplierTab==='legal'?'btn-primary':''}" data-supplier-folder-name="${esc(supplier)}" data-supplier-folder-tab="legal">⚖ الوثائق القانونية للمورد (${legalEntries.length})</button>
            </div>
            ${supplierTab==='legal'?renderSupplierLegalArchive(supplier,legalEntries):entries.length?entries.map(({dossier:d,dossierName,files})=>{
              const dossierFilter=supplierArchiveFolderFilters[d.id]||'';
              const dossierFiles=files.filter(f=>!SUPPLIER_LEGAL_DOC_NATURE_IDS.includes(f.nature||'other')).filter(f=>!dossierFilter||(f.nature||'other')===dossierFilter);
              const dossierOpen=supplierArchiveOpenDossier===d.id;
              return `<details class="supplier-dossier" data-supplier-dossier="${esc(d.id)}" ${dossierOpen?'open':''}>
                <summary><span class="folder-icon">📁</span><b>${esc(dossierName)}</b><span class="badge blue">${dossierFiles.length} وثيقة</span><span class="badge ${d.financeType==='lc'?'gold':'grey'}">${esc(supplierDossierTypeLabel(d.financeType))}</span><span class="badge grey">${esc(supplierDeliveryStatusLabel(d.deliveryStatus))}</span>${d.deliveryRef?`<span class="badge grey">مرجع: ${esc(d.deliveryRef)}</span>`:''}<span class="small muted">${d.deliveryDate?fdate(d.deliveryDate,'short'):'دون تاريخ'}</span></summary>
                <div class="supplier-dossier-body">
                  <div class="supplier-dossier-meta small muted">${esc(companyById(d.companyId).short)}${d.notes?` · ${esc(d.notes)}`:''}</div>
                  <div class="toolbar no-print supplier-folder-toolbar">
                    <label class="small">تصفية الملف حسب طبيعة الوثيقة</label>${supplierDocNatureSelect(dossierFilter,`data-supplier-folder-filter="${esc(d.id)}"`)}
                    <span class="small muted">${dossierFiles.length} وثيقة معروضة</span><div class="spacer"></div>
                    <button class="btn btn-sm" data-supplier-dossier-rename="${esc(d.id)}">✎ تغيير اسم الملف</button>
                    <button class="btn btn-sm" data-supplier-dossier-mode="${esc(d.id)}">🔄 تغيير النوع / الحالة</button>
                    <button class="btn btn-sm" data-supplier-dossier-print="${esc(d.id)}">🖨 تقرير الملف</button>
                    <button class="btn btn-sm btn-primary" data-supplier-dossier-add="${esc(d.id)}">+ إضافة وثائق</button>
                    <button class="btn btn-sm btn-red" data-supplier-delivery-delete="${esc(d.id)}">حذف الملف</button>
                  </div>
                  ${dossierFiles.length?`<div class="table-wrap"><table class="tbl"><thead><tr><th>الوثيقة</th><th>اسم الملف</th><th>طبيعة الوثيقة</th><th>الحجم</th><th>إجراء</th></tr></thead><tbody>${dossierFiles.map(f=>`<tr><td>${esc(f.title||f.fileName)}</td><td>${esc(f.fileName)}</td><td><select data-supplier-file-category="${esc(d.id)}" data-supplier-file-id="${esc(f.id)}">${SUPPLIER_DOC_NATURES.map(n=>`<option value="${n.id}" ${n.id===(f.nature||'other')?'selected':''}>${n.icon} ${esc(n.label)}</option>`).join('')}</select></td><td>${f.size?`${(f.size/1024).toFixed(0)} ك.ب`:'—'}</td><td><button class="btn btn-sm" data-supplier-file="${esc(d.id)}" data-supplier-file-id="${esc(f.id)}">فتح / تنزيل</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty supplier-dossier-empty"><span class="big">📄</span>لا توجد وثائق عملية في هذا الملف. أضف وثائق الشراء أو الشحن أو الاستلام، أما السجل التجاري والوثائق القانونية المشتركة فمكانها تبويب الوثائق القانونية للمورد.</div>'}
                </div>
              </details>`;
            }).join(''):'<div class="empty"><span class="big">📁</span>لا توجد ملفات عمليات لهذا المورد. يمكن أرشفة وثائقه القانونية من التبويب المجاور أو إنشاء ملف عملية جديد.</div>'}
          </div>
        </details>`;
      }).join(''):'<div class="empty"><span class="big">📁</span>لا توجد ملفات مطابقة للفلاتر. أنشئ ملفاً باسم العملية أو التوريد، ثم أضف وثائقه تدريجياً.</div>') : supplierArchiveMode==='tracking' ? renderSupplierTrackingList(trackingDossiers) : (issued.length?`
        <div class="table-wrap"><table class="tbl"><thead><tr><th>المورد</th><th>رقم الخطاب</th><th>النموذج</th><th>الموضوع</th><th>الشركة</th><th>تاريخ الإنشاء</th><th>إجراءات</th></tr></thead><tbody>
        ${issued.map(l=>`<tr><td>${esc(l.supplierName||l.values?._archiveSupplier||l.values?.supplierName)}</td><td class="ref">${esc(l.ref)}</td><td>${esc(l.tplName||'')}</td><td>${esc(l.subject||'—')}</td><td>${esc(l.companyShort||'')}</td><td>${fdate(toISO(l.createdAt),'short')}</td><td><div class="row-actions"><button class="btn btn-sm btn-icon" data-open="${esc(l.id)}" title="عرض">👁</button><button class="btn btn-sm btn-icon" data-edit="${esc(l.id)}" title="تعديل">✏️</button><button class="btn btn-sm btn-icon" data-print="${esc(l.id)}" title="طباعة">🖨</button><button class="btn btn-sm btn-icon" data-word="${esc(l.id)}" title="تصدير Word">W</button></div></td></tr>`).join('')}
        </tbody></table></div>`:'<div class="empty"><span class="big">📤</span>لا توجد خطابات مرتبطة بالمورد حسب الفلاتر الحالية.</div>')}
    </div>`;
}
function viewSupplierTrackingPage(){archiveSection='suppliers';supplierArchiveMode='tracking';return viewSupplierArchive(false,false);}
function viewSupplierDocumentsPage(){archiveSection='suppliers';supplierArchiveMode='received';return viewSupplierArchive(false,false);}
function renderSupplierArchiveRoute(){render(currentRoute==='supplierTracking'||currentRoute==='supplierDocs'?currentRoute:'archive');}

/* ============================================================
   الموظفون
   ============================================================ */
function viewEmployees(){
  const list = DB.employees;
  return `
  <div class="card pad0">
    <div style="padding:16px 18px 0">
      <div class="toolbar">
        <div class="search"><span class="mg">🔍</span><input id="empq" placeholder="بحث بالاسم أو الوظيفة..."></div>
        <button class="btn btn-primary" data-act="emp-new">+ إضافة موظف</button>
        <button class="btn btn-sm" data-act="emp-document-import">📤 قراءة / مطابقة الوثائق</button>
        <button class="btn btn-sm" data-act="emp-import">استيراد من Excel/CSV</button>
        <input id="employeeDocumentInput" type="file" multiple accept="image/*,.pdf,.docx,.xlsx,.csv,.txt" hidden>
      </div>
      <div class="alert info">تُستخدم القائمة لتعبئة نماذج الشهادات وأوامر المهمة. ويمكن اختيار عدة وثائق هوية للشخص نفسه لمطابقة بياناتها وإظهار أي تعارض للتصحيح قبل الحفظ.</div>
    </div>
    <div id="empTable">${employeesTable(list)}</div>
  </div>`;
}
function employeesTable(list){
  if(!list.length) return `<div class="empty"><span class="big">👥</span>لا يوجد موظفون بعد — أضف الموظفين لتسريع إعداد الخطابات</div>`;
  return `<div class="table-wrap"><table class="tbl">
    <thead><tr><th>الاسم</th><th>الوظيفة</th><th>القسم / الإدارة</th><th>الرقم الوطني / الجواز</th><th>تاريخ الالتحاق</th><th>الشركة</th><th>قطع الهوية</th><th style="text-align:left">إجراءات</th></tr></thead>
    <tbody>${list.map(e=>`<tr>
      <td><b>${esc(e.name)}</b>${e.nameLatin?`<div class="small muted" dir="ltr">${esc(e.nameLatin)}</div>`:''}</td>
      <td class="small">${esc(e.position||'—')}</td>
      <td class="small">${esc(e.department||'—')}</td>
      <td class="small muted">${esc(e.nationalId||e.passportNumber||'—')}${e.passportNumber&&e.nationalId?`<div>${esc(e.passportNumber)}</div>`:''}</td>
      <td class="small muted">${e.hireDate? fdate(e.hireDate,'short'):'—'}</td>
      <td class="small">${esc(companyById(e.companyId).short)}</td>
      <td><button class="btn btn-sm" data-emp-identity="${esc(e.id)}">📎 ${(e.identityDocuments||[]).length} ملفات</button></td>
      <td><div class="row-actions">
        <button class="btn btn-sm btn-icon" data-emp-edit="${e.id}" title="تعديل">✏️</button>
        <button class="btn btn-sm btn-icon" data-emp-refresh="${e.id}" title="إعادة قراءة ومطابقة الوثائق">🔄</button>
        <button class="btn btn-sm btn-icon" data-emp-del="${e.id}" title="حذف">🗑</button>
      </div></td></tr>`).join('')}</tbody></table></div>`;
}

/* ============================================================
   الشركات
   ============================================================ */
function stationeryCard(co, std){
  const isActive = std.id === co.activeStationeryId;
  const a = stationeryAssets(co, std);
  const modeLabel = std.mode === 'fullpage'
    ? '<span class="badge blue">نموذج كامل</span>'
    : '<span class="badge grey">ترويسة + تذييل</span>';
  const thumb = std.mode === 'fullpage'
    ? `<img src="${a.fullpage}" alt="">`
    : `<div class="std-mini">
         <div class="mh"><img src="${a.header}" alt=""></div>
         <div class="mb"></div>
         <div class="mf"><img src="${a.footer}" alt=""></div>
       </div>`;
  return `<div class="std-card ${isActive?'active':''}">
    <div class="std-thumb">${thumb}</div>
    <div class="std-body">
      <div class="std-name">${esc(std.name || 'بدون اسم')}</div>
      <div class="std-meta">${modeLabel}
        ${std.headerImg? '<span class="badge gold">مخصص</span>':'<span class="badge green">افتراضي</span>'}
      </div>
      <div class="std-actions">
        ${isActive? '<span class="badge green">✓ النموذج النشط</span>'
                  : `<button class="btn btn-sm" data-std-active="${co.id}|${std.id}">تعيين كنشط</button>`}
        <button class="btn btn-sm" data-std-edit="${co.id}|${std.id}" title="تعديل الترويسة والتذييل">✏️ تعديل</button>
        <button class="btn btn-sm" data-std-copy="${co.id}|${std.id}" title="إنشاء نسخة (نموذج ثانٍ)">⧉ نسخة</button>
        ${co.stationeries.length>1? `<button class="btn btn-sm btn-icon" data-std-del="${co.id}|${std.id}" title="حذف النموذج">🗑</button>`:''}
      </div>
    </div>
  </div>`;
}

function viewCompanies(){
  ensureStationeries();
  return `
  <div class="alert info">
    لكل شركة <b>عدة نماذج ترويسة</b> (مثلاً: ترويسة عادية وأخرى لخطابات محددة). النموذج النشط هو المستخدم في الخطابات الجديدة.
    يمكن تعديل الترويسة والتذييل والعلامة المائية، أو رفع <b>نموذج كامل</b> (صورة صفحة A4 كاملة)، أو حذف أي صورة والرجوع إلى الافتراضي.
  </div>
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px">
  ${DB.companies.map(c=>{
    const list = stationeriesOf(c);
    return `
    <div class="card">
      <div class="card-h">
        <h3>${esc(c.short)}</h3>
        <div class="spacer"></div>
        ${DB.settings.activeCompany===c.id? `<span class="badge green">نشطة</span>` : `<button class="btn btn-sm" data-co-active="${c.id}">تعيين كنشطة</button>`}
      </div>

      <div class="std-grid">${list.map(st=>stationeryCard(c, st)).join('')}
        <button class="std-add" data-std-new="${c.id}">
          <div style="font-size:22px">＋</div>
          <div class="small">إضافة نموذج ترويسة</div>
          <div class="small muted" style="font-size:10.5px">ترويسة/تذييل أو صورة صفحة كاملة</div>
        </button>
      </div>

      <dl class="kv mt14">
        <dt>الاسم الكامل</dt><dd>${esc(c.name)}</dd>
        <dt>الرمز</dt><dd>${esc(c.code)}</dd>
        <dt>العنوان</dt><dd>${esc(c.address||'—')}</dd>
        <dt>الهاتف</dt><dd>${esc(c.phone||'—')}</dd>
        <dt>البريد</dt><dd>${esc(c.email||'—')}</dd>
        <dt>التوقيع</dt><dd>${esc(c.signTitle||'—')}${c.signName? ' / '+esc(c.signName):''}</dd>
        <dt>تسمية الرقم</dt><dd>${esc(c.refLabel||'الرقم')}</dd>
      </dl>
      <div class="flex mt14">
        <button class="btn btn-sm" data-co-edit="${c.id}">✏️ تعديل بيانات الشركة</button>
        ${!['ais'].includes(c.id)? `<button class="btn btn-sm btn-red" data-co-del="${c.id}">حذف الشركة</button>`:''}
      </div>
    </div>`;
  }).join('')}
    <div class="card" style="display:grid;place-items:center;text-align:center;border:2px dashed #d3dcec;box-shadow:none">
      <div>
        <div style="font-size:30px;opacity:.5">🏢</div>
        <div class="small muted mt8">لإضافة شركة ثالثة</div>
        <button class="btn btn-primary mt14" data-co-new>+ إضافة شركة</button>
      </div>
    </div>
  </div>`;
}

/* ============================================================
   الإعدادات
   ============================================================ */
function viewSettings(){
  const st = DB.settings;
  const size = new Blob([localStorage.getItem(STORE_KEY)||'']).size;
  return `
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px" class="dash-grid">
    <div class="card">
      <div class="card-h"><h3>تفضيلات الخطابات</h3></div>
      <div class="grid2">
        <div class="field"><label>المدينة (تظهر قبل التاريخ)</label><input id="set-city" value="${esc(st.city)}"></div>
        <div class="field"><label>صيغة التاريخ</label>
          <select id="set-date">
            <option value="long" ${st.dateStyle==='long'?'selected':''}>مطوّلة (20 أكتوبر 2026م)</option>
            <option value="short" ${st.dateStyle==='short'?'selected':''}>رقمية (20/10/2026)</option>
          </select></div>
      </div>
      <label class="flex mt14" style="gap:8px;font-size:13.5px"><input type="checkbox" id="set-stamp" ${st.showStamp?'checked':''}> إظهار مكان الختم في الخطابات</label>
      <label class="flex mt8" style="gap:8px;font-size:13.5px"><input type="checkbox" id="set-wm" ${st.showWatermark?'checked':''}> إظهار العلامة المائية الخاصة بكل شركة (إن وُجدت)</label>
      <div class="hr"></div>
      <div class="alert warn">التاريخ والرقم المرجعي يُسجَّلان تلقائياً عند الأرشفة، مع ترقيم متسلسل سنوي لكل نوع خطاب.</div>
    </div>

    <div class="card">
      <div class="card-h"><h3>🔢 تركيب الرقم المرجعي</h3></div>
      <div class="small muted mb10">تحكّم في شكل الرقم الذي يُمنح آلياً لكل خطاب. المتغيّرات المتاحة:</div>
      <div class="tokens">
        <code data-token="{c}">{c}</code> رمز الشركة
        <code data-token="{t}">{t}</code> رمز النموذج
        <code data-token="{y}">{y}</code> السنة
        <code data-token="{yy}">{yy}</code> السنة (رقمان)
        <code data-token="{mm}">{mm}</code> الشهر
        <code data-token="{n:04d}">{n:04d}</code> التسلسل (4 أرقام)
        <code data-token="{n:03d}">{n:03d}</code> (3 أرقام)
        <code data-token="{n}">{n}</code> بلا تنسيق
      </div>
      <div class="field mt14"><label>صيغة الرقم</label>
        <input id="refPattern" value="${esc(refPattern())}" dir="ltr" style="font-family:Consolas,monospace;letter-spacing:.3px">
      </div>
      <div class="field mt8"><label>صيغ جاهزة</label>
        <select id="refPreset">
          <option value="">— اختر صيغة —</option>
          ${REF_PRESETS.map(x=>`<option value="${esc(x.p)}">${esc(x.label)}</option>`).join('')}
        </select>
      </div>
      <div class="ref-demo">
        معاينة: <b id="refDemo">${esc(refFor('SHA', 17))}</b>
      </div>
      <div class="flex mt14">
        <button class="btn btn-sm btn-primary" data-act="ref-save">💾 حفظ الصيغة</button>
        <button class="btn btn-sm" data-act="ref-default">↺ الافتراضي</button>
      </div>
      <div class="small muted mt8">التسلسل مستقل لكل شركة/نموذج/سنة، ويُصفَّر مطلع كل سنة.</div>
    </div>

    <div class="card" style="grid-column:1/-1">
      <div class="card-h"><h3>📝 إدارة نماذج الخطابات والنصوص الثابتة</h3><div class="spacer"></div>
        <button class="btn btn-primary btn-sm" data-template-new>+ إضافة نموذج خطاب</button>
      </div>
      <div class="small muted mb10">أنشئ نموذجاً جديداً وحرّر نصوصه وحقوله. يمكنك إيقاف النموذج دون حذف الخطابات المحفوظة به.</div>
      ${DB.settings.customTemplates.length ? `<div class="table-wrap"><table><thead><tr><th>النموذج</th><th>الفئة</th><th>الرمز</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
        ${DB.settings.customTemplates.map(t=>`<tr><td>${esc(t.icon||'✉️')} ${esc(t.name)}</td><td>${esc((CATS.find(c=>c.id===t.cat)||{}).name||'')}</td><td dir="ltr">${esc(t.code)}</td><td>${t.active===false?'متوقف':'نشط'}</td><td class="flex"><button class="btn btn-sm" data-template-edit="${esc(t.id)}">تعديل</button><button class="btn btn-sm" data-template-toggle="${esc(t.id)}">${t.active===false?'تفعيل':'إيقاف'}</button></td></tr>`).join('')}
      </tbody></table></div>` : `<div class="alert info">لم تتم إضافة نماذج مخصصة بعد.</div>`}
      <div class="hr"></div>
      <div class="flex mb10"><b>تحرير محتوى النماذج الأساسية</b></div>
      <div class="small muted mb10">يمكنك استبدال الموضوع أو سطر الجهة أو نص الخطاب أو الختام مع إبقاء حقول الإدخال والترويسة كما هي. اترك أي خانة فارغة لاستخدام النص الأصلي.</div>
      <div class="table-wrap"><table><thead><tr><th>النموذج</th><th>حالة المحتوى</th><th>إجراء</th></tr></thead><tbody>
        ${TEMPLATES.map(t=>{const o=templateContentOverride(t.id);const customized=o&&['headText','subjectText','toText','bodyText','closingText'].some(k=>o[k]);return `<tr><td>${esc(t.icon)} ${esc(t.name)}</td><td>${customized?'تم تخصيص المحتوى':'النص الأصلي'}</td><td><button class="btn btn-sm" data-template-content-edit="${esc(t.id)}">${customized?'تعديل المحتوى':'تحرير المحتوى'}</button></td></tr>`}).join('')}
      </tbody></table></div>
      <div class="hr"></div>
      <div class="flex mb10"><b>تعديل العبارات الثابتة في النماذج</b><div class="spacer"></div><button class="btn btn-sm" data-template-rule-new>+ إضافة استبدال نص</button></div>
      <div class="small muted mb10">اختر عبارة كما تظهر في الخطاب، ثم أدخل النص البديل. يمكن تطبيقها على نموذج واحد أو جميع النماذج.</div>
      ${(DB.settings.templateTextReplacements||[]).length ? `<div class="table-wrap"><table><thead><tr><th>النموذج</th><th>العبارة الحالية</th><th>البديلة</th><th>إجراءات</th></tr></thead><tbody>
        ${(DB.settings.templateTextReplacements||[]).map(r=>`<tr><td>${r.templateId==='*'?'كل النماذج':esc((TPL_BY_ID[r.templateId]||{}).name||'نموذج محفوظ')}</td><td>${esc(r.from)}</td><td>${esc(r.to||'— حذف العبارة —')}</td><td class="flex"><button class="btn btn-sm" data-rule-edit="${esc(r.id)}">تعديل</button><button class="btn btn-sm btn-red" data-rule-delete="${esc(r.id)}">حذف</button></td></tr>`).join('')}
      </tbody></table></div>` : `<div class="small muted">لا توجد تعديلات نصية بعد.</div>`}
    </div>

    <div class="card">
      <div class="card-h"><h3>النسخ الاحتياطي</h3>
        <div class="spacer"></div>
        <span class="badge grey">الإصدار ${APP_VER}</span>
      </div>
      <div class="small muted mb10">${
        API_ON
          ? (API_STORAGE === 'postgres'
              ? 'الأرشيف محفوظ في قاعدة بيانات <b>PostgreSQL</b> مشتركة ومحمية. يُنصح بتصدير نسخة احتياطية JSON بصفة دورية.'
              : 'الأرشيف محفوظ على الخادم المشترك. صدّر نسخة احتياطية بصفة دورية.')
          : `كل البيانات محفوظة داخل هذا المتصفح على جهازك (${(size/1024).toFixed(0)} كيلوبايت). صدّر نسخة احتياطية بصفة دورية.`
      }</div>
      <div class="flex flex-wrap">
        <button class="btn btn-primary" data-act="backup">⬇ تصدير نسخة احتياطية (JSON)</button>
        <button class="btn" data-act="restore">⬆ استيراد نسخة احتياطية</button>
        <input type="file" id="restoreFile" accept=".json" style="display:none">
      </div>
      <div class="hr"></div>
      <div class="card-h"><h3>إدارة البيانات</h3></div>
      <div class="flex flex-wrap">
        <button class="btn btn-sm" data-act="seed">إضافة بيانات تجريبية</button>
        <button class="btn btn-sm btn-red" data-act="wipe">حذف كل البيانات</button>
      </div>
      <div class="small muted mt8">حذف كل البيانات يشمل الأرشيف والموظفين وإعدادات الشركات — ولا يمكن التراجع عنه.</div>
    </div>

    ${(API_ON && !API_CLOUD) ? `
    <div class="card" style="grid-column:1/-1">
      <div class="card-h"><h3>🔄 تحديث التطبيق</h3><div class="spacer"></div>
        <span class="badge blue">الإصدار الحالي ${APP_VER}</span></div>
      <div class="alert info">
        اسحب ملف التحديث <b>secretariat_maj.zip</b> هنا (أو اختره) ثم اضغط «تثبيت».
        يُحدَّث البرنامج تلقائياً مع <b>الاحتفاظ الكامل</b> بالأرشيف والإعدادات وكلمة المرور.
      </div>
      <div class="upd-zone" id="updZone">
        <div style="font-size:26px">📦</div>
        <div><b>أفلِت ملف التحديث هنا</b> أو <label class="btn btn-sm" style="margin:0">اختيار ملف
          <input type="file" id="updFile" accept=".zip,.html" style="display:none"></label></div>
        <div class="small muted" id="updName">لم يتم اختيار ملف</div>
      </div>
      <div class="flex mt14">
        <button class="btn btn-primary" id="updGo" disabled>⬆ تثبيت التحديث</button>
        <button class="btn btn-sm" id="updReload" style="display:none">↻ إعادة تحميل الصفحة</button>
        <button class="btn btn-sm" id="updRestart" style="display:none">⟳ إعادة تشغيل الخادم</button>
      </div>
      <div id="updLog" class="small mt14"></div>
      <div class="small muted mt8">تُحفظ نسخة من ملفات البرنامج القديمة في <code>backups/app/</code> على الخادم.</div>
    </div>` : ''}
  </div>`;
}

/* محرر النماذج المخصصة واستبدال النصوص الثابتة */
function templateEditorModal(templateId){
  const old=(DB.settings.customTemplates||[]).find(t=>t.id===templateId);
  const t=old||{id:'',name:'',cat:'ext',code:`CUS${String((DB.settings.customTemplates||[]).length+1).padStart(2,'0')}`,icon:'✉️',desc:'',fields:[],personKey:'',toText:'',subjectText:'',bodyText:'',closingText:'وتفضلوا بقبول فائق الاحترام والتقدير'};
  const bg=$('#modalBg');
  bg.innerHTML=`<div class="modal" style="max-width:900px">
    <div class="modal-h"><h3>${old?'تعديل نموذج الخطاب':'إضافة نموذج خطاب جديد'}</h3><div class="spacer"></div><button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b" style="max-height:72vh;overflow:auto">
      <form id="tplEditForm" class="grid2">
        <div class="field span2"><label>اسم النموذج *</label><input name="name" required value="${esc(t.name)}" placeholder="مثال: طلب إفادة مصرفية"></div>
        <div class="field"><label>الفئة</label><select name="cat">${CATS.map(c=>`<option value="${esc(c.id)}" ${t.cat===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
        <div class="field"><label>المصدر (مجلد الأرشيف)</label><select name="src"><option value="">تلقائي حسب الفئة</option>${TPL_SOURCES.map(x=>`<option value="${esc(x.id)}" ${(t.src||'')===x.id?'selected':''}>${x.icon} ${esc(x.name)}</option>`).join('')}</select></div>
        <div class="field"><label>رمز الرقم المرجعي (2–8 أحرف/أرقام) *</label><input name="code" dir="ltr" maxlength="8" value="${esc(t.code)}" placeholder="مثال: TLB"></div>
        <div class="field"><label>أيقونة (اختياري)</label><input name="icon" value="${esc(t.icon||'✉️')}" maxlength="8"></div>
        <div class="field"><label>وصف مختصر</label><input name="desc" value="${esc(t.desc||'')}"></div>
        <div class="field span2"><label>حقول الإدخال — حقل واحد في كل سطر، أضف * في نهاية الحقل ليكون إلزامياً</label>
          <textarea id="tplFieldLines" name="fieldLines" rows="4" placeholder="اسم الموظف *&#10;رقم الخطاب&#10;الجهة الموجه إليها">${esc(customFieldLines(t.fields))}</textarea>
          <div class="small muted">سيُضاف تاريخ الخطاب تلقائياً. لجعل الحقل قائمة اختيار من الموظفين المسجلين، أضف <code>[موظف]</code> بعد اسمه، مثل «اسم الموظف [موظف] *». رموز الحقول تظهر أدناه:</div><div id="tplTokens" class="tokens"></div>
        </div>
        <div class="field span2"><label>حقل «المعني» في الأرشيف</label><select id="tplPersonKey" name="personKey"></select></div>
        <div class="field span2"><label>سطر الجهة المستلمة (اختياري)</label><textarea name="toText" rows="2" placeholder="السادة/ {{f1}} — المحترمين">${esc(t.toText||'')}</textarea></div>
        <div class="field span2"><label>الموضوع</label><input name="subjectText" value="${esc(t.subjectText||'')}"></div>
        <div class="field span2"><label>نص الخطاب *</label><textarea name="bodyText" rows="9" required placeholder="تحية طيبة وبعد،،،&#10;&#10;نفيدكم بأن {{f1}} ...">${esc(t.bodyText||'')}</textarea></div>
        <div class="field span2"><label>عبارة الختام</label><input name="closingText" value="${esc(t.closingText||'وتفضلوا بقبول فائق الاحترام والتقدير')}"></div>
        <div class="small muted span2">الرموز: {{f1}}، {{f2}}… لحقول الإدخال · {{company}} لاسم الشركة · {{date}} لتاريخ الخطاب. اترك سطرًا فارغًا بين الفقرات.</div>
      </form>
    </div>
    <div class="modal-f"><button class="btn btn-primary" data-tpl-save>حفظ النموذج</button><button class="btn" data-close>إلغاء</button></div>
  </div>`;
  bg.classList.add('open');
  $$('[data-close]',bg).forEach(b=>b.onclick=()=>bg.classList.remove('open'));
  const fieldLines=$('#tplFieldLines',bg), tokens=$('#tplTokens',bg), personSel=$('#tplPersonKey',bg);
  const refreshTokens=()=>{
    const fields=parseCustomFieldLines(fieldLines.value), selected=personSel.value||t.personKey||'';
    tokens.innerHTML=fields.length?fields.map(f=>`<code>{{${f.k}}}</code> ${esc(f.label)}${f.type==='employee'?' (اسم الموظف)':''}${f.req?' *':''}${f.type==='employee'?`　<code>{{${f.k}_position}}</code> الوظيفة　<code>{{${f.k}_department}}</code> القسم`:''}`).join('　'):'<span class="muted">أضف حقلاً لإظهار رمزه</span>';
    personSel.innerHTML=`<option value="">— لا تحدد —</option>${fields.map(f=>`<option value="${f.k}" ${selected===f.k?'selected':''}>${esc(f.label)}</option>`).join('')}`;
  };
  fieldLines.oninput=refreshTokens; refreshTokens();
  $('[data-tpl-save]',bg).onclick=async()=>{
    const form=$('#tplEditForm',bg), data=Object.fromEntries(new FormData(form).entries());
    const name=data.name.trim(), code=data.code.trim().toUpperCase(), fields=parseCustomFieldLines(data.fieldLines);
    if(!name){toast('اسم النموذج مطلوب','err');return;}
    if(!/^[A-Z0-9-]{2,8}$/.test(code)){toast('الرمز يجب أن يكون من 2 إلى 8 أحرف إنجليزية أو أرقام','err');return;}
    if(!fields.length){toast('أضف حقلاً واحداً على الأقل','err');return;}
    if(!data.bodyText.trim()){toast('نص الخطاب مطلوب','err');return;}
    const duplicate=allTemplates().find(x=>x.code===code && x.id!==t.id);
    if(duplicate){toast('هذا الرمز مستخدم في نموذج آخر','err');return;}
    fields.push({k:'date',type:'date',label:'تاريخ الخطاب'});
    const item={...t,id:t.id||'custom_'+uid(),name,cat:data.cat,src:data.src||'',code,icon:data.icon.trim()||'✉️',desc:data.desc.trim(),fields,personKey:data.personKey||'',toText:data.toText.trim(),subjectText:data.subjectText.trim()||name,bodyText:data.bodyText.trim(),closingText:data.closingText.trim()};
    const list=[...(DB.settings.customTemplates||[])];
    const idx=list.findIndex(x=>x.id===item.id); if(idx>=0) list[idx]=item; else list.push(item);
    await persistSettings({customTemplates:list});
    bg.classList.remove('open'); render('settings'); toast('تم حفظ نموذج الخطاب');
  };
}
function templateContentEditorModal(templateId){
  const tpl=TPL_BY_ID[templateId]; if(!tpl || tpl.isCustom) return;
  const stored=templateContentOverride(templateId);
  const old=stored||{templateId,headText:'',subjectText:'',toText:'',bodyText:'',closingText:''};
  const returnRoute=currentRoute==='new'?'new':'settings';
  const tokens=[...new Map([
    ...(tpl.fields||[]).map(field=>[field.k,field.label||field.k]),
    ['company','اسم الشركة'],['companyShort','اسم الشركة المختصر'],['date','تاريخ الخطاب'],
    ['employeeName','اسم الموظف'],['position','الوظيفة'],['department','القسم'],['nationalId','الرقم الوطني'],['hireDate','تاريخ الالتحاق'],
  ]).entries()];
  const bg=$('#modalBg');
  bg.innerHTML=`<div class="modal" style="max-width:820px">
    <div class="modal-h"><h3>✏️ تعديل النص الافتراضي — ${esc(tpl.name)}</h3><div class="spacer"></div><button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b" style="max-height:72vh;overflow:auto">
      <div class="alert info">اكتب فقط الأجزاء التي تريد تخصيصها؛ الخانات الفارغة تستخدم نص النموذج الأصلي. لإدراج معلومة تتغير مع كل خطاب، اختر متغيراً من القائمة ثم أدرجه في خانة النص.</div>
      <div class="template-token-tools no-print"><label for="templateTokenSelect">متغير متاح</label><select id="templateTokenSelect"><option value="">— اختر متغيراً —</option>${tokens.map(([key,label])=>`<option value="${esc(key)}">${esc(label)} — {{${esc(key)}}}</option>`).join('')}</select><button type="button" class="btn btn-sm" data-template-token-insert>إدراج في خانة النص المحددة</button></div>
      <form id="builtinContentForm" class="grid2 mt14">
        ${tpl.head?`<div class="field span2"><label>النص التمهيدي / الجهة <span class="small muted">(فارغ = الأصلي)</span></label><textarea name="headText" rows="2" placeholder="اتركه فارغاً للإبقاء على النص الأصلي">${esc(old.headText||'')}</textarea></div>`:''}
        <div class="field span2"><label>موضوع الخطاب <span class="small muted">(فارغ = الأصلي)</span></label><textarea name="subjectText" rows="2" placeholder="اتركه فارغاً للإبقاء على الموضوع الأصلي">${esc(old.subjectText||'')}</textarea></div>
        ${!tpl.noTo?`<div class="field span2"><label>الجهة المستلمة <span class="small muted">(فارغ = الأصلي)</span></label><textarea name="toText" rows="2" placeholder="اتركه فارغاً للإبقاء على الجهة الأصلية">${esc(old.toText||'')}</textarea></div>`:''}
        <div class="field span2"><label>نص الخطاب <span class="small muted">(اترك سطراً فارغاً بين الفقرات؛ فارغ = الأصلي)</span></label><textarea name="bodyText" rows="8" placeholder="اكتب النص المخصص هنا، أو اتركه فارغاً لاستخدام النص الأصلي">${esc(old.bodyText||'')}</textarea></div>
        <div class="field span2"><label>عبارة الختام <span class="small muted">(فارغ = الأصلي)</span></label><textarea name="closingText" rows="2" placeholder="اتركه فارغاً للإبقاء على الختام الأصلي">${esc(old.closingText||'')}</textarea></div>
      </form>
    </div>
    <div class="modal-f"><button class="btn btn-primary" data-template-content-save>💾 حفظ النص</button><button class="btn" data-template-content-reset ${stored?'':'disabled'}>↺ استعادة النص الأصلي</button><button class="btn" data-close>إلغاء</button></div>
  </div>`;
  bg.classList.add('open');$$('[data-close]',bg).forEach(button=>button.onclick=()=>bg.classList.remove('open'));
  const contentForm=$('#builtinContentForm',bg);
  let activeTextarea=$('textarea[name="bodyText"]',contentForm);
  $$('textarea',contentForm).forEach(textarea=>textarea.onfocus=()=>{activeTextarea=textarea;});
  const tokenSelect=$('#templateTokenSelect',bg),tokenInsert=$('[data-template-token-insert]',bg);
  tokenInsert.onclick=()=>{
    const key=tokenSelect.value;if(!key){toast('اختر متغيراً أولاً','err');return;}
    const target=activeTextarea||$('textarea',contentForm);if(!target)return;
    const token=`{{${key}}}`,start=target.selectionStart??target.value.length,end=target.selectionEnd??start;
    target.setRangeText(token,start,end,'end');target.focus();target.dispatchEvent(new Event('input',{bubbles:true}));
  };
  $('[data-template-content-save]',bg).onclick=async()=>{
    const data=Object.fromEntries(new FormData(contentForm).entries());
    const item={templateId,headText:(data.headText||'').trim(),subjectText:(data.subjectText||'').trim(),toText:(data.toText||'').trim(),bodyText:(data.bodyText||'').trim(),closingText:(data.closingText||'').trim()};
    const list=(DB.settings.templateContentOverrides||[]).filter(entry=>entry.templateId!==templateId);
    if(item.headText||item.subjectText||item.toText||item.bodyText||item.closingText)list.push(item);
    await persistSettings({templateContentOverrides:list});
    bg.classList.remove('open');render(returnRoute);toast(returnRoute==='new'?'تم حفظ النص، وتحديث المعاينة':'تم حفظ محتوى النموذج');
  };
  $('[data-template-content-reset]',bg).onclick=async()=>{
    if(!stored)return;
    if(!confirm(`استعادة النص الأصلي لنموذج «${tpl.name}»؟ سيتم حذف جميع تخصيصات محتواه.`))return;
    const list=(DB.settings.templateContentOverrides||[]).filter(entry=>entry.templateId!==templateId);
    await persistSettings({templateContentOverrides:list});
    bg.classList.remove('open');render(returnRoute);toast('تمت استعادة النص الأصلي للنموذج');
  };
}
function textRuleEditorModal(ruleId){
  const old=(DB.settings.templateTextReplacements||[]).find(r=>r.id===ruleId);
  const r=old||{templateId:'*',from:'',to:''}, bg=$('#modalBg');
  bg.innerHTML=`<div class="modal" style="max-width:680px">
    <div class="modal-h"><h3>${old?'تعديل عبارة ثابتة':'إضافة تعديل لعبارة ثابتة'}</h3><div class="spacer"></div><button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b"><form id="textRuleForm" class="grid2">
      <div class="field span2"><label>تطبيق التغيير على</label><select name="templateId"><option value="*" ${r.templateId==='*'?'selected':''}>كل النماذج</option>${allTemplates().map(t=>`<option value="${esc(t.id)}" ${r.templateId===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}</select></div>
      <div class="field span2"><label>العبارة الحالية كما تظهر في الخطاب *</label><textarea name="from" rows="3" required>${esc(r.from)}</textarea></div>
      <div class="field span2"><label>النص البديل (اتركه فارغاً لحذف العبارة)</label><textarea name="to" rows="3">${esc(r.to||'')}</textarea></div>
      <div class="small muted span2">اكتب العبارة المطابقة تماماً. يسري التعديل على المعاينة والطباعة والخطابات المحفوظة عند عرضها.</div>
    </form></div>
    <div class="modal-f"><button class="btn btn-primary" data-rule-save>حفظ التعديل</button><button class="btn" data-close>إلغاء</button></div>
  </div>`;
  bg.classList.add('open'); $$('[data-close]',bg).forEach(b=>b.onclick=()=>bg.classList.remove('open'));
  $('[data-rule-save]',bg).onclick=async()=>{
    const data=Object.fromEntries(new FormData($('#textRuleForm',bg)).entries());
    if(!data.from.trim()){toast('أدخل العبارة الحالية','err');return;}
    const list=[...(DB.settings.templateTextReplacements||[])], item={id:r.id||'rule_'+uid(),templateId:data.templateId,from:data.from,to:data.to};
    const idx=list.findIndex(x=>x.id===item.id); if(idx>=0) list[idx]=item; else list.push(item);
    await persistSettings({templateTextReplacements:list});
    bg.classList.remove('open'); render('settings'); toast('تم حفظ تعديل النص');
  };
}
async function toggleCustomTemplate(id){
  const list=(DB.settings.customTemplates||[]).map(t=>t.id===id?{...t,active:t.active===false}:t);
  await persistSettings({customTemplates:list}); render('settings'); toast('تم تحديث حالة النموذج');
}

/* ============================================================
   ربط الأحداث
   ============================================================ */
function bindView(name){
  if(name==='dash'){
    $$('[data-open]').forEach(b=>b.onclick=()=>openRecordModal(b.dataset.open));
    $$('[data-alert-jump]').forEach(el=>el.onclick=()=>{
      const [kind, tid] = el.dataset.alertJump.split(':');
      if(kind==='tracker'){ trackerUI.activeId = tid; trackerUI.expFilter = 'alerts'; go('trackers'); }
      else { go('group'); }
    });
  }
  if(name==='new') bindComposer();
  if(name==='archive'||name==='supplierTracking'||name==='supplierDocs') bindArchive();
  if(name==='credits'){
    if(creditOpenId) bindCreditDetail(creditOpenId); else bindCredits();
  }
  if(name==='trackers') bindTrackers();
  if(name==='group') bindGroupDocs();
  if(name==='articles'&&typeof bindArticles==='function') bindArticles();
  if(name==='employees') bindEmployees();
  if(name==='companies') bindCompanies();
  if(name==='settings') bindSettings();
}

/* --- إنشاء خطاب --- */
function currentValues(){
  const tpl = TPL_BY_ID[composerState.tplId];
  const v = {...composerState.values};
  const form = $('#letterForm');
  if(form){
    $$('input,select,textarea', form).forEach(el=>{
      if(el.name) v[el.name] = el.type==='checkbox'?el.checked:el.value;
      if(el.hasAttribute('data-emp-select')) v._empId = el.value;
    });
    $$('[data-rich-editor]',form).forEach(editor=>{v[editor.dataset.richEditor]=sanitizeRichTextHTML(editor.innerHTML);});
    if(tpl?.id==='supplier_order') v.items=$$('.po-item-row',form).map(row=>Object.fromEntries($$('[data-po-field]',row).map(el=>[el.dataset.poField,el.value])));
    if(tpl?.id==='supplier_order_ar'){
      v.items=$$('.po-item-row',form).map(row=>normalizeOrderArItem(Object.fromEntries($$('[data-po-field]',row).map(el=>[el.dataset.poField,el.value]))));
      const ordCols=typeof readOrderArColumnsFromDOM==='function'?readOrderArColumnsFromDOM(form):null;
      if(ordCols) v.columns=normalizeOrderArColumns(ordCols);
    }
  }
  return v;
}
function updatePreview(){
  const tpl = TPL_BY_ID[composerState.tplId];
  const v = currentValues();
  composerState.values = v;
  const ref = composerState.editingId ? composerState.ref : peekRef(tpl.code);
  const box = $('#preview');
  if(box){ box.innerHTML = `<div class="sheet-holder">${renderSheetHTML(tpl, v, {ref})}</div>`; fitSheet(); }
}

/* حساب هوامش المحتوى من ارتفاع الترويسة والتذييل الفعليين */
function adaptPadding(sheet){
  if(!sheet) return;
  const head = sheet.querySelector('.lh-head img') || sheet.querySelector('.lh-head');
  const foot = sheet.querySelector('.lh-foot img') || sheet.querySelector('.lh-foot');
  const h = head ? head.getBoundingClientRect().height / (sheet._scale||1) : 0;
  const f = foot ? foot.getBoundingClientRect().height / (sheet._scale||1) : 0;
  if(!h && !f) return;
  sheet.style.setProperty('--hpad', Math.round(h) + 'px');
  sheet.style.setProperty('--bpad', Math.round(f) + 'px');
  sheet.dataset.ready = '1';
}

/* ملاءمة حجم الورقة لمساحة المعاينة */
function fitSheet(){
  const stage = $('#preview');
  if(!stage) return;
  const sheet = stage.querySelector('.sheet');
  if(!sheet) return;
  const avail = stage.clientWidth;
  const w = sheet.offsetWidth || 794;
  const sc = Math.max(.32, Math.min(1, avail / w));
  sheet._scale = sc;
  sheet.style.transform = `scale(${sc})`;
  stage.style.height = Math.round(sheet.offsetHeight * sc) + 'px';
  adaptPadding(sheet);
}
window.addEventListener('resize', ()=>{ if(currentRoute==='new') fitSheet(); });
function bindComposer(){
  const form = $('#letterForm');
  if(form){
    form.addEventListener('input', updatePreview);
    form.addEventListener('change', e=>{
      if(e.target.hasAttribute('data-emp-select')){
        const emp = DB.employees.find(x=>x.id===e.target.value);
        if(emp){
          const set = (k,val)=>{ const el = form.querySelector(`[name="${k}"]`); if(el) el.value = val||''; };
          set('employeeName', emp.name); set('position', emp.position);
          set('department', emp.department); set('hireDate', emp.hireDate);
          set('nationalId', emp.nationalId);
          const selectedField=e.target.dataset.empSelect;
          if(selectedField && selectedField!=='employee') composerState.values[selectedField]=emp.id;
        }
      }
      updatePreview();
    });
    const editor=$('[data-rich-editor]',form);
    const toolbar=$('[role="toolbar"][aria-label="تنسيق نص الخطاب"]',form);
    if(editor&&toolbar){
      let savedRange=null;
      const captureRange=()=>{
        const selection=window.getSelection();
        if(selection?.rangeCount&&editor.contains(selection.getRangeAt(0).commonAncestorContainer))savedRange=selection.getRangeAt(0).cloneRange();
      };
      const restoreRange=()=>{
        editor.focus();
        if(!savedRange)return;
        const selection=window.getSelection();selection.removeAllRanges();selection.addRange(savedRange);
      };
      editor.addEventListener('keyup',captureRange);editor.addEventListener('mouseup',captureRange);
      editor.addEventListener('paste',event=>{
        event.preventDefault();
        const text=event.clipboardData?.getData('text/plain')||'';
        document.execCommand('insertText',false,text);
        updatePreview();captureRange();
      });
      toolbar.addEventListener('pointerdown',event=>{
        captureRange();
        if(event.target.closest('button'))event.preventDefault();
      });
      toolbar.addEventListener('click',event=>{
        const button=event.target.closest('[data-rich-command]');if(!button)return;
        restoreRange();
        document.execCommand(button.dataset.richCommand,false,null);
        editor.dispatchEvent(new Event('input',{bubbles:true}));captureRange();
      });
      const sizeSelect=$('[data-rich-size]',toolbar);
      if(sizeSelect)sizeSelect.addEventListener('change',()=>{
        restoreRange();
        const level=String(sizeSelect.value||'3');
        document.execCommand('fontSize',false,level);
        editor.dispatchEvent(new Event('input',{bubbles:true}));captureRange();
      });
      const fontSelect=$('[data-rich-font]',toolbar);
      if(fontSelect)fontSelect.addEventListener('change',()=>{
        if(!fontSelect.value)return;
        restoreRange();document.execCommand('fontName',false,fontSelect.value);
        editor.dispatchEvent(new Event('input',{bubbles:true}));captureRange();
      });
      const colorSelect=$('[data-rich-color]',toolbar);
      if(colorSelect)colorSelect.addEventListener('change',()=>{
        restoreRange();document.execCommand('foreColor',false,colorSelect.value);
        editor.dispatchEvent(new Event('input',{bubbles:true}));captureRange();
      });
    }
  }
  requestAnimationFrame(fitSheet);
  const letterDocInput=$('#letterDocumentInput'),letterDocButton=$('[data-act="letter-document-import"]');
  if(letterDocButton&&letterDocInput){letterDocButton.onclick=()=>letterDocInput.click();letterDocInput.onchange=()=>{const file=letterDocInput.files?.[0];letterDocInput.value='';if(file)beginLetterDocumentImport(file);};}
  if(API_ON && !composerState.editingId) refreshPreviewRef();
  $$('[data-tpl]').forEach(el=>el.onclick = ()=>{
    const v = currentValues();
    const values={...v,date:v.date||todayISO()};
    if(el.dataset.tpl==='free'){
      delete values.closing;delete values.signTitle;delete values.signName;
      Object.assign(values,freeLetterValues(values));
    }
    composerState = { tplId:el.dataset.tpl, values, editingId:null, ref:null };
    render('new');
  });
  const editDefaultContent=$('[data-template-content-edit]');
  if(editDefaultContent)editDefaultContent.onclick=()=>{
    composerState.values=currentValues();
    templateContentEditorModal(composerState.tplId);
  };
  if(TPL_BY_ID[composerState.tplId]?.id==='supplier_order_ar'&&typeof bindSupplierOrderArComposer==='function') bindSupplierOrderArComposer();
  $$('[data-po-add]').forEach(btn=>btn.onclick=()=>{
    const v=currentValues();
    const blank=TPL_BY_ID[composerState.tplId]?.id==='supplier_order_ar'?emptyOrderArItem():{code:'',description:'',quantity:'',unitPrice:''};
    v.items=[...(v.items||[]),blank]; composerState.values=v; render('new');
  });
  $$('[data-po-remove]').forEach(btn=>btn.onclick=()=>{
    const v=currentValues();
    const blank=TPL_BY_ID[composerState.tplId]?.id==='supplier_order_ar'?emptyOrderArItem():{code:'',description:'',quantity:'',unitPrice:''};
    if((v.items||[]).length<=1){v.items=[blank];}
    else v.items.splice(Number(btn.dataset.poRemove),1);
    composerState.values=v; render('new');
  });
  const poImport=$('[data-po-import-table]'); if(poImport) poImport.onclick=()=>importSupplierTable($('#poTablePaste')?.value||'');
  const poFile=$('#poTableFile'); if(poFile) poFile.onchange=()=>{
    const file=poFile.files?.[0]; if(!file) return;
    if(file.size>2*1024*1024){toast('حجم ملف CSV يتجاوز 2 ميغابايت','err');poFile.value='';return;}
    const reader=new FileReader();reader.onload=()=>importSupplierTable(String(reader.result||''));reader.onerror=()=>toast('تعذرت قراءة ملف CSV','err');reader.readAsText(file);
  };

  $$('[data-act]').forEach(btn=>{
    const act = btn.dataset.act;
    if(act==='archive'){ btn.onclick = ()=>saveLetter('archived'); btn.disabled = false; }
    if(act==='archive-download') btn.onclick=()=>saveLetter('archived',{downloadAfterSave:true});
    if(act==='blank-model') btn.onclick=printBlankSupplierOrder;
    if(act==='draft') btn.onclick = ()=>saveLetter('draft');
    if(act==='pdf') btn.onclick = doPrintCurrent;
    if(act==='word') btn.onclick = exportCurrentLetterWord;
    if(act==='reset') btn.onclick = ()=>{
      if(!confirm('تفريغ الحقول والبدء بخطاب جديد؟')) return;
      freshComposer(); render('new'); toast('تم تفريغ الحقول');
    };
    if(act==='cancel-edit') btn.onclick = ()=>{ freshComposer(); render('new'); };
  });
}
function printBlankSupplierOrder(){
  if(composerState.tplId==='supplier_order_ar'){
    const tpl=TPL_BY_ID.supplier_order_ar;
    const v=currentValues();
    const values={date:todayISO(),currency:'LYD',columns:resolveOrderArColumns(v),items:Array.from({length:8},()=>emptyOrderArItem())};
    printHTML(renderSheetHTML(tpl,values,{ref:peekRef(tpl.code)}));
    return;
  }
  const tpl=TPL_BY_ID.supplier_order;
  const values={date:todayISO(),docType:'preorder',supplierName:'',currency:'USD',items:Array.from({length:5},()=>({code:'',description:'',quantity:'',unitPrice:''}))};
  printHTML(renderSheetHTML(tpl,values,{ref:peekRef(tpl.code)}));
}
function doPrintCurrent(){
  const tpl = TPL_BY_ID[composerState.tplId];
  const v = currentValues();
  const ref = composerState.editingId ? composerState.ref : peekRef(tpl.code);
  printHTML(renderSheetHTML(tpl, v, {ref}));
}
function xmlEscape(value){
  const clean=[...String(value??'')].filter(ch=>{const cp=ch.codePointAt(0);return cp===9||cp===10||cp===13||(cp>=32&&!(cp>=0xd800&&cp<=0xdfff));}).join('');
  return clean.replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
}
function wordRun(text,format={}){
  if(!text)return '';
  const properties=['<w:rtl/>'];
  if(format.bold)properties.push('<w:b/><w:bCs/>');
  if(format.italic)properties.push('<w:i/><w:iCs/>');
  if(format.underline)properties.push('<w:u w:val="single"/>');
  if(format.strike)properties.push('<w:strike/>');
  if(format.color)properties.push(`<w:color w:val="${format.color}"/>`);
  if(format.font)properties.push(`<w:rFonts w:ascii="${xmlEscape(format.font)}" w:hAnsi="${xmlEscape(format.font)}" w:cs="${xmlEscape(format.font)}"/>`);
  if(format.size)properties.push(`<w:sz w:val="${format.size}"/><w:szCs w:val="${format.size}"/>`);
  return `<w:r><w:rPr>${properties.join('')}</w:rPr><w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r>`;
}
function docxZip(files){
  const encoder=new TextEncoder(),records=[],central=[];let offset=0;
  const table=docxZip.crcTable||(docxZip.crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);return c>>>0;}));
  const crc32=data=>{let crc=0xffffffff;for(const byte of data)crc=table[(crc^byte)&0xff]^(crc>>>8);return (crc^0xffffffff)>>>0;};
  const merge=arrays=>{const size=arrays.reduce((n,a)=>n+a.length,0),out=new Uint8Array(size);let at=0;for(const a of arrays){out.set(a,at);at+=a.length;}return out;};
  for(const [path,content] of files){
    const name=encoder.encode(path),data=content instanceof Uint8Array?content:encoder.encode(content),crc=crc32(data);
    const local=new Uint8Array(30+name.length),ld=new DataView(local.buffer);
    ld.setUint32(0,0x04034b50,true);ld.setUint16(4,20,true);ld.setUint16(6,0x0800,true);ld.setUint16(8,0,true);ld.setUint16(10,0,true);ld.setUint16(12,0x21,true);
    ld.setUint32(14,crc,true);ld.setUint32(18,data.length,true);ld.setUint32(22,data.length,true);ld.setUint16(26,name.length,true);ld.setUint16(28,0,true);local.set(name,30);
    const dir=new Uint8Array(46+name.length),dd=new DataView(dir.buffer);
    dd.setUint32(0,0x02014b50,true);dd.setUint16(4,20,true);dd.setUint16(6,20,true);dd.setUint16(8,0x0800,true);dd.setUint16(10,0,true);dd.setUint16(12,0,true);dd.setUint16(14,0x21,true);
    dd.setUint32(16,crc,true);dd.setUint32(20,data.length,true);dd.setUint32(24,data.length,true);dd.setUint16(28,name.length,true);dd.setUint16(30,0,true);dd.setUint16(32,0,true);dd.setUint16(34,0,true);dd.setUint16(36,0,true);dd.setUint32(38,0,true);dd.setUint32(42,offset,true);dir.set(name,46);
    records.push(local,data);central.push(dir);offset+=local.length+data.length;
  }
  const centralBytes=merge(central),end=new Uint8Array(22),ed=new DataView(end.buffer);
  ed.setUint32(0,0x06054b50,true);ed.setUint16(4,0,true);ed.setUint16(6,0,true);ed.setUint16(8,central.length,true);ed.setUint16(10,central.length,true);ed.setUint32(12,centralBytes.length,true);ed.setUint32(16,offset,true);ed.setUint16(20,0,true);
  return new Blob([...records,centralBytes,end],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
function wordParagraph(node,ctx,format={},prefix=''){
  const runs=prefix?wordRun(prefix,format):'';
  const content=[...node.childNodes].map(child=>wordInline(child,ctx,format)).join('');
  const align=(node.style?.textAlign||node.getAttribute?.('align')||format.align||'').toLowerCase();
  const jc={right:'right',left:'left',center:'center',justify:'both'}[align];
  const ind=node.tagName==='BLOCKQUOTE'||node.classList?.contains('indent')?'<w:ind w:right="420"/>':'';
  const pPr=`<w:pPr><w:bidi/>${jc?`<w:jc w:val="${jc}"/>`:''}${ind}</w:pPr>`;
  return `<w:p>${pPr}${runs}${content||(!runs?'<w:r><w:rPr><w:rtl/></w:rPr><w:t></w:t></w:r>':'')}</w:p>`;
}
function wordInline(node,ctx,format={}){
  if(node.nodeType===3)return node.nodeValue?.trim()?wordRun(node.nodeValue,format):'';
  if(node.nodeType!==1)return '';
  const tag=node.tagName;
  if(tag==='BR')return '<w:r><w:rPr><w:rtl/></w:rPr><w:br/></w:r>';
  if(tag==='IMG')return wordImageRun(node,ctx);
  const next={...format};
  if(tag==='B'||tag==='STRONG')next.bold=true;
  if(tag==='I'||tag==='EM')next.italic=true;
  if(tag==='U')next.underline=true;
  if(tag==='S'||tag==='STRIKE')next.strike=true;
  const size=(node.style?.fontSize||'').match(/^(\d+(?:\.\d+)?)(pt|px)$/i);
  const legacySize=tag==='FONT'?{1:8,2:10,3:12,4:14,5:18,6:24,7:36}[node.getAttribute('size')]:0;
  if(size)next.size=String(Math.round(parseFloat(size[1])*(size[2].toLowerCase()==='px'?1.5:2)));
  else if(legacySize)next.size=String(legacySize*2);
  const font=(node.style?.fontFamily||node.getAttribute('face')||'').replace(/["']/g,'').split(',')[0].trim();
  if(font)next.font=font;
  const color=(node.style?.color||node.getAttribute('color')||'').trim();
  const hex=color.match(/^#([0-9a-f]{6})$/i),rgb=color.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i);
  if(hex)next.color=hex[1].toUpperCase();else if(rgb&&rgb.slice(1).every(v=>Number(v)<=255))next.color=rgb.slice(1).map(v=>Number(v).toString(16).padStart(2,'0')).join('').toUpperCase();
  return [...node.childNodes].map(child=>wordInline(child,ctx,next)).join('');
}
function wordImageRun(image,ctx){
  const src=image.getAttribute('src')||'',match=src.match(/^data:image\/(png|jpeg);base64,([a-z0-9+/=]+)$/i);if(!match)return '';
  const mime=match[1].toLowerCase(),ext=mime==='jpeg'?'jpg':'png',key=src;
  let item=ctx.imageMap.get(key);
  if(!item){
    const id=`rIdImg${ctx.imageMap.size+1}`,name=`image${ctx.imageMap.size+1}.${ext}`;
    const binary=atob(match[2]),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    item={id,name,bytes};ctx.imageMap.set(key,item);ctx.images.push(item);
  }
  const compact=image.classList.contains('letter-stamp-compact'),stamp=image.classList.contains('letter-stamp-image');
  const cx=compact?720000:stamp?1224000:1728000,cy=compact?720000:stamp?1224000:576000,docId=++ctx.docPr;
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${docId}" name="${xmlEscape(item.name)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${docId}" name="${xmlEscape(item.name)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${item.id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}
function wordTable(node,ctx){
  const borders='<w:tblBorders><w:top w:val="single" w:sz="4" w:color="A0A0A0"/><w:left w:val="single" w:sz="4" w:color="A0A0A0"/><w:bottom w:val="single" w:sz="4" w:color="A0A0A0"/><w:right w:val="single" w:sz="4" w:color="A0A0A0"/><w:insideH w:val="single" w:sz="4" w:color="A0A0A0"/><w:insideV w:val="single" w:sz="4" w:color="A0A0A0"/></w:tblBorders>';
  const tableRows=[...node.querySelectorAll('tr')];
  const columns=Math.max(1,...tableRows.map(row=>[...row.children].filter(cell=>cell.tagName==='TD'||cell.tagName==='TH').length));
  const grid=Array.from({length:columns},()=>'<w:gridCol w:w="2000"/>').join('');
  const rows=tableRows.map(row=>`<w:tr>${[...row.children].filter(cell=>cell.tagName==='TD'||cell.tagName==='TH').map(cell=>`<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${wordParagraph(cell,ctx,cell.tagName==='TH'?{bold:true}:{})}</w:tc>`).join('')}</w:tr>`).join('');
  return `<w:tbl><w:tblPr>${borders}</w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`;
}
function wordFlow(node,ctx,inherited={}){
  const flexAlign=node.classList?.contains('letter-free-sign')?({flexStart:'right','flex-start':'right','flex-end':'left',center:'center'}[node.style?.justifyContent]||''):'';
  const align=(node.style?.textAlign||flexAlign||inherited.align||'').toLowerCase();
  const format={...inherited,...(align?{align}:{})};
  const out=[];let inline=[];
  const flush=()=>{if(inline.length){const fake=node.ownerDocument.createElement('p');inline.forEach(n=>fake.appendChild(n.cloneNode(true)));out.push(wordParagraph(fake,ctx,format));inline=[];}};
  for(const child of [...node.childNodes]){
    if(child.nodeType===3){if(child.nodeValue?.trim())inline.push(child);continue;}
    if(child.nodeType!==1){continue;}
    const tag=child.tagName;
    if(tag==='TABLE'){flush();out.push(wordTable(child,ctx));}
    else if(tag==='P'){flush();out.push(wordParagraph(child,ctx,format));}
    else if(tag==='UL'||tag==='OL'){
      flush();let n=0;for(const li of [...child.children].filter(x=>x.tagName==='LI')){n++;out.push(wordParagraph(li,ctx,format,tag==='OL'?`${n}. `:'• '));}
    }else if(tag==='DIV'||tag==='BLOCKQUOTE'){
      const hasBlocks=[...child.children].some(el=>['DIV','P','TABLE','UL','OL'].includes(el.tagName));
      if(hasBlocks){flush();out.push(wordFlow(child,ctx,format));}
      else {flush();out.push(wordParagraph(child,ctx,format));}
    }else inline.push(child);
  }
  flush();return out.join('');
}
function wordDocxBlob(letter){
  const tpl=TPL_BY_ID[letter.tplId];if(!tpl)throw new Error('قالب الخطاب غير متاح');
  const company=letter.companyId?companyById(letter.companyId):activeCompany();
  const html=renderSheetHTML(tpl,letter.values||{},{ref:letter.ref||'',company});
  const parsed=new DOMParser().parseFromString(html,'text/html'),root=parsed.querySelector('.sheet-inner')||parsed.body;
  const ctx={imageMap:new Map(),images:[],docPr:0};
  const body=wordFlow(root,ctx)||'<w:p><w:pPr><w:bidi/></w:pPr><w:r><w:t></w:t></w:r></w:p>';
  const imageRelations=ctx.images.map(image=>`<Relationship Id="${image.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${image.name}"/>`).join('');
  const doc=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const rels=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${imageRelations}</Relationships>`;
  const types=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
  const styles=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Cairo" w:hAnsi="Cairo" w:cs="Cairo"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:bidi/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`;
  const files=[['[Content_Types].xml',types],['_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],['word/document.xml',doc],['word/_rels/document.xml.rels',rels],['word/styles.xml',styles],...ctx.images.map(image=>[`word/media/${image.name}`,image.bytes])];
  return docxZip(files);
}
function exportLetterWord(letter){
  try{
    const blob=wordDocxBlob(letter),ref=String(letter.ref||'lettre').replace(/[\\/:*?"<>|]/g,'_');
    download(blob,`Lettre_${ref}.docx`);toast('تم تصدير الخطاب بصيغة Word');
  }catch(error){console.error('Word export failed',error);toast(error.message||'تعذّر تصدير ملف Word','err');}
}
function exportCurrentLetterWord(){
  const tpl=TPL_BY_ID[composerState.tplId];if(!tpl)return;
  const values=currentValues(),ref=composerState.editingId?composerState.ref:peekRef(tpl.code);
  exportLetterWord({tplId:tpl.id,ref,companyId:activeCompany().id,values});
}
async function saveLetter(status, options={}){
  const tpl = TPL_BY_ID[composerState.tplId];
  const v = currentValues();
  const required = tpl.fields.filter(f=>f.req && !String(v[f.k]||'').trim());
  if(required.length){
    toast('يجب تعبئة الحقول الإلزامية: ' + required.map(f=>f.label).join('، '), 'err');
    return;
  }
  if(tpl.id==='supplier_order'){
    const items=(v.items||[]).filter(x=>String(x.code||'').trim()||String(x.description||'').trim()||String(x.quantity||'').trim());
    if(!items.length){toast('أضف بنداً واحداً على الأقل لطلب المورد','err');return;}
    if(items.some(x=>!String(x.description||'').trim()||!(Number(toLatinDigits(String(x.quantity||'')))>0))){toast('أدخل وصفاً وكمية أكبر من صفر لكل بند','err');return;}
    v.items=items;
  }
  if(tpl.id==='supplier_order_ar'){
    const items=(v.items||[]).map(normalizeOrderArItem).filter(x=>!orderArItemIsEmpty(x));
    if(!items.length){toast('أضف صنفاً واحداً على الأقل لطلبية المورد','err');return;}
    if(items.some(x=>!String(x.name||'').trim())){toast('أدخل اسم المنتج في كل بند من بنود الطلبية','err');return;}
    if(items.some(x=>!(ordNum(x.quantity)>0))){toast('أدخل كمية أكبر من صفر لكل صنف في الطلبية','err');return;}
    v.items=items;
    v.columns=resolveOrderArColumns(v);
  }
  const co = activeCompany();
  const cat = CATS.find(c=>c.id===tpl.cat);
  const personField=tpl.fields.find(f=>f.k===tpl.personKey && f.type==='employee');
  const selectedPerson=personField ? DB.employees.find(e=>e.id===v[tpl.personKey]) : null;
  const person=personField ? (selectedPerson?.name||'') : (tpl.personKey ? (v[tpl.personKey]||'') : '');
  const subject = tpl.subject? tpl.subject(v,{company:co}) : '';

  if(composerState.editingId){
    const rec = DB.letters.find(l=>l.id===composerState.editingId);
    if(rec){
      Object.assign(rec, { values:{...v}, status, person, subject, supplierName:String(v._archiveSupplier||v.supplierName||'').trim(), updatedAt:Date.now() });
      await persistDoc('letter', rec);
      if(options.downloadAfterSave) printRecord(rec);
      freshComposer(tpl.id);
      toast('تم تحديث الخطاب ' + rec.ref);
      go('archive');
      return;
    }
  }
  const ref = await commitRef(tpl.code);
  const rec = {
    id:uid(), ref, tplId:tpl.id, tplCode:tpl.code, tplName:tpl.name, tplCat:tpl.cat, tplCatName:cat.name,
    companyId:co.id, companyShort:co.short, values:{...v}, person, subject,
    supplierName:String(v._archiveSupplier||v.supplierName||'').trim(),
    status, createdAt:Date.now(),
  };
  DB.letters.unshift(rec);
  await persistDoc('letter', rec);
  if(options.downloadAfterSave) printRecord(rec);
  freshComposer(tpl.id);
  toast(status==='archived' ? `تم الأرشفة برقم ${ref}` : `حُفظت المسودة برقم ${ref}`);
  go('archive');
}

/* --- إنشاء ملفات شراء/توريد للموردين وإضافة وثائقها تدريجياً --- */
function bindSupplierUploadPicker(bg,selectedFiles,natures=SUPPLIER_DOC_NATURES,defaultNature='other'){
  const fileInput=$('#supplierFiles',bg), list=$('#supplierFilesList',bg);
  const paint=()=>{
    if(!list) return;
    list.innerHTML=selectedFiles.length?selectedFiles.map((entry,i)=>`<div class="supplier-upload-row"><span>📄 ${esc(entry.file.name)} <small class="muted">(${(entry.file.size/1024).toFixed(0)} ك.ب)</small></span>${supplierDocNatureSelect(entry.nature,`data-upload-nature="${i}"`,false,natures)}</div>`).join(''):'<span class="small muted">لم يتم اختيار ملفات</span>';
    $$('[data-upload-nature]',list).forEach(sel=>sel.onchange=()=>{selectedFiles[Number(sel.dataset.uploadNature)].nature=sel.value;});
  };
  if(fileInput) fileInput.onchange=()=>{selectedFiles.splice(0,selectedFiles.length,...[...fileInput.files].map(file=>({file,nature:defaultNature})));paint();};
  return {fileInput,paint};
}
async function supplierDocumentsFromSelection(selectedFiles){
  return Promise.all(selectedFiles.map(async entry=>{
    const f=entry.file;
    return {id:'supfile_'+uid(),title:f.name,fileName:f.name,fileType:f.type||'application/octet-stream',nature:entry.nature||'other',size:f.size,fileData:await fileToDataURL(f)};
  }));
}
function supplierFilesAreWithinLimit(selectedFiles){
  const files=selectedFiles.map(x=>x.file);
  return files.length>0&&!files.some(f=>f.size>5*1024*1024)&&files.reduce((n,f)=>n+f.size,0)<=10*1024*1024;
}
function supplierAddLegalDocumentsModal(supplier,profile=supplierLegalArchiveRecord(supplier)){
  const selectedFiles=[];const bg=$('#modalBg');
  bg.innerHTML=`<div class="modal" style="max-width:700px"><div class="modal-h"><h3>⚖ إضافة وثائق قانونية للمورد</h3><div class="spacer"></div><button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b"><div class="small muted mb10">المورد: <b>${esc(supplier)}</b>. هذا الأرشيف مشترك بين جميع ملفات العمليات.</div>
      <div class="field"><label>الوثائق القانونية</label><input id="supplierFiles" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx"><div class="small muted mt8">اختر نوع كل وثيقة بعد إضافتها. حد أقصى 5 ميغابايت لكل ملف و10 ميغابايت لكل عملية رفع.</div><div class="supplier-upload-list mt8" id="supplierFilesList"><span class="small muted">لم يتم اختيار ملفات</span></div></div>
    </div><div class="modal-f"><button class="btn btn-primary" data-supplier-legal-save>حفظ في أرشيف المورد</button><button class="btn" data-close>إلغاء</button></div></div>`;
  bg.classList.add('open');$$('[data-close]',bg).forEach(b=>b.onclick=()=>bg.classList.remove('open'));
  bindSupplierUploadPicker(bg,selectedFiles,SUPPLIER_LEGAL_DOC_NATURES,'commercial_registry');
  $('[data-supplier-legal-save]',bg).onclick=async()=>{
    const button=$('[data-supplier-legal-save]',bg);
    if(!supplierFilesAreWithinLimit(selectedFiles)){toast('اختر وثيقة قانونية واحدة على الأقل؛ الحد الأقصى 5 ميغابايت للملف و10 ميغابايت للمجموع','err');return;}
    button.disabled=true;
    const existing=profile||supplierLegalArchiveRecord(supplier);
    const isNew=!existing;
    const record=existing||{id:'suplegal_'+uid(),supplierLegalArchive:true,supplierName:String(supplier).trim(),companyId:DB.settings.activeCompany,documents:[],createdAt:Date.now()};
    const oldDocuments=[...(record.documents||[])];
    try{
      const added=await supplierDocumentsFromSelection(selectedFiles);
      record.documents=[...oldDocuments,...added];record.updatedAt=Date.now();
      if(isNew)DB.groupDocs.unshift(record);
      try{await persistDoc('group_doc',record);}catch(err){if(isNew)DB.groupDocs=DB.groupDocs.filter(d=>d.id!==record.id);else record.documents=oldDocuments;throw err;}
      bg.classList.remove('open');supplierArchiveFilter=supplier;supplierArchiveSupplierTab[supplier]='legal';supplierArchiveOpenFolder=supplier;supplierArchiveSearch='';supplierArchiveTypeFilter='';renderSupplierArchiveRoute();toast('تم حفظ الوثائق في الأرشيف القانوني للمورد');
    }catch(err){button.disabled=false;toast('تعذّر حفظ الوثائق القانونية','err');console.error('supplier legal archive save failed',err);}
  };
}
function supplierDeliveryModal(){
  const selectedFiles=[];
  const bg=$('#modalBg');
  bg.innerHTML=`<div class="modal" style="max-width:760px">
    <div class="modal-h"><h3>📁 إنشاء ملف شراء / توريد</h3><div class="spacer"></div><button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b"><form id="supplierDeliveryForm" class="grid2">
      <div class="field span2"><label>اسم المورد <span class="req">*</span></label><input name="supplierName" list="supplierDeliveryNames" required placeholder="اسم الشركة / المورد"><datalist id="supplierDeliveryNames">${supplierNames().map(n=>`<option value="${esc(n)}">`).join('')}</datalist></div>
      <div class="field span2"><label>اسم الملف الذي تختارونه <span class="req">*</span></label><input name="dossierName" required placeholder="مثال: توريد مواد التعبئة — الدفعة الأولى"></div>
      <div class="field"><label>نوع الملف المالي <span class="req">*</span></label><select name="financeType" required><option value="">— اختر —</option>${SUPPLIER_DOSSIER_TYPES.map(x=>`<option value="${x.id}">${esc(x.label)}</option>`).join('')}</select></div>
      <div class="field"><label>رقم / مرجع الشراء أو التسليم</label><input name="deliveryRef" placeholder="رقم الطلب أو الشحنة"></div>
      <div class="field"><label>رقم الاعتماد / مرجع الدفع</label><input name="financeRef" placeholder="رقم الاعتماد المستندي أو الحوالة النقدية"></div>
      <div class="field"><label>التاريخ</label><input type="date" name="deliveryDate" value="${todayISO()}"></div>
      <div class="field"><label>موعد التسليم المتوقع</label><input type="date" name="expectedDeliveryDate"></div>
      <div class="field"><label>الشركة المستلمة</label><select name="companyId">${DB.companies.map(c=>`<option value="${esc(c.id)}" ${c.id===DB.settings.activeCompany?'selected':''}>${esc(c.short)}</option>`).join('')}</select></div>
      <div class="field span2"><label>ملاحظات</label><textarea name="notes" rows="2" placeholder="وصف العملية أو معلومات التوريد"></textarea></div>
      <div class="field span2"><label>وثائق أولية (اختياري)</label><input id="supplierFiles" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx"><div class="small muted mt8">يمكن إنشاء الملف الآن وإضافة الوثائق لاحقاً، من طلب عرض الأسعار حتى الاستلام النهائي. حد أقصى 5 ميغابايت لكل ملف و10 ميغابايت في كل ajout.</div><div class="supplier-upload-list mt8" id="supplierFilesList"><span class="small muted">لا توجد وثائق مختارة</span></div></div>
    </form></div>
    <div class="modal-f"><button class="btn btn-primary" data-supplier-delivery-save>إنشاء الملف وإضافته إلى متابعة الموردين</button><button class="btn" data-close>إلغاء</button></div>
  </div>`;
  bg.classList.add('open'); $$('[data-close]',bg).forEach(b=>b.onclick=()=>bg.classList.remove('open'));
  bindSupplierUploadPicker(bg,selectedFiles);
  $('[data-supplier-delivery-save]',bg).onclick=async()=>{
    const button=$('[data-supplier-delivery-save]',bg);
    const form=$('#supplierDeliveryForm',bg), data=Object.fromEntries(new FormData(form).entries());
    if(!String(data.supplierName||'').trim()){toast('اسم المورد مطلوب','err');return;}
    if(!String(data.dossierName||'').trim()){toast('اسم الملف مطلوب','err');return;}
    if(selectedFiles.length&&!supplierFilesAreWithinLimit(selectedFiles)){toast('الحد الأقصى 5 ميغابايت للملف و10 ميغابايت لمجموع الوثائق في كل عملية إضافة','err');return;}
    button.disabled=true;
    try{
      const documents=await supplierDocumentsFromSelection(selectedFiles);
      const record={id:'supdel_'+uid(),supplierDelivery:true,supplierName:String(data.supplierName).trim(),dossierName:String(data.dossierName).trim(),financeType:data.financeType||'',financeRef:String(data.financeRef||'').trim(),deliveryRef:String(data.deliveryRef||'').trim(),deliveryDate:data.deliveryDate||'',expectedDeliveryDate:data.expectedDeliveryDate||'',actualDeliveryDate:'',deliveryStatus:'quote',deliveryNotes:'',companyId:data.companyId||DB.settings.activeCompany,notes:String(data.notes||'').trim(),documents,createdAt:Date.now(),updatedAt:Date.now()};
      DB.groupDocs.unshift(record);
      try{await persistDoc('group_doc',record);}catch(err){DB.groupDocs=DB.groupDocs.filter(d=>d.id!==record.id);throw err;}
      bg.classList.remove('open');supplierArchiveFilter=record.supplierName;supplierArchiveOpenFolder=record.supplierName;supplierArchiveOpenDossier=record.id;supplierArchiveTypeFilter='';supplierArchiveFinanceFilter=record.financeType||'';supplierArchiveSearch=record.dossierName;supplierArchiveFolderFilters[record.id]='';go('supplierTracking');toast('تم إنشاء الملف وإضافته مباشرةً إلى جدول متابعة الموردين');
    }catch(err){button.disabled=false;toast('تعذّر إنشاء الملف أو حفظ وثائقه. تحقق من الاتصال وحاول مجدداً.','err');console.error('supplier dossier create failed',err);}
  };
}
function supplierAddDocumentsModal(dossier){
  if(!dossier)return;
  const selectedFiles=[];
  const bg=$('#modalBg');
  bg.innerHTML=`<div class="modal" style="max-width:700px">
    <div class="modal-h"><h3>➕ إضافة وثائق إلى «${esc(supplierDossierDisplayName(dossier))}»</h3><div class="spacer"></div><button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b"><div class="small muted mb10">المورد: ${esc(dossier.supplierName)}. اختر الملفات وصنّف كل وثيقة قبل الحفظ.</div>
      <div class="field"><label>الوثائق</label><input id="supplierFiles" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx"><div class="small muted mt8">حد أقصى 5 ميغابايت لكل ملف و10 ميغابايت في كل عملية إضافة.</div><div class="supplier-upload-list mt8" id="supplierFilesList"><span class="small muted">لا توجد وثائق مختارة</span></div></div>
    </div>
    <div class="modal-f"><button class="btn btn-primary" data-supplier-add-files-save>حفظ الوثائق في الملف</button><button class="btn" data-close>إلغاء</button></div>
  </div>`;
  bg.classList.add('open'); $$('[data-close]',bg).forEach(b=>b.onclick=()=>bg.classList.remove('open'));
  bindSupplierUploadPicker(bg,selectedFiles);
  $('[data-supplier-add-files-save]',bg).onclick=async()=>{
    const button=$('[data-supplier-add-files-save]',bg);
    if(!supplierFilesAreWithinLimit(selectedFiles)){toast('اختر وثيقة واحدة على الأقل؛ الحد الأقصى 5 ميغابايت للملف و10 ميغابايت للمجموع','err');return;}
    button.disabled=true;
    const oldDocuments=[...(dossier.documents||[])];
    try{
      const newDocuments=await supplierDocumentsFromSelection(selectedFiles);
      dossier.documents=[...oldDocuments,...newDocuments];dossier.updatedAt=Date.now();
      await persistDoc('group_doc',dossier);
      bg.classList.remove('open');supplierArchiveFilter=dossier.supplierName||'';supplierArchiveOpenFolder=dossier.supplierName||'';supplierArchiveOpenDossier=dossier.id;supplierArchiveTypeFilter='';supplierArchiveSearch='';renderSupplierArchiveRoute();toast('تمت إضافة الوثائق إلى الملف');
    }catch(err){dossier.documents=oldDocuments;button.disabled=false;toast('تعذّر حفظ الوثائق. تحقق من الاتصال وحاول مجدداً.','err');console.error('supplier dossier append failed',err);}
  };
}
function supplierRenameDossierModal(dossier){
  if(!dossier)return;
  const bg=$('#modalBg');
  bg.innerHTML=`<div class="modal" style="max-width:520px"><div class="modal-h"><h3>✎ تغيير اسم الملف</h3><div class="spacer"></div><button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b"><div class="field"><label>اسم الملف</label><input id="supplierDossierName" value="${esc(supplierDossierDisplayName(dossier))}" required></div></div>
    <div class="modal-f"><button class="btn btn-primary" data-supplier-dossier-name-save>حفظ الاسم</button><button class="btn" data-close>إلغاء</button></div></div>`;
  bg.classList.add('open');$$('[data-close]',bg).forEach(b=>b.onclick=()=>bg.classList.remove('open'));
  $('[data-supplier-dossier-name-save]',bg).onclick=async()=>{
    const value=$('#supplierDossierName',bg).value.trim();if(!value){toast('اسم الملف مطلوب','err');return;}
    const previous=dossier.dossierName;dossier.dossierName=value;dossier.updatedAt=Date.now();
    try{await persistDoc('group_doc',dossier);bg.classList.remove('open');supplierArchiveFilter=dossier.supplierName||'';supplierArchiveOpenFolder=dossier.supplierName||'';supplierArchiveOpenDossier=dossier.id;renderSupplierArchiveRoute();toast('تم تحديث اسم الملف');}
    catch(err){dossier.dossierName=previous;toast('تعذّر حفظ اسم الملف','err');}
  };
}
/* --- الأرشيف --- */
function bindArchive(){
  $$('[data-archive-section]').forEach(b=>b.onclick=()=>{archiveSection=b.dataset.archiveSection;render('archive');});
  if(archiveSection==='models') bindArchiveModelsTab();
  if(archiveSection==='suppliers'){
    $$('[data-supplier-mode]').forEach(b=>b.onclick=()=>{supplierArchiveMode=b.dataset.supplierMode;render('archive');});
    const sf=$('#supplierArchiveFilter'); if(sf) sf.onchange=()=>{supplierArchiveFilter=sf.value;supplierArchiveOpenFolder=sf.value;supplierArchiveOpenDossier='';renderSupplierArchiveRoute();};
    const search=$('#supplierArchiveSearch'); if(search) search.oninput=()=>{supplierArchiveSearch=search.value;const pos=search.selectionStart;renderSupplierArchiveRoute();const next=$('#supplierArchiveSearch');if(next){next.focus();next.setSelectionRange(pos,pos);}};
    const nature=$('#supplierArchiveTypeFilter'); if(nature) nature.onchange=()=>{supplierArchiveTypeFilter=nature.value;if(nature.value){const tab=SUPPLIER_LEGAL_DOC_NATURE_IDS.includes(nature.value)?'legal':'operations';supplierNames().forEach(name=>supplierArchiveSupplierTab[name]=tab);}renderSupplierArchiveRoute();};
    const financeFilter=$('#supplierArchiveFinanceFilter'); if(financeFilter) financeFilter.onchange=()=>{supplierArchiveFinanceFilter=financeFilter.value;renderSupplierArchiveRoute();};
    $$('[data-supplier-track-save]').forEach(button=>button.onclick=async()=>{
      const dossier=(DB.groupDocs||[]).find(d=>d.id===button.dataset.supplierTrackSave); if(!dossier)return;
      const card=button.closest('[data-supplier-track-card]'); if(!card)return;
      const previous={financeType:dossier.financeType,financeRef:dossier.financeRef,deliveryStatus:dossier.deliveryStatus,expectedDeliveryDate:dossier.expectedDeliveryDate,actualDeliveryDate:dossier.actualDeliveryDate,deliveryRef:dossier.deliveryRef,deliveryNotes:dossier.deliveryNotes,updatedAt:dossier.updatedAt};
      $$('[data-track-field]',card).forEach(field=>{dossier[field.dataset.trackField]=field.value;});
      dossier.updatedAt=Date.now();button.disabled=true;
      try{await persistDoc('group_doc',dossier);supplierArchiveOpenDossier=dossier.id;renderSupplierArchiveRoute();toast('تم حفظ متابعة الملف والتسليم');}
      catch(err){Object.assign(dossier,previous);button.disabled=false;toast('تعذّر حفظ متابعة الملف','err');}
    });
    $$('[data-supplier-dossier-print]').forEach(button=>button.onclick=()=>{const dossier=(DB.groupDocs||[]).find(d=>d.id===button.dataset.supplierDossierPrint);if(dossier)printSupplierDossierReport(dossier);});
    $$('[data-supplier-dossier-mode]').forEach(button=>button.onclick=()=>{const dossier=(DB.groupDocs||[]).find(d=>d.id===button.dataset.supplierDossierMode);if(dossier)supplierDossierModeModal(dossier);});
    $$('[data-supplier-folder-tab]').forEach(button=>button.onclick=()=>{
      const supplier=button.dataset.supplierFolderName; supplierArchiveSupplierTab[supplier]=button.dataset.supplierFolderTab||'operations';
      supplierArchiveTypeFilter='';
      supplierArchiveOpenFolder=supplier;renderSupplierArchiveRoute();
    });
    $$('[data-supplier-legal-add]').forEach(button=>button.onclick=()=>supplierAddLegalDocumentsModal(button.dataset.supplierLegalAdd));
    $$('[data-supplier-folder]').forEach(folder=>folder.ontoggle=()=>{if(folder.open)supplierArchiveOpenFolder=folder.dataset.supplierFolder;else if(supplierArchiveOpenFolder===folder.dataset.supplierFolder){supplierArchiveOpenFolder='';supplierArchiveOpenDossier='';}});
    $$('[data-supplier-dossier]').forEach(dossier=>dossier.ontoggle=()=>{if(dossier.open){supplierArchiveOpenDossier=dossier.dataset.supplierDossier;const rec=(DB.groupDocs||[]).find(d=>d.id===supplierArchiveOpenDossier);if(rec)supplierArchiveOpenFolder=rec.supplierName||'';}else if(supplierArchiveOpenDossier===dossier.dataset.supplierDossier)supplierArchiveOpenDossier='';});
    $$('[data-supplier-folder-filter]').forEach(select=>select.onchange=()=>{const dossierId=select.dataset.supplierFolderFilter;const dossier=(DB.groupDocs||[]).find(d=>d.id===dossierId);supplierArchiveFolderFilters[dossierId]=select.value;supplierArchiveOpenFolder=dossier?.supplierName||'';supplierArchiveOpenDossier=dossierId;renderSupplierArchiveRoute();});
    $$('[data-supplier-file-category]').forEach(select=>select.onchange=async()=>{
      const dossier=(DB.groupDocs||[]).find(d=>d.id===select.dataset.supplierFileCategory);
      const file=(dossier?.documents||[]).find(f=>f.id===select.dataset.supplierFileId); if(!file)return;
      const previous=file.nature;file.nature=select.value;dossier.updatedAt=Date.now();supplierArchiveOpenFolder=dossier.supplierName||'';supplierArchiveOpenDossier=dossier.id;
      try{await persistDoc('group_doc',dossier);renderSupplierArchiveRoute();toast('تم تحديث تصنيف الوثيقة');}
      catch(err){file.nature=previous;toast('تعذّر حفظ تصنيف الوثيقة','err');}
    });
    const add=$('[data-supplier-delivery-new]'); if(add) add.onclick=()=>supplierDeliveryModal();
    $$('[data-supplier-dossier-add]').forEach(b=>b.onclick=()=>{const dossier=(DB.groupDocs||[]).find(d=>d.id===b.dataset.supplierDossierAdd);if(dossier)supplierAddDocumentsModal(dossier);});
    $$('[data-supplier-dossier-rename]').forEach(b=>b.onclick=()=>{const dossier=(DB.groupDocs||[]).find(d=>d.id===b.dataset.supplierDossierRename);if(dossier)supplierRenameDossierModal(dossier);});
    $$('[data-supplier-delivery-delete]').forEach(b=>b.onclick=async()=>{
      const rec=(DB.groupDocs||[]).find(d=>d.id===b.dataset.supplierDeliveryDelete); if(!rec) return;
      if(!confirm(`حذف ملف «${supplierDossierDisplayName(rec)}» للمورد «${rec.supplierName}» مع جميع وثائقه؟`)) return;
      DB.groupDocs=DB.groupDocs.filter(d=>d.id!==rec.id);
      await persistDelete('group_doc',rec.id);supplierArchiveOpenDossier='';renderSupplierArchiveRoute();toast('تم حذف الملف ووثائقه');
    });
    $$('[data-supplier-file]').forEach(b=>b.onclick=()=>{
      const delivery=(DB.groupDocs||[]).find(d=>d.id===b.dataset.supplierFile);
      const file=(delivery?.documents||[]).find(f=>f.id===b.dataset.supplierFileId);
      if(!file?.fileData) return toast('الملف غير متاح','err');
      const a=document.createElement('a'); a.href=file.fileData; a.download=file.fileName||'document'; a.target='_blank';
      document.body.appendChild(a); a.click(); a.remove();
    });
  }
  const apply = ()=>{ render('archive'); };
  const q = $('#fq');
  if(q) q.oninput = ()=>{ archiveFilter.q = q.value; const pos=q.selectionStart; apply(); const nq=$('#fq'); if(nq){ nq.focus(); nq.setSelectionRange(pos,pos);} };
  const bind = (id,key)=>{ const el=$(id); if(el) el.onchange = ()=>{ archiveFilter[key]=el.value; apply(); }; };
  bind('#ftpl','tpl'); bind('#fco','company'); bind('#ffrom','from'); bind('#fto','to');
  const cf = $('[data-act="clear-filter"]'); if(cf) cf.onclick = ()=>{ archiveFilter={q:'',tpl:'',company:'',from:'',to:''}; apply(); };
  const csv = $('[data-act="csv"]'); if(csv) csv.onclick = exportCSV;

  $$('[data-open]').forEach(b=>b.onclick = ()=>openRecordModal(b.dataset.open));
  $$('[data-edit]').forEach(b=>b.onclick = ()=>{ const r = DB.letters.find(l=>l.id===b.dataset.edit); openComposer(r.tplId, r); go('new'); });
  $$('[data-print]').forEach(b=>b.onclick = ()=>{ const r = DB.letters.find(l=>l.id===b.dataset.print); printRecord(r); });
  $$('[data-word]').forEach(b=>b.onclick=()=>{const r=DB.letters.find(l=>l.id===b.dataset.word);if(r)exportLetterWord(r);});
  $$('[data-del]').forEach(b=>b.onclick = async ()=>{
    const r = DB.letters.find(l=>l.id===b.dataset.del);
    if(confirm(`حذف الخطاب ${r.ref} نهائياً؟`)){
      DB.letters = DB.letters.filter(l=>l.id!==r.id);
      await persistDelete('letter', r.id);
      toast('تم الحذف'); render('archive');
    }
  });
}
function printRecord(r){
  const tpl = TPL_BY_ID[r.tplId];
  const co = companyById(r.companyId);
  printHTML(renderSheetHTML(tpl, r.values, {ref:r.ref, company:co}));
}
function openRecordModal(id){
  const r = DB.letters.find(l=>l.id===id); if(!r) return;
  const tpl = TPL_BY_ID[r.tplId];
  const co = companyById(r.companyId);
  const bg = $('#modalBg');
  bg.innerHTML = `<div class="modal" style="max-width:900px">
    <div class="modal-h"><h3>${esc(r.tplName)} — ${esc(r.ref)}</h3><div class="spacer"></div>
      <button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b" style="background:#5b6b86;padding:14px">
      <div style="zoom:.66">${renderSheetHTML(tpl, r.values, {ref:r.ref, company:co})}</div>
    </div>
    <div class="modal-f">
      <button class="btn btn-gold" data-mprint>🖨 طباعة / PDF</button>
      <button class="btn" data-mword>📝 تصدير Word</button>
      <button class="btn" data-medit>✏️ تعديل</button>
      <div class="spacer"></div>
      <span class="badge ${r.status==='archived'?'green':'gold'}">${r.status==='archived'?'مؤرشف':'مسودة'}</span>
    </div>
  </div>`;
  bg.classList.add('open');
  bg.querySelector('[data-close]').onclick = ()=>bg.classList.remove('open');
  bg.dataset.close = '';
  bg.querySelector('[data-mprint]').onclick = ()=>printRecord(r);
  bg.querySelector('[data-mword]').onclick=()=>exportLetterWord(r);
  bg.querySelector('[data-medit]').onclick = ()=>{ bg.classList.remove('open'); openComposer(r.tplId, r); go('new'); };
}
function exportCSV(){
  const head = ['الرقم المرجعي','النموذج','الفئة','المعني','الموضوع','الشركة','التاريخ','الحالة'];
  const rows = [...DB.letters].sort((a,b)=>b.createdAt-a.createdAt).map(l=>[
    l.ref, l.tplName, l.tplCatName||'', l.person||'', l.subject||'', l.companyShort||'',
    toISO(l.createdAt), l.status==='archived'?'مؤرشف':'مسودة'
  ]);
  const csv = '\uFEFF' + [head, ...rows].map(r=>r.map(c=>`"${String(c).replace(/"/g,'""')}"`).join(',')).join('\r\n');
  download(new Blob([csv],{type:'text/csv;charset=utf-8'}), 'سجل_الخطابات.csv');
}

/* --- الموظفون --- */
function bindEmployees(){
  const q = $('#empq');
  if(q) q.oninput = ()=>{
    const t = q.value.trim();
    const list = DB.employees.filter(e=>!t || (`${e.name} ${e.nameLatin} ${e.position} ${e.department} ${e.nationalId} ${e.passportNumber} ${e.nationality}`).includes(t));
    $('#empTable').innerHTML = employeesTable(list);
    bindEmployeeRows();
  };
  bindEmployeeRows();
  const nb = $('[data-act="emp-new"]'); if(nb) nb.onclick = ()=>employeeModal();
  const im = $('[data-act="emp-import"]'); if(im) im.onclick = ()=>toast('الاستيراد: أضف الموظفين يدوياً أو استورد نسخة JSON من الإعدادات','err');
  const docInput=$('#employeeDocumentInput'),docButton=$('[data-act="emp-document-import"]');
  if(docButton&&docInput){docButton.onclick=()=>docInput.click();docInput.onchange=()=>{const files=[...(docInput.files||[])];docInput.value='';if(files.length)beginEmployeeDocumentImport(files);};}
}
function bindEmployeeRows(){
  $$('[data-emp-edit]').forEach(b=>b.onclick = ()=>employeeModal(DB.employees.find(e=>e.id===b.dataset.empEdit)));
  $$('[data-emp-identity]').forEach(b=>b.onclick=()=>employeeModal(DB.employees.find(e=>e.id===b.dataset.empIdentity)));
  $$('[data-emp-refresh]').forEach(b=>b.onclick=()=>refreshEmployeeDocumentMatch(DB.employees.find(e=>e.id===b.dataset.empRefresh)));
  $$('[data-emp-del]').forEach(b=>b.onclick = async ()=>{
    if(confirm('حذف هذا الموظف من القائمة؟')){
      DB.employees = DB.employees.filter(e=>e.id!==b.dataset.empDel);
      await persistDelete('employee', b.dataset.empDel);
      render('employees'); toast('تم الحذف');
    }
  });
}
function employeeIdentityIsImage(file){return file.type.startsWith('image/')||/\.(png|jpe?g|webp)$/i.test(file.name);}
async function compressEmployeeIdentityImage(file){
  const targetSize=2*1024*1024;
  if(!employeeIdentityIsImage(file)||file.size<=targetSize)return file;
  if(typeof createImageBitmap!=='function')throw new Error('تعذّر فتح الصورة لضغطها في هذا المتصفح');
  const bitmap=await createImageBitmap(file);
  try{
    let scale=Math.min(1,2200/Math.max(bitmap.width,bitmap.height));
    for(let pass=0;pass<5;pass++){
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));
      canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const context=canvas.getContext('2d');
      if(!context)throw new Error('تعذّر تجهيز الصورة للضغط');
      context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      for(const quality of [0.86,0.78,0.70,0.62]){
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
        if(blob&&blob.size<=2.5*1024*1024){
          const name=file.name.replace(/\.[^.]+$/,'')+'.jpg';
          const compressed=new File([blob],name,{type:'image/jpeg',lastModified:file.lastModified});
          compressed.originalSize=file.size;
          return compressed;
        }
      }
      scale*=0.82;
    }
  }finally{bitmap.close?.();}
  throw new Error('تعذّر ضغط الصورة إلى حجم مناسب؛ جرّب صورة أصغر');
}
function employeeModal(emp,options={}){
  const isExisting=Boolean(emp?.id);
  const e = emp || {id:'', name:'', position:'', department:'', nationalId:'', hireDate:'', companyId:DB.settings.activeCompany, phone:'',identityDocuments:[]};
  const selectedIdentityFiles=[...(options.preparedIdentityFiles||[])];
  const removedIdentityIds=new Set();
  const bg = $('#modalBg');
  bg.innerHTML = `<div class="modal" style="max-width:760px">
    <div class="modal-h"><h3>${isExisting?'تعديل بيانات موظف':'إضافة موظف'}</h3><div class="spacer"></div><button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b">
      ${options.refreshMatch?`<div class="alert info">أُعيدت قراءة الوثائق «${esc(options.sourceName||'')}» ومطابقة بياناتها. راجع القيم المصححة والتعارضات؛ لن تُحفظ إلا بعد ضغط «حفظ البيانات والمستندات».</div>`:options.importDraft?`<div class="alert info">حقول أولية من «${esc(options.sourceName||'المستند')}» — راجعها وصححها الآن. لن تُحفظ إلا بعد ضغط «حفظ البيانات والمستندات».</div>`:''}
      <form id="empForm" class="grid2">
        <div class="field span2"><label>الاسم الكامل بالعربية <span class="req">*</span></label><input name="name" value="${esc(e.name)}" required></div>
        <div class="field span2"><label>الاسم باللاتينية ${isExisting?'(اختياري)':'<span class="req">*</span>'}، كما في الجواز</label><input name="nameLatin" value="${esc(e.nameLatin)}" dir="ltr" ${isExisting?'':'required'}></div>
        <div class="field"><label>الوظيفة</label><input name="position" value="${esc(e.position)}"></div>
        <div class="field"><label>القسم / الإدارة</label><input name="department" value="${esc(e.department)}"></div>
        <div class="field"><label>الرقم الوطني</label><input name="nationalId" value="${esc(e.nationalId)}"></div>
        <div class="field"><label>رقم الجواز</label><input name="passportNumber" value="${esc(e.passportNumber)}"></div>
        <div class="field"><label>الجنسية</label><input name="nationality" value="${esc(e.nationality)}"></div>
        <div class="field"><label>تاريخ الميلاد</label><input type="date" name="dateOfBirth" value="${esc(e.dateOfBirth)}"></div>
        <div class="field"><label>انتهاء صلاحية الجواز</label><input type="date" name="passportExpiryDate" value="${esc(e.passportExpiryDate)}"></div>
        <div class="field"><label>تاريخ الالتحاق</label><input type="date" name="hireDate" value="${esc(e.hireDate)}"></div>
        <div class="field"><label>الهاتف</label><input name="phone" value="${esc(e.phone||'')}"></div>
        <div class="field"><label>الشركة</label>
          <select name="companyId">${DB.companies.map(c=>`<option value="${c.id}" ${c.id===(e.companyId||DB.settings.activeCompany)?'selected':''}>${esc(c.short)}</option>`).join('')}</select></div>
        <div class="field span2 employee-identity-field"><label>وثائق الهوية والمستندات الشخصية (يمكن اختيار عدة ملفات)</label>
          <input id="empIdentityFiles" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp">
          <div class="small muted mt8">يدعم PDF والصور. تُضغط الصور الكبيرة تلقائياً إلى JPG؛ الحد الأقصى للملف الأصلي 25 ميغابايت (و10 ميغابايت لملفات PDF)، وإجمالي الملفات المحفوظة 12 ميغابايت لكل موظف.</div>
          <div id="empIdentityList" class="employee-identity-list mt8"></div>
        </div>
      </form>
    </div>
    <div class="modal-f"><button class="btn btn-primary" data-save>حفظ البيانات والمستندات</button><button class="btn" data-close>إلغاء</button></div>
  </div>`;
  bg.classList.add('open');
  $$('[data-close]',bg).forEach(b=>b.onclick=()=>bg.classList.remove('open'));
  const identityInput=$('#empIdentityFiles',bg);
  const identityList=$('#empIdentityList',bg);
  const paintIdentityFiles=()=>{
    const saved=(e.identityDocuments||[]).filter(doc=>!removedIdentityIds.has(doc.id));
    identityList.innerHTML=[
      ...saved.map(doc=>`<div class="employee-identity-row"><span>🪪 ${esc(doc.fileName||'مستند هوية')} <small class="muted">(${((doc.size||0)/1024).toFixed(0)} ك.ب)</small></span><div class="row-actions"><button type="button" class="btn btn-sm" data-emp-identity-download="${esc(doc.id)}">تنزيل</button><button type="button" class="btn btn-sm btn-red" data-emp-identity-remove="${esc(doc.id)}">إزالة</button></div></div>`),
      ...selectedIdentityFiles.map((file,index)=>`<div class="employee-identity-row"><span>📄 ${esc(file.name)} <small class="muted">(${(file.size/1024).toFixed(0)} ك.ب)${file.originalSize?` — ضُغطت من ${(file.originalSize/1024).toFixed(0)} ك.ب`:''} — سيُحفظ عند الضغط على حفظ</small></span><button type="button" class="btn btn-sm btn-red" data-emp-identity-pending-remove="${index}">إلغاء الإضافة</button></div>`),
    ].join('')||'<span class="small muted">لا توجد مستندات مرفقة.</span>';
    $$('[data-emp-identity-download]',identityList).forEach(button=>button.onclick=()=>{
      const doc=saved.find(item=>item.id===button.dataset.empIdentityDownload);if(!doc?.fileData)return toast('ملف الهوية غير متاح','err');
      const link=document.createElement('a');link.href=doc.fileData;link.download=doc.fileName||'identity-document';document.body.appendChild(link);link.click();link.remove();
    });
    $$('[data-emp-identity-remove]',identityList).forEach(button=>button.onclick=()=>{removedIdentityIds.add(button.dataset.empIdentityRemove);paintIdentityFiles();});
    $$('[data-emp-identity-pending-remove]',identityList).forEach(button=>button.onclick=()=>{selectedIdentityFiles.splice(Number(button.dataset.empIdentityPendingRemove),1);paintIdentityFiles();});
  };
  if(identityInput)identityInput.onchange=async()=>{
    const allowed=/\.(pdf|png|jpe?g|webp)$/i;
    const incoming=[...identityInput.files];
    const invalid=incoming.filter(file=>!allowed.test(file.name));
    if(invalid.length)toast('نوع غير مدعوم: استخدم PDF أو PNG أو JPG أو WEBP','err');
    const valid=incoming.filter(file=>allowed.test(file.name));
    const tooLarge=valid.filter(file=>file.size>(employeeIdentityIsImage(file)?25:10)*1024*1024);
    if(tooLarge.length)toast('الحد الأقصى للملف الأصلي: 25 ميغابايت للصورة و10 ميغابايت لملف PDF','err');
    const withinSourceLimit=valid.filter(file=>file.size<=(employeeIdentityIsImage(file)?25:10)*1024*1024);
    const prepared=[];
    try{
      for(const file of withinSourceLimit)prepared.push(await compressEmployeeIdentityImage(file));
    }catch(error){
      toast(error.message||'تعذّر تجهيز أحد الملفات','err');identityInput.value='';return;
    }
    const existingBytes=(e.identityDocuments||[]).filter(doc=>!removedIdentityIds.has(doc.id)).reduce((sum,doc)=>sum+(Number(doc.size)||0),0);
    const selectedBytes=selectedIdentityFiles.reduce((sum,file)=>sum+file.size,0);
    const incomingBytes=prepared.reduce((sum,file)=>sum+file.size,0);
    if(existingBytes+selectedBytes+incomingBytes>12*1024*1024){
      toast('بعد ضغط الصور، ما زال إجمالي الملفات يتجاوز 12 ميغابايت لكل موظف. أزل بعض الملفات أو اختر ملفات أصغر.','err');
    }else selectedIdentityFiles.push(...prepared);
    identityInput.value='';paintIdentityFiles();
  };
  paintIdentityFiles();
  $('[data-save]',bg).onclick = async ()=>{
    const saveButton=$('[data-save]',bg);
    const f = $('#empForm'); const data = Object.fromEntries(new FormData(f).entries());
    if(!data.name.trim()){ toast('الاسم بالعربية مطلوب','err'); f.querySelector('[name=name]').focus(); return; }
    if(!isExisting&&!String(data.nameLatin||'').trim()){ toast('أدخل الاسم باللغتين العربية واللاتينية أو صحّح الاقتراح','err'); f.querySelector('[name=nameLatin]').focus(); return; }
    saveButton.disabled=true;
    try{
      const addedDocuments=await Promise.all(selectedIdentityFiles.map(async file=>({
        id:'empid_'+uid(),fileName:file.name,fileType:file.type||'application/octet-stream',size:file.size,
        fileData:await fileToDataURL(file),createdAt:Date.now(),
      })));
      data.identityDocuments=[...(e.identityDocuments||[]).filter(doc=>!removedIdentityIds.has(doc.id)),...addedDocuments];
      if(isExisting){
        const previous={...emp,identityDocuments:[...(emp.identityDocuments||[])]};
        Object.assign(emp,data);
        try{ await persistDoc('employee',emp); }
        catch(err){ Object.assign(emp,previous); throw err; }
        toast('تم تحديث بيانات الموظف ومستنداته');
      } else {
        const ne={id:uid(),...data};
        DB.employees.push(ne);
        try{ await persistDoc('employee',ne); }
        catch(err){ DB.employees=DB.employees.filter(item=>item.id!==ne.id); throw err; }
        toast('تمت إضافة الموظف ومستنداته');
      }
      bg.classList.remove('open'); render('employees');
    }catch(err){
      saveButton.disabled=false;
      toast('تعذّر حفظ بيانات الموظف أو مستنداته. تحقق من الاتصال والحجم ثم أعد المحاولة.','err');
      console.error('employee save failed',err);
    }
  };
}

/* --- الشركات --- */
/* ============================================================
   محرّر نموذج الترويسة (ترويسة / تذييل / علامة مائية / نموذج كامل)
   ============================================================ */
let stdDraft = null;      // نسخة عمل أثناء التعديل

function readImageFile(file, opts={}){
  const maxW = opts.maxW || 2000;
  const forcePng = !!opts.png;
  return new Promise((resolve, reject)=>{
    if(!file) return reject(new Error('no file'));
    if(!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type || '')){
      return reject(new Error('الصيغة غير مدعومة — استخدم PNG أو JPG'));
    }
    const fr = new FileReader();
    fr.onload = ()=>{
      const img = new Image();
      img.onload = ()=>{
        const scale = Math.min(1, maxW / img.width);
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const cx = cv.getContext('2d');
        if(!forcePng){ cx.fillStyle = '#fff'; cx.fillRect(0,0,w,h); }
        cx.drawImage(img, 0, 0, w, h);
        try{
          resolve(forcePng ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.9));
        }catch(e){ resolve(fr.result); }
      };
      img.onerror = ()=> reject(new Error('ملف صورة غير صالح'));
      img.src = fr.result;
    };
    fr.onerror = ()=> reject(new Error('تعذّر قراءة الملف'));
    fr.readAsDataURL(file);
  });
}

function stdSlotHTML(key, label, hint, value, dflt){
  const src = value || dflt;
  const custom = !!value;
  return `<div class="slot">
    <div class="slot-h">
      <b>${label}</b>
      ${custom? '<span class="badge gold">مخصص</span>' : '<span class="badge green">افتراضي</span>'}
    </div>
    <div class="slot-prev">${src? `<img src="${src}" alt="">` : '<div class="slot-empty">لا توجد صورة</div>'}</div>
    <div class="slot-actions">
      <label class="btn btn-sm" style="margin:0">
        ${custom? 'استبدال' : 'رفع صورة'}
        <input type="file" accept="image/png,image/jpeg,image/webp" data-upload="${key}" style="display:none">
      </label>
      ${custom? `<button class="btn btn-sm btn-red" data-clear="${key}">🗑 حذف</button>`:''}
      ${custom? `<button class="btn btn-sm" data-reset="${key}">↺ افتراضي</button>`:''}
    </div>
    <div class="small muted" style="font-size:10.5px">${hint}</div>
  </div>`;
}

function stationeryModal(co, stdId){
  const list = stationeriesOf(co);
  const existing = stdId ? list.find(x=>x.id===stdId) : null;
  const base = existing ? JSON.parse(JSON.stringify(existing)) : {
    id: 'std-' + uid(), name: 'نموذج ترويسة جديد', mode: 'sections',
    layout: co.layout || 'ais', headerImg:'', footerImg:'', watermarkImg:'',
    useWatermark: true, padTop: 45, padBottom: 45,
  };
  stdDraft = base;
  renderStationeryModal(co, !!existing);
}

function renderStationeryModal(co, isEdit){
  const d = stdDraft;
  const dl = defaultAssetsFor(d.layout);
  const bg = $('#modalBg');
  const fullpage = d.mode === 'fullpage';
  bg.innerHTML = `<div class="modal" style="max-width:820px">
    <div class="modal-h"><h3>${isEdit?'تعديل نموذج الترويسة':'نموذج ترويسة جديد'} — ${esc(co.short)}</h3>
      <div class="spacer"></div><button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b">
      <div class="grid2">
        <div class="field"><label>اسم النموذج</label>
          <input id="stdName" value="${esc(d.name)}" placeholder="مثال: ترويسة الخطابات الرسمية"></div>
        <div class="field"><label>طريقة التركيب</label>
          <select id="stdMode">
            <option value="sections" ${!fullpage?'selected':''}>ترويسة أعلى + تذييل أسفل (الوضع العادي)</option>
            <option value="fullpage" ${fullpage?'selected':''}>نموذج كامل — صورة صفحة A4 كاملة</option>
          </select></div>
        <div class="field"><label>التصميم الأساسي (للصور الافتراضية)</label>
          <select id="stdLayout">
            <option value="ais" ${d.layout==='ais' || (!d.layout)?'selected':''}>الصداقة المثالية (أغذية — AIS)</option>
            <option value="aisbm" ${d.layout==='aisbm'?'selected':''}>الصداقة المثالية (مواد بناء)</option>
            <option value="group" ${d.layout==='group'?'selected':''}>ترويسة المجموعة المشتركة (AIS)</option>
          </select></div>
        <div class="field"><label>&nbsp;</label>
          <label class="flex" style="gap:8px;font-size:13px;padding-top:9px">
            <input type="checkbox" id="stdWM" ${d.useWatermark!==false?'checked':''}> إظهار العلامة المائية
          </label></div>
      </div>

      <div class="hr"></div>

      ${fullpage? `
        <div class="alert info" style="margin-bottom:10px">
          ارفع <b>صورة الصفحة كاملة</b> (A4) بترويسة وتذييل مدمجين — سيُكتب نص الخطاب فوقها.
          إن كان لديك ملف PDF، حوّل صفحته الأولى إلى صورة PNG/JPG أولاً.
        </div>
        ${stdSlotHTML('headerImg', 'صورة النموذج الكامل (صفحة A4)', 'مقاس مفضل: 1240×1754 بكسل أو أعلى (بنسبة 1:1.414)', d.headerImg, '')}
        <div class="grid2 mt14">
          <div class="field"><label>الهامش الأعلى للنص (مم)</label><input type="number" id="stdPadTop" value="${d.padTop??45}" min="0" max="150"></div>
          <div class="field"><label>الهامش الأسفل للنص (مم)</label><input type="number" id="stdPadBottom" value="${d.padBottom??45}" min="0" max="150"></div>
        </div>
      ` : `
        <div class="slots">
          ${stdSlotHTML('headerImg', 'الترويسة (أعلى الصفحة)', 'عرض كامل للصفحة — PNG أو JPG', d.headerImg, dl.header)}
          ${stdSlotHTML('footerImg', 'التذييل (أسفل الصفحة)', 'عرض كامل للصفحة — PNG أو JPG', d.footerImg, dl.footer)}
          ${stdSlotHTML('watermarkImg', 'العلامة المائية', 'شعار شفاف PNG (اختياري)', d.watermarkImg, dl.watermark)}
        </div>
      `}
      <div class="small muted mt14">الصور المرفوعة تُخزَّن داخل الأرشيف المشترك. «حذف» يعيد الصورة الافتراضية للتصميم المحدد.</div>
    </div>
    <div class="modal-f">
      <button class="btn btn-primary" data-std-save>💾 حفظ النموذج</button>
      <button class="btn" data-close>إلغاء</button>
      <div class="spacer"></div>
      <button class="btn btn-sm" data-std-preview>👁 معاينة على خطاب</button>
    </div>
  </div>`;
  bg.classList.add('open');
  const reopen = ()=>renderStationeryModal(co, isEdit);

  $$('[data-close]',bg).forEach(b=>b.onclick=()=>{ bg.classList.remove('open'); stdDraft=null; });
  $('#stdMode',bg).onchange = e=>{ stdDraft.mode = e.target.value; reopen(); };
  $('#stdLayout',bg).onchange = e=>{ stdDraft.layout = e.target.value; reopen(); };
  $('#stdWM',bg).onchange = e=>{ stdDraft.useWatermark = e.target.checked; };
  $('#stdName',bg).oninput = e=>{ stdDraft.name = e.target.value; };
  const pt = $('#stdPadTop'), pb = $('#stdPadBottom');
  if(pt) pt.oninput = e=>{ stdDraft.padTop = Number(e.target.value); };
  if(pb) pb.oninput = e=>{ stdDraft.padBottom = Number(e.target.value); };

  $$('[data-upload]',bg).forEach(inp=>{
    inp.onchange = async ()=>{
      const file = inp.files[0]; if(!file) return;
      try{
        const isWM = inp.dataset.upload === 'watermarkImg';
        stdDraft[inp.dataset.upload] = await readImageFile(file, { maxW: isWM ? 1400 : 2200, png: isWM });
        reopen(); toast('تم تحميل الصورة');
      }catch(err){ toast(err.message || 'تعذّر تحميل الصورة','err'); }
    };
  });
  $$('[data-clear]',bg).forEach(b=>b.onclick = ()=>{
    stdDraft[b.dataset.clear] = ''; reopen(); toast('حُذفت الصورة — سيُستخدم الافتراضي');
  });
  $$('[data-reset]',bg).forEach(b=>b.onclick = ()=>{
    stdDraft[b.dataset.reset] = ''; reopen(); toast('تمت استعادة الافتراضي');
  });

  $('[data-std-preview]',bg).onclick = ()=>{
    const co2 = co;
    const tpl = TPL_BY_ID[composerState.tplId] || allTemplates(false)[0];
    const v = Object.keys(composerState.values||{}).length ? composerState.values : { date: todayISO(), employeeName:'اسم الموظف', position:'الوظيفة', destination:'الجهة المعنية' };
    printHTML(renderSheetHTML(tpl, v, { ref: peekRef(tpl.code), company: co2, stationery: stdDraft }));
  };

  $('[data-std-save]',bg).onclick = async ()=>{
    const idx = co.stationeries.findIndex(x=>x.id === stdDraft.id);
    const payload = JSON.parse(JSON.stringify(stdDraft));
    payload.name = (payload.name||'').trim() || 'نموذج ترويسة';
    if(idx >= 0) co.stationeries[idx] = payload;
    else co.stationeries.push(payload);
    if(!co.activeStationeryId || co.stationeries.length === 1) co.activeStationeryId = payload.id;
    await persistDoc('company', co);
    bg.classList.remove('open'); stdDraft = null;
    toast('تم حفظ نموذج الترويسة');
    render('companies');
  };
}

function bindCompanies(){
  const parsePair = v => (v||'').split('|');
  $$('[data-std-active]').forEach(b=>b.onclick = async ()=>{
    const [coId, stdId] = parsePair(b.dataset.stdActive);
    const co = companyById(coId);
    co.activeStationeryId = stdId;
    await persistDoc('company', co);
    toast('تم تعيين النموذج النشط'); render('companies');
  });
  $$('[data-std-edit]').forEach(b=>b.onclick = ()=>{
    const [coId, stdId] = parsePair(b.dataset.stdEdit);
    stationeryModal(companyById(coId), stdId);
  });
  $$('[data-std-new]').forEach(b=>b.onclick = ()=>stationeryModal(companyById(b.dataset.stdNew), null));
  $$('[data-std-copy]').forEach(b=>b.onclick = async ()=>{
    const [coId, stdId] = parsePair(b.dataset.stdCopy);
    const co = companyById(coId);
    const src = co.stationeries.find(x=>x.id===stdId);
    const copy = JSON.parse(JSON.stringify(src));
    copy.id = 'std-' + uid();
    copy.name = (src.name || 'نموذج') + ' — نسخة';
    co.stationeries.push(copy);
    await persistDoc('company', co);
    toast('تم إنشاء نموذج ثانٍ — عدّله كما تريد'); render('companies');
  });
  $$('[data-std-del]').forEach(b=>b.onclick = async ()=>{
    const [coId, stdId] = parsePair(b.dataset.stdDel);
    const co = companyById(coId);
    if(co.stationeries.length <= 1){ toast('يجب الإبقاء على نموذج واحد على الأقل','err'); return; }
    const std = co.stationeries.find(x=>x.id===stdId);
    if(!confirm(`حذف النموذج «${std.name}»؟`)) return;
    co.stationeries = co.stationeries.filter(x=>x.id!==stdId);
    if(co.activeStationeryId === stdId) co.activeStationeryId = co.stationeries[0].id;
    await persistDoc('company', co);
    toast('تم حذف النموذج'); render('companies');
  });

  $$('[data-co-active]').forEach(b=>b.onclick = async ()=>{
    await persistSettings({activeCompany: b.dataset.coActive});
    toast('تم تعيين الشركة النشطة'); render('companies');
  });
  $$('[data-co-edit]').forEach(b=>b.onclick = ()=>companyModal(DB.companies.find(c=>c.id===b.dataset.coEdit)));
  $$('[data-co-del]').forEach(b=>b.onclick = async ()=>{
    if(confirm('حذف هذه الشركة؟')){
      DB.companies = DB.companies.filter(c=>c.id!==b.dataset.coDel);
      await persistDelete('company', b.dataset.coDel);
      render('companies');
    }
  });
  const nb = $('[data-co-new]'); if(nb) nb.onclick = ()=>companyModal();
}
function companyImageUploadHTML(key,label,hint,value){
  return `<div class="slot">
    <div class="slot-h"><b>${esc(label)}</b></div>
    <div class="slot-prev" data-company-img-preview="${key}">${value?`<img src="${esc(value)}" alt="">`:'<div class="slot-empty">لا توجد صورة</div>'}</div>
    <div class="slot-actions"><label class="btn btn-sm" style="margin:0">استيراد صورة<input type="file" accept="image/png,image/jpeg,image/webp" data-company-image="${key}" style="display:none"></label>
      <button type="button" class="btn btn-sm btn-red" data-company-img-clear="${key}" ${value?'':'disabled'}>مسح</button></div>
    <div class="small muted" style="font-size:10.5px">${esc(hint)}</div>
  </div>`;
}
function companyModal(co){
  const isNew = !co;
  const c = co || {id:'', name:'', short:'', code:'', nameEn:'', address:'', phone:'', web:'', email:'', signTitle:'المدير العام', signName:'', headerImg:'', footerImg:'', watermarkImg:'', signatureImg:'', stampImg:'', useWatermark:true, refLabel:'الرقم', layout:'ais'};
  const companyImages={headerImg:c.headerImg||'',footerImg:c.footerImg||'',watermarkImg:c.watermarkImg||'',signatureImg:c.signatureImg||'',stampImg:c.stampImg||''};
  const bg = $('#modalBg');
  bg.innerHTML = `<div class="modal">
    <div class="modal-h"><h3>${isNew?'إضافة شركة':'تعديل بيانات الشركة'}</h3><div class="spacer"></div><button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b">
      <form id="coForm" class="grid2">
        <div class="field span2"><label>الاسم الكامل <span class="req">*</span></label><input name="name" value="${esc(c.name)}" required></div>
        <div class="field"><label>الاسم المختصر</label><input name="short" value="${esc(c.short)}"></div>
        <div class="field"><label>رمز الشركة (للترقيم)</label><input name="code" value="${esc(c.code)}" placeholder="AIS"></div>
        <div class="field span2"><label>العنوان</label><input name="address" value="${esc(c.address)}"></div>
        <div class="field"><label>الهاتف</label><input name="phone" value="${esc(c.phone)}"></div>
        <div class="field"><label>البريد الإلكتروني</label><input name="email" value="${esc(c.email)}"></div>
        <div class="field"><label>الموقع الإلكتروني</label><input name="web" value="${esc(c.web)}"></div>
        <div class="field"><label>صفة الموقّع</label><input name="signTitle" value="${esc(c.signTitle)}"></div>
        <div class="field span2"><label>اسم الموقّع (اختياري)</label><input name="signName" value="${esc(c.signName)}"></div>
        <div class="field span2"><label>صور التوقيع والختم المعتمد</label><div class="small muted">ارفع صورة بخلفية شفافة إن أمكن. تُدرج حسب الاختيار في محرر الخطاب وتظهر عند الطباعة.</div><div class="slots mt8" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">${companyImageUploadHTML('signatureImg','التوقيع','يفضّل PNG شفاف لتوقيع الممثل المعتمد',companyImages.signatureImg)}${companyImageUploadHTML('stampImg','الختم الرسمي','يفضّل PNG شفاف لصورة الختم',companyImages.stampImg)}</div></div>
        ${isNew? `<div class="field span2"><div class="alert info" style="margin:0">يمكنك استيراد صور الترويسة والتذييل الآن؛ ستظهر تلقائياً في نموذج الشركة الأول، ويمكن تغييرها أو إضافة نماذج أخرى لاحقاً.</div><div class="slots mt8" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">${companyImageUploadHTML('headerImg','الترويسة','صورة أعلى الصفحة — PNG أو JPG',companyImages.headerImg)}${companyImageUploadHTML('footerImg','التذييل','صورة أسفل الصفحة — PNG أو JPG',companyImages.footerImg)}${companyImageUploadHTML('watermarkImg','العلامة المائية','يفضّل PNG شفاف',companyImages.watermarkImg)}</div></div>`:''}
        <div class="field span2">
          <div class="alert info" style="margin:0">
            <div><b>الترويسة والتذييل</b> تُدار من «نماذج الترويسة» في صفحة الشركات (يمكن أن يكون للشركة عدة نماذج،
            ويمكن حذف أي صورة والرجوع إلى الافتراضي).</div>
            <button class="btn btn-sm mt8" type="button" id="coStdBtn">🖼 إدارة نماذج الترويسة</button>
          </div>
        </div>
        <div class="field"><label>تسمية الرقم المرجعي</label>
          <input name="refLabel" value="${esc(c.refLabel||'الرقم')}" placeholder="الرقم / الرقم الاشاري">
        </div>
        <div class="field"><label>نموذج الترويسة</label>
          <select name="layout">
            <option value="ais" ${c.layout!=='aisbm'?'selected':''}>الصداقة المثالية (أغذية)</option>
            <option value="aisbm" ${c.layout==='aisbm'?'selected':''}>الصداقة المثالية (مواد بناء)</option>
          </select>
        </div>
        <label class="flex span2" style="gap:8px;font-size:13.5px">
          <input type="checkbox" name="useWatermark" ${c.useWatermark!==false?'checked':''}> إظهار العلامة المائية في الخطابات
        </label>
      </form>
    </div>
    <div class="modal-f"><button class="btn btn-primary" data-save>حفظ</button><button class="btn" data-close>إلغاء</button></div>
  </div>`;
  bg.classList.add('open');
  $$('[data-close]',bg).forEach(b=>b.onclick=()=>bg.classList.remove('open'));
  if(isNew){
    const refreshCompanyImage=key=>{
      const preview=bg.querySelector(`[data-company-img-preview="${key}"]`);
      const clear=bg.querySelector(`[data-company-img-clear="${key}"]`);
      if(preview) preview.innerHTML=companyImages[key]?`<img src="${esc(companyImages[key])}" alt="">`:'<div class="slot-empty">لا توجد صورة</div>';
      if(clear) clear.disabled=!companyImages[key];
    };
    $$('[data-company-image]',bg).forEach(inp=>inp.onchange=async()=>{
      const file=inp.files[0]; if(!file) return;
      try{
        const key=inp.dataset.companyImage, transparent=['watermarkImg','signatureImg','stampImg'].includes(key);
        const maxW=key==='watermarkImg'?1400:transparent?1200:2200;
        companyImages[key]=await readImageFile(file,{maxW,png:transparent});
        refreshCompanyImage(key); toast('تم تحميل الصورة');
      }catch(err){toast(err.message||'تعذّر تحميل الصورة','err');}
    });
    $$('[data-company-img-clear]',bg).forEach(btn=>btn.onclick=()=>{
      companyImages[btn.dataset.companyImgClear]=''; refreshCompanyImage(btn.dataset.companyImgClear);
    });
  }else{
    const refreshAuthImage=key=>{
      const preview=bg.querySelector(`[data-company-img-preview="${key}"]`);
      const clear=bg.querySelector(`[data-company-img-clear="${key}"]`);
      if(preview)preview.innerHTML=companyImages[key]?`<img src="${esc(companyImages[key])}" alt="">`:'<div class="slot-empty">لا توجد صورة</div>';
      if(clear)clear.disabled=!companyImages[key];
    };
    $$('[data-company-image]',bg).forEach(input=>input.onchange=async()=>{
      const file=input.files[0];if(!file)return;
      try{const key=input.dataset.companyImage;companyImages[key]=await readImageFile(file,{maxW:1200,png:true});refreshAuthImage(key);toast('تم تحميل الصورة');}
      catch(error){toast(error.message||'تعذّر تحميل الصورة','err');}
    });
    $$('[data-company-img-clear]',bg).forEach(button=>button.onclick=()=>{companyImages[button.dataset.companyImgClear]='';refreshAuthImage(button.dataset.companyImgClear);});
  }
  const stdBtn=$('#coStdBtn',bg);
  if(stdBtn) stdBtn.onclick=()=>{ bg.classList.remove('open'); render('companies'); };
  $('[data-save]',bg).onclick = async ()=>{
    const data = Object.fromEntries(new FormData($('#coForm')).entries());
    data.useWatermark = $('#coForm [name=useWatermark]').checked;
    if(!data.name.trim()){ toast('الاسم مطلوب','err'); return; }
    if(isNew){
      const nco = {id:uid(), ...c, ...data, ...companyImages};
      DB.companies.push(nco); await persistDoc('company', nco); toast('تمت إضافة الشركة');
    } else { Object.assign(co, data, companyImages); await persistDoc('company', co); toast('تم تحديث بيانات الشركة والتوقيع والختم'); }
    bg.classList.remove('open'); render('companies');
  };
}

/* --- الإعدادات --- */
function bindSettings(){
  /* --- صيغة الرقم المرجعي --- */
  const patEl = $('#refPattern'), demo = $('#refDemo'), preset = $('#refPreset');
  const refreshDemo = ()=>{
    const p = (patEl.value || REF_PATTERN_DEFAULT).trim() || REF_PATTERN_DEFAULT;
    demo.textContent = formatRef(p, { c: activeCompany().code, t:'SHA', y:new Date().getFullYear(), m:new Date().getMonth()+1, n:17 });
  };
  if(patEl){ patEl.oninput = refreshDemo; refreshDemo(); }
  if(preset) preset.onchange = ()=>{ if(preset.value){ patEl.value = preset.value; refreshDemo(); } };
  $$('[data-token]').forEach(el=>el.onclick = ()=>{
    const t = el.dataset.token, i = patEl.selectionStart ?? patEl.value.length;
    patEl.value = patEl.value.slice(0,i) + t + patEl.value.slice(i);
    patEl.focus(); patEl.setSelectionRange(i+t.length, i+t.length); refreshDemo();
  });
  const refSave = $('[data-act="ref-save"]');
  if(refSave) refSave.onclick = async ()=>{
    const p = (patEl.value||'').trim();
    if(!p || !/\{n/.test(p)){ toast('الصيغة يجب أن تحتوي على {n} أو {n:04d}','err'); return; }
    await persistSettings({refPattern:p});
    composerState.serverRef = null;
    toast('تم حفظ صيغة الرقم: ' + p);
  };
  const refDefault = $('[data-act="ref-default"]');
  if(refDefault) refDefault.onclick = async ()=>{
    patEl.value = REF_PATTERN_DEFAULT; refreshDemo();
    await persistSettings({refPattern: REF_PATTERN_DEFAULT});
    composerState.serverRef = null;
    toast('تمت استعادة الصيغة الافتراضية');
  };

  const c = $('#set-city'); if(c) c.onchange = async ()=>{ await persistSettings({city:c.value}); toast('تم الحفظ'); };
  const d = $('#set-date'); if(d) d.onchange = async ()=>{ await persistSettings({dateStyle:d.value}); toast('تم الحفظ'); };
  const s = $('#set-stamp'); if(s) s.onchange = async ()=>{ await persistSettings({showStamp:s.checked}); };
  const w = $('#set-wm'); if(w) w.onchange = async ()=>{ await persistSettings({showWatermark:w.checked}); };

  const bk = $('[data-act="backup"]'); if(bk) bk.onclick = ()=>{
    if(API_ON){ window.location.href = 'api/export.json'; toast('جارٍ تنزيل النسخة الاحتياطية'); return; }
    download(new Blob([JSON.stringify(DB,null,2)],{type:'application/json'}), `نسخة_احتياطية_${todayISO()}.json`);
    toast('تم تصدير النسخة الاحتياطية');
  };
  const rs = $('[data-act="restore"]'); const rf = $('#restoreFile');
  if(rs) rs.onclick = ()=>rf.click();
  if(rf) rf.onchange = ()=>{
    const f = rf.files[0]; if(!f) return;
    const r = new FileReader();
    r.onload = async ()=>{ try{
      const db = JSON.parse(r.result);
      if(!db.companies || !db.letters) throw 0;
      if(API_ON){
        if(!confirm('سيتم استبدال كامل الأرشيف المشترك بمحتوى الملف. متابعة؟')) return;
        const res = await apiFetch('PUT','api/state',{
          settings: db.settings, companies: db.companies, employees: db.employees,
          letters: db.letters, credits: db.credits||[], groupDocs: db.groupDocs||[], trackers: db.trackers||[], articles: db.articles||[], counter: db.counter
        });
        if(res && res.rev) DB_REV = res.rev;
        await reloadState();
        toast('تم استيراد الأرشيف المشترك'); render('settings'); return;
      }
      DB = db; DB.settings=Object.assign({},DEFAULT_DB.settings,DB.settings||{}); DB.articles=DB.articles||[]; refreshTemplateRegistry(); crEnsure(DB); ensureGroupDefaultsOn(DB); if(typeof ensureArticlesOn==='function') ensureArticlesOn(DB); saveDB(true); toast('تم الاستيراد بنجاح'); render('settings');
    }catch(e){ toast('ملف غير صالح','err'); } };
    r.readAsText(f);
  };
  const tplNew=$('[data-template-new]'); if(tplNew) tplNew.onclick=()=>templateEditorModal('');
  $$('[data-template-edit]').forEach(b=>b.onclick=()=>templateEditorModal(b.dataset.templateEdit));
  $$('[data-template-toggle]').forEach(b=>b.onclick=()=>toggleCustomTemplate(b.dataset.templateToggle));
  $$('[data-template-content-edit]').forEach(b=>b.onclick=()=>templateContentEditorModal(b.dataset.templateContentEdit));
  const ruleNew=$('[data-template-rule-new]'); if(ruleNew) ruleNew.onclick=()=>textRuleEditorModal('');
  $$('[data-rule-edit]').forEach(b=>b.onclick=()=>textRuleEditorModal(b.dataset.ruleEdit));
  $$('[data-rule-delete]').forEach(b=>b.onclick=async()=>{
    if(!confirm('حذف تعديل العبارة؟')) return;
    await persistSettings({templateTextReplacements:(DB.settings.templateTextReplacements||[]).filter(x=>x.id!==b.dataset.ruleDelete)});
    render('settings'); toast('تم حذف تعديل النص');
  });

  bindUpdater();

  const sd = $('[data-act="seed"]'); if(sd) sd.onclick = ()=>seedDemo();
  const wp = $('[data-act="wipe"]'); if(wp) wp.onclick = async ()=>{
    if(!confirm('سيتم حذف كل البيانات نهائياً. متابعة؟')) return;
    if(API_ON){
      if(!confirm('تحذير: هذا يحذف أرشيف جميع المستخدمين على الخادم. متابعة؟')) return;
      await apiFetch('POST','api/wipe',{});
      await reloadState();
    } else {
      DB = structuredClone(DEFAULT_DB); refreshTemplateRegistry(); if(typeof ensureArticlesOn==='function') ensureArticlesOn(DB); saveDB(true);
    }
    toast('تم حذف كل البيانات'); go('dash');
  };
}

/* ============================================================
   تحديث التطبيق من داخل الواجهة (بدون نسخ ملفات يدوياً)
   ============================================================ */
function bindUpdater(){
  const zone = $('#updZone'); if(!zone) return;
  const input = $('#updFile'), goBtn = $('#updGo'), nameEl = $('#updName'),
        log = $('#updLog'), reloadBtn = $('#updReload'), restartBtn = $('#updRestart');
  let picked = null;

  const pick = f=>{
    if(!f) return;
    picked = f;
    nameEl.textContent = `${f.name} — ${(f.size/1024/1024).toFixed(1)} ميغابايت`;
    goBtn.disabled = false;
    log.innerHTML = '';
    reloadBtn.style.display = 'none'; restartBtn.style.display = 'none';
  };
  input.onchange = ()=>pick(input.files[0]);
  ['dragenter','dragover'].forEach(ev=>zone.addEventListener(ev, e=>{ e.preventDefault(); zone.classList.add('over'); }));
  ['dragleave','drop'].forEach(ev=>zone.addEventListener(ev, e=>{ e.preventDefault(); zone.classList.remove('over'); }));
  zone.addEventListener('drop', e=>{ const f = e.dataTransfer.files[0]; if(f) pick(f); });

  goBtn.onclick = async ()=>{
    if(!picked) return;
    goBtn.disabled = true;
    log.innerHTML = '<span class="muted">جارٍ التثبيت…</span>';
    try{
      const res = await fetch('api/update', {
        method:'POST', credentials:'same-origin',
        headers:{ 'Content-Type':'application/octet-stream', 'X-Filename': encodeURIComponent(picked.name) },
        body: picked
      });
      const j = await res.json();
      if(!res.ok || j.error){ throw new Error(j.error || ('HTTP ' + res.status)); }
      const list = (j.updated||[]).map(f=>`<span class="badge green">${esc(f)}</span>`).join(' ');
      log.innerHTML = `<div class="alert success" style="margin:0">
        تم تثبيت التحديث. الملفات المحدَّثة: ${list || '—'}
        ${(j.skipped&&j.skipped.length)? `<div class="small muted">تم تجاهل: ${esc(j.skipped.join(', '))}</div>`:''}
      </div>`;
      reloadBtn.style.display = 'inline-flex';
      reloadBtn.onclick = ()=>location.reload();
      if(j.restartNeeded){
        restartBtn.style.display = 'inline-flex';
        restartBtn.onclick = async ()=>{
          restartBtn.disabled = true;
          restartBtn.textContent = '⟳ جارٍ إعادة التشغيل…';
          try{ await fetch('api/restart', {method:'POST', credentials:'same-origin'}); }catch(e){}
          setTimeout(()=>location.reload(), 3500);
        };
        log.innerHTML += `<div class="alert warn" style="margin-top:8px">
          تم تحديث ملف الخادم أيضاً — اضغط <b>«إعادة تشغيل الخادم»</b> لتفعيله (يستغرق 3 ثوانٍ، ثم تُعاد الصفحة تلقائياً).</div>`;
      }else{
        setTimeout(()=>{ if(confirm('تم التثبيت — إعادة تحميل الصفحة الآن؟')) location.reload(); }, 700);
      }
    }catch(e){
      log.innerHTML = `<div class="alert warn" style="margin:0">تعذّر التثبيت: ${esc(e.message||e)}</div>`;
      goBtn.disabled = false;
    }
  };
}

/* ---------------- أدوات ملفات ---------------- */
function download(blob, name){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const fileToDataURL = f => new Promise(res=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.readAsDataURL(f); });

/* ---------------- بيانات تجريبية ---------------- */
async function seedDemo(){
  const emps = [
    {name:'محمد علي الصادق', position:'محاسب', department:'الإدارة المالية', nationalId:'119800123456', hireDate:'2019-03-01', phone:'091 234 5678'},
    {name:'فاطمة عبدالله الزوي', position:'مسؤولة مشتريات', department:'إدارة المشتريات', nationalId:'219900654321', hireDate:'2021-09-15', phone:'094 765 4321'},
    {name:'أحمد سليم القذافي', position:'مشرف إنتاج', department:'إدارة الإنتاج', nationalId:'119700777888', hireDate:'2017-06-20', phone:'092 111 2233'},
  ].map(e=>({id:uid(), companyId:'ais', ...e}));
  DB.employees.push(...emps);
  for(const e of emps){ await persistDoc('employee', e); }
  toast('تمت إضافة 3 موظفين تجريبيين'); render('employees');
}

/* ---------------- تشغيل ---------------- */
/* ---------------- الوضع المشترك: تحميل الحالة ---------------- */
async function reloadState(keepRoute, options={}){
  const generation = SYNC_WRITE_GENERATION;
  const st = await apiFetch('GET','api/state');
  if(!st || st.__status) return false;
  if(options.deferIfBusy && (syncInteractionActive() || generation!==SYNC_WRITE_GENERATION || SYNC_WRITES_IN_FLIGHT || st.rev < DB_REV)){
    SYNC_PENDING=true; updateSyncBadge(); return false;
  }
  DB = {
    version:3, settings: st.settings || {}, companies: st.companies || [],
    employees: st.employees || [], articles: st.articles || [], letters: st.letters || [], credits: st.credits || [],
    groupDocs: st.groupDocs || [], trackers: st.trackers || [], counter: st.counter || {},
  };
  refreshTemplateRegistry();
  DB_REV = st.rev || 0;
  SYNC_PENDING = false;
  ensureStationeries();
  crEnsure(DB);
  await syncInitialGroupSeedIfNeeded();
  if(typeof ensureArticlesOn==='function') await syncInitialArticlesSeedIfNeeded();
  updateSyncBadge();
  if(keepRoute) render(currentRoute);
  return true;
}
function updateSyncBadge(){
  const el = $('#syncBadge');
  const lo = $('#logoutBtn');
  if(lo){
    lo.style.display = (API_ON && API_NEEDS_LOGIN) ? 'inline-flex' : 'none';
    lo.onclick = doLogout;
  }
  if(!el) return;
  if(API_ON){
    const note = $('#modeNote');
    const dbLabel = API_STORAGE === 'postgres' ? 'قاعدة بيانات سحابية PostgreSQL' : 'الخادم المركزي';
    if(note) note.innerHTML = `وضع مشترك — الأرشيف على ${dbLabel}<br><span style="opacity:.75">كل الأجهزة ترى نفس الخطابات</span>`;
    el.className = 'badge ' + (SYNC_PENDING ? 'gold' : 'green');
    el.innerHTML = SYNC_PENDING ? '⟳ تحديثات جديدة — اضغط للتحديث' : '● أرشيف مشترك — متصل';
    el.style.cursor = 'pointer';
    el.onclick = async ()=>{
      if(syncInteractionActive()){toast('أغلق نافذة التعديل أو أنهِ تحرير النموذج قبل تحديث الأرشيف','err');return;}
      try { if(await requestBackgroundSync()) toast('تم تحديث الأرشيف'); }
      catch(e){ toast('تعذّر تحديث الأرشيف — تحقّق من الشبكة','err'); }
    };
  }else{
    const note = $('#modeNote');
    if(note) note.innerHTML = 'نسخة محلية — البيانات محفوظة على هذا الجهاز<br><span style="opacity:.75">الصداقة المثالية للأغذية · AIS</span>';
    el.className = 'badge grey';
    el.textContent = 'محلي (هذا المتصفح)';
    el.onclick = null;
  }
}
async function doLogout(){
  try{ await apiFetch('POST','api/logout',{}); }catch(e){}
  if(SYNC_TIMER){ clearInterval(SYNC_TIMER); SYNC_TIMER = null; }
  showLoginOverlay('تم تسجيل الخروج — أدخل كلمة المرور للمتابعة');
}
// Never replace the live snapshot while the user is editing or a save is in flight.
function syncInteractionActive(){
  if(document.hidden || currentRoute==='new' || SYNC_WRITES_IN_FLIGHT) return true;
  if(document.querySelector('.modal-bg.open')) return true;
  const el=document.activeElement;
  return !!(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || '')));
}
async function requestBackgroundSync(){
  if(SYNC_BACKGROUND_LOADING || syncInteractionActive()) { SYNC_PENDING=true; updateSyncBadge(); return false; }
  SYNC_BACKGROUND_LOADING=true;
  try {
    const ok=await reloadState(true,{deferIfBusy:true});
    if(!ok){SYNC_PENDING=true;updateSyncBadge();}
    return ok;
  }
  catch(e) { SYNC_PENDING=true; updateSyncBadge(); throw e; }
  finally { SYNC_BACKGROUND_LOADING=false; }
}
async function pollSync(){
  if(SYNC_POLLING || document.hidden) return;
  SYNC_POLLING=true;
  try{
    const r=await apiFetch('GET','api/rev');
    if(r && r.__status===401){onAuthLost();return;}
    if(!r || r.__status) return;
    if(r.rev!==DB_REV) { SYNC_PENDING=true; updateSyncBadge(); }
    if(SYNC_PENDING && !syncInteractionActive()) await requestBackgroundSync();
  }catch(e){ /* réseau coupé : on réessaiera */ }
  finally { SYNC_POLLING=false; }
}
function startSyncPolling(){
  if(!API_ON || SYNC_TIMER) return;
  SYNC_TIMER=setInterval(pollSync,7000);
}

/* ---------------- شاشة كلمة المرور ---------------- */
function showLoginOverlay(message){
  let bg = $('#loginBg');
  if(!bg){
    bg = document.createElement('div');
    bg.id = 'loginBg';
    bg.className = 'modal-bg open';
    document.body.appendChild(bg);
  }
  bg.innerHTML = `<div class="modal" style="max-width:420px">
    <div class="modal-h"><h3>🔒 دخول الأرشيف المشترك</h3></div>
    <div class="modal-b">
      ${message? `<div class="alert warn">${esc(message)}</div>`:''}
      <div class="field"><label>كلمة المرور</label>
        <input type="password" id="loginPw" autocomplete="current-password" placeholder="••••••••">
      </div>
      <div class="small muted mt8">أدخل كلمة المرور المخصّصة للوصول إلى الأرشيف المشترك.</div>
    </div>
    <div class="modal-f"><button class="btn btn-primary" id="loginGo">دخول</button></div>
  </div>`;
  bg.classList.add('open');
  const go = async ()=>{
    const pw = $('#loginPw').value;
    try{
      const res = await apiFetch('POST','api/login',{password:pw});
      if(res && res.ok){
        bg.classList.remove('open');
        API_NEEDS_LOGIN = true;
        await reloadState();
        startSyncPolling();
        updateSyncBadge();
        render(currentRoute);
        toast('تم الدخول إلى الأرشيف المشترك');
      }else{
        toast((res && res.error) || 'كلمة المرور غير صحيحة','err');
      }
    }catch(e){
      toast('تعذّر الاتصال بالخادم — حاول مجدداً','err');
    }
  };
  $('#loginGo').onclick = go;
  $('#loginPw').onkeydown = e=>{ if(e.key==='Enter') go(); };
  setTimeout(()=>{ const i=$('#loginPw'); if(i) i.focus(); }, 80);
}

/* ============================================================
   تحديث تلقائي: مقارنة نسخة التطبيق بالنسخة المنشورة (version.json)
   يعمل عندما يكون التطبيق مستضافاً (GitHub Pages / خادم) — يُتجاهل في وضع الملف
   ============================================================ */
async function checkForUpdate(){
  if(location.protocol === 'file:' || location.protocol === 'about:') return;
  try{
    const r = await fetch('version.json?t=' + Date.now(), { cache:'no-store' });
    if(!r.ok) return;
    const j = await r.json();
    if(!j || !j.version || j.version === APP_VER) return;
    const el = $('#updBadge');
    if(!el) return;
    el.style.display = 'inline-flex';
    el.innerHTML = '⟳ تحديث متوفر ' + esc(j.version);
    el.title = 'الإصدار الحالي ' + APP_VER;
    el.onclick = ()=>{ location.href = location.pathname + '?v=' + encodeURIComponent(j.version); };
  }catch(e){ /* hors ligne : rien */ }
}

async function boot(){
  document.addEventListener('click', e=>{
    const g = e.target.closest('[data-go]');
    if(g){ if(g.dataset.go==='new') freshComposer(); go(g.dataset.go); return; }
    const n = e.target.closest('[data-new]'); if(n){ openComposer(n.dataset.new); go('new'); return; }
    const bg = e.target.closest('.modal-bg');
    if(bg && e.target===bg && bg.id !== 'loginBg' && bg.dataset.close!==undefined) bg.classList.remove('open');
  });
  // شعار الترويسة في القائمة الجانبية
  const em = $('#brandLogo'); if(em && ASSETS.emblem) em.src = ASSETS.emblem;

  // وضع الواجهة (داكن/فاتح): يُهيَّأ قبل أي عرض ثم يُربط زر التبديل
  initThemeMode();
  const themeToggle = document.getElementById('themeToggle');
  if (themeToggle) themeToggle.onclick = () => applyThemeMode(isDarkTheme() ? 'light' : 'dark', true);

  // 1) كشف وجود خادم (أرشيف مشترك)
  try{
    const h = await apiFetch('GET','api/health');
    if(h && h.ok && h.app === 'secretariat'){
      API_ON = true;
      API_NEEDS_LOGIN = !!h.needsLogin;
      API_STORAGE = h.storage || 'sqlite';
      API_CLOUD = !!h.cloud;
      if(API_NEEDS_LOGIN && !h.authed){
        updateSyncBadge();
        render('dash');
        showLoginOverlay('هذا الأرشيف مشترك ومحمي — أدخل كلمة المرور للمتابعة');
        return;
      }
      await reloadState();
      initThemeMode();
      startSyncPolling();
    }
  }catch(e){ API_ON = false; }

  updateSyncBadge();
  go('dash');
  checkForUpdate();
  setInterval(checkForUpdate, 10 * 60 * 1000);
}
document.addEventListener('DOMContentLoaded', boot);
