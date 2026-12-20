// Prevent the update badge silently missing releases because versions diverge.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const version = JSON.parse(fs.readFileSync('version.json','utf8')).version;
assert.match(fs.readFileSync('src/app.js','utf8'), new RegExp(`const APP_VER = '${version.replaceAll('.', '\\.')}';`));
assert.match(fs.readFileSync('server.py','utf8'), new RegExp(`APP_VERSION = '${version.replaceAll('.', '\\.')}'`));
for (const file of ['index.html', 'secretariat.html']) {
  const html = fs.readFileSync(file,'utf8');
  assert.ok(html.includes(`const APP_VER = '${version}';`), `${file} needs rebuilding`);
  assert.ok(html.includes('الوثائق المعروضة'), `${file} is missing filtered document counts`);
}
console.log('Release versions and built files consistent');
