/* اختبارات الواجهة المبسّطة (refonte) — فحص ثابت للملفات المصدر والمبنية */
const assert = require('assert');
const fs = require('fs');

const build = fs.readFileSync('build.py', 'utf8');
const html = fs.readFileSync('src/index.html', 'utf8');
const css = fs.readFileSync('src/redesign.css', 'utf8');
const ux = fs.readFileSync('src/ux.js', 'utf8');
const app = fs.readFileSync('src/app.js', 'utf8');

/* 1. البناء يدمج ملفات التبسيط بالترتيب الصحيح */
assert.match(build, /'redesign': SRC \/ 'redesign\.css'/, 'build.py يدمج redesign.css');
assert.match(build, /'ux': SRC \/ 'ux\.js'/, 'build.py يدمج ux.js');
assert.match(html, /\/\*@@INCLUDE:redesign@@\*\//, 'index.html يحتوي موضع redesign');
assert.match(html, /\/\*@@INCLUDE:ux@@\*\//, 'index.html يحتوي موضع ux');
assert.ok(
  html.indexOf('@@INCLUDE:redesign@@') < html.indexOf('@@INCLUDE:assets@@'),
  'الأنماط الجديدة تُحمّل قبل السكربتات',
);
assert.ok(
  html.indexOf('@@INCLUDE:app@@') < html.indexOf('@@INCLUDE:ux@@'),
  'ux.js يعمل بعد app.js',
);

/* 2. الأنماط: ثيم هادئ + قائمة جانبية فاتحة + تنقّل فرعي + قوائم منسدلة */
assert.match(css, /\.app\{grid-template-columns:232px/, 'قائمة جانبية نحيلة 232px');
assert.match(css, /\.sidebar\{background:var\(--card\)/, 'قائمة جانبية فاتحة');
assert.match(css, /\.subnav button\[aria-current="page"\]/, 'تمييز التبويب النشط في الشريط الفرعي');
assert.match(css, /\.menu-pop\{/, 'قوائم «⋯» المنسدلة');
assert.match(css, /\.stat\{[^}]*border-radius:999px/, 'العدّادات في سطر واحد بدل بطاقات كبيرة');
assert.match(css, /\.row-btn\{/, 'صفوف قابلة للنقر بدل جداول مزدحمة');
assert.match(css, /\.fold:not\(\.open\)>:not\(:first-child\)\{display:none!important\}/, 'أقسام قابلة للطي');
assert.match(css, /html\[data-theme="dark"\]/, 'أنماط الوضع الداكن محفوظة');
assert.match(css, /@media print\{/, 'قواعد الطباعة محفوظة');
assert.match(css, /@media screen and \(max-width:860px\)/, 'تخطيط الهاتف');

/* 3. ux.js: تنقّل أقسام، تقليص شريط الكتابة, بلا منطق أعمال */
assert.match(ux, /const SECTIONS = \{/, 'خريطة أقسام التنقّل');
assert.match(ux, /archive:\s*\[\['archive'/, 'قسم المراسلات');
assert.match(ux, /settings:\s*\[\['settings'/, 'قسم الإدارة');
assert.match(ux, /function composer\(\)/, 'تقليص شريط الكتابة');
assert.match(ux, /'compose-bar'/, 'شريط الكتابة الجديد');
assert.match(ux, /function settings\(\)/, 'طي بطاقات الإعدادات');
assert.match(ux, /function articles\(\)/, 'إخفاء أعمدة الكتالوج التقنية');
assert.match(ux, /function collapse\(selector, label\)/, 'تجميع الأزرار الثانوية في قائمة');
assert.match(ux, /new MutationObserver\(enhance\)/, 'إعادة التنسيق بعد كل رسم');
assert.match(ux, /closeMenus/, 'إغلاق القوائم بالنقر خارجها وبمفتاح Escape');
assert.ok(!/fetch\(|localStorage|DB\./.test(ux), 'ux.js لا يمسّ البيانات ولا التخزين');

/* 4. الشاشات الأولى مبسّطة */
assert.match(app, /class="home"/, 'صفحة رئيسية مبسّطة');
assert.match(app, /id="homeSearch"/, 'بحث سريع في الصفحة الرئيسية');
assert.match(app, /class="quick-item"/, 'اختصارات إنشاء الخطابات');
assert.match(app, /يحتاج إلى انتباهك/, 'لوحة تنبيهات مختصرة');
assert.match(app, /class="plain ar-list"/, 'الأرشيف في صفوف لا جدول مزدحم');
assert.match(app, /class="sup-item"/, 'ملفات الموردين كبطاقات قابلة للفتح');

/* 5. الملفات المبنية تحتوي النتيجة النهائية بلا مواضع فارغة */
for (const file of ['index.html', 'secretariat.html']) {
  const built = fs.readFileSync(file, 'utf8');
  assert.ok(!built.includes('@@INCLUDE:'), `${file} ما زال يحتوي مواضع دمج فارغة`);
  assert.ok(built.includes('.subnav{display:flex'), `${file} يفتقد أنماط التبسيط`);
  assert.ok(built.includes('const SECTIONS = {'), `${file} يفتقد ux.js`);
  assert.ok(built.includes('data-go="supplierTracking"') || built.includes("data-route=\"supplierTracking\""), `${file} يفتقد تنقّل الموردين`);
}

console.log('Redesign (refonte) tests passed');
