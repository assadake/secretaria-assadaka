/* ============================================================
   قاعدة الأصناف + طلبية المورد العربية (الصداقة المثالية للأغذية)
   - Article catalogue: SKU, barcode, image, dimensions, weight…
   - Supplier order (طلبية) with fully customisable columns:
     show/hide, reorder, rename — per order, with an optional
     global default saved in the settings.
   ============================================================ */

/* ---------- أداة بحث عربية مبسّطة ---------- */
function normalizeArText(value){
  return String(value ?? '')
    .replace(/[ً-ٟ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .trim();
}
function ordNum(value){
  const n = Number(toLatinDigits(String(value ?? '')).replace(/[, ]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/* ============================================================
   أعمدة جدول الطلبية القابلة للتخصيص
   ============================================================ */
const ORDER_AR_COLUMN_DEFS = [
  {key:'index',        label:'ر',            width:'9mm'},
  {key:'name',         label:'اسم المنتج',   width:'44mm'},
  {key:'flavor',       label:'النكهة',       width:'24mm'},
  {key:'image',        label:'صورة المنتج',  width:'30mm'},
  {key:'barcode',      label:'باركود',       width:'38mm'},
  {key:'quantity',     label:'الكمية',       width:'19mm'},
  {key:'unit',         label:'الوحدة',       width:'17mm'},
  {key:'sku',          label:'كود الصنف',    width:'25mm'},
  {key:'supplierCode', label:'كود المورد',   width:'25mm'},
  {key:'category',     label:'التصنيف',      width:'24mm'},
  {key:'dimensions',   label:'الأبعاد',      width:'27mm'},
  {key:'weight',       label:'الوزن',        width:'19mm'},
  {key:'pack',         label:'التغليف',      width:'28mm'},
  {key:'unitPrice',    label:'سعر الوحدة',   width:'23mm'},
  {key:'amount',       label:'المبلغ',       width:'25mm'},
  {key:'itemNotes',    label:'ملاحظات',      width:'28mm'},
];
const ORDER_AR_DEF_VISIBLE = {index:true, name:true, flavor:true, image:true, barcode:true, quantity:true};
const ORDER_AR_COLUMN_BY_KEY = Object.fromEntries(ORDER_AR_COLUMN_DEFS.map(c => [c.key, c]));

function normalizeOrderArColumns(input){
  const seen = new Set();
  const out = [];
  const push = (key, label, visible) => {
    if (!ORDER_AR_COLUMN_BY_KEY[key] || seen.has(key)) return;
    seen.add(key);
    out.push({
      key,
      label: String(label ?? '').trim() || ORDER_AR_COLUMN_BY_KEY[key].label,
      visible: visible !== false && visible !== 'false' && visible !== 0,
    });
  };
  if (Array.isArray(input)) {
    input.forEach(col => {
      if (!col || typeof col !== 'object') return;
      const defVisible = ORDER_AR_DEF_VISIBLE[col.key] === true;
      push(col.key, col.label, col.visible === undefined ? defVisible : col.visible);
    });
  }
  ORDER_AR_COLUMN_DEFS.forEach(def => push(def.key, def.label, ORDER_AR_DEF_VISIBLE[def.key] === true));
  return out;
}
function resolveOrderArColumns(values){
  if (values && Array.isArray(values.columns) && values.columns.length) return normalizeOrderArColumns(values.columns);
  let saved = null;
  try { if (typeof DB !== 'undefined' && DB && DB.settings) saved = DB.settings.supplierOrderColumns || null; } catch(e) {}
  return normalizeOrderArColumns(saved);
}
function orderArPresetColumns(name){
  const sets = {
    sample:   ['index','name','flavor','image','barcode','quantity'],
    minimal:  ['index','name','quantity','unit'],
    prices:   ['index','name','flavor','barcode','quantity','unit','unitPrice','amount'],
    all:      ORDER_AR_COLUMN_DEFS.map(c => c.key),
  };
  const visible = new Set(sets[name] || sets.sample);
  return ORDER_AR_COLUMN_DEFS.map(def => ({key:def.key, label:def.label, visible:visible.has(def.key)}));
}

/* ---------- بنود الطلبية ---------- */
function emptyOrderArItem(overrides = {}){
  return {
    articleId:'', name:'', flavor:'', barcode:'', imageImg:'',
    quantity:'', unit:'', sku:'', supplierCode:'', category:'',
    dimensions:'', weight:'', pack:'', unitPrice:'', itemNotes:'',
    ...overrides,
  };
}
function normalizeOrderArItem(x){
  const src = (x && typeof x === 'object') ? x : {};
  const item = emptyOrderArItem();
  Object.keys(item).forEach(k => {
    if (src[k] !== undefined && src[k] !== null) item[k] = String(src[k]);
  });
  /* توافق مع بنود نموذج المورد القديم (description / code) */
  if (!item.name) item.name = String(src.description || src.productName || '');
  if (!item.sku) item.sku = String(src.code || '');
  return item;
}
function orderArItemIsEmpty(x){
  const item = normalizeOrderArItem(x);
  return !Object.values(item).some(v => String(v ?? '').trim() !== '');
}

/* ============================================================
   الباركود — EAN-13 / EAN-8 / Code 39 مرسوم بـ SVG (بدون مكتبات)
   ============================================================ */
const EAN13_L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const EAN13_G = ['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'];
const EAN13_R = ['1110010','1100110','1101100','1000010','1011100','1001110','1010000','1000100','1001000','1110100'];
const EAN13_PARITY = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
/* Code 39 : 9 عناصر (أشرطة ومسافات) — 1 = عنصر عريض (3 وحدات)، 0 = ضيّق (وحدة) */
const CODE39_ENCODING = {
  '0':0x034,'1':0x121,'2':0x061,'3':0x160,'4':0x031,'5':0x130,'6':0x070,'7':0x025,'8':0x124,'9':0x064,
  'A':0x109,'B':0x049,'C':0x148,'D':0x019,'E':0x118,'F':0x058,'G':0x00D,'H':0x10C,'I':0x04C,'J':0x01C,
  'K':0x103,'L':0x043,'M':0x142,'N':0x013,'O':0x112,'P':0x052,'Q':0x007,'R':0x106,'S':0x046,'T':0x016,
  'U':0x181,'V':0x0C1,'W':0x1C0,'X':0x091,'Y':0x190,'Z':0x0D0,'-':0x085,'.':0x184,' ':0x0C0,
  '$':0x0A8,'/':0x0A2,'+':0x08A,'%':0x02A,'*':0x094,
};
const CODE39_WIDE = Object.fromEntries(Object.entries(CODE39_ENCODING).map(([ch, bits]) => [ch, bits.toString(2).padStart(9, '0')]));
function ean13CheckDigit(first12){
  const digits = String(first12).replace(/\D/g, '');
  if (digits.length !== 12) return '';
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(digits[11 - i]) * (i % 2 === 0 ? 3 : 1);
  return String((10 - (sum % 10)) % 10);
}
function barcodeClean(code){
  return toLatinDigits(String(code ?? '')).replace(/[\s-]/g, '').trim();
}
function barcodeCheckInfo(code){
  const clean = barcodeClean(code);
  if (/^\d{12}$/.test(clean)) return {type:'Code 39', display: clean, valid:true};
  if (/^\d{13}$/.test(clean)) return {type:'EAN-13', display: clean, valid: ean13CheckDigit(clean.slice(0, 12)) === clean[12]};
  if (/^\d{8}$/.test(clean)) return {type:'EAN-8', display: clean, valid:true};
  if (/^[0-9A-Za-z .$/+%\-]+$/.test(clean) && clean) return {type:'Code 39', display: clean.toUpperCase(), valid:true};
  return {type:'', display: clean, valid:false};
}
function barcodeModules(code){
  const clean = barcodeClean(code);
  if (!clean) return '';
  if (/^\d{13}$/.test(clean)) {
    const full = clean;
    const parity = EAN13_PARITY[Number(full[0])] || 'LLLLLL';
    let out = '101';
    for (let i = 0; i < 6; i++) out += (parity[i] === 'L' ? EAN13_L : EAN13_G)[Number(full[1 + i])];
    out += '01010';
    for (let i = 0; i < 6; i++) out += EAN13_R[Number(full[7 + i])];
    out += '101';
    return out;
  }
  /* Code 39 من أجل أي رمز أبجدي رقمي آخر */
  const text = '*' + clean.toUpperCase().replace(/[^0-9A-Z .$/+%-]/g, '') + '*';
  return text.split('').map(ch => {
    const pattern = CODE39_WIDE[ch] || CODE39_WIDE['*'];
    let bits = '';
    pattern.split('').forEach((el, i) => {
      bits += (i % 2 === 0 ? '1' : '0').repeat(el === '1' ? 3 : 1);
    });
    return bits + '0';
  }).join('');
}
function barcodeSVGHTML(code){
  const modules = barcodeModules(code);
  if (!modules) return '';
  const unit = 2, quiet = 8;
  const width = (modules.length * unit) + quiet * 2;
  let rects = '';
  let x = quiet;
  for (const bit of modules) {
    if (bit === '1') rects += `<rect x="${x}" y="0" width="${unit}" height="36" fill="#111"/>`;
    x += unit;
  }
  return `<svg viewBox="0 0 ${width} 36" width="100%" height="36" preserveAspectRatio="none" role="img" aria-label="Code-barres ${esc(barcodeClean(code))}"><rect x="0" y="0" width="${width}" height="36" fill="#fff"/>${rects}</svg>`;
}
function barcodeHTML(code, opts = {}){
  const clean = barcodeClean(code);
  if (!clean) return '<span class="muted">—</span>';
  const info = barcodeCheckInfo(clean);
  const display = info.display || clean;
  const title = info.type ? ` title="${esc(info.type)}${info.type.startsWith('EAN') ? (info.valid ? ' ✓' : ' — chiffre de contrôle à vérifier') : ''}"` : '';
  const num = opts.noNumber ? '' : `<span class="barcode-num">${esc(display.split('').join(' '))}</span>`;
  return `<span class="barcode-wrap"${title} dir="ltr">${barcodeSVGHTML(display)}${num}</span>`;
}

/* ============================================================
   الأبعاد والوزن والحجم
   ============================================================ */
const ARTICLE_DIM_UNITS = {mm:'مم', cm:'سم', m:'م'};
const ARTICLE_WEIGHT_UNITS = {kg:'كغ', g:'غ', t:'طن'};
function articleDimensionsText(a){
  if (!a) return '';
  if (a.dimensions && (a.dimLength === undefined || a.dimLength === '')) return String(a.dimensions);
  const parts = [a.dimLength, a.dimWidth, a.dimHeight].map(v => String(v ?? '').trim()).filter(Boolean);
  if (!parts.length) return String(a.dimensions || '');
  const unit = ARTICLE_DIM_UNITS[a.dimUnit] || a.dimUnit || 'سم';
  return parts.join(' × ') + ' ' + unit;
}
function articleWeightText(a){
  if (!a) return '';
  if (a.weight !== undefined && a.weight !== null && String(a.weight).trim() !== '')
    return `${String(a.weight).trim()} ${ARTICLE_WEIGHT_UNITS[a.weightUnit] || a.weightUnit || 'كغ'}`;
  return String(a.weightText || '');
}
function articleVolumeText(a){
  const l = ordNum(a?.dimLength), w = ordNum(a?.dimWidth), h = ordNum(a?.dimHeight);
  if (!(l > 0 && w > 0 && h > 0)) return '';
  let litres = l * w * h;
  if ((a.dimUnit || 'cm') === 'mm') litres /= 1000000;
  else if ((a.dimUnit || 'cm') === 'm') litres *= 1000;
  else litres /= 1000;
  const rounded = Math.round(litres * 100) / 100;
  return litres >= 1000 ? `≈ ${Math.round(rounded / 10) / 100} م³` : `≈ ${rounded} لتر`;
}

/* ============================================================
   قاعدة الأصناف — بيانات وبذرة أولية من الطلبية المرفقة
   ============================================================ */
const ARTICLE_SAMPLES = [
  {id:'art_chips_big_mashawi', sku:'AIS-CHIP-BIG-01', flavor:'مشاوي', flavorCode:'MSW'},
  {id:'art_chips_big_pizza',   sku:'AIS-CHIP-BIG-02', flavor:'بيتزا', flavorCode:'PZA'},
  {id:'art_chips_big_ketchup', sku:'AIS-CHIP-BIG-03', flavor:'كاتشاب', flavorCode:'KTC'},
  {id:'art_chips_big_cheese',  sku:'AIS-CHIP-BIG-04', flavor:'جبنة', flavorCode:'CHS'},
  {id:'art_chips_big_hot',     sku:'AIS-CHIP-BIG-05', flavor:'جبنة حارة (فلفل)', flavorCode:'HOT'},
];
function ensureArticlesOn(db){
  if (!db || typeof db !== 'object') return false;
  if (!Array.isArray(db.articles)) db.articles = [];
  db.settings = db.settings || {};
  let seededNow = false;
  if (!db.settings.articlesSeededV1) {
    if (!db.articles.length) {
      const now = Date.now();
      db.articles = ARTICLE_SAMPLES.map(s => ({
        id: s.id, companyId:'ais', active:true,
        sku: s.sku, barcode:'624000362027', supplierCode:'',
        name:'كرتون شيبس الأبطال حجم كبير', nameEn:'Al-Abtal Chips Carton — Large',
        flavor: s.flavor, brand:'شيبس الأبطال', category:'شيبس',
        unit:'كرتون', pack:'كرتون شيبس حجم كبير', unitsPerPack:'',
        dimLength:'', dimWidth:'', dimHeight:'', dimUnit:'cm',
        weight:'', weightUnit:'kg', imageImg:'', imagePdfName:'', imagePdfSize:0, imagePdfPages:1,
        defaultSupplier:'', unitPrice:'', priceCurrency:'LYD', notes:'',
        createdAt: now, updatedAt: now,
      }));
      seededNow = true;
    }
    db.settings.articlesSeededV1 = true;
  }
  /* v1.9.2: ملف PDF الأصلي لا يُحفظ في القاعدة — تُبقى الصورة المحوّلة المضغوطة فقط */
  db.articles.forEach(x => { if (x && typeof x === 'object') delete x.imagePdfData; });
  return seededNow;
}
async function syncInitialArticlesSeedIfNeeded(){
  let seeded = false;
  try { seeded = ensureArticlesOn(DB); } catch(e) { return; }
  if (!seeded) return;
  if (typeof API_ON === 'undefined' || !API_ON) {
    if (typeof saveDB === 'function') saveDB(true);
    return;
  }
  try {
    for (const a of DB.articles) await persistDoc('article', a);
    await persistSettings({articlesSeededV1:true});
  } catch(e) { console.warn('Articles seed sync warning:', e); }
}
function articlesOf(companyId, opts = {}){
  let list = [];
  try { list = (typeof DB !== 'undefined' && DB && Array.isArray(DB.articles)) ? DB.articles : []; } catch(e) { list = []; }
  let filtered = list;
  if (companyId) filtered = filtered.filter(a => !a.companyId || a.companyId === companyId);
  if (!opts.includeInactive) filtered = filtered.filter(a => a.active !== false);
  return [...filtered].sort((x, y) =>
    String(x.name || '').localeCompare(String(y.name || ''), 'ar') ||
    String(x.flavor || '').localeCompare(String(y.flavor || ''), 'ar') ||
    String(x.sku || '').localeCompare(String(y.sku || '')));
}
function activeArticles(){
  let coId = null;
  try { coId = (typeof DB !== 'undefined' && DB.settings) ? DB.settings.activeCompany : null; } catch(e) {}
  return articlesOf(coId);
}
function articleById(id){
  try { return (DB.articles || []).find(a => a.id === id) || null; } catch(e) { return null; }
}
function matchArticleForOrderItem(item){
  const pool = activeArticles();
  const sku = normalizeArText(item.sku), barcode = barcodeClean(item.barcode);
  const name = normalizeArText(item.name || item.description || ''), flavor = normalizeArText(item.flavor);
  if (sku) { const hit = pool.find(a => normalizeArText(a.sku) === sku); if (hit) return hit; }
  if (barcode) {
    const byBarcode = pool.filter(a => barcodeClean(a.barcode) === barcode);
    if (name) {
      const exact = byBarcode.find(a => normalizeArText(a.name) === name && normalizeArText(a.flavor) === flavor);
      if (exact) return exact;
      const byName = byBarcode.find(a => normalizeArText(a.name) === name);
      if (byName) return byName;
    }
    if (byBarcode.length === 1) return byBarcode[0];
  }
  if (name) return pool.find(a => normalizeArText(a.name) === name && normalizeArText(a.flavor) === flavor) || null;
  return null;
}
function articleToOrderItem(article, preserve = {}){
  if (!article) return normalizeOrderArItem(preserve);
  const item = emptyOrderArItem({
    articleId: article.id || '',
    name: article.name || '',
    flavor: article.flavor || '',
    barcode: article.barcode || '',
    imageImg: article.imageImg || '',
    unit: article.unit || '',
    sku: article.sku || '',
    supplierCode: article.supplierCode || '',
    category: article.category || '',
    dimensions: articleDimensionsText(article),
    weight: articleWeightText(article),
    pack: article.pack || '',
    unitPrice: preserve.unitPrice !== undefined && String(preserve.unitPrice).trim() !== '' ? String(preserve.unitPrice) : String(article.unitPrice || ''),
    quantity: preserve.quantity !== undefined ? String(preserve.quantity || '') : '',
    itemNotes: preserve.itemNotes !== undefined ? String(preserve.itemNotes || '') : (article.notes && String(article.notes).length < 120 ? '' : ''),
  });
  return item;
}
function orderArSampleItems(){
  const flavors = ARTICLE_SAMPLES.map(s => s.flavor);
  return flavors.map((flavor, i) => {
    const article = articleById(ARTICLE_SAMPLES[i].id);
    const item = article ? articleToOrderItem(article) : emptyOrderArItem({
      name:'كرتون شيبس الأبطال حجم كبير', flavor, barcode:'624000362027', unit:'كرتون',
    });
    item.quantity = '8000';
    return item;
  });
}

/* ============================================================
   جسم الطلبية العربية (يُستدعى من نموذج supplier_order_ar)
   ============================================================ */
function orderArCellHTML(key, item, index, values){
  const currency = esc(values.currency || 'LYD');
  const qty = ordNum(item.quantity), price = ordNum(item.unitPrice);
  switch (key) {
    case 'index': return `${index + 1}`;
    case 'name': return `<b>${esc(item.name || '—')}</b>`;
    case 'flavor': return esc(item.flavor || '—');
    case 'image':
      return item.imageImg && /^(data:image\/|https?:\/\/)/i.test(item.imageImg)
        ? `<img class="ord-ar-img" src="${esc(item.imageImg)}" alt="${esc(item.name || 'صورة الصنف')}">`
        : '<span class="ord-ar-img-empty" title="أضف صورة الصنف من قاعدة الأصناف">📦</span>';
    case 'barcode': return item.barcode ? barcodeHTML(item.barcode) : '—';
    case 'quantity': return `<b>${esc(fnum(qty) || item.quantity || '—')}</b>`;
    case 'unit': return esc(item.unit || '—');
    case 'sku': return esc(item.sku || '—');
    case 'supplierCode': return esc(item.supplierCode || '—');
    case 'category': return esc(item.category || '—');
    case 'dimensions': return esc(item.dimensions || '—');
    case 'weight': return esc(item.weight || '—');
    case 'pack': return esc(item.pack || '—');
    case 'unitPrice': return price > 0 ? `${esc(fnum(price))} <span class="ord-ar-cur">${currency}</span>` : (item.unitPrice ? esc(item.unitPrice) : '—');
    case 'amount': return (qty > 0 && price > 0) ? `${esc(fnum(Math.round(qty * price * 100) / 100))} <span class="ord-ar-cur">${currency}</span>` : '—';
    case 'itemNotes': return esc(item.itemNotes || '—');
    default: return '—';
  }
}
function ordArGroupedFootCellsHTML(keys, totalCellsByKey, emptyClass){
  let html = '', span = 0;
  const cls = emptyClass ? ` class="${emptyClass}"` : '';
  const flush = () => { if (span > 0) { html += span > 1 ? `<td${cls} colspan="${span}"></td>` : `<td${cls}></td>`; span = 0; } };
  (keys || []).forEach(k => {
    const cell = totalCellsByKey && totalCellsByKey[k];
    if (cell) { flush(); html += cell; } else span++;
  });
  flush();
  return html;
}
function supplierOrderArBody(v, c){
  const values = v || {};
  const columns = resolveOrderArColumns(values).filter(col => col.visible);
  const rows = (Array.isArray(values.items) ? values.items : []).map(normalizeOrderArItem).filter(item => !orderArItemIsEmpty(item));
  const qtyTotal = rows.reduce((sum, x) => sum + ordNum(x.quantity), 0);
  const hasPrice = rows.some(x => ordNum(x.unitPrice) > 0);
  const amountTotal = rows.reduce((sum, x) => sum + ordNum(x.quantity) * ordNum(x.unitPrice), 0);
  const showQtyTotal = columns.some(col => col.key === 'quantity') && rows.length;
  const showAmountTotal = hasPrice && rows.length;
  const amountInTable = columns.some(col => col.key === 'amount');
  const showAmountBox = showAmountTotal && !amountInTable;
  const footTotals = {};
  if (showQtyTotal) footTotals.quantity = `<td class="ord-ar-foot-total">مجموع الكمية: <b dir="ltr">${esc(fnum(qtyTotal))}</b></td>`;
  if (showAmountTotal && amountInTable) footTotals.amount = `<td class="ord-ar-foot-total">المبلغ الإجمالي: <b dir="ltr">${esc(fnum(Math.round(amountTotal * 100) / 100))} ${esc(values.currency || 'LYD')}</b></td>`;
  const footHTML = rows.length && Object.keys(footTotals).length
    ? `<tfoot><tr>${ordArGroupedFootCellsHTML(columns.map(col => col.key), footTotals, 'ord-ar-foot-empty')}</tr></tfoot>`
    : '';

  const headHTML = columns.map(col =>
    `<th style="width:${esc(ORDER_AR_COLUMN_BY_KEY[col.key]?.width || '')}">${esc(col.label)}</th>`).join('');
  const bodyRows = rows.length ? rows.map((item, i) =>
    `<tr>${columns.map(col => `<td class="ord-ar-cell-${esc(col.key)}">${orderArCellHTML(col.key, item, i, values)}</td>`).join('')}</tr>`).join('')
    : Array.from({length:5}, () => `<tr>${columns.map(() => '<td style="height:9mm">&nbsp;</td>').join('')}</tr>`).join('');

  const terms = [];
  if (values.requestedDelivery) terms.push(`<p><b>تاريخ التسليم المطلوب:</b> ${fdate(values.requestedDelivery, 'long')}</p>`);
  if (values.deliveryPlace) terms.push(`<p><b>مكان التسليم:</b> ${esc(values.deliveryPlace)}</p>`);
  if (values.paymentTerms) terms.push(`<p><b>شروط الدفع:</b> ${esc(values.paymentTerms)}</p>`);
  if (values.notes) {
    const lines = String(values.notes).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    terms.push(`<p><b>ملاحظات وشروط:</b></p>` + (lines.length > 1
      ? `<ul class="l-list">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`
      : `<p class="indent">${esc(lines[0] || '')}</p>`));
  }

  return `
    <div class="ord-ar-title">
      <div class="ord-ar-title-main">طلبية</div>
      ${values.orderNo ? `<div class="ord-ar-no" dir="ltr">${esc(values.orderNo)}</div>` : ''}
    </div>
    <p>يرجى من سيادتكم توريد الأصناف المبينة في الجدول أدناه، وفق المواصفات والكميات المحددة، وتأكيد استلام هذه الطلبية وإشعارنا بموعد التسليم المتوقع:</p>
    <table class="ord-ar-table">
      <thead><tr>${headHTML}</tr></thead>
      <tbody>${bodyRows}</tbody>
      ${footHTML}
    </table>
    ${showAmountBox ? `<div class="ord-ar-totals">
      <span class="ord-ar-total-box ord-ar-total-amount">المبلغ الإجمالي: <b dir="ltr">${esc(fnum(Math.round(amountTotal * 100) / 100))} ${esc(values.currency || 'LYD')}</b></span>
    </div>` : ''}
    ${terms.join('')}`;
}

/* ============================================================
   محرّر بنود الطلبية في نموذج الإنشاء + تخصيص الأعمدة
   ============================================================ */
function orderArEditorCellHTML(key, item, i){
  const inp = (field, value, attrs = '', type = 'text') =>
    `<input type="${type}" data-po-field="${field}" value="${esc(value || '')}" ${attrs}>`;
  switch (key) {
    case 'index': return `${i + 1}`;
    case 'name': return inp('name', item.name, 'list="ordArNameOptions" placeholder="اسم المنتج" style="min-width:180px"');
    case 'flavor': return inp('flavor', item.flavor, 'list="ordArFlavorOptions" placeholder="النكهة" style="min-width:110px"');
    case 'image': return `<span class="ord-ar-thumb-cell">
        ${item.imageImg ? `<img class="ord-ar-row-thumb" src="${esc(item.imageImg)}" alt="">` : '<span class="ord-ar-row-thumb-empty">📦</span>'}
        <label class="btn btn-sm ord-ar-img-btn" title="رفع صورة هذا الصنف">🖼<input type="file" class="ord-ar-image-input" accept="${ARTICLE_IMAGE_ACCEPT}" style="display:none"></label>
        <input type="hidden" data-po-field="imageImg" value="${esc(item.imageImg || '')}">
      </span>`;
    case 'barcode': return inp('barcode', item.barcode, 'dir="ltr" placeholder="624000362027" style="min-width:130px"');
    case 'quantity': return `<input type="number" data-po-field="quantity" min="0" step="any" value="${esc(item.quantity || '')}" style="width:92px">`;
    case 'unit': return inp('unit', item.unit, 'list="ordArUnitOptions" style="width:92px"');
    case 'sku': return inp('sku', item.sku, 'dir="ltr" style="min-width:120px"');
    case 'supplierCode': return inp('supplierCode', item.supplierCode, 'dir="ltr" style="min-width:120px"');
    case 'category': return inp('category', item.category, 'list="articleCategoryOptions" style="min-width:110px"');
    case 'dimensions': return inp('dimensions', item.dimensions, 'placeholder="60 × 40 × 30 سم" style="min-width:140px"');
    case 'weight': return inp('weight', item.weight, 'placeholder="5 كغ" style="min-width:90px"');
    case 'pack': return inp('pack', item.pack, 'style="min-width:130px"');
    case 'unitPrice': return `<input type="number" data-po-field="unitPrice" min="0" step="any" value="${esc(item.unitPrice || '')}" style="width:105px">`;
    case 'amount': return `<span data-ord-amount>—</span>`;
    case 'itemNotes': return inp('itemNotes', item.itemNotes, 'style="min-width:130px"');
    default: return '';
  }
}
function updateOrderArEditorTotals(scope){
  if (typeof document === 'undefined') return;
  const root = scope && scope.querySelectorAll ? scope : document;
  const rows = [...root.querySelectorAll('.po-item-row')];
  if (!rows.length) return;
  let qty = 0, amt = 0;
  rows.forEach(row => {
    const q = ordNum(row.querySelector('[data-po-field="quantity"]')?.value);
    const pr = ordNum(row.querySelector('[data-po-field="unitPrice"]')?.value);
    qty += q; amt += q * pr;
  });
  root.querySelectorAll('.ord-ar-editor-qty-total').forEach(el => { el.textContent = fnum(qty); });
  root.querySelectorAll('.ord-ar-editor-amount-total').forEach(el => { el.textContent = fnum(Math.round(amt * 100) / 100); });
}
function supplierOrderArItemsHTML(values){
  const v = values || {};
  const columns = resolveOrderArColumns(v);
  const visible = columns.filter(col => col.visible);
  const items = (Array.isArray(v.items) && v.items.length ? v.items : [emptyOrderArItem()]).map(normalizeOrderArItem);
  let pool = [];
  try { pool = activeArticles(); } catch(e) { pool = []; }
  const flavors = [...new Set(pool.map(a => a.flavor).filter(Boolean))];

  const colRowsHTML = columns.map((col, idx) => `
    <div class="ord-col-row" data-ord-col-row="${esc(col.key)}">
      <label class="ord-col-check"><input type="checkbox" data-ord-col-visible="${esc(col.key)}" ${col.visible ? 'checked' : ''}> عرض</label>
      <input type="text" data-ord-col-label="${esc(col.key)}" value="${esc(col.label)}" aria-label="عنوان العمود ${esc(col.label)}">
      <span class="ord-col-move">
        <button type="button" class="btn btn-sm btn-icon" data-ord-col-move="${esc(col.key)}|-1" ${idx === 0 ? 'disabled' : ''} title="نقل لأعلى">↑</button>
        <button type="button" class="btn btn-sm btn-icon" data-ord-col-move="${esc(col.key)}|1" ${idx === columns.length - 1 ? 'disabled' : ''} title="نقل لأسفل">↓</button>
      </span>
    </div>`).join('');

  const hiddenInputs = item => ['name','flavor','barcode','quantity','unit','sku','supplierCode','category','dimensions','weight','pack','unitPrice','itemNotes','imageImg']
    .filter(f => !visible.some(col => col.key === (f === 'imageImg' ? 'image' : f)))
    .map(f => `<input type="hidden" data-po-field="${f}" value="${esc(item[f] || '')}">`).join('');

  const rowsHTML = items.map((item, i) => {
    const article = item.articleId ? articleById(item.articleId) : null;
    const options = pool.map(a => `<option value="${esc(a.id)}" ${a.id === item.articleId ? 'selected' : ''}>${esc(a.name)}${a.flavor ? ' — ' + esc(a.flavor) : ''}${a.barcode ? ' · ' + esc(a.barcode) : ''}</option>`).join('');
    return `<tr class="po-item-row" data-row-index="${i}">
      <td>
        <select data-po-field="articleId" class="ord-ar-article-select" style="min-width:190px" title="اختر صنفاً من قاعدة الأصناف">
          <option value="">— كتابة يدوية —</option>${options}
        </select>
        ${(item.sku || article?.sku) ? `<div class="small muted">${esc(item.sku || article.sku)}</div>` : ''}
        ${hiddenInputs(item)}
      </td>
      ${visible.map(col => `<td>${orderArEditorCellHTML(col.key, item, i)}</td>`).join('')}
      <td><button type="button" class="btn btn-sm btn-red" data-po-remove="${i}" title="حذف البند">✕</button></td>
    </tr>`;
  }).join('');

  const editorQtyTotal = items.reduce((sum, x) => sum + ordNum(x.quantity), 0);
  const editorAmountTotal = items.reduce((sum, x) => sum + ordNum(x.quantity) * ordNum(x.unitPrice), 0);
  const editorFootTotals = {};
  if (visible.some(col => col.key === 'quantity')) editorFootTotals.quantity = `<td class="ord-ar-editor-foot-cell"><b class="ord-ar-editor-qty-total" dir="ltr">${esc(fnum(editorQtyTotal))}</b></td>`;
  if (visible.some(col => col.key === 'amount')) editorFootTotals.amount = `<td class="ord-ar-editor-foot-cell"><b class="ord-ar-editor-amount-total" dir="ltr">${esc(fnum(Math.round(editorAmountTotal * 100) / 100))}</b></td>`;
  const footHTML = Object.keys(editorFootTotals).length
    ? `<tfoot><tr>${ordArGroupedFootCellsHTML(['__article', ...visible.map(col => col.key), '__actions'], editorFootTotals, 'ord-ar-editor-foot-empty')}</tr></tfoot>`
    : '';

  return `<div class="field span2"><label>أصناف الطلبية <span class="req">*</span> <span class="small muted">(اختر من قاعدة الأصناف لتعبئة الصورة والباركود والأبعاد تلقائياً، أو اكتب يدوياً)</span></label>
    <datalist id="ordArNameOptions">${pool.map(a => `<option value="${esc(a.name)}">`).join('')}</datalist>
    <datalist id="ordArFlavorOptions">${flavors.map(f => `<option value="${esc(f)}">`).join('')}</datalist>
    <datalist id="ordArUnitOptions">${['كرتون','حبة','كيس','علبة','زجاجة','طن','كغ','لتر','طرد'].map(u => `<option value="${u}">`).join('')}</datalist>

    <details class="ord-col-customizer">
      <summary>⚙ تخصيص أعمدة الجدول <span class="small muted">— إظهار / إخفاء، ترتيب، إعادة تسمية (تظهر في المعاينة فوراً وتُحفظ مع الطلبية)</span></summary>
      <div class="ord-col-presets">
        <button type="button" class="btn btn-sm" data-ord-col-preset="sample">مطابقة الطلبية المرفقة</button>
        <button type="button" class="btn btn-sm" data-ord-col-preset="prices">مع الأسعار والمبلغ</button>
        <button type="button" class="btn btn-sm" data-ord-col-preset="minimal">مختصر</button>
        <button type="button" class="btn btn-sm" data-ord-col-preset="all">كل الأعمدة</button>
        <button type="button" class="btn btn-sm btn-gold" data-ord-col-save-default>💾 حفظ كافتراضي لجميع الطلبيات</button>
      </div>
      <div class="ord-col-rows">${colRowsHTML}</div>
    </details>

    <div class="table-wrap"><table class="tbl ord-ar-editor-table"><thead><tr>
      <th>الصنف من القاعدة</th>${visible.map(col => `<th>${esc(col.label)}</th>`).join('')}<th></th>
    </tr></thead><tbody>${rowsHTML}</tbody>${footHTML}</table></div>

    <div class="field mt8"><label>إدراج جدول من Word أو Excel</label>
      <textarea id="ordArTablePaste" rows="3" placeholder="الصق خلايا الجدول هنا — الأعمدة: اسم المنتج، النكهة، الباركود، الكمية، الوحدة، كود الصنف… (يمكن إرفاق سطر عناوين بالعربية أو الإنجليزية)"></textarea>
      <div class="flex mt8" style="flex-wrap:wrap">
        <button type="button" class="btn btn-sm" data-ord-ar-import>إدراج الجدول الملصوق</button>
        <label class="btn btn-sm" style="margin:0">استيراد CSV<input id="ordArTableFile" type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" style="display:none"></label>
        <button type="button" class="btn btn-sm" data-po-add>+ إضافة بند يدوياً</button>
        <button type="button" class="btn btn-sm btn-gold" data-ord-ar-sample>🧾 مثال: الطلبية المرفقة (5 × 8000)</button>
        <button type="button" class="btn btn-sm btn-gold" data-ord-ar-simple-open>🗂️ إدخال مبسّط — نافذة كاملة</button>
      </div>
    </div>
    <div class="small muted mt8">تُنسخ بيانات الصنف (الاسم، النكهة، الباركود، الصورة، الأبعاد، الوزن، التغليف) من <b>قاعدة الأصناف</b> إلى الطلبية ويمكن تعديلها هنا دون المساس بالقاعدة.</div>
  </div>`;
}
function readOrderArColumnsFromDOM(root){
  if (typeof document === 'undefined') return null;
  const scope = root && root.querySelectorAll ? root : document;
  const rows = [...scope.querySelectorAll('[data-ord-col-row]')];
  if (!rows.length) return null;
  return rows.map(row => {
    const key = row.dataset.ordColRow;
    const check = row.querySelector('[data-ord-col-visible]');
    const labelInput = row.querySelector('[data-ord-col-label]');
    return {key, label: labelInput ? labelInput.value : (ORDER_AR_COLUMN_BY_KEY[key]?.label || key), visible: check ? check.checked : true};
  });
}
const ARTICLE_IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,.pdf,application/pdf';
const ARTICLE_PDF_MAX_BYTES = 10 * 1024 * 1024;
/* الصورة المحفوظة في القاعدة: JPEG مضغوط بهدف حدّ أقصى ~200 ك.ب (ملف PDF الأصلي لا يُخزَّن) */
const ARTICLE_IMAGE_MAX_BYTES = 200 * 1024;
const ARTICLE_IMAGE_MAX_DIM = 900;
function isPdfImageFile(file){
  return !!file && (file.type === 'application/pdf' || /\.pdf$/i.test(String(file.name || '')));
}
/* تحويل الصفحة الأولى من PDF إلى صورة JPEG عبر PDF.js المضمّن (نفس محرك قراءة المستندات) */
async function renderPdfFirstPageToImageDataURL(file){
  const base = (typeof DOC_IMPORT_VENDOR !== 'undefined' && DOC_IMPORT_VENDOR) ? DOC_IMPORT_VENDOR : new URL('./vendor/', location.href);
  const pdfjs = await import(new URL('pdfjs/pdf.mjs', base));
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs/pdf.worker.mjs', base).href;
  const pdf = await pdfjs.getDocument({data: new Uint8Array(await file.arrayBuffer())}).promise;
  try {
    const page = await pdf.getPage(1);
    const baseViewport = page.getViewport({scale: 1});
    const scale = Math.min(3, ARTICLE_IMAGE_MAX_DIM / Math.max(1, baseViewport.width));
    const viewport = page.getViewport({scale});
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('تعذّر تجهيز مساحة رسم صفحة PDF');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({canvasContext: context, viewport}).promise;
    return {dataUrl: canvas.toDataURL('image/jpeg', 0.88), numPages: pdf.numPages || 1};
  } finally {
    if (typeof pdf.destroy === 'function') { try { pdf.destroy(); } catch(e) {} }
  }
}
function imageDataUrlBytes(dataUrl){ const t = String(dataUrl || ''); const i = t.indexOf(','); return Math.round(((i >= 0 ? t.length - i - 1 : t.length) * 3) / 4); }
/* ضغط تدريجي: خفض الجودة ثم الأبعاد حتى الهدف (200 ك.ب تقريباً) — في المتصفح فقط، وإلا تُعاد الصورة كما هي */
async function fitImageDataURL(dataUrl){
  try {
    if (typeof document === 'undefined' || !dataUrl || imageDataUrlBytes(dataUrl) <= ARTICLE_IMAGE_MAX_BYTES) return dataUrl;
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = dataUrl; });
    const ratio = Math.min(1, ARTICLE_IMAGE_MAX_DIM / Math.max(1, img.naturalWidth || 1, img.naturalHeight || 1));
    let w = Math.max(1, Math.round((img.naturalWidth || 1) * ratio));
    let h = Math.max(1, Math.round((img.naturalHeight || 1) * ratio));
    const canvas = document.createElement('canvas');
    const draw = () => { canvas.width = w; canvas.height = h; const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('canvas'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h); };
    draw();
    let q = 0.85;
    let out = canvas.toDataURL('image/jpeg', q);
    while (imageDataUrlBytes(out) > ARTICLE_IMAGE_MAX_BYTES && q > 0.45) { q -= 0.1; out = canvas.toDataURL('image/jpeg', q); }
    while (imageDataUrlBytes(out) > ARTICLE_IMAGE_MAX_BYTES && Math.max(w, h) > 240) { w = Math.max(1, Math.round(w * 0.8)); h = Math.max(1, Math.round(h * 0.8)); draw(); out = canvas.toDataURL('image/jpeg', 0.8); }
    return imageDataUrlBytes(out) < imageDataUrlBytes(dataUrl) ? out : dataUrl;
  } catch(e) { return dataUrl; }
}
/* نتيجة موحّدة: {image, numPages, pdfName, pdfSize} — الأصل PDF لا يُعاد أبداً */
async function compressArticleImage(file){
  if (!file) throw new Error('لم يتم اختيار ملف');
  if (isPdfImageFile(file)) {
    if (file.size > ARTICLE_PDF_MAX_BYTES) throw new Error('ملف PDF كبير جداً (الحد 10 ميغابايت)');
    let rendered;
    try { rendered = await renderPdfFirstPageToImageDataURL(file); }
    catch(e) {
      console.error('PDF render failed', e);
      throw new Error('تعذّر تحويل ملف PDF إلى صورة في هذا المتصفح — افتح التطبيق عبر الخادم، أو حوّل الصفحة الأولى إلى JPG/PNG وأعد تحميلها');
    }
    /* يُحوَّل ويُضغط فقط — ملف PDF الأصلي لا يُحفظ في القاعدة (يبقى على جهاز المستخدم) */
    return {
      image: await fitImageDataURL(rendered.dataUrl),
      numPages: rendered.numPages || 1,
      pdfName: file.name || 'image.pdf',
      pdfSize: file.size || 0,
    };
  }
  if (file.size > 10 * 1024 * 1024) throw new Error('صورة كبيرة جداً (الحد 10 ميغابايت)');
  if (typeof readImageFile === 'function') {
    try { return {image: await fitImageDataURL(await readImageFile(file, {maxW: 800})), numPages: 1, pdfName: '', pdfSize: 0}; }
    catch(e) { /* fallback ci-dessous */ }
  }
  return {image: await fitImageDataURL(await fileToDataURL(file)), numPages: 1, pdfName: '', pdfSize: 0};
}
function bindSupplierOrderArComposer(){
  const form = typeof $ === 'function' ? $('#letterForm') : null;
  if (!form) return;
  const refreshWith = mutate => {
    if (typeof currentValues !== 'function') return;
    const v = currentValues();
    if (mutate) mutate(v);
    composerState.values = v;
    if (typeof render === 'function') render('new');
  };
  $$('[data-ord-col-visible]', form).forEach(el => el.onchange = () => refreshWith());
  $$('[data-ord-col-label]', form).forEach(el => el.onchange = () => refreshWith());
  $$('[data-ord-col-move]', form).forEach(btn => btn.onclick = () => {
    const [key, deltaRaw] = String(btn.dataset.ordColMove).split('|');
    const delta = Number(deltaRaw);
    refreshWith(v => {
      const cols = resolveOrderArColumns(v);
      const idx = cols.findIndex(c => c.key === key);
      const next = idx + delta;
      if (idx < 0 || next < 0 || next >= cols.length) return;
      [cols[idx], cols[next]] = [cols[next], cols[idx]];
      v.columns = cols;
    });
  });
  $$('[data-ord-col-preset]', form).forEach(btn => btn.onclick = () =>
    refreshWith(v => { v.columns = orderArPresetColumns(btn.dataset.ordColPreset); }));
  const saveDefault = $('[data-ord-col-save-default]', form);
  if (saveDefault) saveDefault.onclick = async () => {
    const cols = readOrderArColumnsFromDOM(form) || resolveOrderArColumns(currentValues());
    try {
      await persistSettings({supplierOrderColumns: cols});
      toast('حُفظت أعمدة الجدول كافتراضي لجميع طلبيات الموردين');
    } catch(e) { toast('تعذّر حفظ التخصيص الافتراضي', 'err'); }
  };

  $$('.ord-ar-article-select', form).forEach(sel => sel.onchange = () => {
    const row = sel.closest('tr');
    const idx = row ? Number(row.dataset.rowIndex) : -1;
    const article = articleById(sel.value);
    if (!article || idx < 0) return;
    refreshWith(v => {
      const items = (Array.isArray(v.items) ? v.items : []).map(normalizeOrderArItem);
      const current = items[idx] || emptyOrderArItem();
      items[idx] = articleToOrderItem(article, {
        quantity: current.quantity, unitPrice: current.unitPrice, itemNotes: current.itemNotes,
      });
      v.items = items;
      if (!String(v.supplierName || '').trim() && article.defaultSupplier) v.supplierName = article.defaultSupplier;
    });
    if (typeof toast === 'function') toast('تمت تعبئة الصنف من قاعدة الأصناف');
  });

  form.addEventListener('change', async event => {
    const input = event.target;
    if (!input || !input.classList || !input.classList.contains('ord-ar-image-input')) return;
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    const row = input.closest('tr');
    try {
      const result = await compressArticleImage(file);
      const dataUrl = result.image;
      const hidden = row && row.querySelector('[data-po-field="imageImg"]');
      if (hidden) hidden.value = dataUrl;
      const cell = row && row.querySelector('.ord-ar-thumb-cell');
      if (cell) cell.innerHTML = `<img class="ord-ar-row-thumb" src="${esc(dataUrl)}" alt="">
        <label class="btn btn-sm ord-ar-img-btn" title="استبدال الصورة">🖼<input type="file" class="ord-ar-image-input" accept="${ARTICLE_IMAGE_ACCEPT}" style="display:none"></label>
        <input type="hidden" data-po-field="imageImg" value="${esc(dataUrl)}">`;
      if (typeof updatePreview === 'function') updatePreview();
      if (typeof toast === 'function' && result.pdfName) toast(`تم تحويل الصفحة الأولى من ملف PDF (${result.numPages} صفحة) إلى صورة مضغوطة`);
    } catch(e) { if (typeof toast === 'function') toast(e.message || 'تعذّر قراءة الصورة', 'err'); }
  });

  const simpleBtn = $('[data-ord-ar-simple-open]', form);
  if (simpleBtn) simpleBtn.onclick = () => openSupplierOrderArSimple();
  const sampleBtn = $('[data-ord-ar-sample]', form);
  if (sampleBtn) sampleBtn.onclick = () => refreshWith(v => {
    v.items = orderArSampleItems();
    if (!String(v.supplierName || '').trim()) v.supplierName = 'شركة الأرباح للطباعة والصناعة';
    if (!String(v.orderNo || '').trim()) v.orderNo = '202607';
    if (!String(v.currency || '').trim()) v.currency = 'LYD';
    v.columns = orderArPresetColumns('sample');
  });
  const importBtn = $('[data-ord-ar-import]', form);
  if (importBtn) importBtn.onclick = () => importSupplierOrderArTable($('#ordArTablePaste')?.value || '');
  const fileInput = $('#ordArTableFile');
  if (fileInput) fileInput.onchange = () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { toast('حجم ملف CSV يتجاوز 2 ميغابايت', 'err'); fileInput.value = ''; return; }
    const reader = new FileReader();
    reader.onload = () => importSupplierOrderArTable(String(reader.result || ''));
    reader.onerror = () => toast('تعذّرت قراءة ملف CSV', 'err');
    reader.readAsText(file);
    fileInput.value = '';
  };
  form.addEventListener('input', event => {
    const field = event.target && event.target.dataset ? event.target.dataset.poField : '';
    if (field !== 'quantity' && field !== 'unitPrice') return;
    const row = event.target.closest('tr');
    if (!row) return;
    const qty = ordNum(row.querySelector('[data-po-field="quantity"]')?.value);
    const price = ordNum(row.querySelector('[data-po-field="unitPrice"]')?.value);
    const amountEl = row.querySelector('[data-ord-amount]');
    if (amountEl) amountEl.textContent = (qty > 0 && price > 0) ? fnum(Math.round(qty * price * 100) / 100) : '—';
    updateOrderArEditorTotals(form);
  });
}

/* ---------- نافذة الإدخال المبسّط (شاشة كاملة): رأس الطلبية + جدول الأصناف ---------- */
function openSupplierOrderArSimple(){
  if (typeof document === 'undefined' || typeof currentValues !== 'function') return;
  const tpl = (typeof TPL_BY_ID !== 'undefined' && TPL_BY_ID.supplier_order_ar) || null;
  if (!tpl || document.getElementById('ordArSimpleBg')) return;
  let state = {};
  try { state = JSON.parse(JSON.stringify(currentValues() || {})); } catch(e) { state = {...(currentValues() || {})}; }
  const headerFields = tpl.fields.filter(f => f.k !== 'notes');
  const notesField = tpl.fields.find(f => f.k === 'notes');
  const bg = document.createElement('div');
  bg.className = 'modal-bg ord-ar-simple-bg';
  bg.id = 'ordArSimpleBg';
  bg.innerHTML = `<div class="modal ord-ar-simple-modal">
    <div class="modal-h"><h3>🧾 طلبية مورد — إدخال مبسّط</h3><div class="spacer"></div><span class="small muted">الرأس في الأعلى والجدول كاملاً في الأسفل — التعديل هنا يُطبَّق على النموذج</span><button type="button" class="btn btn-sm btn-icon" data-simple-cancel title="إغلاق دون تطبيق">✕</button></div>
    <div class="modal-b">
      <form id="ordArSimpleForm" class="ord-ar-simple-grid" onsubmit="return false">
        ${headerFields.map(f => fieldHTML(f, state[f.k] ?? '')).join('')}
      </form>
      ${notesField ? `<details class="ord-ar-simple-notes"><summary>📝 ملاحظات وشروط الطلبية</summary><div id="ordArSimpleNotes">${fieldHTML(notesField, state[notesField.k] ?? '')}</div></details>` : ''}
      <div id="ordArSimpleItems">${supplierOrderArItemsHTML(state)}</div>
    </div>
    <div class="modal-f">
      <div class="spacer"></div>
      <button type="button" class="btn btn-sm" data-simple-cancel>إلغاء</button>
      <button type="button" class="btn" data-simple-apply>✓ تطبيق في النموذج</button>
      <button type="button" class="btn btn-gold" data-simple-save>💾 حفظ وأرشفة</button>
    </div>
  </div>`;
  document.body.appendChild(bg);
  bg.classList.add('open');

  const formEl = bg.querySelector('#ordArSimpleForm');
  const supInput = formEl && formEl.querySelector('[name="supplierName"]');
  if (supInput && typeof supplierNames === 'function') {
    supInput.setAttribute('list', 'ordArSimpleSuppliers');
    const dl = document.createElement('datalist'); dl.id = 'ordArSimpleSuppliers';
    dl.innerHTML = supplierNames().map(n => `<option value="${esc(n)}">`).join('');
    formEl.appendChild(dl);
  }

  const readModal = () => {
    const v = {...state};
    if (formEl) $$('input,select,textarea', formEl).forEach(el => { if (el.name) v[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
    const notesInput = bg.querySelector('#ordArSimpleNotes [name="notes"]');
    if (notesInput) v.notes = notesInput.value;
    v.items = $$('.po-item-row', bg).map(row => normalizeOrderArItem(Object.fromEntries($$('[data-po-field]', row).map(el => [el.dataset.poField, el.value]))));
    const cols = readOrderArColumnsFromDOM(bg);
    if (cols) v.columns = normalizeOrderArColumns(cols);
    return v;
  };
  const updateTotal = () => updateOrderArEditorTotals(bg);
  const rerenderItems = () => {
    state = readModal();
    bg.querySelector('#ordArSimpleItems').innerHTML = supplierOrderArItemsHTML(state);
    bindModalItems();
    updateTotal();
  };
  const importIntoModal = text => {
    const items = parseSupplierOrderArTableText(text);
    if (!items.length) { toast('لم يتم العثور على صفوف في الجدول', 'err'); return; }
    state = readModal(); state.items = items; rerenderItems();
    toast(`تم إدراج ${items.length} بنداً`);
  };
  function bindModalItems(){
    $$('[data-ord-ar-simple-open]', bg).forEach(b => b.remove());
    $$('[data-po-add]', bg).forEach(btn => btn.onclick = () => { state = readModal(); state.items = [...(state.items || []), emptyOrderArItem()]; rerenderItems(); });
    $$('[data-po-remove]', bg).forEach(btn => btn.onclick = () => {
      state = readModal();
      const items = (state.items || []).map(normalizeOrderArItem);
      if (items.length <= 1) state.items = [emptyOrderArItem()];
      else { items.splice(Number(btn.dataset.poRemove), 1); state.items = items; }
      rerenderItems();
    });
    $$('.ord-ar-article-select', bg).forEach(sel => sel.onchange = () => {
      const row = sel.closest('tr'); const idx = row ? Number(row.dataset.rowIndex) : -1;
      const article = articleById(sel.value);
      if (!article || idx < 0) return;
      state = readModal();
      const items = (state.items || []).map(normalizeOrderArItem);
      const current = items[idx] || emptyOrderArItem();
      items[idx] = articleToOrderItem(article, {quantity: current.quantity, unitPrice: current.unitPrice, itemNotes: current.itemNotes});
      state.items = items;
      if (!String(state.supplierName || '').trim() && article.defaultSupplier) {
        state.supplierName = article.defaultSupplier;
        const sup = formEl && formEl.querySelector('[name="supplierName"]'); if (sup) sup.value = article.defaultSupplier;
      }
      rerenderItems();
      toast('تمت تعبئة الصنف من قاعدة الأصناف');
    });
    $$('[data-ord-col-visible]', bg).forEach(el => el.onchange = () => rerenderItems());
    $$('[data-ord-col-label]', bg).forEach(el => el.onchange = () => rerenderItems());
    $$('[data-ord-col-move]', bg).forEach(btn => btn.onclick = () => {
      const [key, deltaRaw] = String(btn.dataset.ordColMove).split('|');
      const delta = Number(deltaRaw);
      state = readModal();
      const cols = resolveOrderArColumns(state);
      const idx = cols.findIndex(c => c.key === key); const next = idx + delta;
      if (idx < 0 || next < 0 || next >= cols.length) return;
      [cols[idx], cols[next]] = [cols[next], cols[idx]];
      state.columns = cols; rerenderItems();
    });
    $$('[data-ord-col-preset]', bg).forEach(btn => btn.onclick = () => { state = readModal(); state.columns = orderArPresetColumns(btn.dataset.ordColPreset); rerenderItems(); });
    const saveDefault = bg.querySelector('[data-ord-col-save-default]');
    if (saveDefault) saveDefault.onclick = async () => {
      const cols = readModal().columns;
      try { await persistSettings({supplierOrderColumns: cols}); toast('حُفظت أعمدة الجدول كافتراضي لجميع طلبيات الموردين'); }
      catch(e) { toast('تعذّر حفظ التخصيص الافتراضي', 'err'); }
    };
    const sampleBtn = bg.querySelector('[data-ord-ar-sample]');
    if (sampleBtn) sampleBtn.onclick = () => {
      state = readModal();
      state.items = orderArSampleItems();
      if (!String(state.supplierName || '').trim()) state.supplierName = 'شركة الأرباح للطباعة والصناعة';
      if (!String(state.orderNo || '').trim()) state.orderNo = '202607';
      if (!String(state.currency || '').trim()) state.currency = 'LYD';
      state.columns = orderArPresetColumns('sample');
      ['supplierName','orderNo','currency'].forEach(k => { const inp = formEl && formEl.querySelector(`[name="${k}"]`); if (inp) inp.value = state[k] || ''; });
      rerenderItems();
    };
    const importBtn = bg.querySelector('[data-ord-ar-import]');
    if (importBtn) importBtn.onclick = () => importIntoModal(bg.querySelector('#ordArTablePaste')?.value || '');
    const fileInput = bg.querySelector('#ordArTableFile');
    if (fileInput) fileInput.onchange = () => {
      const file = fileInput.files && fileInput.files[0]; if (!file) return;
      if (file.size > 2 * 1024 * 1024) { toast('حجم ملف CSV يتجاوز 2 ميغابايت', 'err'); fileInput.value = ''; return; }
      const reader = new FileReader();
      reader.onload = () => importIntoModal(String(reader.result || ''));
      reader.onerror = () => toast('تعذّرت قراءة ملف CSV', 'err');
      reader.readAsText(file); fileInput.value = '';
    };
  }
  bg.addEventListener('change', async event => {
    const input = event.target;
    if (!input || !input.classList || !input.classList.contains('ord-ar-image-input')) return;
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    const row = input.closest('tr');
    try {
      const result = await compressArticleImage(file);
      const dataUrl = result.image;
      const hidden = row && row.querySelector('[data-po-field="imageImg"]');
      if (hidden) hidden.value = dataUrl;
      const cell = row && row.querySelector('.ord-ar-thumb-cell');
      if (cell) cell.innerHTML = `<img class="ord-ar-row-thumb" src="${esc(dataUrl)}" alt="">
        <label class="btn btn-sm ord-ar-img-btn" title="استبدال الصورة">🖼<input type="file" class="ord-ar-image-input" accept="${ARTICLE_IMAGE_ACCEPT}" style="display:none"></label>
        <input type="hidden" data-po-field="imageImg" value="${esc(dataUrl)}">`;
      if (result.pdfName) toast(`تم تحويل الصفحة الأولى من ملف PDF (${result.numPages} صفحة) إلى صورة مضغوطة`);
    } catch(e) { toast(e.message || 'تعذّر قراءة الصورة', 'err'); }
  });
  bg.addEventListener('input', event => {
    const field = event.target && event.target.dataset ? event.target.dataset.poField : '';
    const row = event.target && event.target.closest ? event.target.closest('tr') : null;
    if (!row) return;
    if (field === 'quantity' || field === 'unitPrice') {
      const amountEl = row.querySelector('[data-ord-amount]');
      if (amountEl) {
        const qty = ordNum(row.querySelector('[data-po-field="quantity"]')?.value);
        const price = ordNum(row.querySelector('[data-po-field="unitPrice"]')?.value);
        amountEl.textContent = (qty > 0 && price > 0) ? fnum(Math.round(qty * price * 100) / 100) : '—';
      }
    }
    updateTotal();
  });
  const closeModal = () => { bg.classList.remove('open'); bg.remove(); };
  const applyToComposer = save => {
    state = readModal();
    if (state.items && state.items.length) state.items = state.items.map(normalizeOrderArItem);
    composerState.values = state;
    closeModal();
    if (typeof render === 'function') render('new');
    if (save && typeof saveLetter === 'function') saveLetter('archived');
    else toast('طُبِّقت التعديلات على النموذج');
  };
  $$('[data-simple-cancel]', bg).forEach(btn => btn.onclick = closeModal);
  const applyBtn = bg.querySelector('[data-simple-apply]'); if (applyBtn) applyBtn.onclick = () => applyToComposer(false);
  const saveBtn = bg.querySelector('[data-simple-save]'); if (saveBtn) saveBtn.onclick = () => applyToComposer(true);
  bg.addEventListener('click', event => { if (event.target === bg) closeModal(); });
  bindModalItems();
  updateTotal();
}

/* ---------- استيراد جدول بنود من Word / Excel / CSV ---------- */
function parseDelimitedText(text){
  const lines = String(text || '').split(/\r?\n/).filter(line => line.trim() !== '');
  if (!lines.length) return {headers:[], rows:[], hasHeader:false};
  const first = lines[0];
  const delimiter = first.includes('\t') ? '\t' : (first.includes(';') && !first.includes(',') ? ';' : ',');
  const parseLine = line => {
    const cells = []; let value = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { if (quoted && line[i + 1] === '"') { value += '"'; i++; } else quoted = !quoted; }
      else if (ch === delimiter && !quoted) { cells.push(value.trim()); value = ''; }
      else value += ch;
    }
    cells.push(value.trim());
    return cells;
  };
  const matrix = lines.map(parseLine);
  const headerProbe = matrix[0].join(' ').toLowerCase();
  const hasHeader = /(اسم المنتج|الصنف|نكهة|باركود|الكمية|الوحدة|كود|أبعاد|وزن|سعر|product|barcode|quantity|flavor|sku|description)/i.test(headerProbe);
  return {headers: hasHeader ? matrix[0] : [], rows: hasHeader ? matrix.slice(1) : matrix, hasHeader};
}
function headerIndex(headers, pattern){
  return headers.findIndex(h => pattern.test(String(h || '')));
}
function parseSupplierOrderArTableText(text){
  const {headers, rows, hasHeader} = parseDelimitedText(text);
  let map;
  if (hasHeader) {
    map = {
      name: headerIndex(headers, /اسم المنتج|اسم الصنف|المنتج|^الصنف$|product|description|item/i),
      flavor: headerIndex(headers, /نكهة|flavor|flavour|variant/i),
      barcode: headerIndex(headers, /باركود|barcode|ean|upc/i),
      quantity: headerIndex(headers, /الكمية|quantity|qty|عدد/i),
      unit: headerIndex(headers, /الوحدة|^unit$/i),
      sku: headerIndex(headers, /كود الصنف|الرمز الداخلي|sku|رمز الصنف/i),
      supplierCode: headerIndex(headers, /كود المورد|supplier code/i),
      category: headerIndex(headers, /تصنيف|فئة|category/i),
      dimensions: headerIndex(headers, /أبعاد|dimensions|dimension/i),
      weight: headerIndex(headers, /وزن|weight/i),
      pack: headerIndex(headers, /تغليف|تعبئة|pack/i),
      unitPrice: headerIndex(headers, /سعر|price|prix/i),
      itemNotes: headerIndex(headers, /ملاحظ|notes/i),
    };
  } else {
    map = {name:0, flavor:1, barcode:2, quantity:3, unit:4, sku:5, supplierCode:6, category:7, dimensions:8, weight:9, pack:10, unitPrice:11, itemNotes:12};
  }
  const cell = (cells, key) => (map[key] >= 0 && cells[map[key]] !== undefined) ? String(cells[map[key]] || '').trim() : '';
  return rows.map(cells => {
    let item = emptyOrderArItem({
      name: cell(cells, 'name'), flavor: cell(cells, 'flavor'), barcode: cell(cells, 'barcode'),
      quantity: toLatinDigits(cell(cells, 'quantity')), unit: cell(cells, 'unit'),
      sku: cell(cells, 'sku'), supplierCode: cell(cells, 'supplierCode'), category: cell(cells, 'category'),
      dimensions: cell(cells, 'dimensions'), weight: cell(cells, 'weight'), pack: cell(cells, 'pack'),
      unitPrice: toLatinDigits(cell(cells, 'unitPrice')), itemNotes: cell(cells, 'itemNotes'),
    });
    if (orderArItemIsEmpty(item)) return null;
    const article = matchArticleForOrderItem(item);
    if (article) {
      const fromArticle = articleToOrderItem(article, {quantity: item.quantity, unitPrice: item.unitPrice, itemNotes: item.itemNotes});
      item = {...fromArticle,
        name: item.name || fromArticle.name, flavor: item.flavor || fromArticle.flavor,
        barcode: item.barcode || fromArticle.barcode, sku: item.sku || fromArticle.sku,
        dimensions: item.dimensions || fromArticle.dimensions, weight: item.weight || fromArticle.weight,
        pack: item.pack || fromArticle.pack, category: item.category || fromArticle.category,
        supplierCode: item.supplierCode || fromArticle.supplierCode, unit: item.unit || fromArticle.unit,
      };
    }
    return item;
  }).filter(Boolean);
}
function importSupplierOrderArTable(text){
  const items = parseSupplierOrderArTableText(text);
  if (!items.length) { toast('لم يتم العثور على صفوف في الجدول', 'err'); return; }
  const v = currentValues();
  v.items = items;
  composerState.values = v;
  render('new');
  toast(`تم إدراج ${items.length} بنداً`);
}

/* ============================================================
   قاعدة الأصناف — شاشة القائمة
   ============================================================ */
let articleUI = {q:'', company:'active', category:''};
function articleSearchText(a){
  return [a.name, a.nameEn, a.flavor, a.brand, a.category, a.sku, a.barcode, a.supplierCode, a.defaultSupplier, a.pack]
    .map(x => normalizeArText(x)).join(' ');
}
function filteredArticles(){
  let list = [];
  try { list = Array.isArray(DB.articles) ? DB.articles : []; } catch(e) { list = []; }
  const coId = articleUI.company === 'active'
    ? (typeof DB !== 'undefined' && DB.settings ? DB.settings.activeCompany : null)
    : (articleUI.company === 'all' ? null : articleUI.company);
  let out = coId ? list.filter(a => !a.companyId || a.companyId === coId) : [...list];
  if (articleUI.category) out = out.filter(a => a.category === articleUI.category);
  const q = normalizeArText(articleUI.q);
  const qDigits = toLatinDigits(articleUI.q).replace(/[^\w]/g, '');
  if (q) out = out.filter(a =>
    articleSearchText(a).includes(q) ||
    (qDigits && barcodeClean(a.barcode).includes(qDigits)) ||
    (qDigits && normalizeArText(a.sku).includes(qDigits.toLowerCase())));
  return out.sort((x, y) =>
    String(x.name || '').localeCompare(String(y.name || ''), 'ar') ||
    String(x.flavor || '').localeCompare(String(y.flavor || ''), 'ar'));
}
function articleDimensionsCell(a){
  const dims = articleDimensionsText(a), weight = articleWeightText(a), vol = articleVolumeText(a);
  if (!dims && !weight && !vol) return '<span class="muted">—</span>';
  return [dims, weight, vol].filter(Boolean).map(x => `<div>${esc(x)}</div>`).join('');
}
function articlesTableHTML(list){
  if (!list.length) return `<div class="empty"><span class="big">🏷️</span>لا توجد أصناف مطابقة — أضف صنفاً جديداً أو عدّل كلمات البحث والفلاتر</div>`;
  return `<div class="table-wrap"><table class="tbl articles-table">
    <thead><tr><th>الصورة</th><th>الصنف</th><th>كود الصنف</th><th>الباركود</th><th>التصنيف / الوحدة</th><th>الأبعاد والوزن</th><th>المورد الافتراضي / السعر</th><th>الحالة</th><th style="text-align:left">إجراءات</th></tr></thead>
    <tbody>${list.map(a => `<tr>
      <td>${a.imageImg ? `<img class="article-thumb" src="${esc(a.imageImg)}" alt="${esc(a.name || '')}">` : '<span class="article-thumb-empty">📦</span>'}</td>
      <td><b>${esc(a.name || '—')}</b>
        ${a.flavor ? `<div class="small"><span class="badge gold">${esc(a.flavor)}</span></div>` : ''}
        ${a.brand ? `<div class="small muted">${esc(a.brand)}</div>` : ''}
        ${a.nameEn ? `<div class="small muted" dir="ltr" style="text-align:right">${esc(a.nameEn)}</div>` : ''}
      </td>
      <td class="small" dir="ltr" style="text-align:right">${esc(a.sku || '—')}${a.supplierCode ? `<div class="muted">المورد: ${esc(a.supplierCode)}</div>` : ''}</td>
      <td class="article-barcode-cell">${a.barcode ? barcodeHTML(a.barcode) : '<span class="muted">—</span>'}</td>
      <td class="small">${esc(a.category || '—')}<div class="muted">${esc(a.unit || '')}${a.pack ? ' · ' + esc(a.pack) : ''}</div></td>
      <td class="small">${articleDimensionsCell(a)}</td>
      <td class="small">${esc(a.defaultSupplier || '—')}${a.unitPrice ? `<div class="muted">${esc(fnum(a.unitPrice))} ${esc(a.priceCurrency || 'LYD')}</div>` : ''}</td>
      <td>${a.active === false ? '<span class="badge red">غير نشط</span>' : '<span class="badge green">نشط</span>'}
        ${a.companyId ? `<div class="small muted">${esc((typeof companyById === 'function' ? companyById(a.companyId) : {short:a.companyId})?.short || '')}</div>` : ''}</td>
      <td><div class="row-actions">
        <button class="btn btn-sm btn-primary" data-article-order="${esc(a.id)}" title="إنشاء طلبية بهذا الصنف">🧾 طلبية</button>
        <button class="btn btn-sm btn-icon" data-article-edit="${esc(a.id)}" title="تعديل">✏️</button>
        <button class="btn btn-sm btn-icon" data-article-del="${esc(a.id)}" title="حذف">🗑</button>
      </div></td></tr>`).join('')}
    </tbody></table></div>`;
}
function viewArticles(){
  let all = [];
  try { all = Array.isArray(DB.articles) ? DB.articles : []; } catch(e) { all = []; }
  const list = filteredArticles();
  const categories = [...new Set(all.map(a => a.category).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'ar'));
  const withBarcode = all.filter(a => a.barcode).length;
  const withImage = all.filter(a => a.imageImg).length;
  const companies = (typeof DB !== 'undefined' && DB.companies) ? DB.companies : [];
  return `
  <div class="stats" style="margin-bottom:14px">
    <div class="stat"><div class="ico">🏷️</div><div><div class="v">${all.length}</div><div class="l">صنف في القاعدة</div></div></div>
    <div class="stat green"><div class="ico">▦</div><div><div class="v">${withBarcode}</div><div class="l">بباركود</div></div></div>
    <div class="stat gold"><div class="ico">🖼️</div><div><div class="v">${withImage}</div><div class="l">بصورة</div></div></div>
    <div class="stat red"><div class="ico">📐</div><div><div class="v">${all.filter(a => articleDimensionsText(a)).length}</div><div class="l">بأبعاد مسجلة</div></div></div>
  </div>
  <div class="card pad0">
    <div style="padding:16px 18px 0">
      <div class="toolbar">
        <div class="search"><span class="mg">🔍</span><input id="artq" placeholder="بحث بالاسم، النكهة، الباركود، كود الصنف..." value="${esc(articleUI.q)}"></div>
        <select id="artCompany" title="الشركة">
          <option value="active" ${articleUI.company === 'active' ? 'selected' : ''}>الشركة النشطة</option>
          <option value="all" ${articleUI.company === 'all' ? 'selected' : ''}>كل الشركات</option>
          ${companies.map(c => `<option value="${esc(c.id)}" ${articleUI.company === c.id ? 'selected' : ''}>${esc(c.short)}</option>`).join('')}
        </select>
        <select id="artCategory" title="التصنيف">
          <option value="">كل التصنيفات</option>
          ${categories.map(cat => `<option value="${esc(cat)}" ${articleUI.category === cat ? 'selected' : ''}>${esc(cat)}</option>`).join('')}
        </select>
        <button class="btn btn-primary" data-act="article-new">+ صنف جديد</button>
        <button class="btn btn-sm" data-act="article-export">⬇ تصدير CSV</button>
        <label class="btn btn-sm" style="margin:0">⬆ استيراد CSV<input id="articleCsvFile" type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" style="display:none"></label>
      </div>
      <div class="alert info">تُغذّي هذه القاعدة <b>طلبية المورد</b> تلقائياً: الاسم، النكهة، الباركود (مع رسم الشريط)، الصورة، الأبعاد والوزن، التغليف والسعر الافتراضي. جرّب زر <b>«🧾 طلبية»</b> في أي صنف.</div>
      <div class="small muted" style="margin-bottom:8px">${list.length} صنف معروض من أصل ${all.length}</div>
    </div>
    <div id="articlesTable">${articlesTableHTML(list)}</div>
  </div>`;
}
function startOrderFromArticle(article){
  if (!article) return;
  if (typeof freshComposer === 'function') freshComposer('supplier_order_ar');
  const v = composerState.values || {};
  v.items = [articleToOrderItem(article)];
  if (!String(v.supplierName || '').trim() && article.defaultSupplier) v.supplierName = article.defaultSupplier;
  if (article.priceCurrency) v.currency = article.priceCurrency;
  composerState.values = v;
  go('new');
  toast('تم إنشاء طلبية جديدة بالصنف المختار — أكمل الكمية والمورد');
}
function bindArticleRows(){
  $$('[data-article-edit]').forEach(b => b.onclick = () => articleModal(articleById(b.dataset.articleEdit)));
  $$('[data-article-order]').forEach(b => b.onclick = () => startOrderFromArticle(articleById(b.dataset.articleOrder)));
  $$('[data-article-del]').forEach(b => b.onclick = async () => {
    const a = articleById(b.dataset.articleDel);
    if (!a) return;
    if (!confirm(`حذف الصنف «${a.name || ''}» من القاعدة؟ لن تتأثر الطلبيات السابقة المحفوظة.`)) return;
    DB.articles = (DB.articles || []).filter(x => x.id !== a.id);
    try { await persistDelete('article', a.id); }
    catch(e) { DB.articles.push(a); toast('تعذّر حذف الصنف على الخادم', 'err'); return; }
    render('articles');
    toast('تم حذف الصنف');
  });
}
function bindArticles(){
  const q = $('#artq');
  if (q) q.oninput = () => { articleUI.q = q.value; const box = $('#articlesTable'); if (box) box.innerHTML = articlesTableHTML(filteredArticles()); bindArticleRows(); };
  const co = $('#artCompany');
  if (co) co.onchange = () => { articleUI.company = co.value; render('articles'); };
  const cat = $('#artCategory');
  if (cat) cat.onchange = () => { articleUI.category = cat.value; render('articles'); };
  bindArticleRows();
  const nb = $('[data-act="article-new"]');
  if (nb) nb.onclick = () => articleModal(null);
  const ex = $('[data-act="article-export"]');
  if (ex) ex.onclick = () => exportArticlesCSV(filteredArticles());
  const fileInput = $('#articleCsvFile');
  if (fileInput) fileInput.onchange = async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) { toast('حجم ملف CSV يتجاوز 4 ميغابايت', 'err'); return; }
    try {
      const text = await file.text();
      const count = await importArticlesCSV(text);
      toast(`تم استيراد / تحديث ${count} صنف`);
      render('articles');
    } catch(e) { console.error(e); toast('تعذّر استيراد ملف الأصناف', 'err'); }
  };
}

/* ---------- نافذة إضافة / تعديل صنف ---------- */
function articleModal(existing){
  const isExisting = Boolean(existing && existing.id);
  const a = existing || {
    id:'', companyId: (typeof DB !== 'undefined' && DB.settings) ? DB.settings.activeCompany : 'ais',
    active:true, sku:'', barcode:'', supplierCode:'', name:'', nameEn:'', flavor:'', brand:'',
    category:'', unit:'كرتون', pack:'', unitsPerPack:'', dimLength:'', dimWidth:'', dimHeight:'',
    dimUnit:'cm', weight:'', weightUnit:'kg', imageImg:'', defaultSupplier:'',
    unitPrice:'', priceCurrency:'LYD', notes:'',
  };
  let pendingImage = a.imageImg || '';
  let pendingPdf = a.imagePdfName ? {fileName: a.imagePdfName, size: Number(a.imagePdfSize) || 0, numPages: Number(a.imagePdfPages) || 1} : null;
  const categories = [...new Set((DB.articles || []).map(x => x.category).filter(Boolean))];
  const suppliers = (typeof supplierNames === 'function') ? supplierNames() : [];
  const companies = (typeof DB !== 'undefined' && DB.companies) ? DB.companies : [];
  const bg = $('#modalBg');
  bg.innerHTML = `<div class="modal" style="max-width:880px">
    <div class="modal-h"><h3>${isExisting ? 'تعديل صنف' : 'إضافة صنف جديد إلى القاعدة'}</h3><div class="spacer"></div><button class="btn btn-sm" data-close>✕</button></div>
    <div class="modal-b">
      <form id="articleForm" class="grid2">
        <div class="field span2 article-sec-title">التعريف بالصنف</div>
        <div class="field span2"><label>اسم المنتج <span class="req">*</span></label><input name="name" value="${esc(a.name)}" required placeholder="مثال: كرتون شيبس الأبطال حجم كبير"></div>
        <div class="field"><label>النكهة / المتغيّر</label><input name="flavor" value="${esc(a.flavor)}" list="artFlavorOptions" placeholder="مشاوي، بيتزا، جبنة…"></div>
        <div class="field"><label>الاسم بالإنجليزية</label><input name="nameEn" value="${esc(a.nameEn)}" dir="ltr"></div>
        <div class="field"><label>العلامة / التشكيلة</label><input name="brand" value="${esc(a.brand)}" placeholder="شيبس الأبطال"></div>
        <div class="field"><label>التصنيف</label><input name="category" value="${esc(a.category)}" list="articleCategoryOptions" placeholder="شيبس، مشروبات، تعبئة…"></div>
        <datalist id="artFlavorOptions">${[...new Set((DB.articles || []).map(x => x.flavor).filter(Boolean))].map(f => `<option value="${esc(f)}">`).join('')}</datalist>
        <datalist id="articleCategoryOptions">${categories.map(cat => `<option value="${esc(cat)}">`).join('')}</datalist>

        <div class="field span2 article-sec-title">الترميز والباركود</div>
        <div class="field"><label>كود الصنف الداخلي (SKU)</label><input name="sku" value="${esc(a.sku)}" dir="ltr" placeholder="AIS-CHIP-BIG-01"></div>
        <div class="field"><label>الباركود (EAN / Code 39)</label>
          <input name="barcode" id="artBarcodeInput" value="${esc(a.barcode)}" dir="ltr" placeholder="624000362027">
          <div id="artBarcodePreview" class="article-barcode-preview">${a.barcode ? barcodeHTML(a.barcode) : '<span class="small muted">يظهر رسم الباركود هنا أثناء الكتابة</span>'}</div>
        </div>
        <div class="field"><label>كود المورد لدى المورّد (إن وُجد)</label><input name="supplierCode" value="${esc(a.supplierCode)}" dir="ltr"></div>
        <div class="field"><label>الشركة</label>
          <select name="companyId">${companies.map(c => `<option value="${esc(c.id)}" ${c.id === (a.companyId || DB.settings.activeCompany) ? 'selected' : ''}>${esc(c.short)}</option>`).join('')}</select>
        </div>

        <div class="field span2 article-sec-title">الصورة والتغليف</div>
        <div class="field span2">
          <label>صورة المنتج</label>
          <div class="flex" style="align-items:flex-start;flex-wrap:wrap">
            <span id="artImagePreview">${pendingImage ? `<img class="article-modal-img" src="${esc(pendingImage)}" alt="">` : '<span class="article-thumb-empty big">📦</span>'}</span>
            <span>
              <label class="btn btn-sm" style="margin:0">🖼 رفع صورة<input id="artImageInput" type="file" accept="${ARTICLE_IMAGE_ACCEPT}" style="display:none"></label>
              <button type="button" class="btn btn-sm btn-red" id="artImageRemove">إزالة الصورة</button>
              <div class="small muted mt8">يدعم JPG/PNG/WebP و<strong>PDF</strong>: تُحوَّل الصفحة الأولى من PDF إلى صورة للطلبية والطباعة، ويُحفظ ملف PDF الأصلي (حتى 5 ميغابايت) قابلاً للتنزيل من القاعدة. تُصغّر الصور تلقائياً (حتى 800px).</div>
              <div id="artPdfInfo" class="small muted mt8"></div>
            </span>
          </div>
        </div>
        <div class="field"><label>وحدة الطلبية</label><input name="unit" value="${esc(a.unit)}" list="ordArUnitOptions" placeholder="كرتون"></div>
        <div class="field"><label>التغليف</label><input name="pack" value="${esc(a.pack)}" placeholder="كيس 150غ × 24 / كرتون"></div>
        <div class="field"><label>عدد الوحدات في الطرد / الكرتون</label><input name="unitsPerPack" value="${esc(a.unitsPerPack)}" placeholder="24"></div>

        <div class="field span2 article-sec-title">الأبعاد والوزن</div>
        <div class="field"><label>الطول</label><input name="dimLength" id="artDimLength" type="number" min="0" step="any" value="${esc(a.dimLength)}" dir="ltr"></div>
        <div class="field"><label>العرض</label><input name="dimWidth" id="artDimWidth" type="number" min="0" step="any" value="${esc(a.dimWidth)}" dir="ltr"></div>
        <div class="field"><label>الارتفاع</label><input name="dimHeight" id="artDimHeight" type="number" min="0" step="any" value="${esc(a.dimHeight)}" dir="ltr"></div>
        <div class="field"><label>وحدة الأبعاد</label>
          <select name="dimUnit" id="artDimUnit">
            <option value="mm" ${a.dimUnit === 'mm' ? 'selected' : ''}>مليمتر (مم)</option>
            <option value="cm" ${(a.dimUnit || 'cm') === 'cm' ? 'selected' : ''}>سنتيمتر (سم)</option>
            <option value="m" ${a.dimUnit === 'm' ? 'selected' : ''}>متر (م)</option>
          </select>
          <div id="artDimPreview" class="small muted mt8">${esc(articleDimensionsText(a))}${articleVolumeText(a) ? ' — ' + esc(articleVolumeText(a)) : ''}</div>
        </div>
        <div class="field"><label>الوزن</label><input name="weight" type="number" min="0" step="any" value="${esc(a.weight)}" dir="ltr"></div>
        <div class="field"><label>وحدة الوزن</label>
          <select name="weightUnit">
            <option value="kg" ${(a.weightUnit || 'kg') === 'kg' ? 'selected' : ''}>كغ</option>
            <option value="g" ${a.weightUnit === 'g' ? 'selected' : ''}>غ</option>
            <option value="t" ${a.weightUnit === 't' ? 'selected' : ''}>طن</option>
          </select>
        </div>

        <div class="field span2 article-sec-title">الشراء الافتراضي</div>
        <div class="field"><label>المورد الافتراضي</label><input name="defaultSupplier" value="${esc(a.defaultSupplier)}" list="articleSupplierOptions" placeholder="شركة الأرباح للطباعة والصناعة"></div>
        <datalist id="articleSupplierOptions">${suppliers.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
        <div class="field"><label>سعر الوحدة الافتراضي</label><input name="unitPrice" type="number" min="0" step="any" value="${esc(a.unitPrice)}" dir="ltr"></div>
        <div class="field"><label>عملة السعر</label>
          <select name="priceCurrency">${['LYD','USD','EUR','TRY'].map(cur => `<option value="${cur}" ${(a.priceCurrency || 'LYD') === cur ? 'selected' : ''}>${cur}</option>`).join('')}</select>
        </div>
        <div class="field"><label>الحالة</label>
          <label class="flex" style="gap:8px;padding-top:8px"><input type="checkbox" name="active" ${a.active !== false ? 'checked' : ''}> صنف نشط (يظهر في اختيار الطلبيات)</label>
        </div>
        <div class="field span2"><label>ملاحظات</label><textarea name="notes" rows="3">${esc(a.notes)}</textarea></div>
      </form>
    </div>
    <div class="modal-f"><button class="btn btn-primary" data-save>💾 حفظ الصنف</button><button class="btn" data-close>إلغاء</button></div>
  </div>`;
  bg.classList.add('open');
  $$('[data-close]', bg).forEach(b => b.onclick = () => bg.classList.remove('open'));

  const barcodeInput = $('#artBarcodeInput', bg);
  const barcodePreview = $('#artBarcodePreview', bg);
  if (barcodeInput && barcodePreview) barcodeInput.oninput = () => {
    const info = barcodeCheckInfo(barcodeInput.value);
    barcodePreview.innerHTML = barcodeInput.value.trim()
      ? barcodeHTML(barcodeInput.value) + (info.type && !info.valid ? '<div class="small" style="color:#b01722">⚠ رقم تحقق EAN غير مطابق — راجع الرقم</div>' : '')
      : '<span class="small muted">يظهر رسم الباركود هنا أثناء الكتابة</span>';
  };
  const paintDims = () => {
    const probe = {
      dimLength: $('#artDimLength', bg)?.value, dimWidth: $('#artDimWidth', bg)?.value,
      dimHeight: $('#artDimHeight', bg)?.value, dimUnit: $('#artDimUnit', bg)?.value,
    };
    const el = $('#artDimPreview', bg);
    if (el) el.textContent = [articleDimensionsText(probe), articleVolumeText(probe)].filter(Boolean).join(' — ') || 'أدخل الطول والعرض والارتفاع لحساب الحجم التقريبي';
  };
  ['artDimLength','artDimWidth','artDimHeight','artDimUnit'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.oninput = paintDims; el.onchange = paintDims; }
  });
  const imageInput = $('#artImageInput', bg);
  const imagePreview = $('#artImagePreview', bg);
  const paintImage = () => { if (imagePreview) imagePreview.innerHTML = pendingImage ? `<img class="article-modal-img" src="${esc(pendingImage)}" alt="">` : '<span class="article-thumb-empty big">📦</span>'; };
  const paintPdfInfo = () => {
    const el = $('#artPdfInfo', bg);
    if (!el) return;
    el.innerHTML = pendingPdf
      ? `📄 من ملف PDF: <b>${esc(pendingPdf.fileName)}</b>${pendingPdf.size ? ` (${Math.round(pendingPdf.size / 1024)} ك.ب)` : ''} — الصورة المعروضة من الصفحة الأولى${pendingPdf.numPages > 1 ? ` (الملف من ${pendingPdf.numPages} صفحات)` : ''}. تُحفظ الصورة المحوّلة مضغوطةً فقط؛ ملف PDF الأصلي لا يُخزَّن في القاعدة.`
      : '';
  };
  paintPdfInfo();
  if (imageInput) imageInput.onchange = async () => {
    const file = imageInput.files && imageInput.files[0];
    imageInput.value = '';
    if (!file) return;
    try {
      const result = await compressArticleImage(file);
      pendingImage = result.image;
      pendingPdf = result.pdfName ? {fileName: result.pdfName, size: result.pdfSize || 0, numPages: result.numPages || 1} : null;
      paintImage(); paintPdfInfo();
      if (result.pdfName) toast(`تم تحويل الصفحة الأولى من ملف PDF (${result.numPages} صفحة) إلى صورة مضغوطة`);
    } catch(e) { toast(e.message || 'تعذّر قراءة الصورة', 'err'); }
  };
  const removeImage = $('#artImageRemove', bg);
  if (removeImage) removeImage.onclick = () => { pendingImage = ''; pendingPdf = null; paintImage(); paintPdfInfo(); };

  $('[data-save]', bg).onclick = async event => {
    const saveButton = event.currentTarget;
    const form = $('#articleForm', bg);
    const data = Object.fromEntries(new FormData(form).entries());
    data.active = !!form.querySelector('[name="active"]')?.checked;
    ['sku','barcode','supplierCode','name','nameEn','flavor','brand','category','unit','pack','unitsPerPack',
     'dimLength','dimWidth','dimHeight','weight','defaultSupplier','unitPrice','notes'].forEach(k => {
      data[k] = String(data[k] ?? '').trim();
    });
    data.barcode = barcodeClean(data.barcode);
    delete data.imagePdfData;
    data.imagePdfName = pendingPdf ? pendingPdf.fileName : '';
    data.imagePdfSize = pendingPdf ? pendingPdf.size : 0;
    data.imagePdfPages = pendingPdf ? pendingPdf.numPages : 1;
    if (!data.name) { toast('اسم المنتج مطلوب', 'err'); form.querySelector('[name="name"]')?.focus(); return; }
    if (data.sku) {
      const duplicate = (DB.articles || []).find(x => x.id !== a.id && normalizeArText(x.sku) === normalizeArText(data.sku));
      if (duplicate && !confirm(`يوجد صنف آخر (${duplicate.name}) بنفس كود الصنف «${data.sku}». حفظ على أي حال؟`)) return;
    }
    saveButton.disabled = true;
    const now = Date.now();
    if (isExisting) {
      const previous = {...existing};
      Object.assign(existing, data, {imageImg: pendingImage, updatedAt: now});
      try { await persistDoc('article', existing); }
      catch(e) { Object.assign(existing, previous); saveButton.disabled = false; toast('تعذّر حفظ الصنف — تحقق من الاتصال ثم أعد المحاولة', 'err'); return; }
      toast('تم تحديث الصنف');
    } else {
      const created = {id: uid(), ...data, imageImg: pendingImage, createdAt: now, updatedAt: now};
      DB.articles = DB.articles || [];
      DB.articles.push(created);
      try { await persistDoc('article', created); }
      catch(e) { DB.articles = DB.articles.filter(x => x.id !== created.id); saveButton.disabled = false; toast('تعذّر حفظ الصنف — تحقق من الاتصال ثم أعد المحاولة', 'err'); return; }
      toast('تمت إضافة الصنف إلى القاعدة');
    }
    bg.classList.remove('open');
    render('articles');
  };
}

/* ---------- CSV: تصدير واستيراد الأصناف ---------- */
function csvCell(value){
  const s = String(value ?? '');
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function exportArticlesCSV(list){
  const headers = ['اسم المنتج','النكهة','العلامة','التصنيف','كود الصنف','الباركود','كود المورد','الوحدة','التغليف','عدد الوحدات/الكرتون','الطول','العرض','الارتفاع','وحدة الأبعاد','الوزن','وحدة الوزن','المورد الافتراضي','سعر الوحدة','العملة','الاسم بالإنجليزية','نشط','ملاحظات'];
  const rows = (list || []).map(a => [
    a.name, a.flavor, a.brand, a.category, a.sku, a.barcode, a.supplierCode, a.unit, a.pack, a.unitsPerPack,
    a.dimLength, a.dimWidth, a.dimHeight, a.dimUnit || 'cm', a.weight, a.weightUnit || 'kg',
    a.defaultSupplier, a.unitPrice, a.priceCurrency || 'LYD', a.nameEn, a.active === false ? 'لا' : 'نعم', a.notes,
  ].map(csvCell).join(','));
  download(new Blob(['\ufeff' + [headers.join(','), ...rows].join('\n')], {type:'text/csv;charset=utf-8'}), `قاعدة_الأصناف_${todayISO()}.csv`);
  toast('تم تصدير قاعدة الأصناف بصيغة CSV');
}
async function importArticlesCSV(text){
  const {headers, rows, hasHeader} = parseDelimitedText(text);
  if (!rows.length) throw new Error('empty');
  const find = pattern => hasHeader ? headerIndex(headers, pattern) : -1;
  const map = {
    name: find(/اسم المنتج|اسم الصنف|المنتج|^الصنف$|product|description|^item$/i),
    nameEn: find(/بالانجليزية|english|name.?en/i),
    flavor: find(/نكهة|flavor|flavour|variant/i),
    brand: find(/العلامة|brand|marque|تشكيلة/i),
    category: find(/تصنيف|فئة|category/i),
    sku: find(/كود الصنف|الرمز الداخلي|sku|رمز الصنف/i),
    barcode: find(/باركود|barcode|ean|upc/i),
    supplierCode: find(/كود المورد|supplier code/i),
    unit: find(/الوحدة|^unit$/i),
    pack: find(/تغليف|تعبئة|pack/i),
    unitsPerPack: find(/وحدات.*كرتون|عدد.*كرتون|units.?per|per carton/i),
    dimLength: find(/^الطول$|length/i),
    dimWidth: find(/^العرض$|width/i),
    dimHeight: find(/^الارتفاع$|height/i),
    dimText: find(/الأبعاد|dimensions/i),
    weight: find(/وزن|weight/i),
    defaultSupplier: find(/المورد الافتراضي|المورد(?!.*كود)|supplier|fournisseur/i),
    unitPrice: find(/سعر|price|prix/i),
    notes: find(/ملاحظ|notes/i),
  };
  if (!hasHeader) Object.assign(map, {name:0, flavor:1, barcode:2, sku:3, category:4, unit:5});
  const cell = (cells, key) => (map[key] >= 0 && cells[map[key]] !== undefined) ? String(cells[map[key]] || '').trim() : '';
  const coId = (typeof DB !== 'undefined' && DB.settings) ? DB.settings.activeCompany : 'ais';
  let count = 0;
  const now = Date.now();
  for (const cells of rows) {
    const name = cell(cells, 'name');
    if (!name) continue;
    const dimsText = cell(cells, 'dimText');
    let dimLength = cell(cells, 'dimLength'), dimWidth = cell(cells, 'dimWidth'), dimHeight = cell(cells, 'dimHeight');
    if (!dimLength && dimsText) {
      const nums = dimsText.match(/[\d.,]+/g) || [];
      [dimLength, dimWidth, dimHeight] = [nums[0] || '', nums[1] || '', nums[2] || ''];
    }
    const sku = cell(cells, 'sku'), barcode = barcodeClean(cell(cells, 'barcode'));
    let target = null;
    if (sku) target = (DB.articles || []).find(x => normalizeArText(x.sku) === normalizeArText(sku));
    if (!target && barcode) {
      const byBarcode = (DB.articles || []).filter(x => barcodeClean(x.barcode) === barcode);
      target = byBarcode.find(x => normalizeArText(x.name) === normalizeArText(name) && normalizeArText(x.flavor) === normalizeArText(cell(cells, 'flavor')))
        || (byBarcode.length === 1 ? byBarcode[0] : null);
    }
    const patch = {
      name, nameEn: cell(cells, 'nameEn'), flavor: cell(cells, 'flavor'), brand: cell(cells, 'brand'),
      category: cell(cells, 'category'), sku, barcode, supplierCode: cell(cells, 'supplierCode'),
      unit: cell(cells, 'unit') || 'كرتون', pack: cell(cells, 'pack'), unitsPerPack: cell(cells, 'unitsPerPack'),
      dimLength, dimWidth, dimHeight, dimUnit: /مم|mm/i.test(dimsText) ? 'mm' : (/[^سو]م(?!م)|[^a-z]m[^a-z]/i.test(dimsText) ? 'm' : 'cm'),
      weight: cell(cells, 'weight'), weightUnit:'kg', defaultSupplier: cell(cells, 'defaultSupplier'),
      unitPrice: toLatinDigits(cell(cells, 'unitPrice')), notes: cell(cells, 'notes'),
    };
    if (target) {
      const previous = {...target};
      Object.assign(target, patch, {updatedAt: now});
      try { await persistDoc('article', target); count++; }
      catch(e) { Object.assign(target, previous); throw e; }
    } else {
      const created = {id: uid(), companyId: coId, active:true, imageImg:'', ...patch, createdAt: now, updatedAt: now};
      DB.articles.push(created);
      try { await persistDoc('article', created); count++; }
      catch(e) { DB.articles = DB.articles.filter(x => x.id !== created.id); throw e; }
    }
  }
  return count;
}
