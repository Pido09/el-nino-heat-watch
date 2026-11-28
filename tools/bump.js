/* Set the release version everywhere at once, then run the checks.
   Usage:  node tools/bump.js v2 "What's new line 1" "What's new line 2" ...
   Updates: APP_VER in site/js/core.js, the ?v= tags in the three pages, and version.json,
   so a browser never mixes an old file with a new one. Running it again with the same version is fine. */
const fs = require('fs'), path = require('path'), cp = require('child_process');
const root = path.join(__dirname, '..');
const ver = process.argv[2], notes = process.argv.slice(3);
if (!/^v\d+$/.test(ver || '')) { console.error('Usage: node tools/bump.js v2 "note" ["note" ...]'); process.exit(1); }
function edit(file, fn){ const p = path.join(root, file), s = fs.readFileSync(p, 'utf8'); fs.writeFileSync(p, fn(s)); }
edit('site/js/core.js', function(s){ return s.replace(/var APP_VER = 'v\d+';/, "var APP_VER = '" + ver + "';"); });
['index.html', 'live.html', 'admin.html'].forEach(function(f){ edit('site/' + f, function(s){ return s.replace(/\?v=v\d+/g, '?v=' + ver); }); });
const vj = path.join(root, 'version.json'), cur = JSON.parse(fs.readFileSync(vj, 'utf8'));
fs.writeFileSync(vj, JSON.stringify({ ver: ver, notes: notes.length ? notes : cur.notes }, null, 2) + '\n');
console.log('Version set to ' + ver + (notes.length ? ' with ' + notes.length + ' note(s)' : ' (notes kept)') + '. Running checks…\n');
try { cp.execFileSync(process.execPath, [path.join(root, 'tests', 'run.js')], { stdio: 'inherit' }); } catch (e) { process.exit(1); }
