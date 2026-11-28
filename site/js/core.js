/* Heat Watch · core.js · shared by every page (loaded first).
   Towns, heat levels, Philippine time, the "next PAGASA update" countdown, announcement status,
   and the live link to the server. Plain functions only up top, so tests/run.js can check them. */
var APP_VER = 'v1';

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
  var last = lastRelease(now, times), passedToday = dateKey(last) === dateKey(now);
  var waiting = passedToday && last > (today ? today.releasedAt : 0) ? fmtTime(last) : false;
  return { today: today, tomorrow: tomorrow, level: heatLevel(today ? today.value : null), waiting: waiting, next: nextRelease(now, times) };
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
  var onState = opts.onState, pollMs = opts.pollMs || (opts.live ? 5000 : 60000), tries = 0, pollTimer = null, pingTimer = null;
  function got(s){ if (!s || typeof s !== 'object') return; if (typeof s.now === 'number') skew = s.now - Date.now(); try { onState(s); } catch (e) { console.error(e); } }
  function poll(){
    try {
      fetch('/api/state', { cache: 'no-store' }).then(function(r){ return r.ok ? r.json() : null; }).then(got, function(){});
    } catch (e) {}
  }
  function startPolling(){ if (!pollTimer) pollTimer = setInterval(poll, pollMs); }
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
    ws.onopen = function(){ tries = 0; stopPolling(); pingTimer = setInterval(function(){ try { ws.send('ping'); } catch (e) {} }, 30000); };
    ws.onmessage = function(e){
      if (e.data === 'pong') return;
      var m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (m && m.t === 'state') got(m.s);
    };
    ws.onclose = function(){ clearInterval(pingTimer); retry(); };
    ws.onerror = function(){};
  }
  function retry(){
    startPolling();
    var wait = Math.min(30000, 1000 * Math.pow(2, tries++));
    setTimeout(open, wait);
  }
  open();
}

/* ---------- small helpers ---------- */
function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
