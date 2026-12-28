/* Automatic checks for Bantayog Watch. Run with:  node tests/run.js   (or: npm test)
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
const PAGES = { 'live.html': ['core.js', 'map.js', 'live.js'], 'admin.html': ['core.js', 'map.js', 'hazards.js', 'admin.js'] };
const jsFiles = ['core.js', 'map.js', 'hazards.js', 'live.js', 'admin.js'];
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
check('app.css lets [hidden] win over display rules (so toasts really hide)', /\[hidden\]\s*\{\s*display:\s*none\s*!important/.test(exists('site/app.css') ? read('site/app.css') : ''));
check('stream: the announcement column clips instead of covering the ticker', /.ann-col{[^}]*overflow:hidden/.test(read('site/app.css')));

/* ---------- Phase 1.5: look and motion ---------- */
(function(){
  const css = read('site/app.css');
  check('motion tokens are defined', ['--ease-out:cubic-bezier(.22,1,.36,1)', '--ease-in-out:cubic-bezier(.65,0,.35,1)', '--d-fast:150ms', '--d-base:250ms', '--d-panel:450ms', '--d-camera:700ms', '--d-scene:1.5s'].every(function(t){ return css.indexOf(t) >= 0; }));
  var allRe = /transition(-property)?\s*:\s*all\b/; check('no transition: all anywhere', !allRe.test(css) && allRe.test('transition: all .2s'));
  check('everything is still with Reduce motion', css.indexOf('@media (prefers-reduced-motion: reduce)') >= 0);
  check('control panel has a Live view button', /data-act="liveView"/.test(read('site/admin.html')));
  check('the stream page has no buttons (OBS captures it)', read('site/live.html').indexOf('data-act') < 0 && read('site/live.html').indexOf('<button') < 0);
  /* banner, glow, gradient (asked after Phase 1.5) */
  check('the stream layout has fixed rows (the banner never pushes the screen)', css.indexOf('grid-template-rows:96px 1fr var(--bn,0px) var(--tk,72px)') >= 0 && css.indexOf('grid-template-rows:96px auto 1fr 72px') < 0);
  check('the breaking banner sits over the ticker as a lower-third', /\.breaking\{position:absolute;left:0;right:0;bottom:0/.test(css));
  check('the general stage layering rule never pulls the banner into the layout', css.indexOf('.stage > :not(.aurora):not(.scene-tint):not(.breaking){position:relative;z-index:1}') >= 0);
  check('no orange glow around the screen edge', css.indexOf('box-shadow:inset 0 0 160px color-mix(in srgb,var(--heat)') < 0 && css.indexOf('box-shadow:inset 0 0 220px color-mix(in srgb,var(--heat)') < 0);
  check('no orange glow around the province outline', css.indexOf('drop-shadow(0 0 18px color-mix(in srgb,var(--heat)') < 0);
  check('an animated gradient sits behind everything, in PIO greens (never heat colors)', /@keyframes drift/.test(css) && /\.aurora\{/.test(css) && !/\.aurora\{[^}]*var\(--h[1-4]\)/.test(css));
  check('the gradient is still with Reduce motion (global rule) and moves by transform only', /\.aurora\{[^}]*animation:drift/.test(css) && !/@keyframes drift\{[^}]*(left|top|background-position)/.test(css));
  check('weather scenes never filter the whole stream (heat colors stay true, cheap on a weak PC)', !/\.stage\.scene-[a-z-]+\{[^}]*filter:/.test(css) && css.indexOf('hue-rotate') < 0);
  check('weather scenes tint with a layer behind the panels', /\.scene-tint\{/.test(css) && read('site/live.html').indexOf('class="scene-tint"') > 0);
})();
check('stream: announcements keep rotating with Reduce motion on (rotation is content, not decoration)', read('site/js/live.js').indexOf('lessMotion() ? 0') < 0);

/* Manila time helper for the tests: Manila is UTC+8 all year (no daylight saving). */
function M(y, mo, d, h, mi){ return Date.UTC(y, mo - 1, d, h - 8, mi || 0); }
const HOUR = 3600000;

/* ---------- 2. shared client logic (core.js) ---------- */
const C = loadBrowser(['core.js']);
/* ---------- pasted advisories (CANORECO and schedules), and areas ---------- */
{
  const places = JSON.parse(read('site/data/places.json')), BGY = {};
  C.TOWNS.forEach(function(t){ BGY[t.id] = places.bgy.filter(function(b){ return b.m === t.psgc; }).map(function(b){ return b.n; }); });
  const canoreco = 'CANORECO Advisory:\nAng nararanasang biglaang pagkawala ng serbisyo ng kuryente ngayong Martes, 1 December 2026, mula 5:17 ng hapon ay dahil sa disturbance sa linya.\nAPEKTADONG LUGAR:\n> Bayan ng CAPALONGA maliban sa Brgy. Villa Aurora, Villa Belen, at San Antonio;\n> Brgys. Talobatib, Pangpang, Calabasa, Maot, Pag-asa, Malangcao-basud, Daguit, Submakin, Macogon, Exciban, Dumagmang, Bagong Silang 1, Bagong Silang 2, Bagong Silang 3, at bahagi ng Brgys. Matanlang, at Malatap sa bayan ng LABO;\n> Brgys. Tamisan, San Pedro, San Martin, San Jose, Dahican, Dayhagan, Salvacion, Santa Cruz, at bahagi ng Brgy. San Isidro sa bayan ng JOSE PANGANIBAN.';
  const r = C.parseAdvisory(canoreco, BGY);
  check('advisory: CANORECO power interruption, unscheduled', r.kind === 'power' && r.declaredBy === 'CANORECO' && r.title === 'Unscheduled power interruption' && !r.scheduled);
  check('advisory: starts 1 Dec 2026, 5:17 PM Manila', r.start === Date.UTC(2026, 11, 1, 9, 17) && r.end === null);
  check('advisory: three towns in order', JSON.stringify(r.towns) === JSON.stringify(['capalonga', 'labo', 'jose-panganiban']));
  check('advisory: Capalonga is all except three barangays', r.areas.capalonga.mode === 'except' && r.areas.capalonga.out.join('|') === 'Villa Aurora|Villa Belen|San Antonio');
  check('advisory: Labo 14 whole + 2 in part, names as on the map', r.areas.labo.in.length === 14 && r.areas.labo.part.join('|') === 'Matanlang|Malatap' && r.areas.labo.in.indexOf('Bagong Silang II') >= 0 && r.areas.labo.in.indexOf('Pag-Asa') >= 0);
  check('advisory: Jose Panganiban 8 whole + San Isidro in part', r.areas['jose-panganiban'].in.length === 8 && r.areas['jose-panganiban'].part.join() === 'San Isidro');
  check('advisory: every name found on the map', r.unmatched.length === 0, r.unmatched);
  const sched = 'SCHEDULED POWER INTERRUPTION\nPetsa: Disyembre 5, 2026 (Sabado)\nOras: 8:00 ng umaga hanggang 12:00 NN\nDahilan: Pagpapalit ng poste\nApektadong lugar: Brgys. Lag-on, Gubat at Borabod sa bayan ng DAET';
  const r2 = C.parseAdvisory(sched, BGY);
  check('schedule: scheduled, 8 AM to 12 noon on 5 Dec', r2.scheduled && r2.title === 'Scheduled power interruption' && r2.start === Date.UTC(2026, 11, 5, 0, 0) && r2.end === Date.UTC(2026, 11, 5, 4, 0));
  check('schedule: reason and Daet barangays', r2.reason === 'Pagpapalit ng poste' && r2.areas.daet.in.length === 3 && r2.unmatched.length === 0);
  check('areas: short text for cards', C.areasText({ towns: r.towns, areas: r.areas }) === 'Capalonga except Villa Aurora, Villa Belen and San Antonio; Labo: 16 barangays; Jose Panganiban: 9 barangays');
  check('areas: no areas falls back to the towns', C.areasText({ towns: ['daet'], barangays: 'Sitio X' }) === 'Daet · Sitio X');
  check('rainfall: three PAGASA colours with a card', ['yellow', 'orange', 'red'].every(function(k){ return C.RAINFALL[k] && C.rainCard(k).indexOf(k.toUpperCase()) > 0; }) && C.rainCard('') === '');
}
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

/* ---------- 3. the live link (connect in core.js) ---------- */
/* A fake clock and a fake WebSocket, so reconnects and polling can be stepped through. */
function fakeNet(fetchImpl){
  let t = 0, seq = 0; const timers = [], sockets = [], fetches = [];
  function FakeWS(url){ this.url = url; this.sent = []; sockets.push(this); }
  FakeWS.prototype.send = function(x){ this.sent.push(x); };
  FakeWS.prototype.close = function(){};
  const env = {
    WebSocket: FakeWS,
    setTimeout(fn, ms){ const id = ++seq; timers.push({ id: id, at: t + (ms || 0), fn: fn }); return id; },
    clearTimeout(id){ const i = timers.findIndex(function(x){ return x.id === id; }); if (i >= 0) timers.splice(i, 1); },
    setInterval(fn, ms){ const id = ++seq; const tick = function(){ fn(); timers.push({ id: id, at: t + ms, fn: tick }); }; timers.push({ id: id, at: t + ms, fn: tick }); return id; },
    clearInterval(id){ env.clearTimeout(id); },
    fetch(url){ fetches.push(url); return fetchImpl ? fetchImpl(url) : Promise.reject(new Error('offline')); }
  };
  env.clearInterval = function(id){ for (let i = timers.length - 1; i >= 0; i--) if (timers[i].id === id) timers.splice(i, 1); };
  function advance(ms){ const end = t + ms; for (;;){ timers.sort(function(a, b){ return a.at - b.at; }); const n = timers[0]; if (!n || n.at > end) break; timers.shift(); t = n.at; n.fn(); } t = end; }
  return { env: env, sockets: sockets, fetches: fetches, advance: advance };
}
const tick = function(){ return new Promise(function(r){ setImmediate(r); }); };
const liveChecks = (async function(){
  const net = fakeNet(), C6 = loadBrowser(['core.js'], net.env), got = [];
  C6.connect({ live: true, onState: function(s){ got.push(s); } });
  const ws = net.sockets[0];
  check('connect opens ws://host/api/live', ws && ws.url === 'ws://localhost/api/live', ws && ws.url);
  ws.onopen && ws.onopen();
  ws.onmessage({ data: JSON.stringify({ t: 'state', s: { rev: 3, now: Date.now() + 60000 } }) });
  check('a state message reaches onState', got.length === 1 && got[0].rev === 3);
  check('skew follows the server clock', Math.abs(C6.skew - 60000) < 2000 && Math.abs(C6.serverNow() - (Date.now() + 60000)) < 2000, C6.skew);
  ws.onmessage({ data: 'pong' });
  check('pong is ignored', got.length === 1);
  ws.onclose();
  net.advance(999);
  check('no reconnect before 1 s', net.sockets.length === 1);
  net.advance(1);
  check('reconnects after 1 s', net.sockets.length === 2);
  net.sockets[1].onclose();
  net.advance(1999);
  check('the second try waits longer (not yet at 1.999 s)', net.sockets.length === 2);
  net.advance(1);
  check('the second try waits 2 s', net.sockets.length === 3);
  net.advance(3000);
  check('while disconnected it checks /api/state every 5 s', net.fetches.filter(function(u){ return u === '/api/state'; }).length >= 1, net.fetches);
  await tick();
  check('a failed check is ignored (no undefined state)', got.every(function(s){ return s && s.rev; }));

  const pub = fakeNet(function(){ return Promise.resolve({ ok: true, json: function(){ return Promise.resolve({ rev: 9, now: Date.now() }); } }); });
  const C7 = loadBrowser(['core.js'], pub.env), got7 = [];
  C7.connect({ live: false, onState: function(s){ got7.push(s); } });
  await tick(); await tick();
  check('public pages never open a WebSocket', pub.sockets.length === 0);
  check('public pages load the state right away', got7.length === 1 && got7[0].rev === 9);
  pub.advance(60000); await tick(); await tick();
  check('public pages check again after 60 s', got7.length === 2, got7.length);

  /* a connection that goes quiet without closing (Wi-Fi drop, NAT timeout) is noticed */
  const quiet = fakeNet(), C8 = loadBrowser(['core.js'], quiet.env);
  C8.connect({ live: true, onState: function(){} });
  quiet.sockets[0].onopen();
  quiet.advance(30000);
  check('a ping is sent every 30 s', quiet.sockets[0].sent.indexOf('ping') >= 0);
  quiet.advance(10000);
  check('no pong 10 s after a ping → polling starts', quiet.fetches.length === 0 ? false : true, quiet.fetches);
  quiet.advance(1000);
  check('no pong 10 s after a ping → it reconnects', quiet.sockets.length === 2, quiet.sockets.length);
  const ok = fakeNet(), C9 = loadBrowser(['core.js'], ok.env);
  C9.connect({ live: true, onState: function(){} });
  ok.sockets[0].onopen(); ok.advance(30000); ok.sockets[0].onmessage({ data: 'pong' }); ok.advance(15000);
  check('a pong keeps the connection', ok.sockets.length === 1, ok.sockets.length);
})().catch(function(e){ check('live link checks ran', false, e.stack); });

/* ---------- weather loop: one per page, stops when idle (review findings) ---------- */
(function(){
  let queue = [], handlers = {}, reduced = false;
  const ctxStub = new Proxy({}, { get: function(t, k){ return k === 'createRadialGradient' ? function(){ return { addColorStop(){} }; } : function(){}; } });
  function canvas(){ return { clientWidth: 200, clientHeight: 100, width: 0, height: 0, isConnected: true, getContext(){ return ctxStub; } }; }
  const doc = { hidden: false, visibilityState: 'visible', addEventListener(n, fn){ (handlers[n] = handlers[n] || []).push(fn); }, documentElement: { classList: { toggle(){} } }, querySelector(){ return null; }, querySelectorAll(){ return []; }, body: {}, createElement(){ return {}; }, getElementById(){ return null; } };
  const CW = loadBrowser(['core.js'], { document: doc, requestAnimationFrame(fn){ queue.push(fn); return queue.length; }, matchMedia(){ return { matches: reduced, addEventListener(){} }; }, addEventListener(n, fn){ (handlers['w' + n] = handlers['w' + n] || []).push(fn); } });
  function step(){ const q = queue; queue = []; q.forEach(function(fn){ fn(16 * (step.n = (step.n || 0) + 1)); }); }
  let scene = 'rain'; const c1 = canvas();
  CW.startWeather(function(){ return c1; }, function(){ return scene; }, function(){ return []; });
  CW.startWeather(function(){ return c1; }, function(){ return scene; }, function(){ return []; });
  check('weather: starting it twice still runs one loop', queue.length === 1, queue.length);
  step(); step();
  check('weather: rain keeps exactly one frame queued', queue.length === 1, queue.length);
  (handlers.visibilitychange || []).forEach(function(h){ h(); }); (handlers.visibilitychange || []).forEach(function(h){ h(); });
  check('weather: hiding and showing the page never doubles the loop', queue.length === 1, queue.length);
  scene = 'clear-hot'; step();
  check('weather: clear weather stops the loop (nothing moves)', queue.length === 0, queue.length);
  scene = 'rain'; CW.startWeather(function(){ return c1; }, function(){ return scene; }, function(){ return []; });
  check('weather: a scene change wakes it again', queue.length === 1);
  c1.isConnected = false; step();
  check('weather: a canvas that was removed stops the loop', queue.length === 0, queue.length);
  const c2 = canvas(); CW.startWeather(function(){ return c2; }, function(){ return scene; }, function(){ return []; }); step();
  check('weather: a redrawn page picks up its new canvas', queue.length === 1 && c2.width > 0, [queue.length, c2.width]);
  reduced = true; step();
  check('weather: with Reduce motion it draws one still frame and stops', queue.length === 0);
  reduced = false;
  const sea = canvas(); scene = 'clear-hot'; CW.startWeather(function(){ return c2; }, function(){ return scene; }, function(){ return []; }, { seaOf: function(){ return sea; }, seaAlways: true, birds: true, signal: function(){ return 0; } }); step();
  check('weather: on the stream the sea keeps moving, even in clear weather', queue.length === 1);
  check('weather: the sea canvas is drawn too', sea.width > 0);
  check('birds only on clear days', read('site/js/core.js').indexOf("(sc === 'clear-hot' || sc === 'extreme-heat') && !still && ") > 0);
})();

/* ---------- 7. the map (map.js) ---------- */
(function(){
  const CM = loadBrowser(['core.js', 'map.js']);
  const towns = JSON.parse(read('site/data/towns.geojson')), nb = JSON.parse(read('site/data/neighbors.geojson'));
  const svg = CM.mapSVG(towns, nb, { heatLevel: 3, spotlight: 'daet', marked: { labo: true, talisay: true }, labels: 'full', interactive: true });
  const ids = (svg.match(/data-town="([a-z-]+)"/g) || []).map(function(x){ return x.slice(11, -1); });
  check('map: 12 town shapes', (svg.match(/class="town/g) || []).length === 12);
  check('map: town ids match TOWNS', JSON.stringify(ids.slice().sort()) === JSON.stringify(CM.TOWNS.map(function(t){ return t.id; }).sort()), ids);
  check('map: neighbours are labelled', svg.indexOf('CAMARINES SUR') > 0 && svg.indexOf('QUEZON') > 0 && svg.indexOf('Philippine Sea') > 0);
  check('map: one spotlight town', (svg.match(/class="town spot"/g) || []).length === 1);
  check('map: blue markers on the marked towns', (svg.match(/class="ann"/g) || []).length === 2);
  check('map: towns can be reached with the keyboard', (svg.match(/tabindex="0"/g) || []).length === 12 && svg.indexOf('aria-label="Labo: open town page"') > 0);
  const plain = CM.mapSVG(towns, nb, { heatLevel: 0, spotlight: null, marked: {}, labels: 'short', interactive: false });
  check('map: not interactive means no tab stops', plain.indexOf('tabindex') < 0 && plain.indexOf('>SLR<') > 0);
  /* the towns must land inside the picture; the neighbours are meant to run past its edges (cut off by the panel) */
  const nums = (svg.match(/data-town="[a-z-]+" d="[^"]+"/g) || []).join(' ').replace(/data-town="[a-z-]+"/g, '').match(/-?\d+(\.\d+)?/g).map(Number);
  check('map: every town point lands inside the picture', nums.length > 100 && nums.every(function(n){ return n >= 0 && n <= 1000; }), [Math.min.apply(null, nums), Math.max.apply(null, nums)]);
  const evil = JSON.parse(JSON.stringify(towns)); evil.features[0].properties.adm3_en = 'Basud<script>';
  check('map: names are escaped', CM.mapSVG(evil, nb, { marked: {} }).indexOf('<script>') < 0);
  check('map: picked towns are filled (town picker)', (CM.mapSVG(towns, nb, { selected: { labo: true, daet: true } }).match(/class="town sel"|class="town sel spot"/g) || []).length === 2);
  /* 3D details: mountains, trees and houses */
  const withProps = CM.mapSVG(towns, nb, { props: true });
  check('3D details: a props layer with mountains at the real high ground', withProps.indexOf('class="props"') > 0 && (withProps.match(/class="mtn"/g) || []).length === CM.MOUNTAINS.length && CM.MOUNTAINS.length >= 6);
  check('3D details: trees and houses in every town', (withProps.match(/class="tree"/g) || []).length >= 12 * 6 && (withProps.match(/class="house"/g) || []).length === 12 * 4);
  check('3D details: placed the same way every time', CM.mapSVG(towns, nb, { props: true }) === withProps);
  check('3D details: no props unless asked', CM.mapSVG(towns, nb, {}).indexOf('class="props"') < 0);
  const treeXY = (withProps.match(/class="tree" transform="translate\(([-\d.]+) ([-\d.]+)/g) || []).map(function(t){ return t.match(/translate\(([-\d.]+) ([-\d.]+)/).slice(1).map(Number); });
  check('3D details: every tree stands inside the picture', treeXY.length > 0 && treeXY.every(function(p){ return p[0] >= 0 && p[0] <= 1000 && p[1] >= 0 && p[1] <= 760; }));
  const sat = CM.mapSVG(towns, nb, { satellite: true });
  check('satellite: the saved image sits under the town borders', sat.indexOf('<image') > 0 && sat.indexOf('data/satellite.jpg') > 0 && sat.indexOf('<image') < sat.indexOf('class="land"') && sat.indexOf('map-svg sat') > 0);
  const withIcon = CM.mapSVG(towns, nb, { marked: { labo: 'water', daet: 'class', talisay: true } });
  check('map: markers show the announcement type icon', withIcon.indexOf(CM.ICONS.water) > 0 && withIcon.indexOf(CM.ICONS.school) > 0 && (withIcon.match(/class="ann"/g) || []).length === 3);
  /* Phase 1.5: 3D zoom */
  const boxes = CM.townBoxes(towns);
  check('townBoxes: 12 boxes inside the 1000x760 map', Object.keys(boxes).length === 12 && Object.keys(boxes).every(function(k){ const b = boxes[k]; return b.x >= 0 && b.y >= 0 && b.x + b.w <= 1000 && b.y + b.h <= 760 && b.w > 0 && b.h > 0; }), boxes.daet);
  const z = CM.zoomTransform(boxes.labo, 1000, 760, 0.55);
  const cx = (boxes.labo.x + boxes.labo.w / 2) * z.s + z.tx, cy = (boxes.labo.y + boxes.labo.h / 2) * z.s + z.ty;
  check('zoomTransform centres the town', Math.abs(cx - 500) < 1 && Math.abs(cy - 380) < 1, [cx, cy, z]);
  check('zoomTransform never zooms past 4x', CM.zoomTransform({ x: 500, y: 380, w: 2, h: 2 }, 1000, 760, 0.55).s === 4);
  check('zoomTransform is pure (a second tap can safely retarget)', JSON.stringify(CM.zoomTransform(boxes.labo, 1000, 760, 0.55)) === JSON.stringify(z));
  const lifted = CM.mapSVG(towns, nb, { lift: 'labo' });
  check('the chosen town is lifted: side walls plus a top', lifted.indexOf('class="lift"') > 0 && (lifted.match(/class="wall"/g) || []).length === 6 && (lifted.match(/class="top"/g) || []).length === 1);
  const stub = function(){ const st = {}; return { style: st, clientWidth: 1000, offsetWidth: 1000 }; };
  const tiltEl = stub(), planeEl = stub(), camEl = { querySelector(q){ return q === '.tilt' ? tiltEl : planeEl; }, classList: { add(){}, remove(){} } };
  CM.setCamera(camEl, boxes, 'labo', { tilt: 0, instant: true });
  check('setCamera: tilt 0 means no tilt (used with Reduce motion)', tiltEl.style.transform === 'rotateX(0deg)', tiltEl.style.transform);
})();

/* ---------- 8. the stream screen (live.js) ---------- */
(function(){
  const LV = loadBrowser(['core.js', 'map.js', 'live.js']);
  const five = [0, 1, 2, 3, 4].map(function(i){ return { id: 'a' + i }; });
  /* pages of the right column: with no screen to measure (here) two a page, in order; on air each card is measured */
  const pg = LV.annPages(five, 0, { level: 0 }).map(function(p){ return p.map(function(a){ return a.id; }).join(); }).join('|');
  check('pages: two a page when nothing can be measured', pg === 'a0,a1|a2,a3|a4', pg);
  check('pages: none for no announcements', LV.annPages([], 0, {}).length === 0);
  check('scene auto at Danger is extreme heat', LV.sceneFor({ live: { scene: 'auto' } }, 3) === 'extreme-heat');
  check('scene auto at Extreme Caution is clear and hot', LV.sceneFor({ live: { scene: 'auto' } }, 2) === 'clear-hot');
  check('a locked scene wins over auto', LV.sceneFor({ live: { scene: 'clear-hot' } }, 4) === 'clear-hot');
  /* town tour */
  const tn = M(2026, 11, 28, 13, 0), ann = function(id, towns, o){ return Object.assign({ id: id, kind: 'class', title: 't', towns: towns, start: tn - HOUR, end: null }, o); };
  const tourSt = { live: { spotlight: 'tour' }, announcements: [ann('a', ['labo', 'daet']), ann('b', ['vinzons']), ann('c', ['basud'], { start: tn + HOUR })] };
  const at = function(st, k){ return LV.tourTown(st, k * 15000); };
  const T0 = Math.ceil(tn / (15000 * 4)) * 15000 * 4;   /* start of a cycle: 3 towns + the province = 4 slots */
  check('tour visits towns with announcements in effect, A to Z, then the province', [0, 1, 2, 3].map(function(k){ return LV.tourTown(tourSt, T0 + k * 15000); }).join() === 'daet,labo,vinzons,', [0, 1, 2, 3].map(function(k){ return LV.tourTown(tourSt, T0 + k * 15000); }));
  check('tour repeats', LV.tourTown(tourSt, T0 + 4 * 15000) === 'daet');
  check('tour skips upcoming announcements', [0, 1, 2, 3].every(function(k){ return LV.tourTown(tourSt, T0 + k * 15000) !== 'basud'; }));
  check('tour with nothing in effect stays on the province', LV.tourTown({ live: { spotlight: 'tour' }, announcements: [] }, T0) === null);
  check('spotlight off: no town', LV.tourTown({ live: { spotlight: 'none' }, announcements: tourSt.announcements }, T0) === null);
  check('pinned town: always that town', LV.tourTown({ live: { spotlight: 'mercedes' }, announcements: tourSt.announcements }, T0 + 30000) === 'mercedes');
  check('announcement pages hold for 14 s', LV.ANN_PAGE_MS === 14000);
  const busy = { live: { spotlight: 'tour' }, announcements: [ann('x1', ['labo']), ann('x2', ['labo']), ann('x3', ['labo']), ann('y', ['vinzons'])] };
  const plan = LV.tourPlan(busy, T0);
  check('tour: a town with 3 announcements stays for both its pages (28 s); others 15 s', JSON.stringify(plan.slots.map(function(x){ return [x.town, x.ms]; })) === '[["labo",28000],["vinzons",15000],[null,15000]]', plan.slots);
  const cyc = plan.cycle, base = Math.ceil(T0 / cyc) * cyc;
  check('tour: pages turn inside the visit, every 14 s', LV.tourPage(busy, base + 1000).town === 'labo' && LV.tourPage(busy, base + 1000).page === 0 && LV.tourPage(busy, base + 15000).page === 1 && LV.tourPage(busy, base + 29000).town === 'vinzons');
  check('the ticker carries only staff lines (no heat tips)', read('site/js/live.js').indexOf('settings.tips') < 0);
  /* Phase 1.5: weather mood */
  const N = function(h, m){ return M(2026, 11, 28, h, m || 0); };
  check('night from 18:00', LV.isNight(N(19)) === true && LV.isNight(N(18, 0)) === true);
  check('still night at 05:00, day at 05:30', LV.isNight(N(5)) === true && LV.isNight(N(5, 30)) === false);
  check('day at 1:42 PM', LV.isNight(N(13, 42)) === false);
  const wx = function(kind, ageH){ return { kind: kind, cloud: kind === 'clear' ? 10 : 90, at: N(13, 42) - (ageH || 0) * 3600000 }; };
  const S = function(scene, weather){ return { live: { scene: scene }, weather: weather || null }; };
  check('a locked scene beats the weather', LV.sceneFor(S('rain', wx('clear')), 0, N(13, 42)) === 'rain');
  check('auto: thunderstorm weather at noon', LV.sceneFor(S('auto', wx('thunderstorm')), 3, N(12)) === 'thunderstorm');
  check('auto: rain beats night', LV.sceneFor(S('auto', { kind: 'rain', cloud: 90, at: N(19, 50) }), 0, N(20)) === 'rain');
  check('auto: clear evening is night', LV.sceneFor(S('auto', wx('clear')), 3, N(19)) === 'night');
  check('auto: cloudy afternoon', LV.sceneFor(S('auto', wx('cloudy')), 1, N(13, 42)) === 'cloudy');
  check('auto: weather older than 2 h is ignored', LV.sceneFor(S('auto', wx('rain', 3)), 3, N(13, 42)) === 'extreme-heat');
  check('auto: Danger, clear, noon is extreme heat', LV.sceneFor(S('auto', wx('clear')), 3, N(12)) === 'extreme-heat');
  check('auto: no weather at all falls back to time and heat', LV.sceneFor(S('auto', null), 1, N(12)) === 'clear-hot');
  check('auto: a typhoon signal shows the typhoon scene, even at night', LV.sceneFor({ live: { scene: 'auto', signal: 2 }, weather: wx('clear') }, 3, N(20)) === 'typhoon');
  check('a locked scene still beats a typhoon signal', LV.sceneFor({ live: { scene: 'night', signal: 2 } }, 0, N(12)) === 'night');
  check('clock with seconds', LV.fmtTimeSec(M(2026, 11, 28, 13, 42) + 7000) === '1:42:07 PM', LV.fmtTimeSec(M(2026, 11, 28, 13, 42) + 7000));
  const sugState = { heat: { province: { readings: { '2026-11-28': { value: 44, releasedAt: M(2026, 11, 28, 11, 0) } }, history: [] } }, settings: { releaseTimes: ['05:00', '11:00', '17:00'] }, live: { signal: 2 }, announcements: [{ id: 'a', kind: 'class', title: 'No face-to-face classes this afternoon', towns: ['daet', 'labo'], start: N(12), end: null }, { id: 'b', kind: 'water', title: 'Water service interruption', towns: ['vinzons'], start: N(14), end: null }] };
  const sug = LV.suggestions(sugState, N(13, 42));
  check('suggestions: heat reading line', sug.ticker.some(function(t){ return t === 'PAGASA heat index today: 44°C (Danger), Daet station'; }), sug.ticker);
  check('suggestions: next update line', sug.ticker.some(function(t){ return t === 'Next PAGASA heat index update: 5:00 PM'; }));
  check('suggestions: one line per announcement in effect, type in capitals', sug.ticker.some(function(t){ return t === 'CLASS SUSPENSION: No face-to-face classes this afternoon (Daet, Labo)'; }) && !sug.ticker.some(function(t){ return t.indexOf('Water service') >= 0; }));
  check('suggestions: typhoon signal line', sug.ticker.some(function(t){ return t.indexOf('Tropical Cyclone Wind Signal No. 2') >= 0; }) && sug.banner.some(function(b){ return b.kind === 'typhoon'; }));
  check('suggestions: banner lines carry their type', sug.banner.some(function(b){ return b.kind === 'class' && b.text === 'Classes suspended: Daet, Labo'; }), sug.banner);

  /* shared cards (core.js) */
  const now = M(2026, 11, 28, 13, 42), T = ['05:00', '11:00', '17:00'];
  const st = { heat: { province: { readings: { '2026-11-28': { value: 44, releasedAt: M(2026, 11, 28, 11, 5), source: 'PAGASA · Daet station · applies province-wide' } }, history: [] } }, settings: { releaseTimes: T, tips: { 3: ['Drink water often'] } }, announcements: [] };
  const card = LV.heatCard(st, now);
  check('heat card: value, level, source and as-of', card.indexOf('44') > 0 && card.indexOf('3</span>Danger') > 0 && card.indexOf('PAGASA · Daet station · applies province-wide') > 0 && card.indexOf('As of 11:05 AM') > 0, card);
  const stale = LV.heatCard(Object.assign({}, st, { heat: { province: { readings: { '2026-11-28': { value: 44, releasedAt: M(2026, 11, 27, 17, 0) } }, history: [] } } }), now);
  check('heat card: waiting for PAGASA', stale.indexOf('Waiting for PAGASA’s 11:00 AM release') > 0 && stale.indexOf('stale') > 0, stale);
  check('heat card: no reading yet', LV.heatCard(Object.assign({}, st, { heat: { province: { readings: {}, history: [] } } }), now).indexOf('No reading yet') > 0);
  const tmr = LV.heatCard(Object.assign({}, st, { heat: { province: { readings: { '2026-11-28': st.heat.province.readings['2026-11-28'], '2026-11-29': { value: 45, kind: 'forecast', releasedAt: M(2026, 11, 28, 17, 0) } }, history: [] } } }), now);
  check('heat card: shows tomorrow’s forecast when entered', tmr.indexOf('Tomorrow') > 0 && tmr.indexOf('45°C') > 0 && tmr.indexOf('Danger') > 0, tmr);
  const carried = { heat: { province: { readings: {}, history: [{ date: '2026-11-27', value: 41, releasedAt: M(2026, 11, 27, 17, 0), source: 'PAGASA · Daet station · applies province-wide' }] } }, settings: { releaseTimes: T, tips: {} }, announcements: [] };
  const hsC = LV.heatStatus(carried, now);
  check('heatStatus: with no reading today, the last one is carried over', hsC.today === null && hsC.shown && hsC.shown.value === 41 && hsC.waiting === '11:00 AM', hsC);
  const cc = LV.heatCard(carried, now);
  check('heat card: the number never vanishes (yesterday shown muted, dated)', cc.indexOf('41') > 0 && cc.indexOf('stale') > 0 && cc.indexOf('As of Fri, Nov 27, 5:00 PM') > 0, cc);
  const cls = { id: 'a1', kind: 'class', title: 'No classes <b>today</b>', towns: ['daet', 'labo'], start: now - HOUR, end: null, part: 'pm', declaredBy: 'the Governor', reason: 'heat', levels: ['kinder', 'jhs'], schools: 'both', shiftModular: true, sourceUrl: 'https://facebook.com/x' };
  const ac = LV.announcementCard(cls, now, { level: LV.heatLevel(44) });
  check('announcement card: class details', ac.indexOf('CLASS SUSPENSION') > 0 && ac.indexOf('In effect') > 0 && ac.indexOf('Kinder, Junior High') > 0 && ac.indexOf('public and private') > 0 && ac.indexOf('Daet, Labo') > 0 && ac.indexOf('Shift to modular learning') > 0 && ac.indexOf('Declared by the Governor') > 0, ac);
  check('announcement card: title is escaped', ac.indexOf('<b>today') < 0 && ac.indexOf('&lt;b&gt;today') > 0);
  check('announcement card: heat reason shows the level', ac.indexOf('3 · Danger') > 0);
  const okc = LV.announcementCard(Object.assign({}, cls, { lifted: true, liftedAt: now - HOUR }), now, {});
  check('announcement card: lifted class says Classes resume, in mint', okc.indexOf('class="pn card ok"') >= 0 && okc.indexOf('Classes resume') > 0 && okc.indexOf('Lifted') > 0, okc);
  check('announcement card: an all clear does not show the heat reason', LV.announcementCard(Object.assign({}, cls, { lifted: true, liftedAt: now - HOUR }), now, { level: LV.heatLevel(44) }).indexOf('Reason') < 0);
  check('announcement card: all towns', LV.announcementCard(Object.assign({}, cls, { towns: 'all' }), now, {}).indexOf('All towns') > 0);
  check('icons are inline SVG', LV.ic('check').indexOf('<svg class="ic"') === 0);
  check('every announcement type has its own icon', Object.keys(LV.KIND_LABEL).every(function(k){ return LV.ICONS[LV.KIND_ICON[k]]; }) && new Set(Object.keys(LV.KIND_ICON).map(function(k){ return LV.KIND_ICON[k]; })).size === Object.keys(LV.KIND_LABEL).length && LV.KIND_LABEL.program === 'Government program');
  check('announcement card starts with a big type bar in capitals, with its icon', LV.announcementCard(cls, now, {}).indexOf('<div class="kind-bar k-class"><svg class="ic"') >= 0 && LV.announcementCard(cls, now, {}).indexOf('>CLASS SUSPENSION<') > 0);
  (function(){
    const day = M(2026, 11, 28, 13, 42);   // a Saturday
    check('fuel week is the Tuesday on or before today', LV.fuelWeek(day) === '2026-11-24' && LV.fuelWeek(M(2026, 11, 24, 8, 0)) === '2026-11-24' && LV.fuelWeek(M(2026, 11, 23, 8, 0)) === '2026-11-17');
    const st = { live: { tickerAuto: { heat: false, next: false, announcements: false, fuel: true }, ticker: ['Own line'] }, heat: { province: { readings: {}, history: [] } }, settings: {}, announcements: [],
      fuel: { stations: [{ id: 's1', name: 'Petron Daet', town: 'daet', logo: '' }, { id: 's2', name: 'Shell Labo', town: 'labo', logo: '' }], weeks: { '2026-11-17': { s1: { diesel: 57.4, gas91: 61.1 } }, '2026-11-24': { s1: { diesel: 58.2, gas91: 61.1 }, s2: { diesel: 59 } } } } };
    const fb = LV.fuelBoard(st, day);
    check('fuel board compares with the week before', fb.week === '2026-11-24' && fb.prev === '2026-11-17' && fb.rows[0].diesel.change === 0.8 && fb.rows[0].gas91.change === 0 && fb.rows[1].diesel.change === null);
    const html = LV.fuelBoardHTML(fb);
    check('fuel board shows the change with an arrow and words', html.indexOf('▲ 0.80') > 0 && html.indexOf('No change') > 0 && html.indexOf('>New<') > 0 && html.indexOf('₱58.20') > 0);
    const lines = LV.tickerLines(st, day);
    check('the ticker builds short fuel lines, then staff lines', lines[0] === 'FUEL · Petron Daet · Diesel ₱58.20 ▲0.80 · Gasoline ₱61.10' && lines[lines.length - 1] === 'Own line', lines);
    check('no fuel prices yet: no board', LV.fuelBoard(Object.assign({}, st, { fuel: { stations: [], weeks: {} } }), day) === null);
  })();
  check('night lights follow the clock, not the weather look', read('site/js/terrain3d.js').indexOf("state.night || state.scene === 'night'") > 0 && read('site/js/live.js').indexOf('night: isNight(now)') > 0);
  check('NEW for 10 minutes, then UPDATED after a change', LV.freshness({ created: 1000, at: 1000 }, 1000 + 60000) === 'new' && LV.freshness({ created: 0, at: 3600000 }, 3600000 + 60000) === 'updated' && LV.freshness({ created: 0, at: 0 }, 3600000) === '');
  check('tips get icons that fit', LV.tipIcon('Drink water often') === 'water' && LV.tipIcon('Stay in the shade from 10 AM to 4 PM') === 'cooling' && LV.tipIcon('Check on older family members') === 'users' && LV.tipIcon('Wear light, loose clothes') === 'shirt');
  check('map marker shows the most pressing type', LV.pickKind('cooling', 'water') === 'water' && LV.pickKind('water', 'general') === 'water' && LV.pickKind(undefined, 'power') === 'power');
  check('a class suspension that also covers work says so on the card', LV.announcementCard(Object.assign({}, cls, { alsoWork: true }), now, {}).indexOf('>CLASS AND WORK SUSPENSION<') > 0 && LV.kindLabel({ kind: 'work' }) === 'Work suspension');
})();

/* ---------- 9. the control panel (admin.js) ---------- */
(function(){
  const AD = loadBrowser(['core.js', 'map.js', 'hazards.js', 'admin.js']);
  const now = M(2026, 11, 28, 13, 42);
  const h = AD.formToAction('heat', { value: '44', validFor: 'today', kind: 'forecast', releasedDate: '2026-11-28', releasedTime: '11:00' }, now);
  check('heat form → heat.set', h.type === 'heat.set' && h.value === 44 && h.validFor === '2026-11-28' && h.kind === 'forecast' && h.releasedAt === '2026-11-28T11:00:00+08:00', h);
  check('heat form: tomorrow', AD.formToAction('heat', { value: '40', validFor: 'tomorrow', kind: 'forecast', releasedDate: '2026-11-28', releasedTime: '17:00' }, now).validFor === '2026-11-29');
  check('heat form: empty value → null (the server explains)', AD.formToAction('heat', { value: '', validFor: 'today', kind: 'forecast', releasedDate: '2026-11-28', releasedTime: '11:00' }, now).value === null);
  check('heat form: 44.5 stays 44.5 (the server refuses it)', AD.formToAction('heat', { value: '44.5', validFor: 'today' }, now).value === 44.5);
  const base = { kind: 'class', title: ' No classes ', allTowns: false, towns: ['daet', 'labo'], startDate: '2026-11-28', startTime: '12:00', endDate: '', endTime: '', part: 'pm', declaredBy: 'the Governor', reason: 'heat', levels: ['jhs'], schools: 'both', shiftModular: true, sourceUrl: '', details: '', help: '', barangays: '' };
  const a = AD.formToAction('announce', base, now);
  check('announcement form → announce.save', a.type === 'announce.save' && a.kind === 'class' && a.title === 'No classes' && a.towns.join() === 'daet,labo' && a.start === '2026-11-28T12:00:00+08:00' && a.end === '' && a.levels.join() === 'jhs' && a.schools === 'both' && a.shiftModular === true, a);
  check('announcement form: All towns', AD.formToAction('announce', Object.assign({}, base, { allTowns: true }), now).towns === 'all');
  check('announcement form: end date and time', AD.formToAction('announce', Object.assign({}, base, { endDate: '2026-11-28', endTime: '17:00' }), now).end === '2026-11-28T17:00:00+08:00');
  const w = AD.formToAction('announce', Object.assign({}, base, { kind: 'water' }), now);
  check('announcement form: not a class → no class fields', !('levels' in w) && !('schools' in w) && !('shiftModular' in w) && !('part' in w), w);
  const grp = function(o){ return AD.formToAction('announce', Object.assign({}, base, o), now); };
  check('All levels covers the rest', JSON.stringify(grp({ levels: ['jhs', 'all'] }).levels) === '["all"]');
  check('Both schools covers the rest; public + private = both', grp({ schools: ['public', 'both'] }).schools === 'both' && grp({ schools: ['public', 'private'] }).schools === 'both' && grp({ schools: ['private'] }).schools === 'private');
  check('Whole day covers the rest; morning + afternoon = whole day', grp({ part: ['am', 'whole'] }).part === 'whole' && grp({ part: ['am', 'pm'] }).part === 'whole' && grp({ part: ['pm'] }).part === 'pm' && grp({ part: [] }).part === 'whole');
  check('class and work stay separate; a class suspension can also cover work', grp({ alsoWork: true }).kind === 'class' && grp({ alsoWork: true }).alsoWork === true && grp({}).alsoWork === false && AD.formToAction('announce', Object.assign({}, base, { kind: 'work' }), now).kind === 'work');
  check('announcement form: editing keeps the id', AD.formToAction('announce', Object.assign({}, base, { id: 'a1' }), now).id === 'a1');
  /* Phase 1.5: easier editing */
  const ids = AD.TEMPLATES.map(function(t){ return t.id; });
  check('7 templates with unique ids and known types', AD.TEMPLATES.length === 7 && new Set(ids).size === 7 && AD.TEMPLATES.every(function(t){ return Object.keys(AD.KIND_LABEL).indexOf(t.fields.kind) >= 0; }), ids);
  check('class suspension template for heat in the afternoon', (function(){ const t = AD.TEMPLATES.find(function(x){ return x.id === 'class-heat-pm'; }); return t && t.fields.part === 'pm' && t.fields.reason === 'heat' && t.fields.declaredBy === 'the Governor' && t.fields.shiftModular === true; })());
  check('time shortcut: this afternoon', JSON.stringify(AD.timeShortcut('noon', now)) === '{"date":"2026-11-28","time":"12:00"}', AD.timeShortcut('noon', now));
  check('time shortcut: tomorrow morning', JSON.stringify(AD.timeShortcut('tomorrow', now)) === '{"date":"2026-11-29","time":"07:00"}');
  check('time shortcut: now', JSON.stringify(AD.timeShortcut('now', now)) === '{"date":"2026-11-28","time":"13:42"}');
  check('time shortcuts: until 5 PM and end of day', AD.timeShortcut('5pm', now).time === '17:00' && AD.timeShortcut('eod', now).time === '23:59');
  const mem = {}; const AD2 = loadBrowser(['core.js', 'map.js', 'hazards.js', 'admin.js'], { localStorage: { getItem(k){ return k in mem ? mem[k] : null; }, setItem(k, v){ mem[k] = String(v); }, removeItem(k){ delete mem[k]; } } });
  AD2.saveDraft('announce', { title: 'Draft one', towns: ['labo'] });
  check('a draft is kept and comes back', AD2.loadDraft('announce').title === 'Draft one' && 'hw_draft_announce' in mem);
  AD2.clearDraft('announce');
  check('a cleared draft is gone', AD2.loadDraft('announce') === null);
  const AD3 = loadBrowser(['core.js', 'map.js', 'hazards.js', 'admin.js'], { localStorage: { getItem(){ throw new Error('blocked'); }, setItem(){ throw new Error('blocked'); }, removeItem(){ throw new Error('blocked'); } } });
  check('drafts never crash when storage is blocked', AD3.loadDraft('announce') === null && (AD3.saveDraft('announce', { a: 1 }), true));
  /* drafts: new and each edit are kept apart (review finding) */
  check('draft key: new announcement', AD.draftKey(null) === 'announce:new' && AD.draftKey(undefined) === 'announce:new');
  check('draft key: an edit has its own key per announcement', AD.draftKey('a1') === 'announce:a1');
  AD2.saveDraft(AD2.draftKey('a1'), { id: 'a1', title: 'Edit in progress' });
  check('an edit draft never comes back as a new announcement', AD2.loadDraft(AD2.draftKey(null)) === null);
  const st2 = { announcements: [], settings: { releaseTimes: ['05:00'] } };
  check('no draft, no resume bar', AD2.viewAnnouncements(st2).indexOf('data-act="resumeDraft"') < 0);
  AD2.saveDraft(AD2.draftKey(null), { title: 'Half done', towns: ['labo'] });
  check('a new-announcement draft shows a Resume bar on the list', AD2.viewAnnouncements(st2).indexOf('data-act="resumeDraft"') > 0 && AD2.viewAnnouncements(st2).indexOf('Half done') > 0);
  check('a template with no start time still draws the form (start = now)', (function(){ try { const h = AD.annForm(Object.assign({ towns: [] }, AD.TEMPLATES[0].fields)); return h.indexOf('No face-to-face classes this afternoon') > 0 && h.indexOf('name="startDate" type="date" value="20') > 0; } catch (e) { return false; } })());
  check('announcement form: an end date without a time is not silently dropped', AD.formToAction('announce', Object.assign({}, base, { endDate: '2026-11-28', endTime: '' }), now).end === 'invalid');
  check('announcement form: an end time without a date is not silently dropped', AD.formToAction('announce', Object.assign({}, base, { endDate: '', endTime: '17:00' }), now).end === 'invalid');
  check('heat form: a release date without a time is flagged', AD.formToAction('heat', { value: '44', validFor: 'today', kind: 'forecast', releasedDate: '2026-11-28', releasedTime: '' }, now).releasedAt === 'invalid');
})();

/* ---------- 10. towns at a glance (core.js townCounts, used by the panel's town filter) ---------- */
(function(){
  const PB = loadBrowser(['core.js']);
  const now = M(2026, 11, 28, 13, 42);
  const A = function(o){ return Object.assign({ id: 'x', kind: 'general', start: now - HOUR, end: null }, o); };
  const counts = PB.townCounts({ announcements: [A({ id: 'a', towns: ['daet', 'labo'] }), A({ id: 'b', towns: 'all' }), A({ id: 'c', towns: ['daet'], end: now - 60000 })] }, now);
  check('townCounts: Daet 2, Labo 2, Vinzons 1 (ended not counted)', counts.daet === 2 && counts.labo === 2 && counts.vinzons === 1, counts);
  check('townCounts: lifted all-clear not counted', PB.townCounts({ announcements: [A({ towns: ['daet'], lifted: true, liftedAt: now - HOUR })] }, now).daet === 0);
  check('there is no public site: "/" opens the control panel', read('site/index.html').indexOf("location.replace('/admin'") > 0 && !fs.existsSync(path.join(root, 'site/js/public.js')));
})();

/* ---------- 11. later sections are added by later tasks ---------- */
(async function(){
  await liveChecks;
  try {
    /* ---------- 4. worker state rules (worker/logic.js) ---------- */
    const W = await loadModule('worker/logic.js');
    const now = M(2026, 11, 28, 13, 42), today = '2026-11-28', tomorrow = '2026-11-29';
    const s0 = W.defaultState(now);
    check('default state: rev 0, PAGASA source line, release times', s0.rev === 0 && s0.settings.station === 'PAGASA · Daet station · applies province-wide' && JSON.stringify(s0.settings.releaseTimes) === '["05:00","11:00","17:00"]');
    check('default state: tips for every level', [1, 2, 3, 4].every(function(l){ return s0.settings.tips[l].length >= 3; }));
    const heat = function(o){ return Object.assign({ type: 'heat.set', value: 44, validFor: today, kind: 'forecast', releasedAt: new Date(M(2026, 11, 28, 11, 5)).toISOString() }, o); };
    const before = JSON.stringify(s0);
    const r1 = W.applyAction(s0, heat(), 'staff@pio', now);
    check('heat.set saves the reading with the source line', r1.ok && r1.state.heat.province.readings[today].value === 44 && r1.state.heat.province.readings[today].source === 'PAGASA · Daet station · applies province-wide' && r1.state.rev === 1, r1);
    check('applyAction never changes the state it was given', JSON.stringify(s0) === before);
    const bad = W.applyAction(s0, heat({ value: 440 }), 'x', now);
    check('heat 440 is refused on the value field', !bad.ok && bad.field === 'value' && bad.error === 'Enter the heat index in °C, between 15 and 70.', bad);
    check('empty heat value is refused', !W.applyAction(s0, heat({ value: '' }), 'x', now).ok && !W.applyAction(s0, heat({ value: null }), 'x', now).ok);
    check('heat value 44.5 is refused (whole numbers)', !W.applyAction(s0, heat({ value: 44.5 }), 'x', now).ok);
    check('a reading for 3 days ahead is refused', !W.applyAction(s0, heat({ validFor: '2026-12-01' }), 'x', now).ok);
    check('a reading for tomorrow is fine', W.applyAction(s0, heat({ validFor: tomorrow }), 'x', now).ok);
    check('a release time in the future is refused', !W.applyAction(s0, heat({ releasedAt: new Date(now + 3600000).toISOString() }), 'x', now).ok);
    const r2 = W.applyAction(r1.state, heat({ value: 45 }), 'x', now);
    check('a second reading for the same date replaces the first, one history entry', r2.ok && r2.state.heat.province.readings[today].value === 45 && r2.state.heat.province.history.filter(function(h){ return h.date === today; }).length === 1 && r2.state.heat.province.history[0].value === 45, r2.state && r2.state.heat.province.history);
    let hs = s0;
    for (let i = 0; i < 61; i++){ const t = now + i * 86400000; hs = W.applyAction(hs, heat({ validFor: W.dateKey(t), releasedAt: new Date(t - 60000).toISOString() }), 'x', t).state; }
    check('history keeps the last 60 dates', hs.heat.province.history.length === 60 && hs.heat.province.history[0].date === W.dateKey(now + 86400000), hs.heat.province.history[0]);
    check('history entries keep the release time and source (so the number can be carried over)', r1.state.heat.province.history[0].releasedAt === M(2026, 11, 28, 11, 5) && r1.state.heat.province.history[0].source === 'PAGASA · Daet station · applies province-wide', r1.state.heat.province.history[0]);

    const ann = function(o){ return Object.assign({ type: 'announce.save', kind: 'class', title: 'No face-to-face classes this afternoon', towns: ['daet', 'labo'], start: new Date(now).toISOString(), end: '', part: 'pm', declaredBy: 'the Governor', reason: 'heat', levels: ['kinder', 'elementary', 'jhs'], schools: 'both', shiftModular: true }, o); };
    const noTowns = W.applyAction(s0, ann({ towns: [] }), 'x', now);
    check('an announcement with no towns is refused', !noTowns.ok && noTowns.field === 'towns' && noTowns.error === 'Pick at least one town, or All towns.', noTowns);
    const cw = W.applyAction(s0, ann({ alsoWork: true }), 'x', now);
    check('a class suspension can also cover work', cw.ok && cw.state.announcements[0].alsoWork === true);
    check('an unknown town is refused', !W.applyAction(s0, ann({ towns: ['daet', 'atlantis'] }), 'x', now).ok);
    const backwards = W.applyAction(s0, ann({ end: new Date(now - 60000).toISOString() }), 'x', now);
    check('an end before the start is refused', !backwards.ok && backwards.field === 'end' && backwards.error === 'The end time must be after the start time.', backwards);
    check('a class suspension without levels is refused', !W.applyAction(s0, ann({ levels: [] }), 'x', now).ok);
    check('a class suspension without schools is refused', !W.applyAction(s0, ann({ schools: '' }), 'x', now).ok);
    check('a source link must be https', !W.applyAction(s0, ann({ sourceUrl: 'http://x' }), 'x', now).ok && W.applyAction(s0, ann({ sourceUrl: 'https://facebook.com/pio' }), 'x', now).ok);
    const endBad = W.applyAction(s0, ann({ end: 'invalid' }), 'x', now);
    check('a half-entered end time is refused with a clear message', !endBad.ok && endBad.field === 'end' && endBad.error === 'Enter a valid end time, or leave it empty.', endBad);
    check('barangays over 120 characters are refused', W.applyAction(s0, ann({ barangays: 'x'.repeat(121) }), 'x', now).field === 'barangays');
    check('extra help over 120 characters is refused', W.applyAction(s0, ann({ help: 'x'.repeat(121) }), 'x', now).field === 'help');
    check('declared by over 120 characters is refused', W.applyAction(s0, ann({ declaredBy: 'x'.repeat(121) }), 'x', now).field === 'declaredBy');
    check('details over 2000 characters are refused', W.applyAction(s0, ann({ details: 'x'.repeat(2001) }), 'x', now).field === 'details');
    check('an empty or very long title is refused', !W.applyAction(s0, ann({ title: '' }), 'x', now).ok && !W.applyAction(s0, ann({ title: 'x'.repeat(91) }), 'x', now).ok);
    check('an unknown type is refused', !W.applyAction(s0, ann({ kind: 'party' }), 'x', now).ok);
    const saved = W.applyAction(s0, ann(), 'x', now);
    const a1 = saved.ok && saved.state.announcements[0];
    check('a valid class suspension is saved with a new id', saved.ok && /^a[0-9a-z]+$/.test(a1.id) && a1.towns.join() === 'daet,labo' && a1.start === now, a1);
    const twice = W.applyAction(saved.state, ann({ title: 'Second' }), 'x', now);
    check('two new announcements in the same millisecond are both kept', twice.ok && twice.state.announcements.length === 2 && twice.state.announcements[0].id !== twice.state.announcements[1].id, twice.state && twice.state.announcements.map(function(a){ return a.id; }));
    check('a water interruption keeps no class fields', (function(){ const r = W.applyAction(s0, ann({ kind: 'water', levels: ['jhs'] }), 'x', now); return r.ok && !('levels' in r.state.announcements[0]) && !('schools' in r.state.announcements[0]); })());
    const edited = W.applyAction(saved.state, ann({ id: a1.id, title: 'Changed' }), 'x', now);
    check('saving with an id edits that announcement', edited.ok && edited.state.announcements.length === 1 && edited.state.announcements[0].title === 'Changed');
    const lifted = W.applyAction(saved.state, { type: 'announce.lift', id: a1.id }, 'x', now);
    check('announce.lift marks it lifted now', lifted.ok && lifted.state.announcements[0].lifted === true && lifted.state.announcements[0].liftedAt === now);
    const gone = W.applyAction(saved.state, { type: 'announce.delete', id: a1.id }, 'x', now);
    check('announce.delete removes it', gone.ok && gone.state.announcements.length === 0);
    check('lifting a missing announcement is refused', !W.applyAction(s0, { type: 'announce.lift', id: 'nope' }, 'x', now).ok);

    check('live.set refuses 9 ticker lines', !W.applyAction(s0, { type: 'live.set', ticker: Array(9).fill('x') }, 'x', now).ok);
    check('live.set refuses an unknown spotlight town', !W.applyAction(s0, { type: 'live.set', spotlight: 'atlantis' }, 'x', now).ok);
    const lv = W.applyAction(s0, { type: 'live.set', scene: 'extreme-heat', widgets: { ticker: false }, breaking: { text: 'Classes suspended', kind: 'class' } }, 'x', now);
    check('live.set merges, keeping other widgets', lv.ok && lv.state.live.scene === 'extreme-heat' && lv.state.live.widgets.ticker === false && lv.state.live.widgets.heat === true && lv.state.live.breaking.kind === 'class');
    check('banner types include typhoon', W.applyAction(s0, { type: 'live.set', breaking: { text: 'Signal No. 2', kind: 'typhoon' } }, 'x', now).ok);
    check('spotlight defaults to the town tour', s0.live.spotlight === 'tour' && s0.live.signal === 0 && s0.live.mapStyle === 'simple');
    check('spotlight can be tour, off, or a town', ['tour', 'none', 'labo'].every(function(v){ return W.applyAction(s0, { type: 'live.set', spotlight: v }, 'x', now).ok; }) && !W.applyAction(s0, { type: 'live.set', spotlight: 'atlantis' }, 'x', now).ok);
    check('typhoon signal 0 to 5 only', W.applyAction(s0, { type: 'live.set', signal: 3 }, 'x', now).state.live.signal === 3 && !W.applyAction(s0, { type: 'live.set', signal: 6 }, 'x', now).ok && !W.applyAction(s0, { type: 'live.set', signal: 1.5 }, 'x', now).ok);
    check('map style simple or satellite', W.applyAction(s0, { type: 'live.set', mapStyle: 'satellite' }, 'x', now).ok && !W.applyAction(s0, { type: 'live.set', mapStyle: 'hd' }, 'x', now).ok);
    /* fuel prices */
    check('Tuesday check', W.isTuesday('2026-11-24') && !W.isTuesday('2026-11-25') && !W.isTuesday('nope'));
    const st1 = W.applyAction(s0, { type: 'fuel.station.save', name: 'Petron Daet', town: 'daet', logo: 'data:image/png;base64,AAAA' }, 'x', now);
    check('a station is added with its town and logo', st1.ok && st1.state.fuel.stations.length === 1 && st1.state.fuel.stations[0].town === 'daet' && st1.state.fuel.stations[0].logo.indexOf('data:image/png') === 0);
    check('a station logo must be a small picture', !W.applyAction(s0, { type: 'fuel.station.save', name: 'X', logo: 'javascript:alert(1)' }, 'x', now).ok && !W.applyAction(s0, { type: 'fuel.station.save', name: 'X', logo: 'data:image/png;base64,' + 'A'.repeat(30000) }, 'x', now).ok);
    check('a station needs a name and a real town', !W.applyAction(s0, { type: 'fuel.station.save', name: ' ' }, 'x', now).ok && !W.applyAction(s0, { type: 'fuel.station.save', name: 'X', town: 'atlantis' }, 'x', now).ok);
    const sid = st1.state.fuel.stations[0].id;
    const edit = W.applyAction(st1.state, { type: 'fuel.station.save', id: sid, name: 'Petron Vinzons Ave', town: 'daet', logo: null }, 'x', now);
    check('editing a station without a new logo keeps the old one', edit.ok && edit.state.fuel.stations[0].logo === 'data:image/png;base64,AAAA' && edit.state.fuel.stations[0].name === 'Petron Vinzons Ave');
    const pr = W.applyAction(st1.state, { type: 'fuel.prices.set', week: '2026-11-24', prices: { [sid]: { diesel: 58.2, gas91: null }, ghost: { diesel: 60 } } }, 'x', now);
    check('prices are saved by their Tuesday; empty boxes and unknown stations are left out', pr.ok && pr.state.fuel.weeks['2026-11-24'][sid].diesel === 58.2 && !('gas91' in pr.state.fuel.weeks['2026-11-24'][sid]) && !pr.state.fuel.weeks['2026-11-24'].ghost);
    check('prices need a Tuesday and a sensible peso amount', !W.applyAction(st1.state, { type: 'fuel.prices.set', week: '2026-11-25', prices: {} }, 'x', now).ok && !W.applyAction(st1.state, { type: 'fuel.prices.set', week: '2026-11-24', prices: { [sid]: { diesel: 5 } } }, 'x', now).ok && !W.applyAction(st1.state, { type: 'fuel.prices.set', week: '2026-11-24', prices: { [sid]: { diesel: 58.205 } } }, 'x', now).ok);
    const stGone = W.applyAction(pr.state, { type: 'fuel.station.delete', id: sid }, 'x', now);
    check('removing a station removes its prices', stGone.ok && !stGone.state.fuel.stations.length && !stGone.state.fuel.weeks['2026-11-24'][sid]);
    check('the ticker sources can be switched off one by one', W.applyAction(s0, { type: 'live.set', tickerAuto: { fuel: false } }, 'x', now).state.live.tickerAuto.fuel === false && !W.applyAction(s0, { type: 'live.set', tickerAuto: { weather: true } }, 'x', now).ok);
    /* types and quick starts */
    const k1 = W.applyAction(s0, { type: 'kind.save', label: 'Road closure', color: '#2f6f8f', icon: 'pin' }, 'x', now);
    const kid = k1.ok && Object.keys(k1.state.settings.kinds)[0];
    check('a type of your own can be added, with a colour and icon', k1.ok && k1.state.settings.kinds[kid].custom === true && k1.state.settings.kinds[kid].color === '#2F6F8F');
    check('announcements can use a type of your own', W.applyAction(k1.state, { type: 'announce.save', kind: kid, title: 'Road closed', towns: ['daet'], start: new Date(now).toISOString(), end: '', reason: 'other' }, 'x', now).ok);
    { const base = { type: 'announce.save', kind: 'power', title: 'Power off', start: new Date(now).toISOString() };
      const ok = W.applyAction(s0, Object.assign({}, base, { towns: ['labo', 'daet'], areas: { labo: { mode: 'some', in: ['Maot'], part: ['Malatap'] }, daet: { mode: 'except', out: ['Gubat'] }, basud: { mode: 'some', in: ['X'], part: [] } } }), 'x', now);
      const saved = ok.ok && ok.state.announcements[ok.state.announcements.length - 1];
      check('areas saved for picked towns only', saved && saved.areas.labo.in[0] === 'Maot' && saved.areas.daet.out[0] === 'Gubat' && !saved.areas.basud);
      const none = W.applyAction(s0, Object.assign({}, base, { towns: ['labo'], areas: { labo: { mode: 'some', in: [], part: [] } } }), 'x', now);
      check('empty area choice means the whole town', none.ok && !none.state.announcements[none.state.announcements.length - 1].areas);
      check('rainfall warning: yellow, orange, red or none', W.applyAction(s0, { type: 'live.set', rainfall: 'orange' }, 'x', now).state.live.rainfall === 'orange' && !W.applyAction(s0, { type: 'live.set', rainfall: 'purple' }, 'x', now).ok); }
    check('a built-in type can be removed from the lists and brought back', (function(){ const r = W.applyAction(s0, { type: 'kind.hide', id: 'cooling', hidden: true }, 'x', now); if (!r.ok || r.state.settings.hiddenKinds.indexOf('cooling') < 0) return false; const back = W.applyAction(r.state, { type: 'kind.hide', id: 'cooling', hidden: false }, 'x', now); return back.ok && back.state.settings.hiddenKinds.length === 0; })());
    check('Announcement can be removed too', W.applyAction(s0, { type: 'kind.hide', id: 'general', hidden: true }, 'x', now).ok);
    check('the last type on the lists stays', (function(){ let st = s0; for (const k of W.KINDS.filter(function(k){ return k !== 'class'; })){ const r = W.applyAction(st, { type: 'kind.hide', id: k, hidden: true }, 'x', now); if (!r.ok) return false; st = r.state; } st.announcements = []; return !W.applyAction(st, { type: 'kind.hide', id: 'class', hidden: true }, 'x', now).ok; })());
    check('a built-in type can be renamed and reset', (function(){ const r = W.applyAction(s0, { type: 'kind.save', id: 'water', label: 'Water service', color: '#0A88A8' }, 'x', now); return r.ok && r.state.settings.kinds.water.label === 'Water service' && !r.state.settings.kinds.water.custom && W.applyAction(r.state, { type: 'kind.delete', id: 'water' }, 'x', now).ok; })());
    check('a type needs a name and a real colour', !W.applyAction(s0, { type: 'kind.save', label: '', color: '#000000' }, 'x', now).ok && !W.applyAction(s0, { type: 'kind.save', label: 'X', color: 'red' }, 'x', now).ok);
    const tp = W.applyAction(s0, { type: 'template.save', label: 'Water off in Daet', fields: { kind: 'water', title: 'Water off', towns: ['daet'], declaredBy: 'DWD', evil: 'x' } }, 'x', now);
    check('a quick start keeps only form fields', tp.ok && tp.state.settings.templates.length === 1 && tp.state.settings.templates[0].fields.declaredBy === 'DWD' && !('evil' in tp.state.settings.templates[0].fields));
    check('a quick start can be removed', W.applyAction(tp.state, { type: 'template.delete', id: tp.state.settings.templates[0].id }, 'x', now).state.settings.templates.length === 0);
    check('an announcement remembers when it first went on air', (function(){ const a = W.applyAction(s0, { type: 'announce.save', kind: 'water', title: 'W', towns: ['daet'], start: new Date(now).toISOString(), end: '', reason: 'other' }, 'x', now); const id = a.state.announcements[0].id; const b = W.applyAction(a.state, { type: 'announce.save', id: id, kind: 'water', title: 'W2', towns: ['daet'], start: new Date(now).toISOString(), end: '', reason: 'other' }, 'x', now + 60000); return b.state.announcements[0].created === now && b.state.announcements[0].at === now + 60000; })());
    check('banner above or below, page time 6 to 120 s, ticker speed 30 to 200', W.applyAction(s0, { type: 'live.set', bannerPos: 'below', pageSeconds: 20, tickerSpeed: 115 }, 'x', now).ok && !W.applyAction(s0, { type: 'live.set', tickerSpeed: 5 }, 'x', now).ok && !W.applyAction(s0, { type: 'live.set', bannerPos: 'side' }, 'x', now).ok && !W.applyAction(s0, { type: 'live.set', pageSeconds: 3 }, 'x', now).ok);
    check('typhoon scene can be locked', W.applyAction(s0, { type: 'live.set', scene: 'typhoon' }, 'x', now).ok);
    check('older saved state moves to the town tour once', (function(){ const o = JSON.parse(JSON.stringify(s0)); o.live.spotlight = 'daet'; delete o.live.signal; delete o.live.mapStyle; o.live.breaking = { text: 'x', family: 'hazard' }; delete o.v; const m = W.migrate(o); return m.live.spotlight === 'tour' && m.live.signal === 0 && m.live.mapStyle === 'simple' && m.live.breaking.kind === 'general' && m.v === 20 && m.live.hazardLayer === '' && m.live.hazardLifelines === false && m.live.rainfall === '' && m.live.widgets.tips === true && m.live.bannerPos === 'above' && m.live.pageSeconds === 15 && m.live.tickerSpeed === 80 && Array.isArray(m.fuel.stations) && m.live.widgets.fuel === true && m.live.tickerAuto.fuel === true && W.migrate(Object.assign({}, m, { live: Object.assign({}, m.live, { spotlight: 'labo' }) })).live.spotlight === 'labo'; })());
    check('migrating keeps the all-towns tour and a pinned town (only pre-v17 data moves to the tour)', (function(){ const o = JSON.parse(JSON.stringify(s0)); o.v = 19; o.live.spotlight = 'all-tour'; const p = JSON.parse(JSON.stringify(s0)); p.v = 19; p.live.spotlight = 'labo'; const q = JSON.parse(JSON.stringify(s0)); q.v = 19; q.live.spotlight = 'nowhere'; return W.migrate(o).live.spotlight === 'all-tour' && W.migrate(p).live.spotlight === 'labo' && W.migrate(q).live.spotlight === 'tour'; })());
    check('live.set refuses an unknown banner type', !W.applyAction(s0, { type: 'live.set', breaking: { text: 'x', kind: 'party' } }, 'x', now).ok);
    const se = W.applyAction(s0, { type: 'settings.set', releaseTimes: ['17:00', '05:00', '17:00'] }, 'x', now);
    check('settings.set sorts and de-duplicates release times', se.ok && JSON.stringify(se.state.settings.releaseTimes) === '["05:00","17:00"]');
    check('settings.set refuses 25:00', !W.applyAction(s0, { type: 'settings.set', releaseTimes: ['25:00'] }, 'x', now).ok);
    check('settings.set refuses no release times', !W.applyAction(s0, { type: 'settings.set', releaseTimes: [] }, 'x', now).ok);
    check('an unknown action is refused', W.applyAction(s0, { type: 'nope' }, 'x', now).error === 'Unknown action');
    const WX = await loadModule('worker/weather.js');
    const om = function(code, cloud, rain){ return { current: { weather_code: code, cloud_cover: cloud, precipitation: rain, time: '2026-11-28T13:30' } }; };
    check('weather: code 61 is rain', WX.weatherFrom(om(61, 90, 1.2), now).kind === 'rain');
    check('weather: code 95 is thunderstorm', WX.weatherFrom(om(95, 100, 4), now).kind === 'thunderstorm');
    check('weather: 85% cloud is cloudy', WX.weatherFrom(om(3, 85, 0), now).kind === 'cloudy');
    check('weather: code 0, 10% cloud is clear', WX.weatherFrom(om(0, 10, 0), now).kind === 'clear');
    check('weather: rain amount alone counts as rain', WX.weatherFrom(om(2, 60, 0.5), now).kind === 'rain');
    check('weather: nonsense gives null', WX.weatherFrom({}, now) === null && WX.weatherFrom(null, now) === null && WX.weatherFrom({ current: { weather_code: 'x' } }, now) === null);
    check('weather: keeps the time it was read', WX.weatherFrom(om(0, 10, 0), now).at === now);
    check('scenes: rain can be locked now', W.applyAction(s0, { type: 'live.set', scene: 'rain' }, 'x', now).ok && W.applyAction(s0, { type: 'live.set', scene: 'night' }, 'x', now).ok);
    check('scenes: snow is still refused', !W.applyAction(s0, { type: 'live.set', scene: 'snow' }, 'x', now).ok);
    check('wrangler.toml checks the weather every 15 minutes', /crons = \["\*\/15 \* \* \* \*"\]/.test(read('wrangler.toml')));

    const three = { heat: { province: { readings: { '2026-11-27': { value: 40 }, '2026-11-28': { value: 44 }, '2026-11-29': { value: 45 } }, history: [] } } };
    const ro = W.rollover(Object.assign({}, s0, three), M(2026, 11, 28, 0, 1));
    check('rollover drops yesterday and keeps today and tomorrow', JSON.stringify(Object.keys(ro.heat.province.readings).sort()) === '["2026-11-28","2026-11-29"]');

    const oldEnd = W.applyAction(saved.state, ann({ title: 'Old', end: new Date(now - 8 * 86400000).toISOString(), start: new Date(now - 9 * 86400000).toISOString() }), 'x', now - 9 * 86400000);
    const pub = W.publicState(W.applyAction(oldEnd.state, heat(), 'staff@pio', now).state, now);
    check('publicState hides who entered what', JSON.stringify(pub).indexOf('"by"') < 0);
    check('publicState includes the server time', pub.now === now);
    check('publicState drops announcements that ended over 7 days ago', pub.announcements.length === 1 && pub.announcements[0].title !== 'Old', pub.announcements.map(function(a){ return a.title; }));

    const cases = [{ start: now + 86400000 }, { start: now - 3600000 }, { lifted: true, liftedAt: now - 7200000, start: 0 }, { lifted: true, liftedAt: now - 13 * 3600000, start: 0 }];
    check('announcementStatus agrees in core.js and logic.js', cases.every(function(a){ return C.announcementStatus(a, now) === W.announcementStatus(a, now); }));

    /* ---------- 5. staff accounts (worker/auth.js) ---------- */
    const AU = await loadModule('worker/auth.js');
    check('PIN must be 6 digits', AU.validPin('123456') && !AU.validPin('12345') && !AU.validPin('12345a') && !AU.validPin(123456));
    const rec = await AU.hashPin('482915');
    check('a PIN is stored hashed with its own salt', rec.hash && rec.salt && rec.hash.indexOf('482915') < 0 && rec.iter === 100000);
    check('the right PIN checks out', await AU.verifyPin('482915', rec) === true);
    check('a wrong PIN does not', await AU.verifyPin('482916', rec) === false);
    check('two accounts with the same PIN get different hashes', (await AU.hashPin('482915')).hash !== rec.hash);
    const t0 = Date.now();
    let accts = [Object.assign({ id: 'p1', name: 'Ana', initials: 'AN', color: '#2FA34E', admin: true, fails: 0, lockedUntil: 0 }, rec)];
    let r = await AU.login(accts, 'p1', '482915', t0);
    check('login with the right PIN gives a session token', r.ok && /^[0-9a-f]{64}$/.test(r.token) && r.accounts[0].fails === 0, r);
    /* one device: 5 wrong PINs lock that device (not the profile) for 15 min, doubling each time */
    let ips = {};
    check('a fresh device may try', AU.ipCheck(ips, '1.1.1.1', t0).ok);
    for (let i = 0; i < 5; i++) ips = AU.ipFail(ips, '1.1.1.1', t0 + i);
    let ic = AU.ipCheck(ips, '1.1.1.1', t0 + 10);
    check('5 wrong PINs from one device lock that device for 15 minutes', !ic.ok && ips['1.1.1.1'].lockedUntil === t0 + 4 + 15 * 60000 && /15 minutes/.test(ic.error), [ips['1.1.1.1'], ic]);
    check('another device is not affected', AU.ipCheck(ips, '2.2.2.2', t0 + 10).ok);
    for (let i = 0; i < 5; i++) ips = AU.ipFail(ips, '1.1.1.1', t0 + 16 * 60000 + i);
    check('the second lock lasts twice as long (30 minutes)', ips['1.1.1.1'].lockedUntil === t0 + 16 * 60000 + 4 + 30 * 60000, ips['1.1.1.1'].lockedUntil - t0);
    let big = {}; for (let k = 0; k < 12; k++) for (let i = 0; i < 5; i++) big = AU.ipFail(big, '3.3.3.3', t0 + k * 2 * 86400000 + i);
    check('a device lock never exceeds 24 hours', big['3.3.3.3'].lockedUntil - (t0 + 11 * 2 * 86400000 + 4) === 86400000);
    check('a right PIN clears the device count', !AU.ipClear(ips, '1.1.1.1')['1.1.1.1']);
    /* the profile: 20 wrong PINs in 24 h (from any devices) lock it for 1 hour */
    for (let i = 0; i < 19; i++) { r = await AU.login(accts, 'p1', '000000', t0 + i); accts = r.accounts; }
    check('19 wrong PINs do not lock the profile', !(accts[0].lockedUntil > t0) && /Wrong PIN/.test(r.error), r.error);
    r = await AU.login(accts, 'p1', '000000', t0 + 20); accts = r.accounts;
    check('the 20th wrong PIN in a day locks the profile for 1 hour', accts[0].lockedUntil === t0 + 20 + 3600000 && /locked/i.test(r.error), [accts[0].lockedUntil - t0, r.error]);
    r = await AU.login(accts, 'p1', '482915', t0 + 60000);
    check('while the profile is locked even the right PIN is refused', !r.ok && /locked/i.test(r.error));
    r = await AU.login(accts, 'p1', '482915', t0 + 3600000 + 30);
    check('after the hour the right PIN works and clears the count', r.ok && r.accounts[0].fails === 0);
    accts = r.accounts;
    let old = accts.map(function(a){ return Object.assign({}, a, { fails: 15, failsSince: t0 - 25 * 3600000 }); });
    r = await AU.login(old, 'p1', '000000', t0);
    check('wrong PINs older than 24 h no longer count', r.accounts[0].fails === 1, r.accounts[0]);
    check('an unknown profile is refused', !(await AU.login(accts, 'nobody', '482915', t0)).ok);
    const pubP = AU.profiles(accts, t0 + 60000);
    check('a locked profile shows as locked on the picker', AU.profiles([Object.assign({}, accts[0], { lockedUntil: t0 + 99999 })], t0)[0].locked === true);
    check('the picker list shows names only (no hashes or salts)', JSON.stringify(pubP).indexOf('hash') < 0 && JSON.stringify(pubP).indexOf('salt') < 0 && pubP[0].name === 'Ana');
    const sess = AU.newSession('p1', t0);
    check('a session lasts 30 days', sess.exp === t0 + 30 * 86400000 && /^[0-9a-f]{64}$/.test(sess.token));
    check('setup needs the right code and no accounts yet', AU.canSetup([], 'abc', 'abc') && !AU.canSetup([], 'abc', 'xyz') && !AU.canSetup(accts, 'abc', 'abc') && !AU.canSetup([], '', ''));
    const add = await AU.peopleAction(accts, { type: 'people.add', name: 'Ben Cruz', pin: '135790' }, 'p1');
    check('the first account can add people', add.ok && add.accounts.length === 2 && add.accounts[1].initials === 'BC' && !add.accounts[1].admin);
    let full = add.accounts; full = (await AU.peopleAction(full, { type: 'people.add', name: 'Cy', pin: '246802' }, 'p1')).accounts;
    check('no more than 3 accounts', !(await AU.peopleAction(full, { type: 'people.add', name: 'Dee', pin: '111222' }, 'p1')).ok);
    check('only the first account can manage people', !(await AU.peopleAction(full, { type: 'people.add', name: 'X', pin: '111222' }, full[1].id)).ok);
    { const pic = 'data:image/webp;base64,UklGRg==';
      const own = await AU.peopleAction(full, { type: 'people.photo', id: full[1].id, photo: pic }, full[1].id);
      check('anyone can set their own picture', own.ok && own.accounts[1].photo === pic && AU.profiles(own.accounts, 0)[1].photo === pic);
      check('not someone else’s picture, unless first account', !(await AU.peopleAction(full, { type: 'people.photo', id: full[2].id, photo: pic }, full[1].id)).ok && (await AU.peopleAction(full, { type: 'people.photo', id: full[2].id, photo: pic }, 'p1')).ok);
      check('picture must be a small image data URL', !(await AU.peopleAction(full, { type: 'people.photo', id: 'p1', photo: 'https://x/y.png' }, 'p1')).ok && !(await AU.peopleAction(full, { type: 'people.photo', id: 'p1', photo: 'data:image/webp;base64,' + 'A'.repeat(70000) }, 'p1')).ok);
      check('a picture can be removed', (await AU.peopleAction(own.accounts, { type: 'people.photo', id: full[1].id, photo: null }, full[1].id)).accounts[1].photo === null); }
    const reset = await AU.peopleAction(full, { type: 'people.reset', id: full[1].id, pin: '999000' }, 'p1');
    check('resetting a PIN works and unlocks the profile', reset.ok && await AU.verifyPin('999000', reset.accounts[1]) && reset.accounts[1].fails === 0);
    check('a bad new PIN is refused', !(await AU.peopleAction(full, { type: 'people.reset', id: full[1].id, pin: '12' }, 'p1')).ok);
    check('the first account cannot remove itself', !(await AU.peopleAction(full, { type: 'people.remove', id: 'p1' }, 'p1')).ok);
    check('removing someone else works', (await AU.peopleAction(full, { type: 'people.remove', id: full[2].id }, 'p1')).accounts.length === 2);
    check('cookie: HttpOnly, Secure, SameSite=Strict, 30 days', /hw_s=abc; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000/.test(AU.sessionCookie('abc')));
    check('reading the session cookie', AU.tokenFromCookie('a=1; hw_s=deadbeef; b=2') === 'deadbeef' && AU.tokenFromCookie('') === null);

    /* ---------- the Board's sign-in paths (worker/board.js), with a fake storage ---------- */
    const BD = await loadModule('worker/board.js');
    function fakeCtx(){ const m = new Map(); let alarm = null; return { storage: { get: async function(k){ return m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : undefined; }, put: async function(k, v){ m.set(k, JSON.parse(JSON.stringify(v))); }, getAlarm: async function(){ return alarm; }, setAlarm: async function(t){ alarm = t; } }, getWebSockets: function(){ return []; }, blockConcurrencyWhile: function(fn){ return fn(); }, _m: m }; }
    const bctx = fakeCtx(), board = new BD.Board(bctx, {});
    const call = async function(path, body){ const r = await board.fetch(new Request('https://board' + path, { method: 'POST', body: JSON.stringify(body || {}) })); return r.json(); };
    check('Board: setup refused with the wrong code', !(await call('/auth/setup', { code: 'x', expected: 'right', name: 'Ana', pin: '482915' })).ok);
    const su = await call('/auth/setup', { code: 'right', expected: 'right', name: 'Ana Reyes', pin: '482915' });
    check('Board: setup makes the first account and a session', su.ok && /^[0-9a-f]{64}$/.test(su.token));
    check('Board: setup can never run again', !(await call('/auth/setup', { code: 'right', expected: 'right', name: 'Eve', pin: '111111' })).ok);
    const me = await call('/auth/session', { token: su.token });
    check('Board: the session finds the person', me.name === 'Ana Reyes' && me.admin === true);
    check('Board: sessions are stored hashed, never as the token itself', JSON.stringify(bctx._m.get('sessions')).indexOf(su.token) < 0);
    const added = await call('/action', { action: { type: 'people.add', name: 'Ben Cruz', pin: '135790' }, who: me });
    const ben = added.people.find(function(p){ return p.name === 'Ben Cruz'; });
    const lb = await call('/auth/login', { id: ben.id, pin: '135790', ip: '9.9.9.9' });
    check('Board: Ben signs in', lb.ok && (await call('/auth/session', { token: lb.token })).name === 'Ben Cruz');
    check('Board: Ben cannot manage people', !(await call('/action', { action: { type: 'people.remove', id: me.id }, who: { id: ben.id, name: 'Ben Cruz' } })).ok);
    await call('/action', { action: { type: 'people.reset', id: ben.id, pin: '246802' }, who: me });
    check('Board: a PIN reset ends that person’s sessions', !(await call('/auth/session', { token: lb.token })).name);
    const lb2 = await call('/auth/login', { id: ben.id, pin: '246802', ip: '9.9.9.9' });
    await call('/action', { action: { type: 'people.remove', id: ben.id }, who: me });
    check('Board: removing a person ends their sessions', !(await call('/auth/session', { token: lb2.token })).name);
    await call('/auth/logout', { token: su.token });
    check('Board: signing out ends the session', !(await call('/auth/session', { token: su.token })).name);
    for (let i = 0; i < 5; i++) await call('/auth/login', { id: me.id, pin: '000000', ip: '6.6.6.6' });
    const blocked = await call('/auth/login', { id: me.id, pin: '482915', ip: '6.6.6.6' });
    check('Board: a device with 5 wrong PINs is blocked even with the right PIN', !blocked.ok && /device/i.test(blocked.error), blocked);
    check('Board: …but the person can still sign in from another device', (await call('/auth/login', { id: me.id, pin: '482915', ip: '7.7.7.7' })).ok);
    const many = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(function(i){ return call('/auth/login', { id: me.id, pin: '00000' + i, ip: '8.8.8.' + i }); }));
    const acc = (bctx._m.get('accounts') || []).find(function(a){ return a.id === me.id; });
    check('Board: wrong PINs sent at the same moment all count', acc.fails === 8 && many.every(function(m){ return !m.ok; }), acc.fails);
    check('Board: profiles never include hashes or salts', JSON.stringify(await call('/auth/profiles')).search(/hash|salt|token/) < 0);

    /* ---------- 6. worker routes (worker/worker.js) ---------- */
    const WK = await loadModule('worker/worker.js');
    const routes = [['GET', '/api/state', 'state'], ['GET', '/api/live', 'live'], ['POST', '/api/admin/action', 'action'], ['GET', '/api/admin/whoami', 'whoami'],
      ['GET', '/api/admin/action', 'notfound'], ['GET', '/api/auth/profiles', 'profiles'], ['POST', '/api/auth/login', 'login'], ['POST', '/api/auth/logout', 'logout'], ['POST', '/api/auth/setup', 'setup'], ['POST', '/api/state', 'notfound'], ['GET', '/api/nope', 'notfound']];
    routes.forEach(function(r){ check('route ' + r[0] + ' ' + r[1] + ' → ' + r[2], WK.routeOf(r[0], r[1]) === r[2], WK.routeOf(r[0], r[1])); });
    const req = function(h){ return new Request('http://x/api/admin/action', { method: 'POST', headers: h || {} }); };
    check('isAdmin: no token and no dev flag → refused', await WK.isAdmin(req(), {}) === null);
    check('isAdmin: dev flag "yes" → Developer', (await WK.isAdmin(req(), { ALLOW_DEV_ADMIN: 'yes' })).name === 'Developer');
    check('isAdmin: dev flag "true" does not count', await WK.isAdmin(req(), { ALLOW_DEV_ADMIN: 'true' }) === null);
    const formPost = new Request('http://x/api/admin/action', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{"type":"live.set","breaking":{"text":"x","family":"hazard"}}' });
    const res415 = await WK.default.fetch(formPost, { ALLOW_DEV_ADMIN: 'yes' }, { waitUntil(){} });
    check('a change sent as a plain form (cross-site trick) is refused before anything else', res415.status === 415, res415.status);
    check('worker: login passes the device address to the Board', read('worker/worker.js').indexOf("CF-Connecting-IP") > 0);

    /* ---------- 7. hazard layers & barangay exposure ---------- */
    const hzFiles = ['flood', 'landslide', 'liquefaction', 'tsunami', 'lifelines', 'cpf'];
    check('hazard PNG overlays are present', hzFiles.every(function(k){ return exists('site/data/hazard-' + k + '.png'); }));
    const hzJson = exists('site/data/hazards.json') ? JSON.parse(read('site/data/hazards.json')) : null;
    check('hazards.json has 4 layers, 12 towns, 282 barangays', !!hzJson && hzJson.layers.length === 4 && Object.keys(hzJson.towns).length === 12 && hzJson.barangays.length === 282);
    const L = await loadModule('worker/logic.js');
    const st0 = L.defaultState(Date.now());
    const okHz = L.applyAction(st0, { type: 'live.set', hazardLayer: 'flood', hazardLifelines: true, hazardCpf: true, spotlight: 'all-tour' }, 'test', Date.now());
    check('live.set accepts valid hazardLayer, hazardLifelines, hazardCpf, and all-tour spotlight', okHz.ok && okHz.state.live.hazardLayer === 'flood' && okHz.state.live.hazardLifelines === true && okHz.state.live.hazardCpf === true && okHz.state.live.spotlight === 'all-tour');
    const badHz = L.applyAction(st0, { type: 'live.set', hazardLayer: 'volcano' }, 'test', Date.now());
    check('live.set rejects unknown hazardLayer', !badHz.ok && badHz.field === 'hazardLayer');
    const M2 = loadBrowser(['core.js', 'map.js']);
    const tGeo = JSON.parse(read('site/data/towns.geojson')), nGeo = JSON.parse(read('site/data/neighbors.geojson'));
    const svgHz = M2.mapSVG(tGeo, nGeo, { hazard: 'landslide', lifelines: true, cpf: true });
    check('mapSVG renders hazard, lifeline, and CPF image overlays', svgHz.indexOf('data/hazard-landslide.png') > 0 && svgHz.indexOf('data/hazard-lifelines.png') > 0 && svgHz.indexOf('data/hazard-cpf.png') > 0);

    /* ---------- 8. enum parity, security headers & auth hardening ---------- */
    check('enum parity: TOWN_IDS matches core.js TOWNS', JSON.stringify(L.TOWN_IDS) === JSON.stringify(C.TOWNS.map(function(t){ return t.id; })));
    check('enum parity: HAZARD_LAYERS matches core.js HAZARD_IDS', [''].concat(C.HAZARD_IDS).every(function(k){ return L.applyAction(st0, { type: 'live.set', hazardLayer: k }, 't', Date.now()).ok; }));
    check('enum parity: SCENES matches core.js SCENE_NAMES', Object.keys(C.SCENE_NAMES).every(function(k){ return L.applyAction(st0, { type: 'live.set', scene: k }, 't', Date.now()).ok; }));
    const hdr = read('site/_headers');
    check('_headers sets nosniff, Referrer-Policy, X-Frame-Options, and CSP', /X-Content-Type-Options:\s*nosniff/.test(hdr) && /X-Frame-Options:\s*SAMEORIGIN/.test(hdr) && /Content-Security-Policy:/.test(hdr));
    const AU2 = await loadModule('worker/auth.js');
    const nowT = Date.now(), pruned = AU2.ipPrune({ old: { n: 2, at: nowT - 90000000, lockedUntil: 0 }, fresh: { n: 1, at: nowT - 1000, lockedUntil: 0 } }, nowT);
    check('ipPrune drops stale entries and keeps active ones', !pruned.old && !!pruned.fresh);
    check('canSetup rejects wrong code and accepts exact match', !AU2.canSetup([], 'wrong', 'secret') && !AU2.canSetup([], 'secret2', 'secret') && AU2.canSetup([], 'secret', 'secret') && !AU2.canSetup([{ id: 'p1' }], 'secret', 'secret'));
  } catch (e) { check('async checks ran without crashing', false, e.stack); }
  if (fail){ console.log(pass + ' passed, ' + fail + ' failed:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log(pass + ' passed');
})();
