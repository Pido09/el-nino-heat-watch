/* Bantayog Watch · core.js · shared by every page (loaded first).
   Towns, heat levels, Philippine time, the "next PAGASA update" countdown, announcement status,
   and the live link to the server. Plain functions only up top, so tests/run.js can check them. */
var APP_VER = 'v61';

/* ---------- towns ---------- */
/* The 12 towns, A to Z. psgc is the PSA code used in site/data/towns.geojson. */
var TOWNS = [
  { id: 'basud', name: 'Basud', psgc: 501601000 },
  { id: 'capalonga', name: 'Capalonga', psgc: 501602000 },
  { id: 'daet', name: 'Daet', psgc: 501603000 },
  { id: 'jose-panganiban', name: 'Jose Panganiban', psgc: 501605000 },
  { id: 'labo', name: 'Labo', psgc: 501606000 },
  { id: 'mercedes', name: 'Mercedes', psgc: 501607000 },
  { id: 'paracale', name: 'Paracale', psgc: 501608000 },
  { id: 'san-lorenzo-ruiz', name: 'San Lorenzo Ruiz', psgc: 501604000 },
  { id: 'san-vicente', name: 'San Vicente', psgc: 501609000 },
  { id: 'santa-elena', name: 'Santa Elena', psgc: 501610000 },
  { id: 'talisay', name: 'Talisay', psgc: 501611000 },
  { id: 'vinzons', name: 'Vinzons', psgc: 501612000 }
];
function townById(id){ for (var i = 0; i < TOWNS.length; i++) if (TOWNS[i].id === id) return TOWNS[i]; return null; }

/* ---------- heat levels (PAGASA's categories) ----------
   The colors are PAGASA's hues, nudged so Caution and Extreme Caution can be told apart (see the design doc). */
var HEAT_LEVELS = [
  { level: 0, name: 'Not hazardous', fill: '#8FA699', ink: '#06120C' },
  { level: 1, name: 'Caution', fill: '#FFEE00', ink: '#2A0C00' },
  { level: 2, name: 'Extreme Caution', fill: '#FFAA00', ink: '#2A0C00' },
  { level: 3, name: 'Danger', fill: '#FF5A00', ink: '#2A0C00' },
  { level: 4, name: 'Extreme Danger', fill: '#CC0001', ink: '#FFFFFF' }
];
function heatLevel(c){
  if (c === null || c === undefined || c === '' || isNaN(c)) return { level: 0, name: 'No reading yet', fill: '#8FA699', ink: '#06120C' };
  c = Number(c);
  return HEAT_LEVELS[c >= 52 ? 4 : c >= 42 ? 3 : c >= 33 ? 2 : c >= 27 ? 1 : 0];
}

/* ---------- Philippine time ----------
   Every time on screen is Manila time, whatever the device's own time zone. Manila is UTC+8 all year. */
var MANILA_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });
function manilaParts(ms){
  var p = {}; MANILA_FMT.formatToParts(new Date(ms)).forEach(function(x){ p[x.type] = x.value; });
  var hh = Number(p.hour) % 24, mm = Number(p.minute);
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), hh: hh, mm: mm, wd: p.weekday,
           dateKey: p.year + '-' + p.month + '-' + p.day, minutes: hh * 60 + mm };
}
/* ms for a Manila wall-clock time on the Manila date of dayMs, plus addDays */
function manilaAt(dayMs, hhmm, addDays){
  var p = manilaParts(dayMs), t = String(hhmm).split(':');
  return Date.UTC(p.y, p.m - 1, p.d + (addDays || 0), Number(t[0]) - 8, Number(t[1]));
}
function dateKey(ms){ return manilaParts(ms).dateKey; }
var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtTime(ms){ var p = manilaParts(ms), h = p.hh % 12 || 12; return h + ':' + (p.mm < 10 ? '0' : '') + p.mm + (p.hh < 12 ? ' AM' : ' PM'); }
function fmtTimeSec(ms){ var p = manilaParts(ms), sec = new Date(ms).getUTCSeconds(), h = p.hh % 12 || 12; return h + ':' + (p.mm < 10 ? '0' : '') + p.mm + ':' + (sec < 10 ? '0' : '') + sec + (p.hh < 12 ? ' AM' : ' PM'); }
function fmtDate(ms){ var p = manilaParts(ms); return p.wd + ', ' + MONTHS[p.m - 1] + ' ' + p.d; }
function fmtCountdown(left){
  if (!(left > 0)) return 'now';
  var mins = Math.floor(left / 60000), h = Math.floor(mins / 60), m = mins % 60;
  return h ? h + ' h ' + m + ' m' : m + ' m';
}

/* ---------- PAGASA release times ---------- */
/* the next scheduled release strictly after now */
function nextRelease(now, times){
  for (var add = 0; add <= 1; add++) for (var i = 0; i < times.length; i++){ var t = manilaAt(now, times[i], add); if (t > now) return t; }
  return manilaAt(now, times[0], 2);
}
/* the latest scheduled release at or before now (may be yesterday's) */
function lastRelease(now, times){
  for (var add = 0; add >= -1; add--) for (var i = times.length - 1; i >= 0; i--){ var t = manilaAt(now, times[i], add); if (t <= now) return t; }
  return manilaAt(now, times[times.length - 1], -2);
}
/* What the heat card shows. waiting is the time of the release we're waiting for, or false. */
function heatStatus(state, now){
  var r = (state.heat && state.heat.province && state.heat.province.readings) || {};
  var times = (state.settings && state.settings.releaseTimes) || ['05:00', '11:00', '17:00'];
  var today = r[dateKey(now)] || null, tomorrow = r[dateKey(now + 86400000)] || null;
  /* with no reading for today the last one stays on screen (muted, dated), so the number never vanishes */
  var hist = (state.heat && state.heat.province && state.heat.province.history) || [], prev = null;
  for (var i = hist.length - 1; i >= 0 && !prev; i--) if (hist[i].date < dateKey(now) && hist[i].releasedAt) prev = hist[i];
  var shown = today || prev;
  var last = lastRelease(now, times), passedToday = dateKey(last) === dateKey(now);
  var waiting = passedToday && last > (today ? today.releasedAt : 0) ? fmtTime(last) : false;
  return { today: today, tomorrow: tomorrow, shown: shown, level: heatLevel(shown ? shown.value : null), waiting: waiting, next: nextRelease(now, times) };
}

/* ---------- announcements ----------
   Keep in step with announcementStatus in worker/logic.js (a test checks they agree). */
var ALL_CLEAR_MS = 12 * 3600000;
function announcementStatus(a, now){
  if (a.lifted) return now < a.liftedAt + ALL_CLEAR_MS ? 'all-clear' : 'ended';
  if (now < a.start) return 'upcoming';
  if (a.end && now >= a.end) return 'ended';
  return 'in-effect';
}
var STATUS_ORDER = { 'in-effect': 0, upcoming: 1, 'all-clear': 2 };
function activeAnnouncements(state, now, townId){
  return (state.announcements || []).filter(function(a){
    if (announcementStatus(a, now) === 'ended') return false;
    return !townId || a.towns === 'all' || (a.towns || []).indexOf(townId) >= 0;
  }).sort(function(a, b){
    var sa = STATUS_ORDER[announcementStatus(a, now)], sb = STATUS_ORDER[announcementStatus(b, now)];
    return sa - sb || a.start - b.start;
  });
}

/* ---------- the live link to the server ----------
   The stream and the control panel keep a WebSocket open and get the full data on every change.
   If it drops, they try again after 1, 2, 4, 8, 16, then every 30 s, and meanwhile check /api/state every 5 s,
   so the screen always keeps the last good data and catches up quietly. The public site only checks
   /api/state (every 60 s, and when the tab comes back into view). Nothing here ever throws to the page. */
var skew = 0;   // server clock minus this device's clock, from the last data received
function serverNow(){ return Date.now() + skew; }
function connect(opts){
  var onLink = opts.onLink || function(){}, onState = opts.onState, pollMs = opts.pollMs || (opts.live ? 5000 : 60000), tries = 0, pollTimer = null, pingTimer = null;
  function got(s){ if (!s || typeof s !== 'object') return; if (typeof s.now === 'number') skew = s.now - Date.now(); try { onState(s); } catch (e) { console.error(e); } }
  function poll(){
    try {
      fetch('/api/state', { cache: 'no-store' }).then(function(r){ return r.ok ? r.json() : null; }).then(got, function(){});
    } catch (e) {}
  }
  function startPolling(){ if (!pollTimer){ pollTimer = setInterval(poll, pollMs); if (opts.live) poll(); } }   // the stream catches up at once, then every 5 s
  function stopPolling(){ if (pollTimer){ clearInterval(pollTimer); pollTimer = null; } }
  if (!opts.live){
    poll(); startPolling();
    document.addEventListener('visibilitychange', function(){ if (document.visibilityState === 'visible') poll(); });
    return;
  }
  function open(){
    var ws;
    try { ws = new WebSocket((location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/api/live'); }
    catch (e) { return retry(); }
    var answered = true, watch = null;
    /* a connection can go quiet without closing (Wi-Fi drop, router timeout): if no answer comes 10 s after a ping, start over */
    function giveUp(){ clearInterval(pingTimer); clearTimeout(watch); ws.onclose = ws.onmessage = null; try { ws.close(); } catch (e) {} retry(); }
    ws.onopen = function(){ tries = 0; stopPolling(); onLink('live'); pingTimer = setInterval(function(){ answered = false; try { ws.send('ping'); } catch (e) {} clearTimeout(watch); watch = setTimeout(function(){ if (!answered) giveUp(); }, 10000); }, 30000); };
    ws.onmessage = function(e){
      answered = true;
      if (e.data === 'pong') return;
      var m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (m && m.t === 'state') got(m.s);
    };
    ws.onclose = function(){ clearInterval(pingTimer); clearTimeout(watch); retry(); };
    ws.onerror = function(){};
  }
  function retry(){
    onLink('retrying');
    startPolling();
    var wait = Math.min(30000, 1000 * Math.pow(2, tries++));
    setTimeout(open, wait);
  }
  open();
}

/* ---------- icons (Lucide shapes, ISC license), drawn inline with currentColor ---------- */
var ICONS = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  school: '<path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>',
  work: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  water: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
  power: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  shirt: '<path d="M20.4 6.6 16 4a4 4 0 0 1-8 0L3.6 6.6a1 1 0 0 0-.4 1.3l1.6 3a1 1 0 0 0 1.3.4L8 10.6V20a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-9.4l1.9.7a1 1 0 0 0 1.3-.4l1.6-3a1 1 0 0 0-.4-1.3z"/>',
  fuel: '<path d="M3 22h12M4 9h10"/><path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18"/><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0V9.8a2 2 0 0 0-.6-1.4L18 5"/>',
  program: '<path d="M3 22h18"/><path d="M6 18v-7M10 18v-7M14 18v-7M18 18v-7"/><path d="m12 2 9 5H3z"/>',
  cooling: '<path d="M12 2v20M4.9 4.9l14.2 14.2M2 12h20M4.9 19.1 19.1 4.9"/><path d="m9 4 3 3 3-3M9 20l3-3 3 3M4 9l3 3-3 3M20 9l-3 3 3 3"/>',
  health: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  general: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  radio: '<circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19.1 4.9a10 10 0 0 1 0 14.2M4.9 19.1a10 10 0 0 1 0-14.2"/>',
  thermo: '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  typhoon: '<path d="M12 4a8 8 0 0 0-7.4 11"/><path d="M12 20a8 8 0 0 0 7.4-11"/><circle cx="12" cy="12" r="3"/><path d="M15 5.3A8 8 0 0 1 20 12M9 18.7A8 8 0 0 1 4 12"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  sat: '<path d="m13 7 4-4 4 4-4 4zM3 17l4-4 4 4-4 4zM9.5 9.5l5 5M14 14l3 3M5 5l2 2"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4M12 16h.01"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 12 10 5 10-5"/><path d="m2 17 10 5 10-5"/>'
};
function ic(name){ return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || '') + '</svg>'; }

/* ---------- hazard layers (from CN-PPDO / PDRRMO 2025 maps & GeoRiskPH) ---------- */
var HAZARD_META = {
  flood: {
    id: 'flood', name: 'Flood', short: 'Flood', category: 'Hydrometeorologic',
    classes: [
      { key: 'veryHigh', label: 'Very High', color: '#003691' },
      { key: 'high', label: 'High', color: '#3683CC' },
      { key: 'moderate', label: 'Moderate', color: '#7836B8' },
      { key: 'low', label: 'Low', color: '#837F86' }
    ]
  },
  landslide: {
    id: 'landslide', name: 'Rain-Induced Landslide', short: 'Landslide', category: 'Hydrometeorologic',
    classes: [
      { key: 'veryHigh', label: 'Very High', color: '#8E282A' },
      { key: 'high', label: 'High', color: '#A8101A' },
      { key: 'moderate', label: 'Moderate', color: '#0E5910' },
      { key: 'low', label: 'Low', color: '#ECDE57' },
      { key: 'debrisFlow', label: 'Debris Flow', color: '#E2E2E2' }
    ]
  },
  liquefaction: {
    id: 'liquefaction', name: 'Liquefaction', short: 'Liquefaction', category: 'Seismic',
    classes: [
      { key: 'susceptible', label: 'Generally Susceptible', color: '#FEB024' }
    ]
  },
  tsunami: {
    id: 'tsunami', name: 'Tsunami', short: 'Tsunami', category: 'Seismic',
    classes: [
      { key: 'gt6m', label: '> 6 m', color: '#A80000' },
      { key: '5to6m', label: '5–6 m', color: '#FF0000' },
      { key: '4to5m', label: '4–5 m', color: '#A900E6' },
      { key: '3to4m', label: '3–4 m', color: '#FF73DF' },
      { key: '2to3m', label: '2–3 m', color: '#FFAA00' },
      { key: '1to2m', label: '1–2 m', color: '#FFFF00' },
      { key: 'lt1m', label: '< 1 m', color: '#FFEABE' }
    ]
  }
};
var HAZARD_IDS = ['flood', 'landslide', 'liquefaction', 'tsunami'];

/* ---------- shared cards (the stream and the public site draw the same ones) ---------- */
var KIND_LABEL = { 'class': 'Class suspension', work: 'Work suspension', water: 'Water interruption', power: 'Power interruption', cooling: 'Cooling station', health: 'Health advisory', program: 'Government program', general: 'Announcement' };
var KIND_ICON = { 'class': 'school', work: 'work', water: 'water', power: 'power', cooling: 'cooling', health: 'health', program: 'program', general: 'general' };
/* each type has a colour that says what it is (staff can change them in Settings; applyKinds() puts them in place):
   power = electric yellow (and on the map the area goes dark, like a blackout), water = water blue,
   cooling = light ice blue (relief from the heat, lighter than water), class suspension = indigo,
   work suspension = office slate, health = rose, government programs = PIO green.
   Orange and red stay for the heat index and PAGASA's warnings. */
var KIND_COLOR = { 'class': '#7C83FF', work: '#94A3B8', water: '#3B8EF0', power: '#F2C230', health: '#EC5D8F', program: '#43B878', cooling: '#5FD8EA', general: '#A3B1BC' };
var KIND_DEFAULT = null, KIND_HIDDEN = {};
/* the types to offer in a form: every type except those taken off the list (the one already chosen always stays) */
function kindChoices(cur){ return Object.keys(KIND_LABEL).filter(function(k){ return !KIND_HIDDEN[k] || k === cur; }); }
/* dark text on light colours (yellow, ice blue), white on the rest */
function inkOn(hex){ var n = parseInt(String(hex).slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255; return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#121A14' : '#FFFFFF'; }
function applyKinds(state){
  if (!KIND_DEFAULT) KIND_DEFAULT = { label: Object.assign({}, KIND_LABEL), icon: Object.assign({}, KIND_ICON), color: Object.assign({}, KIND_COLOR) };
  var K = (state && state.settings && state.settings.kinds) || {}, Hd = (state && state.settings && state.settings.hiddenKinds) || [], sig = JSON.stringify([K, Hd]);
  if (sig === applyKinds.sig) return; applyKinds.sig = sig;
  /* start from the built-in names, then apply staff's own */
  Object.keys(KIND_LABEL).forEach(function(k){ if (!KIND_DEFAULT.label[k]) { delete KIND_LABEL[k]; delete KIND_ICON[k]; delete KIND_COLOR[k]; } });
  Object.assign(KIND_LABEL, KIND_DEFAULT.label); Object.assign(KIND_ICON, KIND_DEFAULT.icon); Object.assign(KIND_COLOR, KIND_DEFAULT.color);
  KIND_HIDDEN = {}; Hd.forEach(function(k){ KIND_HIDDEN[k] = true; });
  Object.keys(K).forEach(function(k){ KIND_LABEL[k] = K[k].label; KIND_ICON[k] = ICONS[K[k].icon] ? K[k].icon : 'general'; KIND_COLOR[k] = K[k].color; if (KIND_RANK[k] == null) KIND_RANK[k] = 8; });
  if (typeof document === 'undefined') return;
  var st = document.getElementById('kind-colors'); if (!st){ st = document.createElement('style'); st.id = 'kind-colors'; document.head.appendChild(st); }
  st.textContent = Object.keys(KIND_COLOR).map(function(k){ var c = KIND_COLOR[k];
    return '.k-' + k + '{--kc:' + c + ';--kc-ink:' + inkOn(c) + '}'; }).join('\n');
}
/* the name on cards, lists and the ticker: a class suspension that also covers government work says so */
/* when a town has several announcements, its map marker shows the most pressing type */
var KIND_RANK = { 'class': 0, work: 1, water: 2, power: 3, health: 4, program: 5, cooling: 6, general: 7 };
function pickKind(was, k){ return was && (KIND_RANK[was] == null ? 9 : KIND_RANK[was]) <= (KIND_RANK[k] == null ? 9 : KIND_RANK[k]) ? was : k; }
function kindLabel(a){ return a.kind === 'class' && a.alsoWork ? 'Class and work suspension' : KIND_LABEL[a.kind] || 'Announcement'; }
function kindClear(a){ return a.kind === 'class' && a.alsoWork ? 'Classes and work resume' : KIND_CLEAR[a.kind]; }
var KIND_CLEAR = { 'class': 'Classes resume', work: 'Work resumes', water: 'Water restored', power: 'Power restored' };
var LEVEL_LABEL = { kinder: 'Kinder', elementary: 'Elementary', jhs: 'Junior High', shs: 'Senior High', college: 'College', all: 'All levels' };
var SCHOOL_LABEL = { 'public': 'public schools', 'private': 'private schools', both: 'public and private' };
var PART_LABEL = { am: 'morning', pm: 'afternoon', whole: 'whole day' };
/* ---------- areas: towns, and in some towns only some barangays ----------
   a.areas = { townId: { mode: 'some', in: [names], part: [names] } | { mode: 'except', out: [names] } }
   (a town in a.towns with no entry means the whole town). */
/* one spelling for comparing barangay names: "Bagong Silang 1" = "Bagong Silang I", "Pag-asa" = "Pag-Asa", "Osmeña" = "Osmena" */
function normBgy(s){ return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b(brgys?|barangays?)\b\.?/g, '').replace(/\biii\b/g, '3').replace(/\bii\b/g, '2').replace(/\bi\b/g, '1').replace(/\bsta\b\.?/g, 'santa').replace(/\bsto\b\.?/g, 'santo').replace(/[^a-z0-9]/g, ''); }
function andList(list){ return list.length <= 1 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }
/* short, for cards and lists: "Capalonga except Villa Aurora and San Antonio; Labo: 16 barangays" */
function areasText(a){
  var extra = a.barangays ? ' · ' + a.barangays : '';
  if (!a.areas) return townsText(a.towns) + extra;
  var ids = a.towns === 'all' ? TOWNS.map(function(t){ return t.id; }) : a.towns || [];
  return ids.map(function(id){
    var t = townById(id), name = t ? t.name : id, z = a.areas[id];
    if (!z) return name;
    if (z.mode === 'except') return name + ' except ' + (z.out.length <= 3 ? andList(z.out) : z.out.length + ' barangays');
    var all = z.in.concat(z.part.map(function(p){ return 'part of ' + p; }));
    return name + ': ' + (all.length <= 3 ? andList(all) : all.length + ' barangays');
  }).join('; ') + extra;
}
/* ---------- reading a pasted advisory (CANORECO, the water district), in Filipino or English ----------
   Finds the type, who issued it, when it started, and for each town: the whole town, all except some barangays,
   or only some barangays (and which only in part). bgyByTown = { townId: [barangay names] } from the map data. */
var ADV_MONTHS = { jan: 0, ene: 0, feb: 1, peb: 1, mar: 2, apr: 3, abr: 3, may: 4, mayo: 4, jun: 5, hun: 5, jul: 6, hul: 6, aug: 7, ago: 7, sep: 8, set: 8, oct: 9, okt: 9, nov: 10, dec: 11, dis: 11 };
var TOWN_ALIASES = { 'sta elena': 'santa-elena', 'slr': 'san-lorenzo-ruiz', 'san lorenzo': 'san-lorenzo-ruiz', 'j panganiban': 'jose-panganiban', 'jose panganiban': 'jose-panganiban' };
function townFromText(s){
  var k = String(s || '').toLowerCase().replace(/[^a-zñ ]/g, ' ').replace(/\s+/g, ' ').trim();
  for (var i = 0; i < TOWNS.length; i++) if (k.indexOf(TOWNS[i].name.toLowerCase()) === 0) return TOWNS[i].id;
  for (var al in TOWN_ALIASES) if (k.indexOf(al) === 0) return TOWN_ALIASES[al];
  return null;
}
function lev(a, b){ var m = [], i, j; for (i = 0; i <= b.length; i++) m[i] = [i]; for (j = 0; j <= a.length; j++) m[0][j] = j; for (i = 1; i <= b.length; i++) for (j = 1; j <= a.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (b[i - 1] === a[j - 1] ? 0 : 1)); return m[b.length][a.length]; }
function matchBgy(name, list){
  var n = normBgy(name); if (!n) return null;
  for (var i = 0; i < list.length; i++) if (normBgy(list[i]) === n) return list[i];
  var best = null, bd = 3;
  list.forEach(function(x){ var d = lev(n, normBgy(x)); if (d < bd && d <= Math.max(1, Math.floor(n.length / 6))){ bd = d; best = x; } });
  return best;
}
function splitNames(s){
  /* drop a label in front ("Apektadong lugar:", "Affected areas:") and the "sa" left before "bayan ng" */
  s = String(s || '').replace(/^[\s\S]*?(lugar|areas?|barangays?)\s*:/i, '').replace(/\s+(sa|in|of)\s*$/i, '');
  return String(s || '').replace(/\b(brgys?|barangays?)\b\.?/gi, ' ').split(/,|;|\bat\b|\band\b|&/i)
    .map(function(x){ return x.replace(/[.:>\s]+$/g, '').replace(/^[\s.:>-]+/g, '').trim(); }).filter(Boolean);
}
function parseAdvisory(text, bgyByTown){
  var t = String(text || '').replace(/\r/g, ''), out = { kind: null, declaredBy: '', title: '', start: null, end: null, reason: '', scheduled: false, towns: [], areas: {}, unmatched: [] };
  if (/canoreco|kuryente|electric|power|brownout/i.test(t)) out.kind = 'power';
  else if (/tubig|water/i.test(t)) out.kind = 'water';
  if (/canoreco/i.test(t)) out.declaredBy = 'CANORECO'; else if (/water district|cnwd/i.test(t)) out.declaredBy = 'the water district';
  /* a schedule (announced ahead, with a time window) or something that just happened */
  out.scheduled = /scheduled|naka-?iskedyul|iskedyul|schedule|maintenance|pagsasaayos|preventive|upgrading|rehabilitation/i.test(t) && !/biglaan|unscheduled|disturbance|tripping/i.test(t);
  if (out.kind === 'power') out.title = out.scheduled ? 'Scheduled power interruption' : 'Unscheduled power interruption';
  if (out.kind === 'water') out.title = out.scheduled ? 'Scheduled water interruption' : 'Water service interruption';
  var why = /(?:dahilan|reason|purpose|layunin)\s*[:\-]\s*([^\n]+)/i.exec(t); if (why) out.reason = why[1].trim().slice(0, 200);
  else { var dahil = /dahil\s+(?:sa\s+)?([^.\n]+)/i.exec(t); if (dahil) out.reason = dahil[1].trim().slice(0, 200); }
  /* when: "1 December 2026 … 5:17 ng hapon" (or "December 1, 2026 … 5:17 PM") */
  var d = /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/.exec(t) || null, mo, dd, yy;
  if (d){ dd = +d[1]; mo = ADV_MONTHS[d[2].slice(0, 3).toLowerCase()]; yy = +d[3]; }
  else { var d2 = /([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/.exec(t); if (d2){ mo = ADV_MONTHS[d2[1].slice(0, 3).toLowerCase()]; dd = +d2[2]; yy = +d2[3]; } }
  /* times: the first is the start, a second one (a schedule's window, "8:00 AM to 5:00 PM") the end */
  var times = [], re = /(\d{1,2})(?::(\d{2}))?\s*(?:ng\s+)?(umaga|tanghali(?:ng[- ]tapat)?|hapon|gabi|madaling[- ]araw|nn|noon|a\.?\s?m\.?|p\.?\s?m\.?)(?![a-z])/gi, tm;
  while ((tm = re.exec(t))){
    if (!tm[2] && !/^(nn|noon|a|p)/i.test(tm[3])) continue;   // "5 ng hapon" needs minutes or am/pm to count as a time
    var h = +tm[1], mi = tm[2] ? +tm[2] : 0, when = tm[3].toLowerCase();
    if (h > 23 || mi > 59) continue;
    if (/^(hapon|gabi|p)/.test(when) && h < 12) h += 12;
    if (/^(umaga|madaling|a)/.test(when) && h === 12) h = 0;
    if (/^(tanghali|nn|noon)/.test(when) && h < 6) h += 12;
    times.push([h, mi]);
  }
  if (!times.length){ var bare = /(\d{1,2}):(\d{2})/.exec(t); if (bare) times.push([+bare[1], +bare[2]]); }
  if (mo != null && dd){
    var s0 = times[0] || [0, 0];
    out.start = Date.UTC(yy, mo, dd, s0[0] - 8, s0[1]);
    if (times[1]){ out.end = Date.UTC(yy, mo, dd, times[1][0] - 8, times[1][1]); if (out.end <= out.start) out.end += 86400000; }
  }
  /* where: one town per bullet or line */
  t.split(/\n|;|(?=>)/).forEach(function(line){
    var m = /(?:bayan\s+ng|munisipyo\s+ng|town\s+of|municipality\s+of)\s+([A-Za-zÑñ. ]+?)(?=\s+maliban|\s+except|[;,.]|$)/i.exec(line);
    if (!m) return;
    var id = townFromText(m[1]); if (!id) return;
    if (out.towns.indexOf(id) < 0) out.towns.push(id);
    var list = (bgyByTown && bgyByTown[id]) || [];
    var keep = function(names){ var got = []; names.forEach(function(n){ var hit = matchBgy(n, list); if (hit){ if (got.indexOf(hit) < 0) got.push(hit); } else { got.push(n); out.unmatched.push({ town: id, name: n }); } }); return got; };
    var before = line.slice(0, m.index), whole = /^[\s>\-*•]*(buong\s+)?(bayan|munisipyo|town|municipality)/i.test(line);
    if (whole){
      var ex = /(?:maliban\s+sa|except(?:\s+for)?)\s+(.*)$/i.exec(line.slice(m.index));
      if (ex){ var o = keep(splitNames(ex[1])); if (o.length) out.areas[id] = { mode: 'except', out: o }; }
      return;
    }
    var pieces = before.split(/bahagi\s+ng|part(?:s)?\s+of/i), full = keep(splitNames(pieces[0])), part = pieces[1] ? keep(splitNames(pieces[1])) : [];
    part = part.filter(function(p){ return full.indexOf(p) < 0; });
    if (full.length || part.length) out.areas[id] = { mode: 'some', in: full, part: part };
  });
  return out;
}
/* ---------- rainfall warnings (PAGASA's heavy rainfall warning colours) ---------- */
var RAINFALL = {
  yellow: { name: 'Yellow rainfall warning', color: '#F5C400', ink: '#231C00', rate: '7.5\u201315 mm of rain in an hour', what: 'Flooding is possible in low-lying areas and near rivers.', tips: [['pin', 'Watch the water level where you live'], ['radio', 'Keep listening for updates']] },
  orange: { name: 'Orange rainfall warning', color: '#FF8A00', ink: '#2A1300', rate: '15\u201330 mm of rain in an hour', what: 'Flooding is threatening. Be ready to move to higher ground.', tips: [['users', 'Prepare to evacuate with your family'], ['water', 'Stay away from rivers and flooded roads']] },
  red: { name: 'Red rainfall warning', color: '#E0302A', ink: '#FFFFFF', rate: 'More than 30 mm of rain in an hour', what: 'Serious flooding is expected. Evacuate if you are told to.', tips: [['users', 'Follow evacuation orders from your barangay'], ['water', 'Do not cross flooded roads or rivers']] }
};
function rainCard(level){
  var r = RAINFALL[level]; if (!r) return '';
  return '<div class="lb">Rainfall warning</div><div class="sig-row"><div class="rain-n" style="--rain:' + r.color + ';--rain-ink:' + r.ink + '"><b>' + level.toUpperCase() + '</b><small>warning</small></div>' +
    '<div class="sig-t"><b>' + esc(r.rate) + '</b><span>' + esc(r.what) + '</span></div></div>' +
    '<ul class="tips-ic sig-tips rain-tips" style="--rain:' + r.color + '">' + r.tips.map(function(x){ return '<li><span class="ti">' + ic(x[0]) + '</span><span>' + esc(x[1]) + '</span></li>'; }).join('') + '</ul>';
}
function townsText(towns){ return towns === 'all' ? 'All towns' : (towns || []).map(function(id){ var t = townById(id); return t ? t.name : id; }).join(', '); }
function whenText(a){
  var s = fmtDate(a.start) + ', ' + fmtTime(a.start);
  if (a.end) s += dateKey(a.end) === dateKey(a.start) ? ' to ' + fmtTime(a.end) : ' to ' + fmtDate(a.end) + ', ' + fmtTime(a.end);
  else s = 'From ' + s + ', until lifted';
  return a.kind === 'class' && a.part && a.part !== 'whole' ? s + ' (' + PART_LABEL[a.part] + ')' : s;
}

/* The heat reading card. opts.compact draws the small copy used on town pages. */
function heatCard(state, now, opts){
  opts = opts || {};
  var hs = heatStatus(state, now), r = hs.shown, L = hs.level, tips = ((state.settings || {}).tips || {})[L.level] || [];
  var scale = '<div class="scale" aria-hidden="true">' + [1, 2, 3, 4].map(function(n){ return '<i' + (n === L.level ? ' class="on"' : '') + '></i>'; }).join('') + '</div>' +
    '<div class="scale-l" aria-hidden="true"><span>Caution</span><span>Ext. caution</span><span>Danger</span><span>Ext. danger</span></div>';
  var big = r ? '<div class="big num' + (hs.waiting || !hs.today ? ' stale' : '') + '">' + r.value + '<small>°C</small></div>' : '<div class="big num none">--<small>°C</small></div>';
  var src = r ? esc(r.source || (state.settings || {}).station || '') + '<br>As of ' + (dateKey(r.releasedAt) === dateKey(now) ? '' : fmtDate(r.releasedAt) + ', ') + fmtTime(r.releasedAt) : 'PAGASA hasn’t been entered for today yet.';
  /* the reading says TODAY only when it is today's; an older one is the latest, with its date underneath */
  return '<div class="lb">' + (r && !hs.today ? 'Latest heat index' : 'Heat index today') + '</div>' + big +
    '<div class="lvl" style="--heat:' + L.fill + ';--heat-ink:' + L.ink + '">' + (L.level ? '<span class="n">' + L.level + '</span>' : '') + esc(L.name) + '</div>' +
    (opts.compact ? '' : scale) +
    (hs.waiting ? '<p class="wait">Waiting for PAGASA’s ' + hs.waiting + ' release</p>' : '') +
    (opts.next && hs.next && !hs.waiting ? '<p class="nextline num">Next PAGASA update: <b>' + fmtTime(hs.next) + '</b></p>' : '') +
    '<p class="src">' + src + '</p>' +
    (hs.tomorrow ? '<p class="tmr num">Tomorrow: <b>' + hs.tomorrow.value + '°C</b> · ' + esc(heatLevel(hs.tomorrow.value).name) + ' (' + esc(hs.tomorrow.kind || 'forecast') + ')</p>' : '') +
    (opts.tips && tips.length ? '<ul class="tips">' + tips.map(function(t){ return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '');
}

/* ---------- "right now": everything in effect, in one line for the top of the stream ----------
   One chip per type with how many towns it covers ("No classes · 3 towns"), the wind signal first when there is one.
   With nothing in effect it says so, which is news too. */
var NOW_SHORT = { 'class': 'No classes', work: 'No work', water: 'Water interruption', power: 'Power interruption', cooling: 'Cooling stations', health: 'Health advisory', program: 'Programs', general: 'Announcements' };
function nowCard(state, now){
  var signal = (state.live && state.live.signal) || 0, by = {}, order = [];
  activeAnnouncements(state, now).forEach(function(a){
    if (announcementStatus(a, now) !== 'in-effect') return;
    var k = a.kind; if (!by[k]){ by[k] = { all: false, towns: {} }; order.push(k); }
    if (a.towns === 'all') by[k].all = true; else (a.towns || []).forEach(function(t){ by[k].towns[t] = 1; });
  });
  var rain = (state.live && state.live.rainfall) || '';
  if (!order.length && !signal && !rain) return '';   // nothing to sum up: the tips stay on their own
  order.sort(function(a, b){ return (KIND_RANK[a] == null ? 9 : KIND_RANK[a]) - (KIND_RANK[b] == null ? 9 : KIND_RANK[b]); });
  var rows = order.map(function(k){
    var t = Object.keys(by[k].towns), where = by[k].all ? 'All towns' : t.length <= 2 ? t.map(function(id){ return townById(id).name; }).join(', ') : t.length + ' towns';
    return '<li><i class="lg-ann k-' + esc(k) + '">' + ic(KIND_ICON[k] || 'general') + '</i><b>' + esc(NOW_SHORT[k] || KIND_LABEL[k] || 'Announcement') + '</b><em>' + esc(where) + '</em></li>';
  });
  if (rain && RAINFALL[rain]) rows.unshift('<li class="rain"><i style="background:' + RAINFALL[rain].color + '"></i><b>' + esc(RAINFALL[rain].name) + '</b><em>Province-wide</em></li>');
  if (signal) rows.unshift('<li class="sig"><i></i><b>Signal No. ' + signal + '</b><em>Province-wide</em></li>');
  if (rows.length > 4){ var more = rows.length - 3; rows = rows.slice(0, 3).concat(['<li class="more"><b>+' + more + ' more on the right</b></li>']); }
  return '<div class="lb">Right now</div><ul class="now-list">' + rows.join('') + '</ul>';
}
/* the last few days of the heat index (one PAGASA value a day) and tomorrow's forecast, as small bars in each day's colour */
function heatTrend(state, now){
  var hist = (state.heat && state.heat.province && state.heat.province.history) || [], today = dateKey(now), byDay = {};
  hist.forEach(function(h){ if (h.value != null) byDay[h.date] = h.value; });
  var hs = heatStatus(state, now); if (hs.today) byDay[today] = hs.today.value; if (hs.tomorrow) byDay[dateKey(now + 86400000)] = hs.tomorrow.value;
  var days = []; for (var i = -5; i <= 1; i++){ var k = dateKey(now + i * 86400000); if (byDay[k] != null) days.push({ k: k, v: byDay[k], i: i }); }
  if (days.length < 3) return '';
  var lo = 27, hi = 52;
  return '<div class="trend" aria-label="Heat index, recent days">' + days.map(function(d){
    var L = heatLevel(d.v), h = Math.max(12, Math.min(100, (d.v - lo) / (hi - lo) * 100));
    var name = d.i === 0 ? 'Today' : d.i === 1 ? 'Tmrw' : new Date(Date.parse(d.k + 'T00:00:00Z')).toLocaleDateString('en-PH', { weekday: 'short', timeZone: 'UTC' });
    return '<span class="tb' + (d.i === 0 ? ' now' : d.i === 1 ? ' next' : '') + '"><em class="num">' + d.v + '°</em><i style="height:' + h.toFixed(0) + '%;background:' + L.fill + '"></i><small>' + name + '</small></span>';
  }).join('') + '</div>';
}
/* the wind signal card that replaces the heat tips while a signal is up (PAGASA's wind signal levels) */
var SIGNALS = {
  1: ['Strong winds', '39\u201361 km/h expected within 36 hours', 'Minimal to minor threat to life and property'],
  2: ['Gale-force winds', '62\u201388 km/h expected within 24 hours', 'Minor to moderate threat to life and property'],
  3: ['Storm-force winds', '89\u2013117 km/h expected within 18 hours', 'Moderate to significant threat to life and property'],
  4: ['Typhoon-force winds', '118\u2013184 km/h expected within 12 hours', 'Significant to severe threat to life and property'],
  5: ['Typhoon-force winds', '185 km/h or more expected within 12 hours', 'Extreme threat to life and property']
};
function signalCard(n){
  var s = SIGNALS[n] || SIGNALS[1];
  var tips = n >= 3 ? [['users', 'Follow evacuation orders from your barangay'], ['water', 'Stay away from the coast, rivers and slopes']]
    : [['pin', 'Stay indoors when you can'], ['radio', 'Keep a radio and a charged phone close']];
  return '<div class="lb">Wind signal</div><div class="sig-row"><div class="sig-n"><small>Signal No.</small><b class="num">' + n + '</b></div>' +
    '<div class="sig-t"><b>' + s[0] + '</b><span>' + s[1] + '</span><span>' + s[2] + '</span></div></div>' +
    '<ul class="tips-ic sig-tips">' + tips.map(function(t){ return '<li><span class="ti">' + ic(t[0]) + '</span><span>' + esc(t[1]) + '</span></li>'; }).join('') + '</ul>';
}
/* ---------- safety tips (from Settings, for the current heat level), each with an icon that fits ---------- */
var TIP_ICONS = [[/water|drink|hydrat|thirst/i, 'water'], [/shade|indoor|cool|fan|air/i, 'cooling'], [/10 ?am|4 ?pm|noon|sun|outdoor/i, 'sun'],
  [/cloth|wear|hat|umbrella|loose/i, 'shirt'], [/older|elder|child|famil|neighbo|check on/i, 'users'], [/stroke|dizz|faint|doctor|health|hospital|sign/i, 'health']];
function tipIcon(t){ for (var i = 0; i < TIP_ICONS.length; i++) if (TIP_ICONS[i][0].test(t)) return TIP_ICONS[i][1]; return 'check'; }
function tipsCard(state, now){
  var L = heatStatus(state, now).level, tips = (((state.settings || {}).tips || {})[L.level] || []).slice(0, 4);
  if (!L.level || !tips.length) return '';
  return '<div class="lb">Stay safe in the heat</div><ul class="tips-ic">' + tips.map(function(t){ return '<li><span class="ti" style="--heat:' + L.fill + '">' + ic(tipIcon(t)) + '</span><span>' + esc(t) + '</span></li>'; }).join('') + '</ul>';
}
/* NEW for 10 minutes after an announcement first goes on air, UPDATED for 10 minutes after a change */
var FRESH_MS = 10 * 60000;
function freshness(a, now){
  if (!a || now == null) return '';
  if (a.created == null) return '';   // saved before this was added
  if (now - a.created < FRESH_MS) return 'new';
  if (a.at - a.created > 30000 && now - a.at < FRESH_MS) return 'updated';
  return '';
}

/* One announcement. opts.level is the current heat level (shown when the reason is heat). */
function announcementCard(a, now, opts){
  opts = opts || {};
  var st = announcementStatus(a, now), clear = st === 'all-clear';
  /* when: in effect now says TODAY; a scheduled one says the day it starts, so the two are never mixed up */
  var startDay = a.start && dateKey(a.start), today = dateKey(now), tomorrow = dateKey(now + 86400000);
  var upDay = startDay === today ? 'Later today' : startDay === tomorrow ? 'Tomorrow' : a.start ? fmtDate(a.start) : '';
  var tag = clear ? '<span class="tag ok-tag">' + ic('check') + 'Lifted</span>' : st === 'upcoming' ? '<span class="tag up">' + ic('clock') + 'Scheduled' + (upDay ? ' · <b>' + esc(upDay) + '</b>' : '') + '</span>' : '<span class="tag now"><span class="dotw"></span><b>Today</b> · In effect</span>';
  var rows = ['<span>' + ic('pin') + '<b>' + esc(areasText(a)) + '</b></span>'];
  if (a.kind === 'class' && a.levels) rows.push('<span>' + ic('school') + esc(a.levels.map(function(l){ return LEVEL_LABEL[l]; }).join(', ')) + ' · ' + esc(SCHOOL_LABEL[a.schools] || '') + '</span>');
  rows.push('<span>' + ic('clock') + esc(whenText(a)) + '</span>');
  if (a.kind === 'class' && a.shiftModular) rows.push('<span>Shift to modular learning</span>');
  if (!clear && a.reason === 'heat' && opts.level && opts.level.level) rows.push('<span>Reason: <em class="mini" style="--heat:' + opts.level.fill + ';--heat-ink:' + opts.level.ink + '">' + opts.level.level + ' · ' + esc(opts.level.name) + '</em></span>');
  if (a.help) rows.push('<span>' + esc(a.help) + '</span>');
  return '<article class="pn card ' + (clear ? 'ok' : 'dec') + (freshness(a, now) && !clear ? ' is-' + freshness(a, now) : '') + '" data-id="' + esc(a.id) + '">' +
    '<div class="kind-bar k-' + esc(a.kind) + '">' + ic(KIND_ICON[a.kind] || 'general') + '<span>' + esc(kindLabel(a).toUpperCase()) + '</span>' + (function(){ var f = freshness(a, now); return f && !clear ? '<em class="fresh ' + f + '">' + (f === 'new' ? 'NEW' : 'UPDATED') + '</em>' : ''; })() + '</div>' + tag +
    '<h3 class="clamp2">' + esc(clear && kindClear(a) ? kindClear(a) : a.title) + '</h3>' +
    '<div class="rows">' + rows.join('') + '</div>' +
    (a.declaredBy ? '<div class="who">Declared by ' + esc(a.declaredBy) + (a.sourceUrl && opts.links ? ' · <a href="' + esc(a.sourceUrl) + '" target="_blank" rel="noopener">source</a>' : '') + '</div>' : '') +
    (a.details && opts.details ? '<p class="details">' + esc(a.details) + '</p>' : '') +
    '</article>';
}

/* ---------- weather mood ----------
   Which scene shows: the one staff locked; else rain or thunderstorm from the current weather (if under 2 h old);
   else night (6 PM to 5:30 AM); else cloudy; else extreme heat from Danger up; else clear and hot.
   The weather only changes the look, never any number. */
var SCENE_NAMES = { auto: 'Auto', 'clear-hot': 'Clear and hot', 'extreme-heat': 'Extreme heat', cloudy: 'Cloudy', rain: 'Rain', thunderstorm: 'Thunderstorm', night: 'Night', typhoon: 'Typhoon' };
function isNight(now){ var m = manilaParts(now).minutes; return m >= 18 * 60 || m < 5 * 60 + 30; }
function sceneFor(state, level, now){
  var s = (state.live && state.live.scene) || 'auto';
  if (s !== 'auto') return s;
  if (state.live && state.live.signal > 0) return 'typhoon';   // a PAGASA wind signal set by staff wins over everything but a locked scene
  var w = state.weather, fresh = w && now !== undefined && now - w.at < 2 * 3600000 ? w.kind : null;
  if (now === undefined) return level >= 3 ? 'extreme-heat' : 'clear-hot';
  if (fresh === 'thunderstorm' || fresh === 'rain') return fresh;
  if (isNight(now)) return 'night';
  if (fresh === 'cloudy') return 'cloudy';
  return level >= 3 ? 'extreme-heat' : 'clear-hot';
}
var SCENES_ALL = ['clear-hot', 'extreme-heat', 'cloudy', 'rain', 'thunderstorm', 'night', 'typhoon'];
function applyScene(el, scene){ SCENES_ALL.forEach(function(n){ el.classList.toggle('scene-' + n, n === scene); }); }

/* One canvas draws the weather over the map: drifting cloud shadows, rain streaks, a rare lightning flash,
   and warm lights in the town centres at night.
   There is only ever ONE loop per page: calling startWeather again just updates what it draws and wakes it.
   The loop stops by itself when nothing moves (clear weather), when its canvas has left the page, when the
   page is hidden, and after one still frame with Reduce motion. canvasOf can be a canvas or a function
   returning the current one (the public site redraws its map, and with it the canvas). */
var WX = null;
var WX_MOVING = { cloudy: 1, rain: 1, thunderstorm: 1, night: 1, typhoon: 1 };
/* opts (the stream): seaOf → a canvas behind the land for moving water; seaAlways keeps it moving;
   birds → a few birds cross on clear days; signal() → the PAGASA wind signal, which grows the waves */
function startWeather(canvasOf, getScene, getLights, opts){
  if (WX){ WX.canvasOf = canvasOf; WX.getScene = getScene; WX.getLights = getLights; if (opts) WX.opts = opts; WX.kick(); return WX; }
  var w = WX = { canvasOf: canvasOf, getScene: getScene, getLights: getLights, opts: opts || {}, raf: 0, cur: null, ctx: null, W: 0, H: 0,
    drops: [], clouds: [], flashAt: 0, nextFlash: 0, last: 0, birds: null, nextBirds: 0, sea: { cur: null, ctx: null, W: 0, H: 0, t: 0 } };
  w.kick = function(){ if (!w.raf) w.raf = requestAnimationFrame(frame) || 1; };
  function canvas(){ return typeof w.canvasOf === 'function' ? w.canvasOf() : w.canvasOf; }
  /* layout size, not on-screen size: the stream's stage is scaled down to fit, and the canvas must not be stretched */
  function size(c){
    var d = Math.min(2, window.devicePixelRatio || 1); w.W = c.clientWidth; w.H = c.clientHeight;
    c.width = w.W * d; c.height = w.H * d; if (w.ctx.setTransform) w.ctx.setTransform(d, 0, 0, d, 0, 0);
    w.drops = []; for (var i = 0; i < 220; i++) w.drops.push({ x: Math.random() * w.W, y: Math.random() * w.H, l: 10 + Math.random() * 14, v: 500 + Math.random() * 300 });
    w.clouds = []; for (var j = 0; j < 7; j++) w.clouds.push({ x: Math.random() * w.W, y: Math.random() * w.H, r: 120 + Math.random() * 180 });
  }
  function frame(t){
    w.raf = 0;
    var c = canvas();
    if (!c || c.isConnected === false || !c.getContext) return;          // its canvas is gone: stop
    if (c !== w.cur){ w.cur = c; w.ctx = c.getContext('2d'); w.W = -1; }
    if (c.clientWidth !== w.W || c.clientHeight !== w.H) size(c);       // re-measure once the page has its real size
    var ctx = w.ctx, W = w.W, H = w.H, dt = Math.min(0.05, (t - w.last) / 1000 || 0); w.last = t;
    var sc = w.getScene(), still = lessMotion();
    ctx.clearRect(0, 0, W, H);
    if (sc === 'typhoon'){ ctx.fillStyle = 'rgba(6,14,26,.16)'; ctx.fillRect(0, 0, W, H); }
    if (sc === 'cloudy' || sc === 'rain' || sc === 'thunderstorm' || sc === 'typhoon'){
      w.clouds.forEach(function(k){
        if (!still){ k.x += 8 * dt; if (k.x - k.r > W) k.x = -k.r; }
        var g = ctx.createRadialGradient(k.x, k.y, 0, k.x, k.y, k.r);
        g.addColorStop(0, sc === 'cloudy' ? 'rgba(10,20,16,.18)' : 'rgba(8,14,20,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(k.x, k.y, k.r, 0, 6.3); ctx.fill();
      });
    }
    if (sc === 'rain' || sc === 'thunderstorm' || sc === 'typhoon'){
      var ty = sc === 'typhoon', slant = ty ? 0.55 : 0.21, fast = ty ? 1.6 : 1;
      ctx.strokeStyle = ty ? 'rgba(200,220,240,.38)' : 'rgba(190,215,235,.30)'; ctx.lineWidth = 1; ctx.beginPath();
      w.drops.forEach(function(d){
        if (!still){ d.y += d.v * fast * dt; d.x -= d.v * fast * dt * slant; if (d.y > H){ d.y = -d.l; d.x = Math.random() * W * 1.6; } }
        ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.l * slant, d.y + d.l);
      });
      ctx.stroke();
    }
    if (w.opts.birds && (sc === 'clear-hot' || sc === 'extreme-heat') && !still && !(c.parentNode && c.parentNode.querySelector('.t3-on'))) drawBirds(ctx, w, t, W, H);   // the 3D map has its own birds
    if (w.opts.seaOf) drawSea(w, t, dt, sc, still);
    if (sc === 'thunderstorm' && !still){
      if (!w.nextFlash) w.nextFlash = t + 8000 + Math.random() * 12000;
      if (t > w.nextFlash){ w.flashAt = t; w.nextFlash = t + 8000 + Math.random() * 12000; }   // never closer than 8 s
      if (t - w.flashAt < 120){ ctx.fillStyle = 'rgba(230,240,255,.35)'; ctx.fillRect(0, 0, W, H); }
    }
    if (sc === 'night'){
      (w.getLights() || []).forEach(function(p, i){
        var a = still ? 0.8 : 0.65 + 0.25 * Math.sin(t / 1400 + i);
        var g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], 26);
        g.addColorStop(0, 'rgba(255,214,140,' + a + ')'); g.addColorStop(1, 'rgba(255,214,140,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p[0], p[1], 26, 0, 6.3); ctx.fill();
      });
    }
    var seaOn = w.opts.seaOf && w.opts.seaOf();
    var moving = WX_MOVING[sc] || (w.opts.birds && sc !== 'night') || (w.opts.seaAlways && seaOn && seaOn.clientWidth > 0);
    if (!still && moving && !document.hidden) w.kick();
  }
  /* a small flock now and then (every 20 to 40 s), wings flapping, drifting across */
  function drawBirds(ctx, w, t, W, H){
    if (!w.birds && t > w.nextBirds){ var y = H * (0.15 + Math.random() * 0.35), n = 3 + Math.floor(Math.random() * 3); w.birds = []; for (var i = 0; i < n; i++) w.birds.push({ x: -40 - i * 26, y: y + (i % 2 ? 10 : -6) * i * 0.6, ph: Math.random() * 6 }); }
    if (!w.birds) return;
    ctx.strokeStyle = 'rgba(20,30,24,.75)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    var gone = true;
    w.birds.forEach(function(b){
      b.x += 0.045 * (t - (w.lastBird || t)); var f = Math.sin(t / 140 + b.ph) * 4;
      if (b.x < W + 40) gone = false;
      ctx.beginPath(); ctx.moveTo(b.x - 7, b.y - f); ctx.quadraticCurveTo(b.x - 3, b.y - 2, b.x, b.y); ctx.quadraticCurveTo(b.x + 3, b.y - 2, b.x + 7, b.y - f); ctx.stroke();
    });
    w.lastBird = t;
    if (gone){ w.birds = null; w.lastBird = 0; w.nextBirds = t + 20000 + Math.random() * 20000; }
  }
  /* moving water behind the land: gentle swell, growing with the wind signal (typhoon) */
  function drawSea(w, t, dt, sc, still){
    var c = w.opts.seaOf(), S = w.sea; if (!c || c.isConnected === false || !c.getContext) return;
    if (c !== S.cur){ S.cur = c; S.ctx = c.getContext('2d'); S.W = -1; }
    if (c.clientWidth !== S.W || c.clientHeight !== S.H){ var d = Math.min(2, window.devicePixelRatio || 1); S.W = c.clientWidth; S.H = c.clientHeight; c.width = S.W * d; c.height = S.H * d; if (S.ctx.setTransform) S.ctx.setTransform(d, 0, 0, d, 0, 0); }
    var sig = (w.opts.signal && w.opts.signal()) || (sc === 'typhoon' ? 2 : 0), amp = 2 + sig * 2.4, speed = 14 + sig * 16, ctx = S.ctx;
    if (!still) S.t += dt * speed;
    ctx.clearRect(0, 0, S.W, S.H);
    ctx.strokeStyle = sig ? 'rgba(200,225,240,' + (0.10 + sig * 0.035) + ')' : 'rgba(120,190,170,.10)'; ctx.lineWidth = sig ? 1.4 : 1;
    for (var y = 18; y < S.H; y += 22){
      ctx.beginPath();
      for (var x = 0; x <= S.W; x += 12){ var yy = y + Math.sin((x + S.t + y * 3) / (40 - sig * 3)) * amp + Math.sin((x * 0.6 - S.t * 1.3) / 23) * amp * 0.4; if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy); }
      ctx.stroke();
    }
  }
  addEventListener('resize', w.kick);
  document.addEventListener('visibilitychange', function(){ if (!document.hidden) w.kick(); });
  w.kick();
  return w;
}

/* ---------- ready-made lines for the ticker and the banner ----------
   Built from what is already official on the board: PAGASA's reading, the next release, the announcements in
   effect, and the wind signal. Staff tap one to use it. */
function suggestions(state, now){
  var hs = heatStatus(state, now), r = hs.today, tick = [], ban = [];
  if (r) tick.push('PAGASA heat index today: ' + r.value + '°C (' + hs.level.name + '), Daet station');
  tick.push('Next PAGASA heat index update: ' + fmtTime(hs.next));
  var sig = state.live && state.live.signal;
  if (sig > 0){ tick.push('Tropical Cyclone Wind Signal No. ' + sig + ' is raised over Camarines Norte (PAGASA)'); ban.push({ kind: 'typhoon', text: 'Wind Signal No. ' + sig + ' raised over Camarines Norte' }); }
  activeAnnouncements(state, now).forEach(function(a){
    if (announcementStatus(a, now) !== 'in-effect') return;
    tick.push(kindLabel(a).toUpperCase() + ': ' + a.title + ' (' + townsText(a.towns) + ')');
    ban.push({ kind: a.kind, text: (a.kind === 'class' && a.alsoWork ? 'Classes and work suspended' : BANNER_LEAD[a.kind] || kindLabel(a)) + ': ' + townsText(a.towns) });
  });
  tick.push('Follow official advisories from PAGASA and your local government');
  return { ticker: tick, banner: ban };
}
var BANNER_LEAD = { 'class': 'Classes suspended', work: 'Work suspended', water: 'Water interruption', power: 'Power interruption', cooling: 'Cooling stations open', health: 'Health advisory', program: 'Government program' };

/* ---------- motion helpers ---------- */
function lessMotion(){ try { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return true; } }
/* swaps a page's content with a soft cross-fade where the browser supports View Transitions */
function softSwap(fn){
  if (!document.startViewTransition || lessMotion()) { fn(); return; }
  try { document.startViewTransition(fn); } catch (e) { fn(); }
}
/* the first time a page draws, its panels arrive one after another */
function staggerIn(el){
  if (!el || lessMotion()) return;
  Array.prototype.forEach.call(el.children, function(c, i){ c.style.setProperty('--i', i); });
  el.classList.add('enter');
  setTimeout(function(){ el.classList.remove('enter'); }, 450 + el.children.length * 80 + 100);
}

/* ---------- fuel prices ----------
   Prices change every Tuesday, so a week is named by its Tuesday (YYYY-MM-DD, Manila time). The board compares
   the newest week that has prices with the week before it. */
var FUEL_LABEL = { diesel: 'Diesel', gas91: 'Gasoline' };
function fuelWeek(now){
  var k = dateKey(now), p = k.split('-'), dow = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay();
  return dateKey(now - ((dow - 2 + 7) % 7) * 86400000);
}
function fmtPeso(n){ return '₱' + Number(n).toFixed(2); }
function fmtWeek(key){ var p = key.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric' }); }
/* { week, prev, rows: [{ station, diesel: { price, change }, gas91: {...} }] } or null when nothing is entered yet */
function fuelBoard(state, now){
  var F = state.fuel || { stations: [], weeks: {} }, cur = fuelWeek(now);
  var weeks = Object.keys(F.weeks || {}).filter(function(w){ return w <= cur && Object.keys(F.weeks[w]).length; }).sort();
  if (!weeks.length || !F.stations.length) return null;
  var week = weeks[weeks.length - 1], prev = weeks.length > 1 ? weeks[weeks.length - 2] : null, W = F.weeks[week], P = prev ? F.weeks[prev] : {};
  var rows = F.stations.filter(function(st){ return W[st.id]; }).map(function(st){
    var row = { station: st };
    ['diesel', 'gas91'].forEach(function(f){
      var v = W[st.id][f]; if (v == null) return;
      var before = P[st.id] && P[st.id][f]; row[f] = { price: v, change: before == null ? null : Math.round((v - before) * 100) / 100 };
    });
    return row;
  });
  return rows.length ? { week: week, prev: prev, rows: rows } : null;
}
/* "▲ 0.80", "▼ 0.50", "No change" or "New" (the arrow and the word carry the meaning, not only the colour) */
function fuelChange(c){
  if (!c) return '<span class="chg new">New</span>';
  if (c.change === null) return '<span class="chg new">New</span>';
  if (c.change === 0) return '<span class="chg same">No change</span>';
  return '<span class="chg ' + (c.change > 0 ? 'up' : 'down') + '">' + (c.change > 0 ? '▲ ' : '▼ ') + Math.abs(c.change).toFixed(2) + '</span>';
}
function fuelBoardHTML(fb){
  return '<article class="pn card fuel-board"><div class="kind-bar k-fuel">' + ic('fuel') + '<span>FUEL PRICES</span></div>' +
    '<p class="fb-week">This week, from Tue ' + esc(fmtWeek(fb.week)) + (fb.prev ? ' · change since Tue ' + esc(fmtWeek(fb.prev)) : '') + '</p>' +
    '<table class="fb"><thead><tr><th>Station</th><th>Diesel</th><th>Gasoline</th></tr></thead><tbody>' + fb.rows.slice(0, 8).map(function(r){
      var cell = function(c){ return c ? '<td><b class="num">' + fmtPeso(c.price) + '</b>' + fuelChange(c) + '</td>' : '<td class="na">—</td>'; };
      return '<tr><td><span class="fb-st">' + (r.station.logo ? '<img src="' + esc(r.station.logo) + '" alt="" width="40" height="40">' : '<span class="fb-nologo">' + ic('fuel') + '</span>') +
        '<span><b>' + esc(r.station.name) + '</b>' + (r.station.town ? '<small>' + esc(townById(r.station.town).name) + '</small>' : '') + '</span></span></td>' + cell(r.diesel) + cell(r.gas91) + '</tr>';
    }).join('') + '</tbody></table></article>';
}

/* ---------- the ticker builds itself ----------
   Short "LABEL · detail" lines from what is on (heat, next update, announcements, fuel), then any lines staff typed. */
function tickerLines(state, now){
  var L = state.live || {}, A = L.tickerAuto || { heat: true, next: true, announcements: true, fuel: true }, out = [];
  var hs = heatStatus(state, now);
  if (A.heat && hs.shown) out.push('HEAT INDEX · ' + hs.shown.value + '°C' + (hs.level.level ? ' · ' + hs.level.name : '') + (hs.today ? '' : ' · as of ' + fmtDate(hs.shown.releasedAt)));
  /* the same words as the heat card: while a release is due it says so, instead of naming the one after it */
  if (A.next && hs.waiting) out.push('WAITING FOR PAGASA · ' + hs.waiting + ' RELEASE');
  else if (A.next && hs.next) out.push('NEXT PAGASA UPDATE · ' + fmtTime(hs.next));
  if (A.announcements) activeAnnouncements(state, now).forEach(function(a){
    var st = announcementStatus(a, now); if (st !== 'in-effect' && st !== 'upcoming') return;
    var bits = [kindLabel(a).toUpperCase(), townsText(a.towns)];
    if (a.kind === 'class' && a.part && a.part !== 'whole') bits.push(PART_LABEL[a.part]);
    bits.push(st === 'upcoming' ? 'from ' + fmtDate(a.start) + ', ' + fmtTime(a.start) : a.end ? 'until ' + (dateKey(a.end) === dateKey(now) ? fmtTime(a.end) : fmtDate(a.end) + ', ' + fmtTime(a.end)) : 'until lifted');
    out.push(bits.join(' · '));
  });
  var fb = A.fuel ? fuelBoard(state, now) : null;
  if (fb) fb.rows.forEach(function(r){
    var part = function(f){ var c = r[f]; if (!c) return ''; return ' · ' + FUEL_LABEL[f] + ' ' + fmtPeso(c.price) + (c.change ? (c.change > 0 ? ' ▲' : ' ▼') + Math.abs(c.change).toFixed(2) : ''); };
    out.push('FUEL · ' + r.station.name + part('diesel') + part('gas91'));
  });
  return out.concat(L.ticker || []);
}

/* how many announcements are in effect or coming up in each town (the panel's town filter shows these) */
function townCounts(state, now){
  var out = {}; TOWNS.forEach(function(t){ out[t.id] = 0; });
  (state.announcements || []).forEach(function(a){
    var st = announcementStatus(a, now); if (st !== 'in-effect' && st !== 'upcoming') return;
    (a.towns === 'all' ? TOWNS.map(function(t){ return t.id; }) : a.towns).forEach(function(id){ if (id in out) out[id]++; });
  });
  return out;
}

/* ---------- small helpers ---------- */
function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
