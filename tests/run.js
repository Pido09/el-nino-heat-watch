/* Automatic checks for Heat Watch. Run with:  node tests/run.js   (or: npm test)
   Loads the site's own code (site/js/*.js) in a sandbox with a tiny fake browser, and the worker's
   code (worker/*.js) as modules, then checks the rules the office relies on.
   Nothing is read from or sent to the internet: everything runs on sample data in memory. */
const fs = require('fs'), path = require('path'), vm = require('vm'), { pathToFileURL } = require('url');
const root = path.join(__dirname, '..');
let pass = 0, fail = 0; const fails = [];
function check(name, ok, detail){ if (ok){ pass++; } else { fail++; fails.push(name + (detail !== undefined ? '  →  ' + JSON.stringify(detail) : '')); } }
function read(p){ return fs.readFileSync(path.join(root, p), 'utf8'); }
function exists(p){ return fs.existsSync(path.join(root, p)); }

/* A tiny fake browser, enough for the site's code to load and for its plain functions to run. */
function el(){ return { style: {}, dataset: {}, children: [], innerHTML: '', textContent: '', value: '', hidden: false,
  classList: { _s: {}, add(){ for (const c of arguments) this._s[c] = 1; }, remove(){ for (const c of arguments) delete this._s[c]; }, toggle(c, on){ if (on === undefined) on = !this._s[c]; if (on) this._s[c] = 1; else delete this._s[c]; return on; }, contains(c){ return !!this._s[c]; } },
  setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){}, appendChild(c){ return c; }, remove(){},
  querySelector(){ return null; }, querySelectorAll(){ return []; }, closest(){ return null; }, addEventListener(){}, removeEventListener(){}, focus(){} }; }
function loadBrowser(files, extra){
  const sb = Object.assign({
    console: { log(){}, warn(){}, error(){} }, Intl, Date, Math, JSON, Promise, URL,
    setTimeout(){ return 0; }, clearTimeout(){}, setInterval(){ return 0; }, clearInterval(){}, requestAnimationFrame(){ return 0; },
    localStorage: { getItem(){ return null; }, setItem(){}, removeItem(){} }, navigator: { userAgent: 'node' },
    location: { protocol: 'http:', host: 'localhost', hash: '', search: '', pathname: '/' },
    matchMedia(){ return { matches: false, addEventListener(){} }; }, fetch(){ return Promise.reject(new Error('offline')); },
    innerWidth: 1280, innerHeight: 800, addEventListener(){}, removeEventListener(){},
    document: { documentElement: el(), body: el(), head: el(), createElement: el, getElementById(){ return null; }, querySelector(){ return null; }, querySelectorAll(){ return []; }, addEventListener(){}, visibilityState: 'visible', title: '' }
  }, extra || {});
  sb.window = sb; vm.createContext(sb);
  files.forEach(function(f){ vm.runInContext(read('site/js/' + f), sb, { filename: f }); });
  return sb;
}
async function loadModule(p){ return import(pathToFileURL(path.join(root, p)).href); }

/* ---------- 1. files, versions and settings ---------- */
const PAGES = { 'index.html': ['core.js', 'map.js', 'public.js'], 'live.html': ['core.js', 'map.js', 'live.js'], 'admin.html': ['core.js', 'admin.js'] };
const jsFiles = ['core.js', 'map.js', 'live.js', 'public.js', 'admin.js'];
jsFiles.forEach(function(f){ try { new Function(read('site/js/' + f)); check('parses: site/js/' + f, true); } catch (e) { check('parses: site/js/' + f, false, e.message); } });
const appVer = ((exists('site/js/core.js') ? read('site/js/core.js') : '').match(/var APP_VER = '(v\d+)'/) || [])[1];
const jsonVer = exists('version.json') ? JSON.parse(read('version.json')).ver : null;
Object.keys(PAGES).forEach(function(page){
  const html = exists('site/' + page) ? read('site/' + page) : '';
  const order = (html.match(/<script src="js\/([a-z]+\.js)\?v=v\d+"><\/script>/g) || []).map(function(t){ return t.match(/js\/([a-z]+\.js)/)[1]; });
  check(page + ' loads its scripts in order', JSON.stringify(order) === JSON.stringify(PAGES[page]), order);
  const vers = (html.match(/\?v=(v\d+)/g) || []).map(function(x){ return x.slice(3); });
  check(page + ' version tags match APP_VER and version.json', vers.length > 0 && appVer && appVer === jsonVer && vers.every(function(v){ return v === appVer; }), { appVer: appVer, jsonVer: jsonVer, vers: vers });
});
const toml = exists('wrangler.toml') ? read('wrangler.toml') : '';
check('wrangler.toml serves only the site folder', /directory = "\.\/site"/.test(toml));
check('wrangler.toml runs the worker first for /api', /run_worker_first = \["\/api\/\*"\]/.test(toml));
check('wrangler.toml declares the Board durable object', /new_sqlite_classes = \["Board"\]/.test(toml) && /class_name = "Board"/.test(toml));
check('wrangler.toml never turns on the dev admin bypass', toml.length > 0 && toml.indexOf('ALLOW_DEV_ADMIN') < 0);
check('town boundaries: 12 towns', exists('site/data/towns.geojson') && JSON.parse(read('site/data/towns.geojson')).features.length === 12);
check('neighbouring provinces file is present', exists('site/data/neighbors.geojson'));
check('logo is present', exists('site/assets/pio-logo.webp'));

/* ---------- 2. later sections are added by later tasks ---------- */
(async function(){
  try {
    /* ASYNC-CHECKS */
  } catch (e) { check('async checks ran without crashing', false, e.stack); }
  if (fail){ console.log(pass + ' passed, ' + fail + ' failed:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log(pass + ' passed');
})();
