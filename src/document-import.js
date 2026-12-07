/* Local-first document reading for employee and letter drafts. */
const DOCUMENT_IMPORT_MAX_BYTES=25*1024*1024;
const DOC_IMPORT_VENDOR=new URL('./vendor/',location.href);
function docImportDialog(content){
  const bg=$('#modalBg');
  bg.innerHTML=`<div class="modal document-import-modal"><div class="modal-h"><h3>📄 قراءة مستند</h3><div class="spacer"></div><button class="btn btn-sm" data-doc-close>✕</button></div><div class="modal-b">${content}</div></div>`;
  bg.classList.add('open');
  const close=()=>bg.classList.remove('open');
  bg.querySelector('[data-doc-close]').onclick=close;
  return {bg,close};
}
async function unzipTextEntries(file,wanted){
  const bytes=new Uint8Array(await file.arrayBuffer()),view=new DataView(bytes.buffer);
  let eocd=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65558);i--){if(view.getUint32(i,true)===0x06054b50){eocd=i;break;}}
  if(eocd<0)throw new Error('تعذّر قراءة بنية ملف Office');
  const count=view.getUint16(eocd+10,true),directory=view.getUint32(eocd+16,true),out={};let p=directory;
  for(let i=0;i<count;i++){
    if(view.getUint32(p,true)!==0x02014b50)break;
    const method=view.getUint16(p+10,true),compressed=view.getUint32(p+20,true),uncompressed=view.getUint32(p+24,true),nameLen=view.getUint16(p+28,true),extraLen=view.getUint16(p+30,true),commentLen=view.getUint16(p+32,true),local=view.getUint32(p+42,true);
    const name=new TextDecoder().decode(bytes.subarray(p+46,p+46+nameLen));
    if(wanted(name)){
      if(uncompressed>30*1024*1024||Object.values(out).reduce((sum,value)=>sum+value.length,0)+uncompressed>35*1024*1024)throw new Error('حجم محتوى ملف Office بعد فك الضغط أكبر من الحد المسموح');
      const localName=view.getUint16(local+26,true),localExtra=view.getUint16(local+28,true),start=local+30+localName+localExtra,part=bytes.slice(start,start+compressed);
      let raw;
      if(method===0)raw=part;
      else if(method===8){if(!('DecompressionStream'in self))throw new Error('هذا المتصفح لا يدعم فك ضغط مستندات Office');raw=new Uint8Array(await new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());}
      else continue;
      out[name]=new TextDecoder().decode(raw);
    }
    p+=46+nameLen+extraLen+commentLen;
  }
  return out;
}
function xmlText(xml){
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.querySelector('parsererror'))throw new Error('تعذّر تحليل محتوى المستند');
  return doc;
}
async function extractOfficeText(file){
  const entries=await unzipTextEntries(file,name=>name==='word/document.xml'||name==='xl/sharedStrings.xml'||/^xl\/worksheets\/sheet\d+\.xml$/.test(name));
  if(entries['word/document.xml']){
    const doc=xmlText(entries['word/document.xml']);
    return [...doc.getElementsByTagNameNS('*','p')].map(p=>[...p.getElementsByTagNameNS('*','t')].map(t=>t.textContent).join('')).filter(Boolean).join('\n');
  }
  if(entries['xl/sharedStrings.xml']||Object.keys(entries).some(k=>k.startsWith('xl/worksheets/'))){
    const strings=entries['xl/sharedStrings.xml']? [...xmlText(entries['xl/sharedStrings.xml']).getElementsByTagNameNS('*','si')].map(si=>[...si.getElementsByTagNameNS('*','t')].map(t=>t.textContent).join('')):[];
    const rows=[];
    Object.keys(entries).filter(k=>k.startsWith('xl/worksheets/')).sort().forEach(name=>{
      const doc=xmlText(entries[name]);
      [...doc.getElementsByTagNameNS('*','row')].forEach(row=>{
        let sequential=0;const cells=[...row.getElementsByTagNameNS('*','c')].map(cell=>{sequential++;const ref=cell.getAttribute('r')||'',col=(ref.match(/[A-Z]+/)||[''])[0];let index=0;for(const ch of col)index=index*26+ch.charCodeAt(0)-64;const v=cell.getElementsByTagNameNS('*','v')[0]?.textContent||'',inline=[...cell.getElementsByTagNameNS('*','t')].map(t=>t.textContent).join('');return [index||sequential,cell.getAttribute('t')==='s'?strings[Number(v)]||'':inline||v];});
        const max=Math.max(0,...cells.map(c=>c[0]));const values=Array(max).fill('');cells.forEach(([column,value])=>values[column-1]=value);if(values.some(Boolean))rows.push(values.join('\t'));
      });
    });
    return rows.join('\n');
  }
  throw new Error('لم أتمكن من العثور على نص داخل هذا الملف');
}
const OCR_CLIENTS=new Map();
async function localOCREngine(language){
  if(OCR_CLIENTS.has(language))return OCR_CLIENTS.get(language);
  const pending=(async()=>{
    const {OCRClient}=await import(new URL('tesseract/lib.js',DOC_IMPORT_VENDOR));
    const client=new OCRClient({workerURL:new URL('tesseract/tesseract-worker.js',DOC_IMPORT_VENDOR)});
    try{
      const response=await fetch(new URL(`tesseract/models/${language}.traineddata.gz`,DOC_IMPORT_VENDOR));
      if(!response.ok)throw new Error('تعذّر تحميل نموذج OCR المحلي');
      const model=new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
      await client.loadModel(model);return client;
    }catch(error){await client.destroy();throw error;}
  })();
  OCR_CLIENTS.set(language,pending);
  try{const client=await pending;OCR_CLIENTS.set(language,client);return client;}
  catch(error){OCR_CLIENTS.delete(language);throw error;}
}
async function runLocalOCR(image,language,onProgress){
  if(!('Worker'in self)||!('DecompressionStream'in self))throw new Error('ميزة OCR المحلية غير مدعومة في هذا المتصفح');
  const languages=language==='eng'?['eng','ara']:language==='fra'?['fra','ara']:['ara','eng'],results=[];
  for(const lang of languages){
    const client=await localOCREngine(lang);await client.loadImage(image);
    results.push(await client.getText(progress=>onProgress?.({...progress,language:lang})));
  }
  return results.filter(Boolean).join('\\n');
}
async function imageForOCR(file){
  let bitmap;
  try{bitmap=await createImageBitmap(file);}catch{throw new Error('تعذّر فتح الصورة؛ جرّب PNG أو JPG أو WEBP');}
  const maxDimension=Math.max(bitmap.width,bitmap.height),scale=Math.min(2,2800/maxDimension);
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const context=canvas.getContext('2d',{willReadFrequently:true});if(!context){bitmap.close?.();throw new Error('تعذّر تجهيز الصورة لتحسين القراءة');}
  context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
  const pixels=context.getImageData(0,0,canvas.width,canvas.height),data=pixels.data;
  for(let i=0;i<data.length;i+=4){const gray=data[i]*.299+data[i+1]*.587+data[i+2]*.114,enhanced=Math.max(0,Math.min(255,(gray-128)*1.3+128));data[i]=data[i+1]=data[i+2]=enhanced;}
  context.putImageData(pixels,0,0);return await createImageBitmap(canvas);
}
async function extractPdfText(file,language,onProgress){
  const pdfjs=await import(new URL('pdfjs/pdf.mjs',DOC_IMPORT_VENDOR));
  pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs/pdf.worker.mjs',DOC_IMPORT_VENDOR).href;
  const pdf=await pdfjs.getDocument({data:await file.arrayBuffer()}).promise;
  const pages=[],maxPages=Math.min(pdf.numPages,20);let chars=0;
  for(let number=1;number<=maxPages;number++){
    const page=await pdf.getPage(number),content=await page.getTextContent();
    const text=content.items.map(item=>item.str||'').join(' ').trim();pages.push(text);chars+=text.length;
  }
  if(chars>35)return pages.filter(Boolean).join('\n');
  const scans=[];
  for(let number=1;number<=Math.min(pdf.numPages,5);number++){
    const page=await pdf.getPage(number),viewport=page.getViewport({scale:Math.min(2,1800/page.getViewport({scale:1}).width)}),canvas=document.createElement('canvas');
    canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);const canvasContext=canvas.getContext('2d');if(!canvasContext)throw new Error('تعذّر تجهيز مساحة رسم صفحات PDF');await page.render({canvasContext,viewport}).promise;
    const bitmap=await createImageBitmap(canvas);scans.push(await runLocalOCR(bitmap,language,onProgress));bitmap.close?.();canvas.width=canvas.height=1;
  }
  return scans.join('\n');
}
async function extractDocumentText(file,language,onProgress){
  if(!file)throw new Error('اختر مستنداً أولاً');
  if(file.size>DOCUMENT_IMPORT_MAX_BYTES)throw new Error('الحد الأقصى للمستند 25 ميغابايت');
  const name=file.name.toLowerCase();
  if(/\.(docx|xlsx)$/i.test(name))return await extractOfficeText(file);
  if(/\.(csv|tsv|txt)$/i.test(name))return await file.text();
  if(file.type==='application/pdf'||name.endsWith('.pdf'))return await extractPdfText(file,language,onProgress);
  if(file.type.startsWith('image/')||/\.(png|jpe?g|webp|bmp|tiff?)$/i.test(name)){
    const image=await imageForOCR(file);try{return await runLocalOCR(image,language,onProgress);}finally{image.close?.();}
  }
  throw new Error('الصيغ المدعومة: الصور وPDF وDOCX وXLSX وCSV وTXT');
}
function openDocumentReader(fileOrFiles,onText){
  const files=Array.isArray(fileOrFiles)?fileOrFiles:[fileOrFiles];
  const fileNames=files.map(file=>esc(file.name)).join('، ');
  const {bg,close}=docImportDialog(`<p class="muted">${files.length>1?`المستندات المختارة (${files.length}): `:''}${fileNames} — تتم القراءة محلياً على هذا الجهاز، ولا تُرفع المستندات إلى الخادم.</p><div class="field"><label>لغة المستند (تُجرّب العربية والإنجليزية معاً لقراءة الهوية)</label><select data-doc-language><option value="auto">تلقائي — العربية والإنجليزية</option><option value="ara">العربية أولاً</option><option value="eng">English أولاً، ثم العربية</option><option value="fra">Français أولاً، ثم العربية</option></select></div><div class="alert info" data-doc-progress>يمكن مطابقة المعلومات بين كل الملفات وتصحيحها قبل استخدامها.</div><div class="modal-f"><button class="btn btn-primary" data-doc-read>قراءة ومطابقة المستندات</button><button class="btn" data-doc-close>إلغاء</button></div>`);
  bg.querySelectorAll('[data-doc-close]').forEach(b=>b.onclick=close);
  bg.querySelector('[data-doc-read]').onclick=async event=>{
    const button=event.currentTarget,progress=bg.querySelector('[data-doc-progress]');button.disabled=true;const results=[];
    try{
      const language=bg.querySelector('[data-doc-language]').value;
      for(let i=0;i<files.length;i++){
        const file=files[i];progress.textContent=`قراءة المستند ${i+1} من ${files.length}: ${file.name}`;
        const text=await extractDocumentText(file,language,p=>{if(p?.status)progress.textContent=`${file.name} — ${p.language==='eng'?'English':'العربية'} — ${p.status==='recognizing text'?'قراءة النص':'تهيئة OCR'} — ${Math.round((p.progress||0)*100)}٪`;});
        results.push({file,text});
      }
      if(!results.some(result=>result.text.trim()))throw new Error('لم يُعثر على نص. جرّب صورة أو ملفاً أوضح.');close();onText(results.map(result=>result.text).join('\\n'),results);
    }catch(error){progress.textContent=error.message||'تعذّرت قراءة المستندات';button.disabled=false;}
  };
}
function latinDigits(text){return String(text||'').replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));}
function mrzNationality(code){return ({LBY:'ليبي',TUN:'تونسي',EGY:'مصري',DZA:'جزائري',MAR:'مغربي',TCD:'تشادي',MLT:'مالطي',SDN:'سوداني',PSE:'فلسطيني',JOR:'أردني',SAU:'سعودي'})[code]||code||'';}
function mrzDate(value,kind){
  if(!/^\d{6}$/.test(value||''))return '';
  const currentYear=new Date().getFullYear(),twoDigitYear=currentYear%100,yy=Number(value.slice(0,2));
  const year=kind==='birth'?(yy<=twoDigitYear?2000+yy:1900+yy):(yy>=twoDigitYear?2000+yy:1900+yy);
  const month=Number(value.slice(2,4)),day=Number(value.slice(4,6));
  const check=new Date(Date.UTC(year,month-1,day));if(check.getUTCFullYear()!==year||check.getUTCMonth()!==month-1||check.getUTCDate()!==day)return '';
  return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
}
function parseIdentityMRZ(text){
  const lines=text.split(/\r?\n/).map(line=>line.toUpperCase().replace(/\s+/g,'').replace(/[^A-Z0-9<]/g,'')).filter(line=>line.length>=20);
  const nameLine=lines.map(line=>line.match(/P<[A-Z]{3}[A-Z<]{10,}/)?.[0]).find(Boolean);
  if(nameLine){
    const nameRaw=nameLine.slice(5),fillerEnd=nameRaw.indexOf('<<<'),nameText=fillerEnd>=0?nameRaw.slice(0,fillerEnd):nameRaw;
    const parts=nameText.split('<<'),surname=(parts.shift()||'').replace(/</g,' ').trim(),given=parts.join(' ').replace(/</g,' ').replace(/\s+/g,' ').trim();
    const normalizedName=[given,surname].filter(Boolean).join(' ').toLowerCase().replace(/(^|\s)[a-z]/g,c=>c.toUpperCase());
    for(const line of lines){
      const match=line.match(/([A-Z0-9<]{5,9})[0-9<]([A-Z]{3})(\d{6})[0-9<]([MF<])(\d{6})/);
      if(match)return {nameLatin:normalizedName,passportNumber:match[1].replace(/</g,''),nationality:mrzNationality(match[2]),dateOfBirth:mrzDate(match[3],'birth'),passportExpiryDate:mrzDate(match[5],'expiry')};
    }
    return {name:normalizedName};
  }
  const idLine=lines.map(line=>line.match(/[IAC]<[A-Z]{3}[A-Z0-9<]{8,}/)?.[0]).find(Boolean);
  if(idLine&&lines.length>=3){
    const details=lines.map(line=>line.match(/(\d{6})[0-9<]([MF<])(\d{6})[0-9<]([A-Z]{3})/)).find(Boolean);
    const names=lines.find(line=>line.includes('<<')&&!line.includes('P<'));
    const country=idLine.slice(2,5),number=idLine.slice(5,14).replace(/</g,'');
    let name='';if(names){const parts=names.split('<<'),surname=(parts.shift()||'').replace(/</g,' ').trim(),given=parts.join(' ').replace(/</g,' ').replace(/\s+/g,' ').trim();name=[given,surname].filter(Boolean).join(' ').toLowerCase().replace(/(^|\s)[a-z]/g,c=>c.toUpperCase());}
    return {nameLatin:name,nationalId:number,nationality:mrzNationality(details?.[4]||country),dateOfBirth:details?mrzDate(details[1],'birth'):'',passportExpiryDate:details?mrzDate(details[3],'expiry'):''};
  }
  return {};
}
function arabicNameToLatin(value){
  const common={'محمد':'Mohamed','احمد':'Ahmed','أحمد':'Ahmed','علي':'Ali','حسن':'Hassan','حسين':'Hussein','محمود':'Mahmoud','ناصر':'Naser','عمر':'Omar','يوسف':'Youssef','مصطفى':'Mustafa','ابراهيم':'Ibrahim','إبراهيم':'Ibrahim','عبدالله':'Abdullah','عبد':'Abd','الرحمن':'Alrahman','المده':'Almedah'};
  const chars={'ا':'a','أ':'a','إ':'i','آ':'aa','ء':'','ب':'b','ت':'t','ث':'th','ج':'j','ح':'h','خ':'kh','د':'d','ذ':'dh','ر':'r','ز':'z','س':'s','ش':'sh','ص':'s','ض':'d','ط':'t','ظ':'z','ع':'','غ':'gh','ف':'f','ق':'q','ك':'k','ل':'l','م':'m','ن':'n','ه':'h','و':'w','ي':'y','ى':'a','ة':'a','ؤ':'w','ئ':'y'};
  return String(value||'').replace(/[\u064B-\u065F\u0670]/g,'').split(/\s+/).filter(Boolean).map(word=>common[word]||[...word].map(ch=>chars[ch]??ch).join('')).map(word=>word?word[0].toUpperCase()+word.slice(1):'').join(' ');
}
function latinNameToArabic(value){
  const common={mohamed:'محمد',mohammed:'محمد',muhammad:'محمد',mohamad:'محمد',ahmed:'أحمد',ahmad:'أحمد',ali:'علي',hassan:'حسن',hasan:'حسن',hussein:'حسين',husain:'حسين',mahmoud:'محمود',mahmud:'محمود',naser:'ناصر',nasser:'ناصر',nasir:'ناصر',omar:'عمر',youssef:'يوسف',yousef:'يوسف',mustafa:'مصطفى',ibrahim:'إبراهيم',abdullah:'عبدالله',abdallah:'عبدالله',almedah:'المده'};
  const digraphs=[['sh','ش'],['kh','خ'],['gh','غ'],['th','ث'],['dh','ذ'],['ch','تش'],['ph','ف'],['aa','ا'],['ee','ي'],['oo','و'],['ou','و'],['ie','ي']];
  const chars={a:'ا',b:'ب',t:'ت',j:'ج',h:'ه',d:'د',r:'ر',z:'ز',s:'س',f:'ف',q:'ق',k:'ك',l:'ل',m:'م',n:'ن',w:'و',y:'ي',i:'ي',e:'ي',o:'و',u:'و',g:'ج',c:'ك',v:'ف',x:'كس'};
  return String(value||'').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').split(/\s+/).filter(Boolean).map(word=>{
    if(common[word])return common[word];
    let out='';for(let i=0;i<word.length;){const pair=word.slice(i,i+2),digraph=digraphs.find(([key])=>key===pair);if(digraph){out+=digraph[1];i+=2;continue;}if(i===0&&word.startsWith('al',i)){out+='ال';i+=2;continue;}out+=chars[word[i]]||word[i];i++;}return out;
  }).join(' ');
}
function importedEmployeeFields(text){
  const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean),source=text.replace(/\r/g,''),mrz=parseIdentityMRZ(text);
  const find=(patterns)=>{for(const line of lines){for(const pattern of patterns){const match=line.match(pattern);if(match?.[1]?.trim())return match[1].trim().replace(/^[:：\-\s]+/,'');}}return '';};
  const arabicNameLabel=/(?:الاسم(?:\s+(?:الكامل|الرباعي))?|اسم\s+الموظف)\s*[:：\-]?\s*(.*)/i;
  let arabicName='';
  for(let i=0;i<lines.length&&!arabicName;i++){
    const match=lines[i].match(arabicNameLabel);if(!match)continue;
    const inline=match[1].trim().replace(/^[:：\-\s]+/,'');
    if(/[\u0600-\u06FF]/.test(inline))arabicName=inline;
    else for(const next of lines.slice(i+1,i+4)){if(/(?:رقم\s+الهوية|الرقم\s+الوطني|تاريخ\s+الميلاد|الجنسية|الوظيفة)/i.test(next))break;if(/[\u0600-\u06FF]{2,}/.test(next)){arabicName=next;break;}}
  }
  const englishName=find([/(?:full\s*name|employee\s*name|name)\s*[:：\-]?\s*(.+)/i]);
  const name=arabicName||'';
  const nameLatin=mrz.nameLatin||englishName||'';
  const nationalId=find([/(?:الرقم\s+الوطني|رقم\s+الهوية|الرقم\s+الشخصي|national\s*id|identity\s*(?:no|number))\s*[:：\-]?\s*([\d٠-٩۰-۹\s-]+)/i]);
  const position=find([/(?:الوظيفة|المسمى\s+الوظيفي|المهنة|job\s*title|position)\s*[:：\-]?\s*(.+)/i]);
  const department=find([/(?:القسم|الإدارة|الادارة|department|division)\s*[:：\-]?\s*(.+)/i]);
  const phone=find([/(?:الهاتف|رقم\s+الهاتف|الجوال|phone|mobile)\s*[:：\-]?\s*([+\d٠-٩۰-۹()\s-]{6,})/i]);
  let date=find([/(?:تاريخ\s+الالتحاق|تاريخ\s+التعيين|تاريخ\s+المباشرة|joining\s+date|hire\s+date)\s*[:：\-]?\s*([\d٠-٩۰-۹]{1,4}[\/.-][\d٠-٩۰-۹]{1,2}[\/.-][\d٠-٩۰-۹]{1,4})/i]);
  date=latinDigits(date);if(date){let m=date.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})$/);if(!m){const p=date.split(/[\/.-]/);if(p.length===3){let [d,mo,y]=p;if(y.length===2)y=`20${y}`;m=[null,y,mo,d];}}date=m?`${m[1]}-${String(m[2]).padStart(2,'0')}-${String(m[3]).padStart(2,'0')}`:'';}
  let id=latinDigits(nationalId).replace(/\D/g,'');if(!id&&!mrz.passportNumber){const candidate=latinDigits(source).match(/(?:^|\D)(\d{10,12})(?:\D|$)/);id=candidate?.[1]||mrz.nationalId||'';}
  const passportNumber=find([/(?:رقم\s+الجواز|رقم\s+السفر|passport\s*(?:no|number))\s*[:：\-]?\s*([A-Z0-9]+)/i])||mrz.passportNumber||'';
  const nationality=find([/(?:الجنسية|nationality)\s*[:：\-]?\s*([\p{L}]+)/iu])||mrz.nationality||'';
  const dateOfBirth=mrz.dateOfBirth||'';
  const passportExpiryDate=mrz.passportExpiryDate||'';
  return {name,nameLatin,position,department,nationalId:id||mrz.nationalId||'',passportNumber,nationality,dateOfBirth,passportExpiryDate,hireDate:date,phone:latinDigits(phone).trim()};
}
const EMPLOYEE_IMPORT_FIELDS=[['name','الاسم بالعربية'],['nameLatin','الاسم باللاتينية كما في الجواز'],['nationalId','الرقم الوطني'],['passportNumber','رقم الجواز'],['nationality','الجنسية'],['dateOfBirth','تاريخ الميلاد'],['passportExpiryDate','انتهاء صلاحية الجواز'],['position','الوظيفة'],['department','القسم / الإدارة'],['hireDate','تاريخ الالتحاق'],['phone','الهاتف']];
function normalizeEmployeeCandidate(value){return String(value||'').normalize('NFKC').toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/[\s\-_.]/g,'').trim();}
function mergeEmployeeDocumentFields(documents){
  const parsed=documents.map(item=>({...item,fields:importedEmployeeFields(item.text)})),values={},conflicts=[];
  for(const [key,label] of EMPLOYEE_IMPORT_FIELDS){
    const candidates=parsed.map(item=>({value:String(item.fields[key]||'').trim(),source:item.file.name})).filter(item=>item.value);
    if(!candidates.length)continue;
    const groups=[];
    for(const candidate of candidates){const normalized=normalizeEmployeeCandidate(candidate.value);let group=groups.find(item=>item.normalized===normalized);if(!group){group={normalized,value:candidate.value,sources:[]};groups.push(group);}group.sources.push(candidate.source);}
    groups.sort((a,b)=>b.sources.length-a.sources.length);
    values[key]=groups[0].value;
    if(groups.length>1)conflicts.push({key,label,candidates:groups});
  }
  return {values,parsed,conflicts};
}
async function prepareImportedIdentityAttachments(files){
  const prepared=[],skipped=[];let total=0;
  for(const file of files){
    const image=employeeIdentityIsImage(file),pdf=file.type==='application/pdf'||/\.pdf$/i.test(file.name);
    if(!image&&!pdf){skipped.push(`${file.name}: نوع غير مدعوم كمرفق هوية`);continue;}
    if(pdf&&file.size>10*1024*1024){skipped.push(`${file.name}: PDF أكبر من 10 ميغابايت`);continue;}
    const ready=await compressEmployeeIdentityImage(file);
    if(total+ready.size>12*1024*1024){skipped.push(`${file.name}: تجاوز مجموع مرفقات الموظف 12 ميغابايت`);continue;}
    total+=ready.size;prepared.push(ready);
  }
  return {prepared,skipped};
}
function reviewEmployeeImport(files,documents,options={}){
  const {values:detected,parsed,conflicts}=mergeEmployeeDocumentFields(documents),suggestedNames={name:false,nameLatin:false},existingKeys=new Set();
  const sourceDetectedCount=Object.values(detected).filter(Boolean).length;
  if(options.employee)for(const [key] of EMPLOYEE_IMPORT_FIELDS)if(!detected[key]&&options.employee[key]){detected[key]=options.employee[key];existingKeys.add(key);}
  if(!detected.name&&detected.nameLatin){detected.name=latinNameToArabic(detected.nameLatin);suggestedNames.name=Boolean(detected.name);}
  if(!detected.nameLatin&&detected.name){detected.nameLatin=arabicNameToLatin(detected.name);suggestedNames.nameLatin=Boolean(detected.nameLatin);}
  const hasIdentityConflict=conflicts.some(item=>['name','nameLatin','nationalId','passportNumber','dateOfBirth'].includes(item.key));
  const sourceNames=files.map(file=>file.name).join('، ');
  const conflictHTML=conflicts.map(conflict=>`<div class="field span2"><label>تعارض في «${esc(conflict.label)}» — اختر القيمة الصحيحة</label><select data-merge-choice="${conflict.key}">${conflict.candidates.map((candidate,index)=>`<option value="${index}">${esc(candidate.value)} — ${esc(candidate.sources.join('، '))}</option>`).join('')}</select></div>`).join('');
  const sourceHTML=parsed.map(item=>{const found=EMPLOYEE_IMPORT_FIELDS.filter(([key])=>item.fields[key]).map(([key,label])=>`<li><b>${esc(label)}:</b> ${esc(item.fields[key])}</li>`).join('');return `<details><summary>${esc(item.file.name)} — ${found?'حقول مقروءة':'لم تُكتشف حقول'}</summary>${found?`<ul>${found}</ul>`:''}<textarea rows="5" readonly>${esc(item.text.slice(0,12000))}</textarea></details>`;}).join('');
  const statusClass=hasIdentityConflict||!sourceDetectedCount?'warn':'info';
  const statusMessage=hasIdentityConflict?'توجد اختلافات في بيانات الهوية بين المستندات. تأكد أولاً أنها تخص الموظف نفسه، ثم اختر القيمة الصحيحة لكل تعارض.':sourceDetectedCount?`تمت مطابقة ${files.length} مستندات محلياً، واكتُشف ${sourceDetectedCount} حقول. راجعها قبل المتابعة؛ لم يُحفظ شيء.`:options.employee?'لم تُكتشف بيانات جديدة من المستندات؛ أُبقيت القيم الحالية للموظف لتراجعها.':'لم تُقرأ بيانات موثوقة من المستندات. راجع النصوص أدناه ولا تعتمد قيماً مشوّهة.';
  const fieldsHTML=EMPLOYEE_IMPORT_FIELDS.map(([key,label])=>`<div class="field ${key==='name'?'span2':''}"><label>${label}${suggestedNames[key]?' · اقتراح آلي — راجعه':existingKeys.has(key)?' · القيمة الحالية':detected[key]?' · تمت المطابقة':''}</label><input name="${key}" value="${esc(detected[key]||'')}" ${['hireDate','dateOfBirth','passportExpiryDate'].includes(key)?'type="date"':''}></div>`).join('');
  const {bg,close}=docImportDialog(`<div class="alert ${statusClass}">${statusMessage}${suggestedNames.name||suggestedNames.nameLatin?' الاسم المقابل اقتراح آلي ويحتاج إلى مراجعتك.':''}</div><form class="grid2" data-employee-review>${conflictHTML}${fieldsHTML}<div class="field span2"><label>المستندات المختارة</label>${sourceHTML}</div></form><div class="modal-f"><button class="btn btn-primary" data-employee-use>مراجعة بطاقة الموظف</button><button class="btn" data-doc-close>إلغاء</button></div>`);
  bg.querySelectorAll('[data-doc-close]').forEach(b=>b.onclick=close);
  bg.querySelectorAll('[data-merge-choice]').forEach(select=>select.onchange=()=>{const key=select.dataset.mergeChoice,candidates=conflicts.find(item=>item.key===key)?.candidates||[],candidate=candidates[Number(select.value)],field=bg.querySelector(`[name="${CSS.escape(key)}"]`);if(candidate&&field){field.value=candidate.value;if(key==='name'&&suggestedNames.nameLatin)bg.querySelector('[name="nameLatin"]').value=arabicNameToLatin(candidate.value);if(key==='nameLatin'&&suggestedNames.name)bg.querySelector('[name="name"]').value=latinNameToArabic(candidate.value);}});
  bg.querySelector('[data-employee-use]').onclick=async event=>{
    const button=event.currentTarget,form=bg.querySelector('[data-employee-review]'),values=Object.fromEntries(new FormData(form).entries());
    if(!values.name.trim()){toast('أدخل الاسم بالعربية قبل المتابعة','err');form.querySelector('[name=name]').focus();return;}
    if(!values.nameLatin.trim()){toast('أدخل الاسم باللاتينية أو صحّح الاقتراح قبل المتابعة','err');form.querySelector('[name=nameLatin]').focus();return;}
    if(options.employee){close();employeeModal({...options.employee,...values},{importDraft:true,refreshMatch:true,sourceName:sourceNames});return;}
    button.disabled=true;
    try{
      const {prepared,skipped}=await prepareImportedIdentityAttachments(files);close();
      if(skipped.length)toast(`بعض الملفات لم تُرفق: ${skipped.join('؛ ')}`,'err');
      employeeModal({id:'',...values,companyId:DB.settings.activeCompany,identityDocuments:[]},{importDraft:true,sourceName:sourceNames,preparedIdentityFiles:prepared});
    }catch(error){button.disabled=false;toast(error.message||'تعذّر تجهيز مرفقات الهوية','err');}
  };
}
function beginEmployeeDocumentImport(files){
  if(files.length>8){toast('يمكن مطابقة 8 مستندات كحد أقصى في المرة الواحدة','err');return;}
  if(files.reduce((sum,file)=>sum+file.size,0)>60*1024*1024){toast('إجمالي المستندات المختارة يتجاوز 60 ميغابايت','err');return;}
  openDocumentReader(files,(text,documents)=>reviewEmployeeImport(files,documents));
}
async function refreshEmployeeDocumentMatch(employee){
  if(!employee)return;
  const documents=(employee.identityDocuments||[]).filter(doc=>doc.fileData);
  if(!documents.length){toast('لا توجد ملفات هوية محفوظة لهذا الموظف','err');return;}
  if(documents.length>8){toast('افتح ملفات الهوية واحذف أو اختر 8 ملفات أو أقل للمطابقة','err');return;}
  try{
    const files=await Promise.all(documents.map(async doc=>{
      const response=await fetch(doc.fileData);if(!response.ok)throw new Error('تعذّرت قراءة ملف محفوظ');
      const blob=await response.blob();return new File([blob],doc.fileName||'identity-document.pdf',{type:doc.fileType||blob.type||'application/pdf'});
    }));
    if(files.reduce((sum,file)=>sum+file.size,0)>60*1024*1024)throw new Error('إجمالي ملفات الهوية يتجاوز 60 ميغابايت');
    openDocumentReader(files,(text,results)=>reviewEmployeeImport(files,results,{employee}));
  }catch(error){toast(error.message||'تعذّرت إعادة قراءة وثائق الموظف','err');}
}
function importedTextTargets(form){
  const targets=[];
  $$('input:not([type=checkbox]):not([type=hidden]),textarea,[data-rich-editor]',form).forEach((el,index)=>{
    if(el.type==='file'||el.disabled)return;const key=el.name||el.dataset.richEditor||`import_${index}`;const label=el.closest('.field')?.querySelector('label')?.textContent?.trim()||key;
    targets.push({key,label,rich:el.hasAttribute('data-rich-editor'),multiline:el.tagName==='TEXTAREA'||el.isContentEditable});
  });return targets;
}
function reviewLetterImport(file,text){
  const form=$('#letterForm');if(!form){toast('افتح نموذج الخطاب أولاً ثم أعد الاستيراد','err');return;}
  const targets=importedTextTargets(form);if(!targets.length){toast('لا توجد حقول متاحة في هذا النموذج','err');return;}
  const bodyTarget=targets.find(t=>t.rich)||targets.find(t=>/موضوع|نص|بيان|تفاصيل|الغرض|body|subject/i.test(t.label))||targets.find(t=>t.multiline)||targets[0];
  const {bg,close}=docImportDialog(`<p class="muted">النص المقروء من <b>${esc(file.name)}</b>. حرّره هنا، واختر مكان إدراجه في مسودة الخطاب. لن يُؤرشف الخطاب تلقائياً.</p><div class="field"><label>النص المستخرج — قابل للتصحيح</label><textarea data-letter-import-text rows="12">${esc(text.slice(0,30000))}</textarea></div><div class="field"><label>إدراج النص في الحقل</label><select data-letter-import-target>${targets.map(t=>`<option value="${esc(t.key)}" ${t.key===bodyTarget.key?'selected':''}>${esc(t.label)}</option>`).join('')}</select></div><div class="modal-f"><button class="btn btn-primary" data-letter-import-use>إدراج في المسودة</button><button class="btn" data-doc-close>إلغاء</button></div>`);
  bg.querySelectorAll('[data-doc-close]').forEach(b=>b.onclick=close);
  bg.querySelector('[data-letter-import-use]').onclick=()=>{
    const targetKey=bg.querySelector('[data-letter-import-target]').value,value=bg.querySelector('[data-letter-import-text]').value,entry=targets.find(t=>t.key===targetKey);if(!entry||!value.trim())return toast('أدخل نصاً قبل الإدراج','err');
    const editor=entry.rich?form.querySelector(`[data-rich-editor="${CSS.escape(entry.key)}"]`):form.querySelector(`[name="${CSS.escape(entry.key)}"]`);
    if(editor){if(entry.rich)editor.innerHTML=value.split(/\r?\n/).map(line=>esc(line)).join('<br>');else editor.value=value;editor.dispatchEvent(new Event('input',{bubbles:true}));}
    composerState.values=currentValues();close();toast('أُدرج النص في مسودة الخطاب؛ راجعه ثم احفظ أو أرشفه عند التأكد');
  };
}
function beginLetterDocumentImport(file){openDocumentReader(file,text=>reviewLetterImport(file,text));}
