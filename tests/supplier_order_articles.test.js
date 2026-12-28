// node tests/supplier_order_articles.test.js
// Vérifie : قاعدة الأصناف (seed, dimensions, CSV), أعمدة الطلبية القابلة
// للتخصيص, الباركود EAN/Code39, وجسم «طلبية مورد» العربية (مجموع 40000).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = vm.createContext({window:{addEventListener(){}}, console, Date, JSON, Math, Number, String, Array, Object, Set, Map});
vm.runInContext(`
let DB = {settings:{activeCompany:'ais'}, companies:[{id:'ais', short:'الصداقة المثالية'}], articles:[]};
let composerState = {values:{}};
function toast(){}
function download(){}
function uid(){ return 'uid-' + Math.random().toString(36).slice(2, 8); }
async function persistDoc(kind, doc){ return doc; }
async function persistDelete(){}
async function persistSettings(patch){ Object.assign(DB.settings, patch); }
function todayISO(){ return '2026-12-28'; }
async function fileToDataURL(f){ return 'data:' + (f.type || 'application/octet-stream') + ';base64,QUJD'; }
` + fs.readFileSync('src/templates.js', 'utf8') + '\n' + fs.readFileSync('src/articles.js', 'utf8'), ctx);
const run = s => vm.runInContext(s, ctx);

/* ---------- البذرة الأولية: النكهات الخمس من الطلبية المرفقة ---------- */
run("globalThis.__seedDb = {settings:{}, articles:[]}");
assert.equal(run("ensureArticlesOn(__seedDb)"), true);
assert.equal(run("__seedDb.articles.length"), 5);
assert.equal(run("__seedDb.articles.map(a=>a.flavor).join('|')"), 'مشاوي|بيتزا|كاتشاب|جبنة|جبنة حارة (فلفل)');
assert.equal(run("__seedDb.articles.every(a=>a.name==='كرتون شيبس الأبطال حجم كبير' && a.barcode==='624000362027' && a.unit==='كرتون')"), true);
assert.equal(run("ensureArticlesOn(__seedDb)"), false, 'لا إعادة بذرة عند وجود العلم');
assert.equal(run("__seedDb.articles.length"), 5);
run("DB.articles = __seedDb.articles");

/* ---------- الأبعاد / الوزن / الحجم ---------- */
run("globalThis.__art = {dimLength:'60', dimWidth:'40', dimHeight:'30', dimUnit:'cm', weight:'5', weightUnit:'kg'}");
assert.equal(run("articleDimensionsText(__art)"), '60 × 40 × 30 سم');
assert.equal(run("articleWeightText(__art)"), '5 كغ');
assert.equal(run("articleVolumeText(__art)"), '≈ 72 لتر');
assert.equal(run("articleDimensionsText({dimLength:'600',dimWidth:'400',dimHeight:'300',dimUnit:'mm'})"), '600 × 400 × 300 مم');

/* ---------- الباركود ---------- */
assert.equal(run("ean13CheckDigit('624000362027')"), '8');
assert.equal(run("barcodeCheckInfo('624000362027').display"), '624000362027');
assert.equal(run("barcodeCheckInfo('6240003620278').valid"), true);
assert.equal(run("barcodeCheckInfo('6240003620270').valid"), false);
assert.match(run("barcodeHTML('624000362027')"), /<svg/);
assert.match(run("barcodeHTML('624000362027')"), /<rect/);
assert.match(run("barcodeHTML('AIS-123')"), /<svg/, 'Code39 pour les codes alphanumériques');
assert.equal(run("barcodeHTML('')"), '<span class="muted">—</span>');

/* ---------- تخصيص الأعمدة: افتراضي، إخفاء، ترتيب، تسمية ---------- */
assert.equal(run("normalizeOrderArColumns(null).filter(c=>c.visible).map(c=>c.key).join(',')"),
  'index,name,flavor,image,barcode,quantity', 'الأعمدة الافتراضية مطابقة للطلبية المرفقة');
const customCols = run("normalizeOrderArColumns([{key:'barcode',label:'باركود',visible:true},{key:'quantity',label:'العدد المطلوب',visible:true},{key:'name',label:'اسم المنتج',visible:true},{key:'flavor',label:'النكهة',visible:false}])");
assert.equal(customCols[0].key, 'barcode', 'الترتيب المخصص محفوظ');
assert.equal(customCols.find(c => c.key === 'quantity').label, 'العدد المطلوب', 'إعادة التسمية محفوظة');
assert.equal(customCols.find(c => c.key === 'flavor').visible, false, 'الإخفاء محفوظ');
assert.equal(customCols.filter(c => c.key === 'barcode').length, 1, 'لا تكرار');
assert.equal(customCols.length, 16, 'كل الأعمدة المعروفة حاضرة');

/* ---------- جسم الطلبية: المثال المرفق (5 × 8000 = 40000) ---------- */
run("globalThis.__v = {supplierName:'شركة الأرباح للطباعة والصناعة', orderNo:'202607', currency:'LYD', items: orderArSampleItems()}");
const tplBody = run("TPL_BY_ID.supplier_order_ar.body(__v, {company:{}})");
assert.match(tplBody, /طلبية/);
assert.match(tplBody, /202607/);
assert.match(tplBody, /كرتون شيبس الأبطال حجم كبير/);
assert.match(tplBody, /مشاوي/);
assert.match(tplBody, /جبنة حارة \(فلفل\)/);
assert.match(tplBody, /40,000/, 'مجموع الكمية 40000');
assert.match(tplBody, /<tfoot>/, 'المجموع في صف ذيل الجدول');
assert.match(tplBody, /ord-ar-foot-total/, 'خلية المجموع تحت عمود الكمية');
assert.equal(/ord-ar-total-box/.test(tplBody), false, 'لا صناديق مجاميع تحت الجدول بعد النقل');
assert.match(tplBody, /colspan="5"/, 'في ذيل الطباعة: خلية المبلغ وحدها تحت الكمية والباقي مدمج فارغ');
assert.match(tplBody, /ord-ar-foot-empty/, 'الخلية الفارغة المدمجة غير مرئية في الطباعة (لا تُرسم إلا خلية المجموع)');
assert.match(run("TPL_BY_ID.supplier_order_ar.to(__v)"), /شركة الأرباح للطباعة والصناعة/);
assert.equal(run("TPL_BY_ID.supplier_order_ar.code"), 'TLB');

/* ---------- الأعمدة المخصصة تنعكس في الطباعة ---------- */
run("__v.columns = [{key:'barcode',label:'باركود',visible:true},{key:'quantity',label:'العدد المطلوب',visible:true},{key:'name',label:'اسم المنتج',visible:true},{key:'flavor',label:'النكهة',visible:false},{key:'image',label:'صورة المنتج',visible:false}]");
const customBody = run("TPL_BY_ID.supplier_order_ar.body(__v, {company:{}})");
assert.ok(customBody.indexOf('باركود') < customBody.indexOf('اسم المنتج'), 'ترتيب الأعمدة مطبق في الجدول');
assert.match(customBody, /العدد المطلوب/);
assert.doesNotMatch(customBody, /<th[^>]*>النكهة<\/th>/, 'عمود النكهة مخفي');
assert.doesNotMatch(customBody, /ord-ar-img/, 'عمود الصورة مخفي');

/* ---------- من القاعدة إلى البند: نسخ الصورة/الأبعاد/الوزن ---------- */
run("__seedDb.articles[0].dimLength='60'; __seedDb.articles[0].dimWidth='40'; __seedDb.articles[0].dimHeight='30'; __seedDb.articles[0].dimUnit='cm'; __seedDb.articles[0].weight='5'; __seedDb.articles[0].weightUnit='kg'; __seedDb.articles[0].imageImg='data:image/jpeg;base64,AAAA'; DB.articles=__seedDb.articles");
const item = run("articleToOrderItem(articleById('art_chips_big_mashawi'), {quantity:'8000'})");
assert.equal(item.dimensions, '60 × 40 × 30 سم');
assert.equal(item.weight, '5 كغ');
assert.equal(item.sku, 'AIS-CHIP-BIG-01');
assert.equal(item.imageImg.startsWith('data:image/'), true);
run("__v2 = {supplierName:'x', currency:'LYD', items:[articleToOrderItem(articleById('art_chips_big_mashawi'),{quantity:'10'})], columns: orderArPresetColumns('all')}");
const fullBody = run("TPL_BY_ID.supplier_order_ar.body(__v2, {company:{}})");
assert.match(fullBody, /60 × 40 × 30 سم/);
assert.match(fullBody, /ord-ar-img/);

/* ---------- محرر البنود: حقول مخفية داخل الخلية الأولى (HTML صالح) ---------- */
run("__ve = {currency:'LYD', items:[normalizeOrderArItem({name:'كرتون شيبس الأبطال حجم كبير', flavor:'مشاوي', barcode:'624000362027', quantity:'8000'})], columns:[{key:'name',label:'اسم المنتج',visible:true},{key:'quantity',label:'الكمية',visible:true},{key:'flavor',label:'النكهة',visible:false},{key:'image',label:'صورة المنتج',visible:false}]}");
const editorHTML = run("supplierOrderArItemsHTML(__ve)");
assert.match(editorHTML, /data-ord-col-visible="dimensions"/, 'مخصّص الأعمدة يعرض كل الأعمدة');
assert.match(editorHTML, /data-ord-col-visible="flavor"/);
assert.match(editorHTML, /<tr class="po-item-row"[^>]*>\s*<td>[\s\S]*?data-po-field="flavor"[\s\S]*?<\/td>/,
  'الحقل المخفي للنكهة داخل أول خلية وليس مباشرة تحت <tr>');
assert.doesNotMatch(editorHTML, /<\/td>\s*<input type="hidden"/, 'لا حقول مخفية خارج الخلايا');
assert.match(editorHTML, /AIS-CHIP-BIG-01|624000362027/, 'خيارات قاعدة الأصناف حاضرة في محرر البند');

/* ---------- شاشة قاعدة الأصناف ---------- */
const articlesView = run("viewArticles()");
assert.match(articlesView, /قاعدة الأصناف|صنف في القاعدة/);
assert.match(articlesView, /624000362027/, 'الباركود ظاهر في القائمة (أرقام مطبوعة كما أُدخلت)');
assert.match(articlesView, /data-article-order=/, 'زر طلبية من الصنف حاضر');

/* ---------- صور PDF: قبول، تحويل الصفحة الأولى، ضغط وحذف الأصل ---------- */
assert.equal(run("ARTICLE_IMAGE_ACCEPT.includes('.pdf')"), true);
assert.equal(run("isPdfImageFile({name:'packshot.PDF', type:''})"), true);
assert.equal(run("isPdfImageFile({name:'pack.pdf', type:'application/pdf'})"), true);
assert.equal(run("isPdfImageFile({name:'photo.jpg', type:'image/jpeg'})"), false);
assert.match(run("supplierOrderArItemsHTML({items:[emptyOrderArItem()], columns:orderArPresetColumns('sample')})"), /application\/pdf/, 'حقل صورة الطلبية يقبل PDF');
assert.equal(run("ARTICLE_IMAGE_MAX_BYTES"), 200 * 1024, 'هدف ضغط الصورة 200 ك.ب');
assert.equal(run("typeof openSupplierOrderArSimple"), 'function', 'نافذة الإدخال المبسّط معرفة');
assert.match(run("supplierOrderArItemsHTML({items:[emptyOrderArItem()]})"), /data-ord-ar-simple-open/, 'زر النافذة المبسّطة حاضر في شريط الجدول');
assert.equal(/ord-col-customizer" open/.test(run("supplierOrderArItemsHTML({items:[emptyOrderArItem()]})")), false, 'مخصّص الأعمدة مطويّ افتراضياً (واجهة أخفّ)');
assert.match(run("supplierOrderArItemsHTML({items:[emptyOrderArItem()]})"), /<tfoot>[\s\S]*ord-ar-editor-qty-total/, 'مجموع المحرّر في ذيل الجدول تحت الكمية');
assert.equal(run("typeof updateOrderArEditorTotals"), 'function', 'تحديث مجاميع المحرّر أثناء الكتابة');
assert.equal(run("typeof ordArGroupedFootCellsHTML"), 'function', 'تجميع خلايا الذيل الفارغة');
assert.match(run("supplierOrderArItemsHTML({items:[emptyOrderArItem()], columns:orderArPresetColumns('sample')})"), /colspan="6"/, 'في المحرّر: خلية الكمية وحدها والباقي مدمج');
assert.match(run("supplierOrderArItemsHTML({items:[emptyOrderArItem()], columns:orderArPresetColumns('sample')})"), /ord-ar-editor-foot-empty/, 'الخلية الفارغة المدمجة غير مرئية في المحرّر أيضاً');
assert.equal(/ord-ar-editor-foot-label/.test(run("supplierOrderArItemsHTML({items:[emptyOrderArItem()], columns:orderArPresetColumns('sample')})")), false, 'لا خلية ليبيل منفصلة للمجموع');
assert.equal(run("ARTICLE_IMAGE_MAX_DIM"), 900, 'أكبر بُعد للصورة المحفوظة 900px');
run("DB.articles[0].imagePdfData = 'data:application/pdf;base64,QUJD'");
run("ensureArticlesOn(DB)");
assert.equal(run("DB.articles[0].imagePdfData"), undefined, 'أصل PDF القديم يُحذف من القاعدة');
run("renderPdfFirstPageToImageDataURL = async () => ({dataUrl:'data:image/jpeg;base64,UEFHR', numPages:3})");

/* ---------- استيراد جدول (Word/Excel) بعناوين عربية ---------- */
const imported = run(`parseSupplierOrderArTableText("اسم المنتج\\tالنكهة\\tباركود\\tالكمية\\tالوحدة\\nكرتون شيبس الأبطال حجم كبير\\tمشاوي\\t624000362027\\t8000\\tكرتون")`);
assert.equal(imported.length, 1);
assert.equal(imported[0].quantity, '8000');
assert.equal(imported[0].sku, 'AIS-CHIP-BIG-01', 'مطابقة مع القاعدة بالباركود+الاسم+النكهة');

/* ---------- استيراد CSV لقاعدة الأصناف (إنشاء ثم تحديث بالـ SKU) ---------- */
(async () => {
  const pdfResult = await run("compressArticleImage({name:'packshot.pdf', type:'application/pdf', size:1024*1024, arrayBuffer: async () => new ArrayBuffer(8)})");
  assert.equal(pdfResult.image, 'data:image/jpeg;base64,UEFHR', 'الصفحة الأولى محوّلة إلى صورة');
  assert.equal(pdfResult.numPages, 3);
  assert.equal(pdfResult.pdfName, 'packshot.pdf', 'اسم ملف المصدر يُحفظ كمعلومة فقط');
  assert.equal(pdfResult.pdfSize, 1024 * 1024, 'حجم ملف المصدر يُحفظ كمعلومة فقط');
  assert.equal('pdf' in pdfResult, false, 'لا تُعاد بيانات PDF الأصلي أبداً');
  const bigPdf = await run("compressArticleImage({name:'big.pdf', type:'application/pdf', size:6*1024*1024, arrayBuffer: async () => new ArrayBuffer(8)})");
  assert.equal(bigPdf.image, 'data:image/jpeg;base64,UEFHR', 'PDF كبير يُحوَّل أيضاً (الأصل لا يُخزَّن أصلاً)');
  assert.equal(bigPdf.pdfName, 'big.pdf');
  const imgResult = await run("compressArticleImage({name:'photo.png', type:'image/png', size:2048})");
  assert.match(imgResult.image, /^data:image\/png;base64,/, 'الصور العادية تعمل كالسابق');
  assert.equal(imgResult.pdfName, '');
  const csv = 'اسم المنتج,النكهة,الباركود,كود الصنف,التصنيف,الوحدة,الأبعاد\nعصير برتقال 1لتر,برتقال,629104150021,DRINK-ORA-01,مشروبات,كرتون,"30×20×15 سم"';
  const n1 = await run(`importArticlesCSV(${JSON.stringify(csv)})`);
  assert.equal(n1, 1);
  const created = run("DB.articles.find(a=>a.sku==='DRINK-ORA-01')");
  assert.ok(created, 'الصنف المستورد أُضيف للقاعدة');
  assert.equal(created.dimLength, '30');
  const n2 = await run(`importArticlesCSV(${JSON.stringify(csv.replace('مشروبات', 'عصائر'))})`);
  assert.equal(n2, 1);
  assert.equal(run("DB.articles.filter(a=>a.sku==='DRINK-ORA-01').length"), 1, 'تحديث لا تكرار');
  assert.equal(run("DB.articles.find(a=>a.sku==='DRINK-ORA-01').category"), 'عصائر');
  console.log('Supplier order + articles tests passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
