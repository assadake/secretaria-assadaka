/* اختبارات تبويب «النماذج والمصادر» في الأرشيف (فحص ثابت + منطق المصادر) */
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const app = fs.readFileSync('src/app.js', 'utf8');
const css = fs.readFileSync('src/style.css', 'utf8');
const templatesSrc = fs.readFileSync('src/templates.js', 'utf8');

assert.match(app, /const TPL_SOURCES = \[/, 'قائمة المصادر معرفة');
assert.match(app, /نماذج المصارف والبنوك/, 'مصدر البنوك حاضر');
assert.match(app, /نماذج الشركة الداخلية/, 'مصدر داخلي حاضر');
assert.match(app, /t\.cat==='lc'\) return 'bank'/, 'الاعتمادات تُصنف بنوكاً');
assert.match(app, /t\.cat==='group'\) return 'group'/, 'المجموعة مصدر مستقل');
assert.match(app, /t\.cat==='ext'\) return 'external'/, 'الخارجية ومورّدون مصدر مستقل');
assert.match(app, /data-archive-section="models"/, 'تبويب النماذج في شريط الأرشيف');
assert.match(app, /function viewArchiveModels\(/, 'عرض مكتبة النماذج');
assert.match(app, /data-model-src/, 'منتقي المصدر (المجلد)');
assert.match(app, /data-model-use/, 'زر استخدام النموذج');
assert.match(app, /data-model-preview/, 'زر معاينة النموذج');
assert.match(app, /function previewTemplate\(/, 'معاينة النموذج في نافذة');
assert.match(app, /name="src"/, 'حقل المصدر في محرر النماذج المخصصة');
assert.match(css, /\.model-folder/, 'تنسيق مجلدات المصادر');
assert.match(css, /\.model-card/, 'تنسيق بطاقات النماذج');

/* منطق التصنيف فعلياً على نماذج templates.js الحقيقية */
const ctx = { console };
vm.createContext(ctx);
vm.runInContext(templatesSrc, ctx);
const tplSourceOf = vm.runInContext(`(function(t){
  if(!t) return 'internal';
  if(t.src && ['internal','bank','group','external'].includes(t.src)) return t.src;
  if(t.cat==='lc') return 'bank';
  if(t.cat==='group') return 'group';
  if(t.cat==='ext') return 'external';
  return 'internal';
})`, ctx);
const TEMPLATES = vm.runInContext('TEMPLATES', ctx);
const byId = {};
TEMPLATES.forEach(t => { byId[t.id] = t; });
assert.equal(tplSourceOf(byId.lc_open_req), 'bank', 'طلب اعتماد = بنك');
assert.equal(tplSourceOf(byId.supplier_order_ar), 'external', 'طلبية المورد = خارجية/مورّدون');
assert.equal(tplSourceOf(byId.att_work), 'internal', 'شهادة عمل = داخلي');
assert.equal(tplSourceOf(byId.group_circular), 'group', 'تعميم المجموعة = مجموعة');
assert.equal(tplSourceOf({cat:'ext', src:'bank'}), 'bank', 'المصدر الصريح يتغلب على الفئة');
assert.ok(TEMPLATES.length >= 17, 'النماذج المدمجة كلها موجودة');

console.log('Archive models tab tests passed');
