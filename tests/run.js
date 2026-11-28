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

/* Manila time helper for the tests: Manila is UTC+8 all year (no daylight saving). */
function M(y, mo, d, h, mi){ return Date.UTC(y, mo - 1, d, h - 8, mi || 0); }
const HOUR = 3600000;

/* ---------- 2. shared client logic (core.js) ---------- */
const C = loadBrowser(['core.js']);
(function(){
  const L = function(c){ return C.heatLevel(c); };
  check('heat 26 is level 0', L(26).level === 0);
  check('heat 27 is level 1 Caution, yellow', L(27).level === 1 && L(27).name === 'Caution' && L(27).fill === '#FFEE00');
  check('heat 32 is level 1', L(32).level === 1);
  check('heat 33 is level 2 Extreme Caution', L(33).level === 2 && L(33).name === 'Extreme Caution' && L(33).fill === '#FFAA00');
  check('heat 41 is level 2', L(41).level === 2);
  check('heat 42 is level 3 Danger, orange', L(42).level === 3 && L(42).name === 'Danger' && L(42).fill === '#FF5A00');
  check('heat 51 is level 3', L(51).level === 3);
  check('heat 52 is level 4 Extreme Danger, white text', L(52).level === 4 && L(52).name === 'Extreme Danger' && L(52).fill === '#CC0001' && L(52).ink === '#FFFFFF');
  check('no reading is level 0, "No reading yet"', L(null).level === 0 && L(null).name === 'No reading yet');

  const mp = C.manilaParts(Date.UTC(2026, 10, 27, 16, 30));
  check('manilaParts turns 16:30 UTC into 00:30 next day in Manila', mp.dateKey === '2026-11-28' && mp.hh === 0 && mp.mm === 30, mp);
  check('fmtTime shows 12-hour Manila time', C.fmtTime(M(2026, 11, 28, 17, 0)) === '5:00 PM' && C.fmtTime(M(2026, 11, 28, 0, 5)) === '12:05 AM', C.fmtTime(M(2026, 11, 28, 17, 0)));
  check('fmtDate shows weekday, month and day', C.fmtDate(M(2026, 11, 28, 13, 0)) === 'Sat, Nov 28', C.fmtDate(M(2026, 11, 28, 13, 0)));
  check('fmtCountdown', C.fmtCountdown(3 * HOUR + 18 * 60000 + 5000) === '3 h 18 m' && C.fmtCountdown(12 * 60000) === '12 m' && C.fmtCountdown(-5) === 'now', [C.fmtCountdown(3 * HOUR + 18 * 60000 + 5000), C.fmtCountdown(12 * 60000)]);

  const T = ['05:00', '11:00', '17:00'], now = M(2026, 11, 28, 13, 42);
  check('next release after 1:42 PM is 5:00 PM', C.nextRelease(now, T) === M(2026, 11, 28, 17, 0));
  check('last release before 1:42 PM is 11:00 AM', C.lastRelease(now, T) === M(2026, 11, 28, 11, 0));
  check('next release after 6 PM wraps to 5 AM tomorrow', C.nextRelease(M(2026, 11, 28, 18, 0), T) === M(2026, 11, 29, 5, 0));
  check('last release at 3 AM is yesterday 5 PM', C.lastRelease(M(2026, 11, 28, 3, 0), T) === M(2026, 11, 27, 17, 0));

  function st(readings){ return { heat: { province: { readings: readings, history: [] } }, settings: { releaseTimes: T } }; }
  const fresh = C.heatStatus(st({ '2026-11-28': { value: 44, releasedAt: M(2026, 11, 28, 11, 5) } }), now);
  check('heatStatus: fresh reading is not waiting', fresh.waiting === false && fresh.today.value === 44 && fresh.level.level === 3, fresh);
  const old = C.heatStatus(st({ '2026-11-28': { value: 44, releasedAt: M(2026, 11, 27, 17, 10) } }), now);
  check('heatStatus: reading released yesterday waits for 11:00 AM', old.waiting === '11:00 AM', old.waiting);
  const none = C.heatStatus(st({ '2026-11-27': { value: 40, releasedAt: M(2026, 11, 27, 11, 0) } }), now);
  check('heatStatus: no reading for today waits for 11:00 AM', none.today === null && none.waiting === '11:00 AM', none);
  check('heatStatus: next is 5:00 PM', fresh.next === M(2026, 11, 28, 17, 0));

  const A = function(o){ return Object.assign({ id: 'x', towns: 'all', start: now - HOUR, end: '' }, o); };
  check('announcement starting tomorrow is upcoming', C.announcementStatus(A({ start: now + 24 * HOUR }), now) === 'upcoming');
  check('announcement started an hour ago with no end is in effect', C.announcementStatus(A({}), now) === 'in-effect');
  check('lifted 2 hours ago is all clear', C.announcementStatus(A({ lifted: true, liftedAt: now - 2 * HOUR }), now) === 'all-clear');
  check('lifted 13 hours ago has ended', C.announcementStatus(A({ lifted: true, liftedAt: now - 13 * HOUR }), now) === 'ended');
  check('past its end it has ended', C.announcementStatus(A({ end: now - 60000 }), now) === 'ended');
  const list = { announcements: [A({ id: 'a', towns: ['daet', 'labo'] }), A({ id: 'b', towns: 'all' }), A({ id: 'c', towns: ['vinzons'] })] };
  const forLabo = C.activeAnnouncements(list, now, 'labo').map(function(a){ return a.id; }).sort();
  check('activeAnnouncements for Labo: own and All towns, not Vinzons', JSON.stringify(forLabo) === '["a","b"]', forLabo);
  const ordered = C.activeAnnouncements({ announcements: [A({ id: 'ok', lifted: true, liftedAt: now - HOUR }), A({ id: 'up', start: now + HOUR }), A({ id: 'in' })] }, now).map(function(a){ return a.id; });
  check('activeAnnouncements order: in effect, upcoming, all clear', JSON.stringify(ordered) === '["in","up","ok"]', ordered);

  const IDS = ['basud', 'capalonga', 'daet', 'jose-panganiban', 'labo', 'mercedes', 'paracale', 'san-lorenzo-ruiz', 'san-vicente', 'santa-elena', 'talisay', 'vinzons'];
  check('12 towns with the agreed ids, A to Z', C.TOWNS.length === 12 && JSON.stringify(C.TOWNS.map(function(t){ return t.id; })) === JSON.stringify(IDS));
  const geo = JSON.parse(read('site/data/towns.geojson'));
  check('every town psgc matches the boundary file', C.TOWNS.every(function(t){ return geo.features.some(function(f){ return f.properties.adm3_psgc === t.psgc && f.properties.adm3_en === t.name; }); }));
  check('townById', C.townById('labo').name === 'Labo' && C.townById('atlantis') === null);
  check('esc escapes HTML', C.esc('<b>"x"&\'') === '&lt;b&gt;&quot;x&quot;&amp;&#39;');
})();

/* ---------- 3. later sections are added by later tasks ---------- */
(async function(){
  try {
    /* ASYNC-CHECKS */
  } catch (e) { check('async checks ran without crashing', false, e.stack); }
  if (fail){ console.log(pass + ' passed, ' + fail + ' failed:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log(pass + ' passed');
})();
