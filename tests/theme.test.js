/* اختبارات الوضع الداكن وبنية الواجهة (فحص ثابت للملفات المصدر) */
const assert = require('assert');
const fs = require('fs');

const css = fs.readFileSync('src/style.css', 'utf8');
const html = fs.readFileSync('src/index.html', 'utf8');
const app = fs.readFileSync('src/app.js', 'utf8');

assert.match(html, /id="themeToggle"/, 'زر تبديل الوضع الداكن حاضر في الشريط العلوي');
assert.match(html, /aisThemeMode/, 'تهيئة مبكرة للثيم قبل رسم الصفحة (بلا وميض)');
assert.match(css, /html\[data-theme="dark"\]/, 'متغيرات الوضع الداكن معرفة');
assert.match(css, /color-scheme:dark/, 'ألوان النموذج الأصلية في الوضع الداكن');
assert.match(css, /--bg:#0c1220/, 'خلفية داكنة للواجهة');
assert.equal(/\.sheet\{[^}]*background:#fff/.test(css) || /\.sheet\s*\{[^}]*background:#fff/s.test(css), true, 'ورقة المستند تبقى بيضاء في الوضعين');
assert.match(app, /function applyThemeMode\(/, 'دالة تطبيق الثيم');
assert.match(app, /function initThemeMode\(/, 'تهيئة الثيم عند الإقلاع');
assert.match(app, /themeMode/, 'مزامنة اختيار الثيم في الإعدادات');
assert.match(app, /getElementById\('themeToggle'\)/, 'ربط زر التبديل');
// بعد التبسيط: قائمة جانبية واحدة بلا عناوين أقسام، والتنقّل الفرعي عبر subnav
assert.ok((html.match(/data-route="/g) || []).length >= 5, 'القائمة الجانبية تحوي روابط الأقسام');
assert.match(html, /class="subnav[^"]*"\s+id="subnav"/, 'شريط تنقّل فرعي للأقسام');
assert.match(html, /class="btn btn-primary side-new"/, 'زر خطاب جديد ظاهر في القائمة الجانبية');
assert.match(html, /<details class="menu no-print" id="topMenu">/, 'خيارات الشريط العلوي مجمعة في قائمة واحدة');

console.log('Theme + interface tests passed');
