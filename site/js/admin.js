/* Bantayog Watch · admin.js · the control panel (/admin), for PIO staff signed in through Cloudflare Access.
   Four tabs, each with its own link: #onair, #announcements, #fuel, #settings.
   The heat index is entered at the top of On air (old #heat links open On air).
   Switches on the On air tab save at once. Forms save with their button; a refused save shows the reason
   under the field. Deleting gives 6 seconds to Undo instead of an "Are you sure?". */

/* ---------- turning a form into a save (plain, so tests can check it) ---------- */
/* both empty → '' (not set); only one filled → 'invalid' so the server explains instead of silently dropping it */
function manilaISO(date, time){ return date && time ? date + 'T' + time + ':00+08:00' : date || time ? 'invalid' : ''; }
function formToAction(kind, f, now){
  now = now || serverNow();
  if (kind === 'heat'){
    var v = String(f.value == null ? '' : f.value).trim();
    return { type: 'heat.set', value: v === '' ? null : Number(v), validFor: f.validFor === 'tomorrow' ? dateKey(now + 86400000) : dateKey(now),
      kind: f.kind, releasedAt: manilaISO(f.releasedDate, f.releasedTime) };
  }
  if (kind === 'announce'){
    var a = { type: 'announce.save', kind: f.kind, title: String(f.title || '').trim(), towns: f.allTowns ? 'all' : (f.towns || []),
      barangays: f.barangays || '', start: manilaISO(f.startDate, f.startTime), end: manilaISO(f.endDate, f.endTime),
      declaredBy: f.declaredBy || '', reason: f.reason, sourceUrl: String(f.sourceUrl || '').trim(), details: f.details || '', help: f.help || '' };
    if (f.id) a.id = f.id;
    var ar = {}; try { ar = JSON.parse(f.areas || '{}') || {}; } catch (e) { ar = {}; }
    var picked = a.towns === 'all' ? [] : a.towns; Object.keys(ar).forEach(function(t){ if (picked.indexOf(t) < 0) delete ar[t]; });
    if (Object.keys(ar).length) a.areas = ar;
    if (a.kind === 'class'){
      a.alsoWork = !!f.alsoWork;   // case by case: the same declaration can also suspend work in government offices
      /* tick groups where one choice covers the rest: Whole day = morning and afternoon; Both = public and private; All levels */
      var pt = [].concat(f.part || []), sc = [].concat(f.schools || []), lv = [].concat(f.levels || []);
      a.part = !pt.length || pt.indexOf('whole') >= 0 || (pt.indexOf('am') >= 0 && pt.indexOf('pm') >= 0) ? 'whole' : pt[0];
      a.schools = sc.indexOf('both') >= 0 || (sc.indexOf('public') >= 0 && sc.indexOf('private') >= 0) ? 'both' : sc[0] || '';
      a.levels = lv.indexOf('all') >= 0 ? ['all'] : lv; a.shiftModular = !!f.shiftModular; }
    return a;
  }
  return null;
}
/* reads a form's fields: checkbox groups become lists, single checkboxes (data-bool) true/false */
function readForm(form){
  var out = {};
  Array.prototype.forEach.call(form.elements, function(el){
    if (!el.name || el.disabled) return;
    if (el.type === 'checkbox'){
      if (el.hasAttribute('data-bool')) out[el.name] = el.checked;
      else { out[el.name] = out[el.name] || []; if (el.checked) out[el.name].push(el.value); }
    } else if (el.type === 'radio'){ if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  });
  return out;
}

/* ---------- quick starts ---------- */
var TEMPLATES = [
  { id: 'class-heat-pm', label: 'No classes this afternoon (heat)', fields: { kind: 'class', title: 'No face-to-face classes this afternoon', part: 'pm', reason: 'heat', declaredBy: 'the Governor', levels: ['kinder', 'elementary', 'jhs', 'shs'], schools: 'both', shiftModular: true } },
  { id: 'class-day', label: 'No classes all day', fields: { kind: 'class', title: 'No face-to-face classes today', part: 'whole', reason: 'heat', declaredBy: 'the Governor', levels: ['all'], schools: 'both', shiftModular: true } },
  { id: 'work', label: 'Work suspension', fields: { kind: 'work', title: 'Work in government offices is suspended', reason: 'heat', declaredBy: 'the Governor' } },
  { id: 'water', label: 'Water interruption', fields: { kind: 'water', title: 'Water service interruption', reason: 'other', declaredBy: 'the water district', help: 'Store water ahead of time' } },
  { id: 'power', label: 'Power interruption', fields: { kind: 'power', title: 'Scheduled power interruption', reason: 'other', declaredBy: 'CANORECO' } },
  { id: 'program', label: 'Government program', fields: { kind: 'program', title: 'Free medical and dental mission', reason: 'other', declaredBy: 'the Provincial Government', help: 'Bring a valid ID' } },
  { id: 'cooling', label: 'Cooling station', fields: { kind: 'cooling', title: 'Cooling and water refill station open', reason: 'heat', declaredBy: 'the Provincial Government', help: 'Free drinking water' } }
];
function allTemplates(){ return TEMPLATES.concat(((ADM.state && ADM.state.settings.templates) || []).map(function(t){ return { id: t.id, label: t.label, fields: t.fields, own: true }; })); }
function findTemplate(id){ return allTemplates().filter(function(x){ return x.id === id; })[0]; }
/* date and time for the quick time chips, in Manila time */
function timeShortcut(name, now){
  now = now || serverNow();
  var p = function(ms){ var x = manilaParts(ms); return { date: x.dateKey, time: (x.hh < 10 ? '0' : '') + x.hh + ':' + (x.mm < 10 ? '0' : '') + x.mm }; };
  if (name === 'now') return p(now);
  var today = dateKey(now), tomorrow = dateKey(now + 86400000);
  return { noon: { date: today, time: '12:00' }, tomorrow: { date: tomorrow, time: '07:00' }, '5pm': { date: today, time: '17:00' }, eod: { date: today, time: '23:59' } }[name] || p(now);
}
/* drafts survive a reload (kept only in this browser); nothing breaks if storage is blocked */
function saveDraft(key, fields){ try { localStorage.setItem('hw_draft_' + key, JSON.stringify(fields)); } catch (e) {} }
function loadDraft(key){ try { var v = localStorage.getItem('hw_draft_' + key); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
function clearDraft(key){ clearTimeout(draftTimer); try { localStorage.removeItem('hw_draft_' + key); } catch (e) {} }   // also cancels a draft save still waiting
/* a new announcement and each edit keep separate drafts, so an old edit can never come back as a new one */
function draftKey(id){ return 'announce:' + (id || 'new'); }
function formKey(form){ return draftKey(form && form.getAttribute('data-id')); }

var ADM = { state: null, email: '', editing: null, pending: null, rendered: '' };
var $ = function(sel){ return document.querySelector(sel); };

/* sends one change; shows the reason under the field when it's refused */
function send(action, form){
  if (form) form.querySelectorAll('.err').forEach(function(e){ e.remove(); });
  var undo = optimistic(action);
  return fetch('/api/admin/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action) })
    .then(function(r){
      if (r.status === 403) { signInNeeded(); return { ok: false }; }
      return r.json();
    }, function(){ toast('Couldn’t reach the server. Check the connection and try again.'); return { ok: false }; })
    .then(function(res){
      if (!res.ok && undo) undo();
      if (!res.ok && res.error) showError(form, res.field, res.error);
      return res;
    });
}
/* On air switches and choices show on the panel at once; the server's answer follows a moment later
   (and if it says no, the panel goes back to how it was) */
function optimistic(a){
  if (!a || a.type !== 'live.set' || !ADM.state || !ADM.state.live) return null;
  var L = ADM.state.live, was = JSON.stringify(L);
  Object.keys(a).forEach(function(k){
    if (k === 'type') return; var v = a[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && L[k] && typeof L[k] === 'object') Object.keys(v).forEach(function(j){ L[k][j] = v[j]; });
    else L[k] = v;
  });
  try { render(); } catch (e) {}
  return function(){ if (ADM.state){ ADM.state.live = JSON.parse(was); render(); } };
}
/* a new tab appears at once: a short fade, nothing that holds up clicks */
function tabFade(){
  var v = document.getElementById('view'); if (!v || !v.animate || lessMotion()) return;
  v.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 140, easing: 'cubic-bezier(.22,1,.36,1)' });
}
/* the 3D map (three.js, about 170 KB) loads only when it is wanted: quietly after sign-in, or when Hazards opens in 3D */
var T3_LOAD = null;
function load3D(){
  if (window.Terrain3D) return Promise.resolve();
  if (!T3_LOAD) T3_LOAD = new Promise(function(ok){
    document.addEventListener('terrain3d-ready', function(){ ok(); }, { once: true });
    var sc = document.createElement('script'); sc.type = 'module'; sc.src = 'js/terrain3d.js?v=' + APP_VER;
    sc.onerror = function(){ T3_LOAD = null; ok(); }; document.head.appendChild(sc);
  });
  return T3_LOAD;
}
function showError(form, field, msg){
  var box = form && field && form.querySelector('[data-field="' + field + '"]');
  if (!box){ toast(msg); return; }
  var p = document.createElement('p'); p.className = 'err'; p.id = 'err-' + field; p.setAttribute('role', 'alert'); p.textContent = msg;
  box.appendChild(p);
  var input = box.querySelector('input,select,textarea');
  if (input){ input.setAttribute('aria-describedby', p.id); input.setAttribute('aria-invalid', 'true'); input.focus(); }
}
function toast(msg, undo){
  var t = $('#toast'); t.innerHTML = '<span>' + esc(msg) + '</span>' + (undo ? '<button type="button" data-act="undo">Undo</button>' : '');
  t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function(){ t.hidden = true; }, undo ? 6000 : 4000);
}
function signInNeeded(){ showSignIn(); }

/* ---------- "Who's editing?" and the PIN: the same as Overwatch's sign-in ----------
   Pick your name, then type your 6-digit PIN on the keyboard (phones get their number keyboard).
   One real PIN field sits over six boxes that fill in as you type; nothing is redrawn while typing, so nothing
   flickers. The 6th digit signs in by itself; a wrong PIN shakes the boxes and clears them. */
var SIGN = { profiles: [], pick: null, last: null, busy: false, intro: true };
function showSignIn(){
  var box = $('#signin'); box.hidden = false; document.body.classList.add('signed-out');
  fetch('/api/auth/profiles').then(function(r){ return r.json(); }).then(function(p){ SIGN.profiles = p.profiles || []; SIGN.setup = !!p.needsSetup; SIGN.pick = null; SIGN.intro = true; drawSignIn(); },
    function(){ box.innerHTML = '<div class="signin-card"><p>Couldn’t reach the server. Check the connection, then <button type="button" class="linkish" data-act="reload">try again</button>.</p></div>'; });
}
function drawSignIn(){
  var box = $('#signin');
  if (SIGN.setup){
    box.innerHTML = '<form novalidate class="signin-card" data-form="setup"><img src="assets/pio-logo.webp" alt="" width="72" height="72"><h2>Set up Bantayog Watch</h2><p class="hint">Make the first account. You can add two more people after.</p>' +
      field('code', 'Setup code', '<input id="f-code" name="code" autocomplete="off">', 'From whoever set up Cloudflare (the SETUP_CODE secret).') +
      field('name', 'Your name', '<input id="f-name" name="name" maxlength="40" autocomplete="name">') +
      field('pin', 'Choose a 6-digit PIN', '<input id="f-pin" name="pin" inputmode="numeric" maxlength="6" autocomplete="new-password">') +
      '<button class="btn primary" type="submit">Create my account</button></form>';
    return;
  }
  var intro = SIGN.intro ? ' pfx-intro' : ''; SIGN.intro = false;
  var tileFace = function(p, extra, vt){ return '<span class="pfx-av avatar' + (extra || '') + '" style="--c:' + esc(p.color) + (vt ? ';view-transition-name:pf-user' : '') + '">' + face(p) + '</span>'; };
  if (!SIGN.pick){
    box.innerHTML = '<div class="pfx' + intro + '"><img class="pfx-logo" src="assets/pio-logo.webp" alt="Provincial Information Office seal" width="56" height="56"><h1 class="pfx-h">Who’s editing?</h1><div class="pfx-row">' +
      SIGN.profiles.map(function(p){ return '<button type="button" class="pfx-tile" data-act="pickProfile" data-id="' + esc(p.id) + '"' + (p.locked ? ' aria-disabled="true"' : '') + '>' +
        tileFace(p, '', p.id === SIGN.last) + '<span class="pfx-n">' + esc(p.name) + '</span>' + (p.locked ? '<small class="pfx-s">' + ic('lock') + 'Locked for now</small>' : '') + '</button>'; }).join('') +
      '</div></div>';
    var t = box.querySelector('.pfx-tile:not([aria-disabled])'); if (t && innerWidth > 860) try { t.focus({ preventScroll: true }); } catch (e) {}
    return;
  }
  var p = SIGN.profiles.filter(function(x){ return x.id === SIGN.pick; })[0];
  box.innerHTML = '<form class="pfx pfx-pin" data-form="login" novalidate autocomplete="on"><button type="button" class="pfx-back" data-act="unpick">' + ic('back') + 'Not you?</button>' +
    tileFace(p, ' pfx-me', true) + '<b class="pfx-name">' + esc(p.name) + '</b><p class="pfx-ask">Enter your PIN</p>' +
    '<input type="text" name="username" autocomplete="username" value="' + esc(p.name) + '" readonly hidden>' +
    '<div class="pfx-boxes"><input id="lp" name="pin" type="password" autocomplete="current-password" inputmode="numeric" pattern="[0-9]*" maxlength="6" required aria-label="6-digit PIN" aria-describedby="sign-err">' +
      [0, 1, 2, 3, 4, 5].map(function(){ return '<i class="pfx-box" aria-hidden="true"></i>'; }).join('') + '</div>' +
    '<p class="pfx-err" id="sign-err" role="alert"></p>' +
    '<button class="pfx-go" type="submit">Sign in</button>' +
    '<p class="pfx-hint">Forgot your PIN? Ask the person who added you to reset it under People.</p></form>';
  var i = $('#lp'); if (i) try { i.focus({ preventScroll: true }); } catch (e) {}
  pinBoxes();
}
/* after signing in: "Welcome back, <first name>" with your picture, then the panel fades in underneath */
function welcome(p){
  if (!p || lessMotion()) return;
  var first = String(p.name || '').trim().split(/\s+/)[0] || 'there', el = document.createElement('div');
  el.className = 'wel'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
  el.innerHTML = '<span class="wel-av avatar" style="--c:' + esc(p.color || '#2FA34E') + '">' + face(p) + '</span><small>Welcome back to Bantayog Watch,</small><b class="wel-n">' + esc(first) + '</b>';
  document.body.appendChild(el);
  setTimeout(function(){ el.classList.add('out'); }, 1700);
  setTimeout(function(){ el.remove(); }, 2300);
}
/* the boxes follow what is typed */
function pinBoxes(){
  var i = $('#lp'); if (!i) return; var n = i.value.length, f = document.activeElement === i;
  i.parentNode.querySelectorAll('.pfx-box').forEach(function(b, k){ b.classList.toggle('on', k < n); b.classList.toggle('cur', f && k === Math.min(n, 5)); });
}
function submitPin(form){
  if (SIGN.busy) return;
  var i = form.querySelector('#lp'), pin = i.value;
  if (pin.length !== 6){ pinError('Enter all 6 digits.'); return; }
  SIGN.busy = true; form.classList.add('pfx-busy');
  var finish = function(){ SIGN.busy = false; form.classList.remove('pfx-busy'); };
  fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: SIGN.pick, pin: pin }) })
    .then(function(r){ return r.json(); }).then(function(res){
      finish();
      if (res.ok){ welcome(SIGN.profiles.filter(function(x){ return x.id === SIGN.pick; })[0]); $('#signin').hidden = true; document.body.classList.remove('signed-out'); start(); }
      else pinError(res.error || 'Wrong PIN.');
    }, function(){ finish(); pinError('Couldn’t reach the server. Check the connection and try again.'); });
}
function pinError(msg){
  var e = $('#sign-err'), bx = document.querySelector('.pfx-boxes'), i = $('#lp');
  if (e) e.textContent = msg;
  if (bx && !lessMotion() && bx.animate) bx.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-10px)' }, { transform: 'translateX(9px)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
  if (i){ i.value = ''; i.focus(); pinBoxes(); }
}
/* moving between the two steps: the picked picture glides into place (where the browser can), the rest fades */
function goSign(change, back){
  var run = function(){ change(); drawSignIn(); };
  if (!document.startViewTransition || lessMotion()){ run(); return; }
  var h = document.documentElement; h.classList.add('vt-pf'); h.classList.toggle('vt-back', !!back);
  var done = function(){ h.classList.remove('vt-pf', 'vt-back'); };
  try { var vt = document.startViewTransition(run); vt.finished.then(done, done); } catch (e) { run(); }
  setTimeout(done, 1500);
}
document.addEventListener('input', function(ev){
  if (ev.target.id !== 'lp' || !ev.target.closest('.pfx-boxes')) return;
  var i = ev.target; i.value = i.value.replace(/\D/g, '').slice(0, 6); pinBoxes();
  var e = $('#sign-err'); if (e) e.textContent = '';
  var fm = i.form; if (i.value.length === 6 && fm) setTimeout(function(){ if (i.value.length === 6 && document.body.contains(fm) && !SIGN.busy) submitPin(fm); }, 180);
});
document.addEventListener('focusin', pinBoxes); document.addEventListener('focusout', function(){ setTimeout(pinBoxes, 0); });

/* ---------- small form pieces ---------- */
function field(name, label, inner, hint){ return '<div class="field" data-field="' + name + '"><label for="f-' + name + '">' + label + '</label>' + inner + (hint ? '<p class="hint">' + hint + '</p>' : '') + '</div>'; }
function radios(name, opts, val){ return '<div class="seg" role="radiogroup">' + opts.map(function(o){ return '<label><input type="radio" name="' + name + '" value="' + o[0] + '"' + (o[0] === val ? ' checked' : '') + '><span>' + o[1] + '</span></label>'; }).join('') + '</div>'; }
function toggle(name, label, on, attrs){ return '<label class="switch"><input type="checkbox" ' + (attrs || '') + ' data-bool name="' + name + '"' + (on ? ' checked' : '') + '><span class="knob" aria-hidden="true"></span><span>' + label + '</span></label>'; }
function partsOf(ms){ var p = manilaParts(ms); return { date: p.dateKey, time: (p.hh < 10 ? '0' : '') + p.hh + ':' + (p.mm < 10 ? '0' : '') + p.mm }; }
function options(list, val){ return list.map(function(o){ return '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); }

/* ---------- On air ---------- */
var WIDGET_LABEL = [['heat', 'Heat index'], ['next', 'Next PAGASA update'], ['clock', 'Clock and date'], ['announcements', 'Announcements'], ['ticker', 'Ticker'], ['bug', 'PIO logo'], ['breaking', 'Breaking banner'], ['fuel', 'Fuel prices'], ['tips', 'Safety tips']];
/* the part of On air that stays put: the LIVE switch and the stream preview */
function previewSection(s){
  return '<section class="pn" id="pv-keep"><div class="lb">On air</div>' + toggle('onAir', 'Show the LIVE sign on the stream', s.live.onAir, 'data-live="onAir"') +
    '<div class="preview">' + (smallDevice() ? '<button type="button" class="pv-load" data-act="loadPreview">' + ic('radio') + '<b>Show the stream preview</b><small>Off on phones to save data and battery</small></button>' : previewFrame()) + '</div>' +
    '<div id="now-sum" class="now-sum">' + nowSummary(s) + '</div></section>';
}
/* Right now, at a glance: what the stream is saying, what is missing, and a way to each */
function nowSummary(s){
  var now = serverNow(), hs = heatStatus(s, now), L = s.live;
  var tile = function(tone, icon, label, big, sub, attrs){ return '<button type="button" class="ns-tile ' + tone + '" ' + attrs + '><span class="ns-lb">' + ic(icon) + label + '</span><b class="num">' + big + '</b><small>' + sub + '</small></button>'; };
  var heat = hs.today ? tile('ok', 'thermo', 'Heat index', hs.today.value + '°C', esc(heatLevel(hs.today.value).name) + (hs.waiting ? ' · ' + esc(hs.waiting) + ' release not in yet' : ''), 'data-act="goHeat"')
    : tile('warn', 'thermo', 'Heat index', 'Not entered', hs.shown ? 'Showing ' + hs.shown.value + '°C from ' + esc(fmtDate(hs.shown.releasedAt)) : 'Nothing on the stream yet', 'data-act="goHeat"');
  var on = 0, up = [];
  (s.announcements || []).forEach(function(a){ var st = announcementStatus(a, now); if (st === 'in-effect') on++; else if (st === 'upcoming') up.push(a); });
  up.sort(function(a, b){ return a.start - b.start; });
  var ann = tile(on ? 'ok' : 'idle', 'general', 'Announcements', on + ' in effect', up.length ? up.length + ' scheduled · next ' + esc(fmtDate(up[0].start)) + ', ' + esc(fmtTime(up[0].start)) : 'None scheduled', 'data-act="goTab" data-to="announcements"');
  var sig = L.signal || 0, rain = L.rainfall || '';
  var storm = tile(sig || rain === 'orange' || rain === 'red' ? 'alert' : 'idle', 'typhoon', 'Storm day', sig ? 'Signal No. ' + sig : 'No signal', rain ? esc(rain.charAt(0).toUpperCase() + rain.slice(1)) + ' rainfall warning' : 'No rainfall warning', 'data-act="goStorm"');
  var F = s.fuel || { stations: [], weeks: {} }, W = F.weeks[fuelWeek(now)] || {};
  var done = fuelDone(F, W);
  var fuel = !F.stations.length ? tile('idle', 'fuel', 'Fuel prices', 'No stations', 'Add your gas stations first', 'data-act="goTab" data-to="fuel"')
    : tile(done === F.stations.length ? 'ok' : 'warn', 'fuel', 'Fuel prices', done + ' of ' + F.stations.length, 'stations entered for Tuesday, ' + esc(fmtWeek(fuelWeek(now))), 'data-act="goTab" data-to="fuel"');
  return '<div class="lb">Right now</div><div class="ns-grid">' + heat + ann + storm + fuel + '</div>' +
    (L.breaking && L.breaking.text ? '<p class="ns-banner">' + ic('radio') + '<span><b>Banner on air:</b> ' + esc(L.breaking.text) + '</span></p>' : '');
}
function previewFrame(){ return '<iframe src="/live?preview=1" title="Preview of the stream" tabindex="-1"></iframe>'; }
function smallDevice(){ return innerWidth < 760 || (window.matchMedia && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 760); }
function viewOnAir(s){
  var L = s.live;
  /* wide screens: the heat index on the left, the stream preview in the middle, and on the right one group at a time
     (On screen, Map, Storm, Ticker, Banner) behind tabs, so nothing needs a long scroll. Narrow screens show them all, stacked. */
  var pane = function(id){ return '<div class="oa-pane' + (oaTab() === id ? ' on' : '') + '" id="oa-' + id + '" role="tabpanel" aria-labelledby="oat-' + id + '">'; };
  return '<div class="oa-col oa-left">' + viewHeat(s) +   // the heat index is the thing changed most, so it is right here too
    '</div><div class="oa-col oa-right">' + oaTabs(s) + pane('screen') +
    '<section class="pn"><div class="on-screen-head"><div class="lb">On screen</div><div class="btns"><button type="button" class="btn ghost" data-act="widgetsAll" data-on="1">Turn all on</button><button type="button" class="btn ghost" data-act="widgetsAll" data-on="0">Turn all off</button></div></div><div class="switches">' + WIDGET_LABEL.map(function(w){ return toggle('w-' + w[0], w[1], L.widgets[w[0]], 'data-widget="' + w[0] + '"'); }).join('') + '</div>' +
    '</section></div>' + pane('map') + '<section class="pn"><div class="lb">Map and scene</div>' +
    '<div class="row2">' + field('scene', 'Weather scene', '<select id="f-scene" data-live="scene">' + options(Object.keys(SCENE_NAMES).map(function(k){ return [k, k === 'auto' ? 'Auto (time, weather and heat level)' : SCENE_NAMES[k]]; }), L.scene) + '</select>', 'Auto is showing: ' + esc(SCENE_NAMES[sceneFor(Object.assign({}, s, { live: Object.assign({}, L, { scene: 'auto' }) }), heatStatus(s, serverNow()).level.level, serverNow())]) + (s.weather ? ' (weather read at ' + esc(fmtTime(s.weather.at)) + ')' : ' (no weather reading yet)')) +
    field('spotlight', 'Spotlight', '<select id="f-spotlight" data-live="spotlight">' + options([['all-tour', 'Town tour (all 12 municipalities)'], ['tour', 'Towns with announcements'], ['none', 'Off (whole province)']].concat(TOWNS.map(function(t){ return [t.id, 'Pin: ' + t.name]; })), L.spotlight || 'tour') + '</select>', 'Town tour visits all 12 municipalities; Towns with announcements visits only active ones.') + '</div>' +
    '<div class="row2">' + field('pageSeconds', 'Each page stays on screen', '<select id="f-pageSeconds" data-live="pageSeconds">' + options([8, 10, 12, 15, 20, 30, 45, 60].map(function(n){ return [String(n), n + ' seconds']; }), String(L.pageSeconds || 15)) + '</select>', 'How long each page of announcements (and each town on the tour) stays before the next.') + '</div>' +
    '<div class="row2">' + field('mapStyle', 'Map', '<div class="seg" role="radiogroup">' + [['simple', 'Simple'], ['satellite', 'Satellite']].map(function(o){ return '<label><input type="radio" name="mapStyle" value="' + o[0] + '" data-live="mapStyle"' + ((L.mapStyle || 'simple') === o[0] ? ' checked' : '') + '><span>' + o[1] + '</span></label>'; }).join('') + '</div>') +
    field('hazardLayer', 'Hazard layer (2D & 3D)', '<div class="seg" role="radiogroup">' + [['', 'None'], ['flood', 'Flood'], ['landslide', 'Landslide'], ['liquefaction', 'Liquefaction'], ['tsunami', 'Tsunami']].map(function(o){ return '<label><input type="radio" name="hazardLayer" value="' + o[0] + '" data-live="hazardLayer"' + ((L.hazardLayer || '') === o[0] ? ' checked' : '') + '><span>' + o[1] + '</span></label>'; }).join('') + '</div>') + '</div>' +
    '<div class="switches">' + toggle('hazardLifelines', 'Show lifeline roads on hazard map', !!L.hazardLifelines, 'data-live="hazardLifelines"') + toggle('hazardCpf', 'Show critical facilities (CPF)', !!L.hazardCpf, 'data-live="hazardCpf"') + '</div></section></div>' +
    pane('storm') + stormSection(s) + '</div>' +
    pane('ticker') + '<form novalidate class="pn" data-form="ticker"><div class="lb">Ticker</div><p class="hint">The ticker writes itself from what is on. Pick what it includes:</p>' +
    '<div class="switches">' + [['heat', 'Heat index'], ['next', 'Next PAGASA update'], ['announcements', 'Announcements'], ['fuel', 'Fuel prices']].map(function(o){ return toggle('ta-' + o[0], o[1], !L.tickerAuto || L.tickerAuto[o[0]] !== false, 'data-tauto="' + o[0] + '"'); }).join('') + '</div>' +
    '<div class="tick-now"><span class="hint">On the ticker now:</span>' + (tickerLines(s, serverNow()).slice(0, 8).map(function(l){ return '<span class="tl">' + esc(l) + '</span>'; }).join('') || '<span class="hint">Nothing yet.</span>') + '</div>' +
    field('tickerSpeed', 'Speed', '<div class="seg" role="radiogroup">' + [[50, 'Slow'], [80, 'Normal'], [115, 'Fast'], [160, 'Faster']].map(function(o){ return '<label><input type="radio" name="tickerSpeed" value="' + o[0] + '" data-live="tickerSpeed"' + ((L.tickerSpeed || 80) === o[0] ? ' checked' : '') + '><span>' + o[1] + '</span></label>'; }).join('') + '</div>', 'Changes on the stream right away. Slow is easiest to read for longer lines.') +
    field('ticker', 'Your own lines (optional)', '<textarea id="f-ticker" name="ticker" rows="3">' + esc(L.ticker.join('\n')) + '</textarea>', 'Short lines of your own, shown after the automatic ones. One per line, up to 8. Follow the authorities’ advisories.') +
    '<div class="chips sug" role="group" aria-label="Suggestions"><span class="hint">Suggestions:</span>' + suggestions(s, serverNow()).ticker.map(function(t){ return '<button type="button" class="chip" data-act="sugTicker" data-t="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>' +
    '<button class="btn primary" type="submit">Save ticker</button></form></div>' +
    pane('banner') + '<form novalidate class="pn" data-form="breaking"><div class="lb">Breaking banner</div>' + field('breaking', 'Banner text', '<input id="f-breaking" name="text" maxlength="120" value="' + esc(L.breaking.text) + '">') +
    field('kind', 'Type of message', '<select id="f-kind" name="kind">' + options(kindChoices(L.breaking.kind).filter(function(k){ return k !== 'general'; }).map(function(k){ return [k, KIND_LABEL[k]]; }).concat([['typhoon', 'Typhoon']]).concat(!KIND_HIDDEN.general || L.breaking.kind === 'general' ? [['general', KIND_LABEL.general]] : []), L.breaking.kind || 'general') + '</select>') +
    (function(){ var b = suggestions(s, serverNow()).banner; return b.length ? '<div class="chips sug" role="group" aria-label="Suggestions"><span class="hint">Suggestions:</span>' + b.map(function(x){ return '<button type="button" class="chip" data-act="sugBanner" data-k="' + esc(x.kind) + '" data-t="' + esc(x.text) + '">' + ic(x.kind === 'typhoon' ? 'typhoon' : KIND_ICON[x.kind]) + esc(x.text) + '</button>'; }).join('') + '</div>' : ''; })() +
    field('bannerPos', 'Where it shows', '<div class="seg" role="radiogroup">' + [['above', 'Above the ticker'], ['below', 'Below the ticker']].map(function(o){ return '<label><input type="radio" name="bannerPos" value="' + o[0] + '" data-live="bannerPos"' + ((L.bannerPos || 'above') === o[0] ? ' checked' : '') + '><span>' + o[1] + '</span></label>'; }).join('') + '</div>') +
    '<div class="btns"><button class="btn primary" type="submit">Show banner</button><button class="btn" type="button" data-act="clearBanner">Clear banner</button></div></form></div></div>';
}
var OA_TABS = [['screen', 'Screen', 'radio'], ['map', 'Map', 'map'], ['storm', 'Storm', 'typhoon'], ['ticker', 'Ticker', 'general'], ['banner', 'Banner', 'share']];
function oaTab(){ var t = ADM.oaTab; if (!t){ try { t = localStorage.getItem('bw_oatab'); } catch (e) {} } return OA_TABS.some(function(x){ return x[0] === t; }) ? t : 'screen'; }
/* the tabs say when something in them is on (a signal raised, a banner showing), so nothing on air hides behind a tab */
function oaTabs(s){
  var L = s.live, lit = { storm: !!(L.signal || L.rainfall), banner: !!(L.breaking && L.breaking.text) };
  return '<div class="oa-tabs" role="tablist" aria-label="On air settings">' + OA_TABS.map(function(t){
    var on = oaTab() === t[0];
    return '<button type="button" role="tab" id="oat-' + t[0] + '" aria-controls="oa-' + t[0] + '" aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '" data-act="oaTab" data-t="' + t[0] + '">' + ic(t[2]) + '<span>' + t[1] + '</span>' + (lit[t[0]] ? '<i class="oa-dot" aria-label="on"></i>' : '') + '</button>';
  }).join('') + '</div>';
}
function setOaTab(t){
  ADM.oaTab = t; try { localStorage.setItem('bw_oatab', t); } catch (e) {}
  document.querySelectorAll('.oa-tabs [role="tab"]').forEach(function(b){ var on = b.getAttribute('data-t') === t; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
  document.querySelectorAll('.oa-pane').forEach(function(p){ p.classList.toggle('on', p.id === 'oa-' + t); });
  var col = document.querySelector('.oa-right'); if (col) col.scrollTop = 0;
}
/* Storm day: the wind signal and the actions a typhoon morning needs, in one place */
function stormSection(s){
  var L = s.live, sig = L.signal || 0 || ['orange', 'red'].indexOf(L.rainfall) >= 0, now = serverNow();
  var susp = (s.announcements || []).filter(function(a){ return (a.kind === 'class' || a.kind === 'work') && announcementStatus(a, now) === 'in-effect'; }).length;
  return '<section class="pn storm' + (sig ? ' on' : '') + '"><div class="lb">Storm day</div>' +
    '<p class="hint">' + (sig ? 'Storm mode is on: the stream shows the signal card instead of the heat tips, fuel prices pause and each page stays longer.' : 'Raise a signal and the stream switches to storm mode by itself.') + '</p>' +
    field('signal', 'PAGASA wind signal', '<div class="seg" role="radiogroup">' + [0, 1, 2, 3, 4, 5].map(function(n){ return '<label><input type="radio" name="signal" value="' + n + '" data-live="signal"' + ((L.signal || 0) === n ? ' checked' : '') + '><span>' + (n ? 'No. ' + n : 'None') + '</span></label>'; }).join('') + '</div>', 'Any signal shows the Typhoon scene; the waves grow with it.') +
    field('rainfall', 'PAGASA rainfall warning', '<div class="seg rain-seg" role="radiogroup">' + [['', 'None'], ['yellow', 'Yellow'], ['orange', 'Orange'], ['red', 'Red']].map(function(o){
      return '<label' + (o[0] ? ' style="--rain:' + RAINFALL[o[0]].color + '"' : '') + '><input type="radio" name="rainfall" value="' + o[0] + '" data-live="rainfall"' + ((L.rainfall || '') === o[0] ? ' checked' : '') + '><span>' + (o[0] ? '<i></i>' : '') + o[1] + '</span></label>'; }).join('') + '</div>',
      'Orange and red switch the stream to storm mode too. The warning card takes turns with the others.') +
    '<div class="btns storm-acts"><button type="button" class="btn" data-act="stormClasses">' + ic('school') + 'Suspend classes in all towns</button>' +
    '<button type="button" class="btn" data-act="stormWork">' + ic('work') + 'Suspend government work</button>' +
    (susp ? '<button type="button" class="btn danger" data-act="stormLift">Lift all ' + susp + ' suspension' + (susp > 1 ? 's' : '') + '</button>' : '') + '</div></section>';
}
/* a ready-filled suspension for all towns, opened in the editor to check and save */
function stormStart(fields){
  location.hash = '#announcements';
  setTimeout(function(){ ADM.editing = 'new'; render(true); var f = document.querySelector('form[data-form="announce"]'); if (f) applyTemplate(f, { fields: fields }); }, 60);
}
function syncOnAir(){
  var L = ADM.state.live;
  document.querySelectorAll('[data-widget]').forEach(function(i){ i.checked = !!L.widgets[i.getAttribute('data-widget')]; });
  var o = document.querySelector('[data-live="onAir"]'); if (o) o.checked = L.onAir;
  ['scene', 'spotlight'].forEach(function(k){ var e = document.querySelector('[data-live="' + k + '"]'); if (e && document.activeElement !== e) e.value = L[k]; });
  document.querySelectorAll('[data-live="rainfall"]').forEach(function(r){ r.checked = r.value === (L.rainfall || ''); });
  document.querySelectorAll('[data-live="signal"]').forEach(function(r){ r.checked = Number(r.value) === (L.signal || 0); });
  document.querySelectorAll('[data-live="mapStyle"]').forEach(function(r){ r.checked = r.value === (L.mapStyle || 'simple'); });
  document.querySelectorAll('[data-live="hazardLayer"]').forEach(function(r){ r.checked = r.value === (L.hazardLayer || ''); });
  var hl = document.querySelector('[data-live="hazardLifelines"]'); if (hl) hl.checked = !!L.hazardLifelines;
  var hc = document.querySelector('[data-live="hazardCpf"]'); if (hc) hc.checked = !!L.hazardCpf;
  var hn = document.getElementById('heat-now'); if (hn) hn.outerHTML = heatNow(ADM.state);
  var ot = document.querySelector('.oa-tabs'); if (ot && !ot.contains(document.activeElement)) ot.outerHTML = oaTabs(ADM.state);   // the "on" dots
}
/* the mini map and the live preview of the announcement form */
function afterDraw(){
  if (tab() === 'hazards'){ drawHazardView(); return; }
  var form = document.querySelector('[data-form="announce"]'); if (!form) return;
  syncLevels(form); drawPickMap(form); drawPreview(form); drawAreas(form);
}
/* the barangays of each town, from the map data (loaded once, when an announcement form first opens) */
var BGY = null, bgyLoading = null;
function loadBgys(){
  if (BGY) return Promise.resolve(BGY);
  if (!bgyLoading) bgyLoading = fetch('data/places.json?v=' + APP_VER).then(function(r){ return r.json(); }).then(function(d){
    BGY = {}; TOWNS.forEach(function(t){ BGY[t.id] = d.bgy.filter(function(b){ return b.m === t.psgc; }).map(function(b){ return b.n; }).sort(function(x, y){ return x.localeCompare(y); }); });
    return BGY;
  }).catch(function(){ BGY = {}; return BGY; });
  return bgyLoading;
}
function readAreas(form){ try { return JSON.parse(form.querySelector('#f-areas').value || '{}') || {}; } catch (e) { return {}; } }
function writeAreas(form, ar){ form.querySelector('#f-areas').value = JSON.stringify(ar); }
function drawAreas(form){
  var box = form.querySelector('#area-box'); if (!box) return;
  var f = readForm(form);
  if (f.allTowns){ box.dataset.k = ''; box.innerHTML = '<p class="hint">All towns: the whole province.</p>'; return; }
  var towns = f.towns || [];
  if (!towns.length){ box.dataset.k = ''; box.innerHTML = '<p class="hint">Pick towns above, then choose barangays here if only some are affected.</p>'; return; }
  if (!BGY){ box.innerHTML = '<p class="hint">Loading the barangays\u2026</p>'; loadBgys().then(function(){ drawAreas(form); }); return; }
  var ar = readAreas(form);
  /* typing the title or details does not touch the picker (redrawing it on every key lost keyboard focus and was slow) */
  var key = JSON.stringify([towns, ar]); if (box.dataset.k === key && box.firstElementChild) return; box.dataset.k = key;
  /* the button that was pressed keeps keyboard focus across the redraw (matched by its data- attributes) */
  var fa = box.contains(document.activeElement) ? document.activeElement : null, fsel = fa ? [].filter.call(fa.attributes, function(x){ return /^data-/.test(x.name); }).map(function(x){ return '[' + x.name + '="' + String(x.value).replace(/["\\]/g, '\\$&') + '"]'; }).join('') : '';
  setTimeout(function(){ if (!fsel) return; try { var n = box.querySelector(fsel); if (n) n.focus({ preventScroll: true }); } catch (e) {} }, 0);
  box.innerHTML = towns.map(function(id){
    var z = ar[id] || { mode: 'all' }, list = BGY[id] || [], name = townById(id).name;
    var count = z.mode === 'some' ? (z.in.length + ' barangay' + (z.in.length === 1 ? '' : 's') + (z.part.length ? ', part of ' + z.part.length : '')) : z.mode === 'except' ? 'all except ' + z.out.length : 'whole town';
    var seg = '<div class="seg small" role="radiogroup" aria-label="' + esc(name) + ': which part">' + [['all', 'Whole town'], ['some', 'Only some'], ['except', 'All except']].map(function(m){
      return '<button type="button" role="radio" aria-checked="' + (z.mode === m[0]) + '" data-act="areaMode" data-town="' + id + '" data-mode="' + m[0] + '">' + m[1] + '</button>'; }).join('') + '</div>';
    var chips = '';
    if (z.mode !== 'all'){
      var extra = (z.mode === 'some' ? z.in.concat(z.part) : z.out).filter(function(n){ return list.indexOf(n) < 0; });   // names from a pasted advisory that the map doesn't know
      chips = '<p class="hint">' + (z.mode === 'some' ? 'Tap a barangay once for all of it, again for part of it, again to clear.' : 'Tap the barangays that still have service.') + '</p><div class="bgy-chips">' + list.concat(extra).map(function(n){
        var st = z.mode === 'some' ? (z.in.indexOf(n) >= 0 ? 'in' : z.part.indexOf(n) >= 0 ? 'part' : '') : (z.out.indexOf(n) >= 0 ? 'out' : '');
        return '<button type="button" class="bchip' + (st ? ' s-' + st : '') + (list.indexOf(n) < 0 ? ' unknown' : '') + '" data-act="areaChip" data-town="' + id + '" data-name="' + esc(n) + '" aria-pressed="' + (!!st) + '"' + (list.indexOf(n) < 0 ? ' title="Not on the map: shown in words only"' : '') + '>' + esc(n) + (st === 'part' ? '<em>part</em>' : '') + '</button>';
      }).join('') + '</div>';
    }
    return '<div class="area" data-town="' + id + '"><div class="area-h"><b>' + esc(name) + '</b><small>' + esc(count) + '</small>' + seg + '</div>' + chips + '</div>';
  }).join('');
}
function areaChange(form, id, fn){ var ar = readAreas(form), z = ar[id] || { mode: 'all' }; z = fn(z) || z; if (z.mode === 'all') delete ar[id]; else ar[id] = z; writeAreas(form, ar); drawAreas(form); formChanged(form); }
/* a pasted advisory fills in the form: type, title, who, when, towns and barangays, and the text itself */
function pasteFill(form){
  var text = form.querySelector('#f-paste').value, out = form.querySelector('#paste-out');
  if (!text.trim()){ out.innerHTML = '<p class="err">Paste the advisory text first.</p>'; return; }
  loadBgys().then(function(B){
    var r = parseAdvisory(text, B), set = function(name, v){ var el = form.querySelector('[name="' + name + '"]'); if (el && v != null && v !== '') el.value = v; };
    if (!r.towns.length){ out.innerHTML = '<p class="err">No town found in the text. Check that it says "bayan ng …" or "town of …", or fill in the form by hand.</p>'; return; }
    if (r.kind && kindChoices(r.kind).indexOf(r.kind) >= 0) set('kind', r.kind);
    set('title', r.title); set('declaredBy', r.declaredBy);
    set('reason', /ulan|rain|baha|flood/i.test(text) ? 'rain' : /bagyo|typhoon|signal/i.test(text) ? 'typhoon' : 'other');   // not the heat
    var dby = form.querySelector('#f-declaredBy'); if (dby && r.declaredBy) dby.dataset.touched = '1';
    if (r.start){ var p = partsOf(r.start); set('startDate', p.date); set('startTime', p.time); }
    if (r.end){ var q = partsOf(r.end); set('endDate', q.date); set('endTime', q.time); }
    var all = form.querySelector('[name="allTowns"]'); if (all) all.checked = false;
    form.querySelectorAll('[name="towns"]').forEach(function(c){ c.checked = r.towns.indexOf(c.value) >= 0; });
    writeAreas(form, r.areas);
    set('details', text.trim().slice(0, 2000));
    if (r.reason){ var h = form.querySelector('[name="help"]'); if (h && !h.value) h.value = ('Reason: ' + r.reason).slice(0, 120); }
    var n = 0; Object.keys(r.areas).forEach(function(t){ var z = r.areas[t]; n += z.mode === 'some' ? z.in.length + z.part.length : 0; });
    out.innerHTML = '<p class="ok-line">' + ic('check') + 'Filled in: ' + r.towns.length + ' town' + (r.towns.length > 1 ? 's' : '') + (n ? ', ' + n + ' barangays' : '') + (r.scheduled ? ', a schedule' : '') + '. Check it below, then save.</p>' +
      (r.unmatched.length ? '<p class="warn">Not found on the map (kept in words): ' + esc(r.unmatched.map(function(u){ return u.name + ' (' + townById(u.town).name + ')'; }).join(', ')) + '</p>' : '');
    var k = form.querySelector('[name="kind"]'); if (k) k.dispatchEvent(new Event('change', { bubbles: true }));
    formChanged(form); drawAreas(form); drawPickMap(form);
    form.querySelector('#area-box').scrollIntoView({ behavior: lessMotion() ? 'auto' : 'smooth', block: 'center' });
  });
}
/* "All levels", "Both" schools and "Whole day" each cover the rest of their group: while one is ticked,
   the others in that group are cleared and can't be picked */
var COVERS = { levels: 'all', schools: 'both', part: 'whole' };
function syncLevels(form){
  Object.keys(COVERS).forEach(function(name){
    var all = form.querySelector('[name="' + name + '"][value="' + COVERS[name] + '"]'); if (!all) return;
    form.querySelectorAll('[name="' + name + '"]:not([value="' + COVERS[name] + '"])').forEach(function(c){ if (all.checked) c.checked = false; c.disabled = all.checked; });
  });
}
function pickedTowns(form){ var f = readForm(form), sel = {}; (f.allTowns ? TOWNS.map(function(t){ return t.id; }) : (f.towns || [])).forEach(function(id){ sel[id] = true; }); return sel; }
function drawPickMap(form){
  var box = document.getElementById('pick-map'); if (!box) return;
  loadGeo().then(function(g){ box.innerHTML = mapSVG(g.towns, g.neighbors, { selected: pickedTowns(form), labels: 'short', interactive: false }); }, function(){ box.hidden = true; });
}
function drawPreview(form){
  var box = document.getElementById('ann-preview'); if (!box) return;
  var a = formToAction('announce', readForm(form)), now = serverNow();
  var start = Date.parse(a.start), end = a.end && a.end !== 'invalid' ? Date.parse(a.end) : null;
  var sample = !a.title || isNaN(start);
  if (sample){ a.title = a.title || 'Your title shows here'; if (isNaN(start)) start = now; }
  var p = { id: 'preview', kind: a.kind, title: a.title, towns: a.towns === 'all' || a.towns.length ? a.towns : [], areas: a.areas, barangays: a.barangays, start: start, end: end, part: a.part, declaredBy: a.declaredBy, reason: a.reason, levels: a.levels, schools: a.schools, shiftModular: a.shiftModular, help: a.help };
  box.innerHTML = '<div class="is-preview' + (sample ? ' is-sample' : '') + '">' + announcementCard(p, now, { level: heatStatus(ADM.state, now).level }) + '</div>' +
    (sample ? '<p class="hint">A sample: it fills in as you type the title and start time.</p>' : '');
}
/* fills an announcement form from a template, keeping what's not in the template */
function applyTemplate(form, t){
  ADM.editing = Object.assign({ kind: 'class', towns: [], part: 'whole', reason: 'heat', levels: [], schools: 'both' }, t.fields);
  render(true);
  var f = document.querySelector('[data-form="announce"]'); if (f){ f.classList.add('dirty'); var title = f.querySelector('[name="title"]'); if (title) title.focus(); }
}

/* the tab underline slides to the chosen tab */
function moveTabInd(){
  var a = document.querySelector('.tabs a[aria-current="page"]'), ind = document.querySelector('.tab-ind'); if (!a || !ind) return;
  ind.style.transform = 'translateX(' + a.offsetLeft + 'px) scaleX(' + (a.offsetWidth / 100) + ')';
}
/* Live view: the stream full screen over the panel. The panel underneath keeps everything you typed. */
var LV_OPEN = false, LV_IDLE = null;
function liveView(open){
  var box = document.getElementById('liveview'); if (!box) return;
  LV_OPEN = open === undefined ? !LV_OPEN : open;
  if (LV_OPEN){
    if (!box.querySelector('iframe')){ var f = document.createElement('iframe'); f.src = '/live'; f.title = 'The stream, live'; box.insertBefore(f, box.firstChild); }
    box.hidden = false;
    requestAnimationFrame(function(){ requestAnimationFrame(function(){ box.classList.add('open'); }); });
    box.querySelector('.back-btn').focus();
    nudgeIdle();
  } else {
    box.classList.remove('open');
    setTimeout(function(){ if (!LV_OPEN) box.hidden = true; }, 300);
    var b = document.querySelector('.pnl-links [data-act="liveView"]'); if (b) b.focus();
  }
}
/* the Back button fades back after 2.5 s without the mouse moving, so the view stays clean */
function nudgeIdle(){ var box = document.getElementById('liveview'); box.classList.remove('idle'); clearTimeout(LV_IDLE); LV_IDLE = setTimeout(function(){ box.classList.add('idle'); }, 2500); }

/* the stream is drawn at its real 1920 × 1080 and scaled to fit the box. The scale follows the box on every frame
   while it changes size (the menu folding, the window resizing), so the picture glides instead of jumping. */
var previewRO = null;
function fitPreview(){
  var p = $('.preview'); if (!p) return;
  p.style.setProperty('--s', p.clientWidth / 1920);
  if (window.ResizeObserver && p !== fitPreview.watched){
    if (previewRO) previewRO.disconnect();
    previewRO = new ResizeObserver(function(en){ en.forEach(function(e){ e.target.style.setProperty('--s', e.contentRect.width / 1920); }); });
    previewRO.observe(p); fitPreview.watched = p;
  }
}

/* ---------- Heat index ---------- */
function viewHeat(s){
  var last = partsOf(lastRelease(serverNow(), s.settings.releaseTimes));
  return '<form novalidate class="pn" data-form="heat"><div class="lb">Heat index</div>' +
    field('value', 'Heat index (°C)', '<div class="stepper"><button type="button" class="btn step" data-act="step" data-d="-1" aria-label="One lower">−1</button><input id="f-value" class="big-input num" name="value" type="number" inputmode="numeric" min="15" max="70" step="1" placeholder="--"><button type="button" class="btn step" data-act="step" data-d="1" aria-label="One higher">+1</button></div>' +
      '<div class="value-row"><output class="lvl-out" id="lvl-out"></output>' + (lastValue(s) ? '<button type="button" class="chip" data-act="sameAsLast" data-v="' + lastValue(s) + '">Same as last: ' + lastValue(s) + '°C</button>' : '') + '</div>', 'As released by PAGASA for the Daet station.') +
    '<div class="row2">' + field('validFor', 'For', radios('validFor', [['today', 'Today'], ['tomorrow', 'Tomorrow']], 'today')) +
    field('kind', 'Type', radios('kind', [['forecast', 'Forecast'], ['observed', 'Observed']], 'forecast')) + '</div>' +
    '<div class="row2">' + field('releasedAt', 'PAGASA release date', '<input id="f-releasedAt" name="releasedDate" type="date" value="' + last.date + '">') +
    field('releasedTime', 'Release time', '<input id="f-releasedTime" name="releasedTime" type="time" value="' + last.time + '">') + '</div>' +
    '<button class="btn primary" type="submit">Save and put on air</button></form>' + heatNow(s);
}
function lastValue(s){ var h = s.heat.province.history; return h.length ? h[h.length - 1].value : null; }
function heatNow(s){
  var hs = heatStatus(s, serverNow());
  var reading = function(r, label){ return r ? '<p><b>' + label + ':</b> ' + r.value + '°C · ' + esc(heatLevel(r.value).name) + ' · ' + esc(r.kind) + ', released ' + esc(fmtDate(r.releasedAt)) + ' ' + esc(fmtTime(r.releasedAt)) + '</p>' : '<p><b>' + label + ':</b> none yet</p>'; };
  return '<section class="pn" id="heat-now"><div class="lb">On air now</div>' + reading(hs.today, 'Today') + reading(hs.tomorrow, 'Tomorrow') +
    (hs.waiting ? '<p class="warn">The stream says “Waiting for PAGASA’s ' + hs.waiting + ' release”.</p>' : '') + '</section>';
}

/* ---------- a question inside the page (instead of the browser's pop-up, which some browsers block) ----------
   Resolves true for the first button, false for the second, Esc or a tap outside. Focus goes to the safe choice. */
function askInPage(text, yes, no){
  return new Promise(function(done){
    var old = document.getElementById('ask'); if (old) old.remove();
    var back = document.activeElement, box = document.createElement('div');
    box.id = 'ask'; box.className = 'ask-back';
    box.innerHTML = '<div class="ask pn" role="alertdialog" aria-modal="true" aria-labelledby="ask-t"><p id="ask-t">' + esc(text) + '</p><div class="btns"><button type="button" class="btn danger" data-ask="1">' + esc(yes) + '</button><button type="button" class="btn primary" data-ask="0">' + esc(no) + '</button></div></div>';
    document.body.appendChild(box);
    var finish = function(v){ box.remove(); document.removeEventListener('keydown', key, true); if (back && back.focus) back.focus(); done(v); };
    var key = function(ev){ if (ev.key === 'Escape'){ ev.preventDefault(); finish(false); } };
    box.addEventListener('click', function(ev){ var b = ev.target.closest('[data-ask]'); if (b) finish(b.getAttribute('data-ask') === '1'); else if (ev.target === box) finish(false); });
    document.addEventListener('keydown', key, true);
    box.querySelector('[data-ask="0"]').focus();
  });
}

/* ---------- Announcements ---------- */
var STATUS_TITLE = { 'in-effect': 'In effect', upcoming: 'Upcoming', 'all-clear': 'All clear (shown for 12 hours)', ended: 'Ended' };
/* when a scheduled one starts, in the words the stream's cards use */
function whenPill(a, k, now){
  if (k !== 'upcoming') return '';   /* the section title already says In effect, All clear or Ended */
  var d = dateKey(a.start);
  return '<em class="wp up">' + ic('clock') + (d === dateKey(now) ? 'Later today' : d === dateKey(now + 86400000) ? 'Tomorrow' : esc(fmtDate(a.start))) + '</em>';
}
function viewAnnouncements(s){
  if (ADM.editing) return annForm(typeof ADM.editing === 'object' ? ADM.editing : ADM.editing === 'new' ? null : s.announcements.find(function(a){ return a.id === ADM.editing; }));
  var now = serverNow(), groups = { 'in-effect': [], upcoming: [], 'all-clear': [], ended: [] };
  var tf = ADM.townFilter || null;
  s.announcements.forEach(function(a){ if (ADM.pending && ADM.pending.id === a.id) return; if (tf && a.towns !== 'all' && a.towns.indexOf(tf) < 0) return; groups[announcementStatus(a, now)].push(a); });
  var draft = loadDraft(draftKey(null));
  var html = (draft ? '<div class="pn resume"><span>Unsaved draft: <b>' + esc(draft.title || 'Untitled announcement') + '</b></span><span class="btns"><button class="btn primary" type="button" data-act="resumeDraft">Resume</button><button class="btn" type="button" data-act="discardNew">Discard</button></span></div>' : '') +
    '<div class="bar"><button class="btn primary" type="button" data-act="newAnn">New announcement</button></div>';
  /* the towns at a glance: how many announcements each has (in effect or coming up); tap one to see only its own */
  if (s.announcements.length){ var cn = townCounts(s, now); html += '<div class="pn town-filter"><div class="lb">By town</div><div class="chips" role="group" aria-label="Show announcements for">' +
    '<button type="button" class="chip" data-act="townFilter" data-id="" aria-pressed="' + !tf + '">All towns</button>' +
    TOWNS.map(function(t){ return '<button type="button" class="chip' + (cn[t.id] ? '' : ' none') + '" data-act="townFilter" data-id="' + t.id + '" aria-pressed="' + (tf === t.id) + '">' + esc(t.name) + (cn[t.id] ? ' <b class="cnt num">' + cn[t.id] + '</b>' : '') + '</button>'; }).join('') + '</div></div>'; }
  /* nothing yet: say what goes here, and offer the common kinds as one-tap starts */
  if (!s.announcements.length) html += '<div class="pn empty-start"><h2>No announcements yet</h2><p>Government programs, class and work suspensions, water and power interruptions, cooling stations and health advisories go here. Each one shows on the stream, on the map, and on the pages of the towns it covers.</p><div class="chips tpl" role="group" aria-label="Start a new announcement"><span class="hint">Start one:</span>' + allTemplates().map(function(t){ return '<button type="button" class="chip' + (t.own ? ' own' : '') + '" data-act="newTpl" data-tpl="' + t.id + '">' + ic(KIND_ICON[t.fields.kind]) + esc(t.label) + '</button>'; }).join('') + '</div></div>';
  Object.keys(groups).forEach(function(k){
    if (!groups[k].length) return;
    html += '<section class="pn al-' + k + '"><div class="lb">' + STATUS_TITLE[k] + ' <span class="lb-n num">' + groups[k].length + '</span></div><ul class="ann-list">' + groups[k].sort(function(a, b){ return k === 'upcoming' ? a.start - b.start : b.start - a.start; }).map(function(a){
      return '<li><span class="kic k-' + esc(a.kind) + '">' + ic(KIND_ICON[a.kind]) + '</span><div><b title="' + esc(a.title) + '">' + esc(a.title) + '</b><span>' + whenPill(a, k, now) + esc(kindLabel(a)) + ' · ' + esc(townsText(a.towns)) + ' · ' + esc(whenText(a)) + '</span></div><div class="btns">' +
        (k !== 'ended' ? '<button class="btn" type="button" data-act="editAnn" data-id="' + esc(a.id) + '">Edit</button>' : '') +
        (k === 'ended' ? '<button class="btn" type="button" data-act="dupAnn" data-id="' + esc(a.id) + '">Use again</button>' : '') +
        (!a.lifted && k !== 'ended' ? '<button class="btn" type="button" data-act="liftAnn" data-id="' + esc(a.id) + '">Lift</button>' : '') +
        '<span class="more"><button class="btn more-btn" type="button" data-act="rowMore" data-id="' + esc(a.id) + '" data-ended="' + (k === 'ended' ? 1 : 0) + '" aria-haspopup="menu" aria-expanded="false" aria-label="More for ' + esc(a.title) + '">' + ic('more') + '</button></span></div></li>';
    }).join('') + '</ul></section>';
  });
  return html;
}
function annForm(a){
  var st = partsOf(a && a.start ? a.start : serverNow()), en = a && a.end ? partsOf(a.end) : { date: '', time: '' };
  a = a || { kind: kindChoices()[0] || 'general', towns: [], part: 'whole', reason: 'heat', levels: [], schools: 'both' };
  var towns = a.towns === 'all' ? [] : a.towns;
  var checks = function(name, list, chosen){ return '<div class="checks">' + list.map(function(o){ return '<label><input type="checkbox" name="' + name + '" value="' + o[0] + '"' + (chosen.indexOf(o[0]) >= 0 ? ' checked' : '') + '><span>' + esc(o[1]) + '</span></label>'; }).join('') + '</div>'; };
  var chips = function(target){ return '<div class="chips" role="group" aria-label="Quick times">' + [['now', 'Now'], ['noon', 'This afternoon'], ['tomorrow', 'Tomorrow'], ['5pm', 'Until 5 PM'], ['eod', 'End of day'], ['lifted', 'Until lifted']].filter(function(c){ return target === 'start' ? ['5pm', 'eod', 'lifted'].indexOf(c[0]) < 0 : ['now', 'noon'].indexOf(c[0]) < 0; }).map(function(c){ return '<button type="button" class="chip" data-act="when" data-t="' + target + '" data-w="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>'; };
  return '<div class="ann-edit"><form novalidate class="pn ann-form" data-form="announce"' + (a.id ? ' data-id="' + esc(a.id) + '"' : '') + ' data-kind="' + esc(a.kind) + '"><div class="lb">' + (a.id ? 'Edit announcement' : 'New announcement') + '</div>' +
    (a.id ? '' : '<div class="chips tpl" role="group" aria-label="Start from"><span class="hint">Start from:</span>' + allTemplates().map(function(t){ return '<button type="button" class="chip' + (t.own ? ' own' : '') + '" data-act="tpl" data-tpl="' + t.id + '">' + ic(KIND_ICON[t.fields.kind]) + esc(t.label) + '</button>'; }).join('') + '</div>') +
    '<details class="paste-box"' + (a.id ? '' : ' open') + '><summary>' + ic('copy') + 'Paste an advisory or schedule <span class="hint">CANORECO, the water district: it fills in the form for you</span></summary>' +
      '<textarea id="f-paste" rows="5" placeholder="Paste the whole advisory here, in Filipino or English" aria-label="Advisory text to read"></textarea>' +
      '<div class="btns"><button type="button" class="btn primary" data-act="pasteFill">Fill in from this</button></div><div id="paste-out" role="status" aria-live="polite"></div></details>' +
    (ADM.restored ? '<p class="restored">Your unsaved draft was brought back. <button type="button" class="linkish" data-act="discardDraft">Start over</button></p>' : '') +
    field('kind', 'Type', '<select id="f-kind" name="kind">' + options(kindChoices(a.kind).map(function(k){ return [k, KIND_LABEL[k]]; }), a.kind) + '</select>') +
    field('title', 'Title', '<input id="f-title" name="title" maxlength="90" value="' + esc(a.title || '') + '">', 'In plain words, like “No face-to-face classes this afternoon”.') +
    field('towns', 'Towns', '<div class="town-pick"><div class="pick-map map-box" id="pick-map" aria-hidden="true"></div><div>' + toggle('allTowns', 'All towns', a.towns === 'all') + '<button type="button" class="chip" data-act="clearTowns">Clear</button>' + checks('towns', TOWNS.map(function(t){ return [t.id, t.name]; }), towns) + '</div></div>', 'Tap towns on the map or in the list.') +
    '<input type="hidden" name="areas" id="f-areas" value="' + esc(JSON.stringify(a.areas || {})) + '">' +
    '<div class="field area-field"><span class="flabel">Barangays</span><div id="area-box" class="area-box"></div></div>' +
    field('barangays', 'Other places (optional)', '<input id="f-barangays" name="barangays" maxlength="120" value="' + esc(a.barangays || '') + '">', 'Sitios, streets or landmarks, in a few words.') +
    field('details', 'Full advisory (optional)', '<textarea id="f-details" name="details" rows="3" maxlength="2000">' + esc(a.details || '') + '</textarea>', 'Kept with the announcement for reference.') +
    '<div class="row2">' + field('start', 'Starts', '<div class="dt"><input id="f-start" name="startDate" type="date" value="' + st.date + '"><input name="startTime" type="time" value="' + st.time + '" aria-label="Start time"></div>' + chips('start')) +
    field('end', 'Ends', '<div class="dt"><input id="f-end" name="endDate" type="date" value="' + en.date + '"><input name="endTime" type="time" value="' + en.time + '" aria-label="End time"></div>' + chips('end'), 'No end time yet? Tap Until lifted: it stays on until you press Lift.') + '</div>' +
    '<fieldset class="class-only"><legend>For class suspensions</legend>' +
      field('part', 'Part of the day', checks('part', [['am', 'Morning'], ['pm', 'Afternoon'], ['whole', 'Whole day']], [a.part || 'whole'])) +
      field('levels', 'Levels', checks('levels', Object.keys(LEVEL_LABEL).map(function(l){ return [l, LEVEL_LABEL[l]]; }), a.levels || [])) +
      field('schools', 'Schools', checks('schools', [['public', 'Public'], ['private', 'Private'], ['both', 'Both']], [a.schools || 'both'])) +
      toggle('shiftModular', 'Shift to modular / alternative learning', a.shiftModular) +
      toggle('alsoWork', 'Also suspend work in government offices', a.alsoWork) +
    '</fieldset>' +
    '<div class="row2">' + field('declaredBy', 'Declared by', '<input id="f-declaredBy" name="declaredBy" placeholder="the Governor" value="' + esc(a.declaredBy || '') + '">') +
    field('reason', 'Reason', '<select id="f-reason" name="reason">' + options([['heat', 'Heat'], ['rain', 'Rain'], ['typhoon', 'Typhoon signal'], ['other', 'Other']], a.reason) + '</select>') + '</div>' +
    field('sourceUrl', 'Link to the official post (for your records, optional)', '<input id="f-sourceUrl" name="sourceUrl" type="url" placeholder="https://facebook.com/…" value="' + esc(a.sourceUrl || '') + '">') +
    field('help', 'Extra help (optional)', '<input id="f-help" name="help" placeholder="Water truck at the plaza, 10 AM" value="' + esc(a.help || '') + '">') +
    '<div class="btns savebar"><button class="btn primary" type="submit">Save and put on air</button><button class="btn" type="button" data-act="cancelAnn">Cancel</button><button class="btn ghost tpl-save" type="button" data-act="saveTpl">' + ic('plus') + 'Save as a quick start</button></div></form>' +
    '<aside class="preview-card" aria-label="Preview"><div class="lb">Preview on the stream</div><div id="ann-preview"></div></aside></div>';
}

/* ---------- Settings ---------- */
function viewSettings(s){
  var S = s.settings;
  return '<form novalidate class="pn" data-form="settings"><div class="lb">PAGASA release times</div>' +
    field('releaseTimes', 'Release times', '<textarea id="f-releaseTimes" name="releaseTimes" rows="3">' + esc(S.releaseTimes.join('\n')) + '</textarea>', 'One time per line, like 05:00 or 17:00 (Philippine time). The countdown and the “Waiting for PAGASA” note use these.') +
    '<div class="lb sub-lb">Lines on screen</div>' + field('station', 'Heat index source line', '<input id="f-station" name="station" value="' + esc(S.station) + '">') +
    field('office', 'Office name', '<input id="f-office" name="office" value="' + esc(S.office) + '">') +
    '<button class="btn primary" type="submit">Save settings</button></form>' +
    kindsSection(s) + templatesSection(s) + viewPeople(s);
}
var ICON_CHOICES = ['general', 'school', 'work', 'water', 'power', 'cooling', 'health', 'program', 'fuel', 'typhoon', 'users', 'pin', 'clock', 'sun', 'shirt', 'radio', 'check'];
var ICON_NAMES = { general: 'Megaphone', school: 'School', work: 'Office', water: 'Water', power: 'Power', cooling: 'Cooling', health: 'Health', program: 'Programme', fuel: 'Fuel', typhoon: 'Storm', users: 'People', pin: 'Place', clock: 'Time', sun: 'Sun', shirt: 'Clothing', radio: 'Broadcast', check: 'Check' };
/* the "More" menu of an announcement row: Duplicate (unless it is already shown) and Delete, kept apart from Lift */
function closeRowMenu(back){
  var m = document.getElementById('row-menu'); if (!m) return;
  var btn = m.parentNode.querySelector('.more-btn'); if (btn){ btn.setAttribute('aria-expanded', 'false'); if (back) btn.focus(); }
  m.remove();
}
function openRowMenu(btn){
  var open = document.getElementById('row-menu'), same = open && open.parentNode === btn.parentNode; closeRowMenu(); if (same) return;
  var id = btn.getAttribute('data-id'), m = document.createElement('div');
  m.id = 'row-menu'; m.className = 'row-menu'; m.setAttribute('role', 'menu');
  m.innerHTML = (btn.getAttribute('data-ended') === '1' ? '' : '<button type="button" role="menuitem" data-act="dupAnn" data-id="' + esc(id) + '">' + ic('copy') + 'Duplicate</button>') +
    '<button type="button" role="menuitem" class="danger" data-act="delAnn" data-id="' + esc(id) + '">' + ic('trash') + 'Delete</button>';
  btn.parentNode.appendChild(m); btn.setAttribute('aria-expanded', 'true'); m.querySelector('button').focus();
}
document.addEventListener('click', function(ev){ if (document.getElementById('row-menu') && !ev.target.closest('.more')) closeRowMenu(); }, true);
document.addEventListener('click', function(ev){ var it = ev.target.closest('#row-menu [data-act]'); if (it) setTimeout(function(){ closeRowMenu(); }, 0); });
document.addEventListener('keydown', function(ev){ if (ev.key === 'Escape' && document.getElementById('row-menu')){ ev.stopPropagation(); closeRowMenu(true); } }, true);
/* the type's icon on its colour, as a button: pressing it opens a grid of icons to pick from */
function iconButton(name, color){
  return '<button type="button" class="kchip icon-btn" data-act="iconPick" style="background:' + esc(color) + '" aria-haspopup="true" aria-expanded="false" aria-label="Icon: ' + esc(ICON_NAMES[name] || name) + '. Press to change it" title="Change the icon">' + ic(name) + '</button>' +
    '<input type="hidden" name="icon" value="' + esc(name) + '">';
}
function closeIconPick(back){
  var p = document.getElementById('icon-pop'); if (!p) return;
  var btn = p.parentNode.querySelector('.icon-btn'); if (btn){ btn.setAttribute('aria-expanded', 'false'); if (back) btn.focus(); }
  p.remove();
}
function openIconPick(btn){
  var open = document.getElementById('icon-pop'), same = open && open.parentNode === btn.parentNode; closeIconPick(); if (same) return;
  var cur = btn.parentNode.querySelector('[name="icon"]').value, pop = document.createElement('div');
  pop.id = 'icon-pop'; pop.className = 'icon-pop'; pop.setAttribute('role', 'listbox'); pop.setAttribute('aria-label', 'Pick an icon');
  pop.innerHTML = ICON_CHOICES.map(function(n){ return '<button type="button" role="option" class="ip-opt" data-act="iconChoose" data-icon="' + n + '" aria-selected="' + (n === cur) + '" title="' + esc(ICON_NAMES[n]) + '">' + ic(n) + '<span>' + esc(ICON_NAMES[n]) + '</span></button>'; }).join('');
  btn.parentNode.appendChild(pop); btn.setAttribute('aria-expanded', 'true');
  var sel = pop.querySelector('[aria-selected="true"]') || pop.firstChild; sel.focus();
}
function chooseIcon(opt){
  var form = opt.closest('form'), n = opt.getAttribute('data-icon'), btn = form.querySelector('.icon-btn');
  form.querySelector('[name="icon"]').value = n; btn.innerHTML = ic(n); btn.setAttribute('aria-label', 'Icon: ' + (ICON_NAMES[n] || n) + '. Press to change it');
  form.classList.add('dirty'); closeIconPick(true);
}
/* arrow keys move round the grid; Esc or a click elsewhere closes it */
document.addEventListener('keydown', function(ev){
  var pop = document.getElementById('icon-pop'); if (!pop) return;
  if (ev.key === 'Escape'){ ev.stopPropagation(); closeIconPick(true); return; }
  var opts = Array.prototype.slice.call(pop.querySelectorAll('.ip-opt')), i = opts.indexOf(document.activeElement); if (i < 0) return;
  var cols = Math.max(1, Math.round(pop.clientWidth / opts[0].offsetWidth)), step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[ev.key];
  if (step){ ev.preventDefault(); var j = Math.max(0, Math.min(opts.length - 1, i + step)); opts[j].focus(); }
}, true);
document.addEventListener('mousedown', function(ev){ if (!ev.target.closest('#icon-pop') && !ev.target.closest('.icon-btn')) closeIconPick(); });
function kindsSection(s){
  var K = s.settings.kinds || {};
  var row = function(id){ var own = !!(K[id] && K[id].custom), changed = !!K[id] && !own;
    return '<form novalidate class="kind-row" data-form="kind" data-id="' + esc(id) + '">' + iconButton(KIND_ICON[id] || 'general', KIND_COLOR[id] || '#4A5D6B') +
      '<input name="label" maxlength="32" value="' + esc(KIND_LABEL[id]) + '" aria-label="Name"><input name="color" type="color" value="' + esc(KIND_COLOR[id] || '#4A5D6B') + '" aria-label="Colour">' +
      '<span class="k-acts"><button class="btn k-save" type="submit">Save</button>' +
      (changed ? '<button class="btn ghost" type="button" data-act="kindReset" data-id="' + esc(id) + '" data-own="0" title="Back to its own name, colour and icon">Reset</button>' : '') +
      '<button class="btn danger" type="button" data-act="' + (own ? 'kindReset' : 'kindHide') + '" data-id="' + esc(id) + '" data-own="1">Remove</button></span></form>'; };
  var hidden = Object.keys(KIND_LABEL).filter(function(k){ return KIND_HIDDEN[k]; });
  return '<section class="pn"><div class="lb">Announcement types</div><p class="hint">Each type has its own colour on the stream: on the card, the map marker and the map key. Change a name, colour or icon and press Save. Remove the ones you don’t use; built-in ones can be brought back.</p>' +
    '<div class="kind-list">' + Object.keys(KIND_LABEL).filter(function(k){ return !KIND_HIDDEN[k]; }).map(row).join('') + '</div>' +
    (hidden.length ? '<div class="kind-gone"><span class="hint">Removed:</span>' + hidden.map(function(k){ return '<button type="button" class="chip" data-act="kindShow" data-id="' + esc(k) + '" title="Put it back on the lists">' + ic(KIND_ICON[k] || 'general') + esc(KIND_LABEL[k]) + '<b>Bring back</b></button>'; }).join('') + '</div>' : '') +
    '<form novalidate class="kind-row add" data-form="kind">' + iconButton('general', '#2F6F8F') + '<input name="label" maxlength="32" placeholder="New type, like Road closure" aria-label="Name of the new type"><input name="color" type="color" value="#2F6F8F" aria-label="Colour"><button class="btn primary" type="submit">' + ic('plus') + 'Add type</button></form></section>';
}
function templatesSection(s){
  var T = s.settings.templates || [];
  return '<section class="pn"><div class="lb">Your quick starts</div><p class="hint">Save one from any announcement form with <b>Save as a quick start</b>. They show next to the built-in ones.</p>' +
    (T.length ? '<ul class="st-list">' + T.map(function(t){ return '<li><span class="kchip k-' + esc(t.fields.kind) + '">' + ic(KIND_ICON[t.fields.kind] || 'general') + '</span><span class="st-n"><b>' + esc(t.label) + '</b><small>' + esc(KIND_LABEL[t.fields.kind] || '') + (t.fields.towns ? ' · ' + esc(townsText(t.fields.towns)) : '') + '</small></span><button type="button" class="btn danger" data-act="tplDel" data-id="' + esc(t.id) + '">Remove</button></li>'; }).join('') + '</ul>' : '<p class="hint">None yet.</p>') + '</section>';
}

/* ---------- Fuel prices: this week's prices (by the Tuesday they took effect) and the stations ---------- */
/* the change against last week, as it will read on the stream */
function fuelDelta(v, before){
  if (v == null || v === '' || isNaN(v) || before == null) return '';
  var d = Math.round((Number(v) - before) * 100) / 100;
  return d === 0 ? ' <b class="fd same">no change</b>' : ' <b class="fd ' + (d > 0 ? 'up' : 'down') + '">' + (d > 0 ? '▲ +' : '▼ −') + '₱' + Math.abs(d).toFixed(2) + '</b>';
}
function fuelDone(F, W){ return F.stations.filter(function(st){ var r = W[st.id]; return r && (r.diesel != null || r.gas91 != null); }).length; }
function viewFuel(s){
  var F = s.fuel || { stations: [], weeks: {} }, now = serverNow(), cur = fuelWeek(now), weeks = [];
  for (var i = 0; i < 6; i++) weeks.push(fuelWeek(now - i * 7 * 86400000));
  var wk = weeks.indexOf(ADM.fuelWeek) >= 0 ? ADM.fuelWeek : cur, prevKey = weeks[weeks.indexOf(wk) + 1] || fuelWeek(Date.parse(wk + 'T12:00:00+08:00') - 7 * 86400000);
  var W = F.weeks[wk] || {}, P = F.weeks[prevKey] || {};
  var logo = function(st, size){ return st.logo ? '<img class="st-logo" src="' + esc(st.logo) + '" alt="" width="' + size + '" height="' + size + '">' : '<span class="st-logo none">' + ic('fuel') + '</span>'; };
  var html = '';
  if (!F.stations.length) html += '<div class="pn empty-start"><h2>Add your gas stations first</h2><p>Add each station with its town and logo below. Then enter their prices every Tuesday: the stream shows the board with the change since the week before.</p></div>';
  else html += '<form novalidate class="pn" data-form="fuelPrices"><div class="lb">Prices <span class="lb-n num" id="fp-count">' + fuelDone(F, W) + ' of ' + F.stations.length + ' entered</span></div>' +
    field('week', 'Week', '<select id="f-week" name="week" data-fuel-week>' + options(weeks.map(function(w){ return [w, 'Tuesday, ' + fmtWeek(w) + (w === cur ? ' (this week)' : '')]; }), wk) + '</select>', 'Prices change every Tuesday. The stream compares with the Tuesday before.') +
    '<div class="fp-wrap"><table class="fp"><thead><tr><th>Station</th><th>Diesel (₱ per litre)</th><th>Gasoline, RON 91 (₱ per litre)</th></tr></thead><tbody>' + F.stations.map(function(st){
      var cell = function(f){
        var v = W[st.id] && W[st.id][f], before = P[st.id] && P[st.id][f];
        return '<td data-field="p-' + esc(st.id) + '-' + f + '"><input id="f-p-' + esc(st.id) + '-' + f + '" name="p-' + esc(st.id) + '-' + f + '" type="number" inputmode="decimal" step="0.01" min="20" max="250" placeholder="—" value="' + (v == null ? '' : v.toFixed(2)) + '" aria-label="' + esc(st.name) + ', ' + FUEL_LABEL[f] + '">' +
          (before != null ? '<small class="hint fp-was" data-was="' + before + '">Last week ' + fmtPeso(before) + fuelDelta(v, before) + '</small>' : '') + '</td>';
      };
      return '<tr><td><span class="fp-st">' + logo(st, 32) + '<span><b>' + esc(st.name) + '</b>' + (st.town ? '<small>' + esc(townById(st.town).name) + '</small>' : '') + '</span></span></td>' + cell('diesel') + cell('gas91') + '</tr>';
    }).join('') + '</tbody></table></div>' +
    '<p class="hint">Leave a box empty when a station has no price for it.</p><button class="btn primary" type="submit">Save prices</button></form>';
  /* stations: the list, and one form to add or edit */
  var ed = ADM.editStation ? F.stations.filter(function(x){ return x.id === ADM.editStation; })[0] : null;
  html += '<section class="pn"><div class="lb">Stations</div>' + (F.stations.length ? '<ul class="st-list">' + F.stations.map(function(st){
      return '<li>' + logo(st, 40) + '<span class="st-n"><b>' + esc(st.name) + '</b>' + (st.town ? '<small>' + esc(townById(st.town).name) + '</small>' : '') + '</span><span class="btns"><button type="button" class="btn" data-act="stEdit" data-id="' + esc(st.id) + '">Edit</button><button type="button" class="btn danger" data-act="stDel" data-id="' + esc(st.id) + '">Remove</button></span></li>';
    }).join('') + '</ul>' : '<p class="hint">No stations yet.</p>') + '</section>' +
    '<form novalidate class="pn" data-form="station"' + (ed ? ' data-id="' + esc(ed.id) + '"' : '') + '><div class="lb">' + (ed ? 'Edit ' + esc(ed.name) : 'Add a station') + '</div>' +
    '<div class="row2">' + field('name', 'Station name', '<input id="f-name" name="name" maxlength="40" placeholder="Petron Vinzons Avenue" value="' + esc(ed ? ed.name : '') + '">') +
    field('town', 'Town', '<select id="f-town" name="town">' + options([['', 'Not set']].concat(TOWNS.map(function(t){ return [t.id, t.name]; })), ed ? ed.town : '') + '</select>') + '</div>' +
    field('logo', 'Logo', '<div class="logo-pick"><span id="logo-prev">' + (ed && ed.logo ? '<img class="st-logo" src="' + esc(ed.logo) + '" alt="" width="64" height="64">' : '<span class="st-logo none big">' + ic('fuel') + '</span>') + '</span>' +
      '<span class="lp-btns"><label class="btn"><input type="file" id="f-logo" accept="image/png,image/jpeg,image/webp" hidden>Choose a picture</label>' + (ed && ed.logo ? '<button type="button" class="btn" data-act="stLogoClear">No logo</button>' : '') + '</span>' +
      '<input type="hidden" name="logo" id="f-logoData" value=""></div>', 'A PNG, JPG or WebP. It is made small (96 × 96) before saving.') +
    '<div class="btns"><button class="btn primary" type="submit">' + (ed ? 'Save station' : 'Add station') + '</button>' + (ed ? '<button type="button" class="btn" data-act="stCancel">Cancel</button>' : '') + '</div></form>';
  return html;
}
/* a picked logo is drawn onto a 96×96 square (kept whole, centred) and saved as a small WebP (PNG where WebP isn't available) */
/* a person's face: their picture if they added one, otherwise their initials on their colour */
function face(p){ return p && p.photo ? '<img src="' + esc(p.photo) + '" alt="" decoding="async">' : esc((p && p.initials) || ''); }
function drawWho(){ var w = ADM.me; if (!w) return; $('#who').innerHTML = '<span class="avatar" style="--c:' + esc(w.color || '#2FA34E') + '">' + (w.photo ? face(w) : esc(w.initials || 'ME')) + '</span><span>' + esc(w.name) + '</span>'; }
/* a profile picture: cropped to a square from the middle and made small (160 × 160) before it is sent */
function readPhoto(input){
  var file = input.files && input.files[0], id = input.getAttribute('data-photo'); if (!file) return;
  var img = new Image(), url = URL.createObjectURL(file);
  img.onload = function(){
    var S = 160, c = document.createElement('canvas'); c.width = c.height = S; var g = c.getContext('2d'), side = Math.min(img.width, img.height);
    g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, S, S); URL.revokeObjectURL(url);
    var data = c.toDataURL('image/webp', 0.82); if (data.indexOf('data:image/webp') !== 0) data = c.toDataURL('image/jpeg', 0.82);
    setPhoto(id, data);
  };
  img.onerror = function(){ URL.revokeObjectURL(url); toast('That file isn’t a picture we can read. Try a JPG or PNG.'); };
  img.src = url;
}
function setPhoto(id, data){
  send({ type: 'people.photo', id: id, photo: data }).then(function(r){
    if (!r.ok){ if (r.error) toast(r.error); return; }
    ADM.people = r.people;
    if (ADM.me && ADM.me.id === id){ ADM.me.photo = data; drawWho(); }
    toast(data ? 'Picture saved.' : 'Picture removed.'); render(true);
  });
}
function readLogo(input){
  var file = input.files && input.files[0]; if (!file) return;
  input.closest('form').classList.add('dirty');   // mark it now, so a redraw while the picture loads keeps this form
  var img = new Image(), url = URL.createObjectURL(file);
  img.onload = function(){
    var c = document.createElement('canvas'); c.width = c.height = 96; var g = c.getContext('2d'), k = Math.min(96 / img.width, 96 / img.height);
    g.drawImage(img, (96 - img.width * k) / 2, (96 - img.height * k) / 2, img.width * k, img.height * k);
    URL.revokeObjectURL(url);
    var data = c.toDataURL('image/webp', 0.85); if (data.indexOf('data:image/webp') !== 0) data = c.toDataURL('image/png');
    var form = document.querySelector('[data-form="station"]'); if (!form) return; form.querySelector('#f-logoData').value = data; form.classList.add('dirty');
    document.getElementById('logo-prev').innerHTML = '<img class="st-logo" src="' + data + '" alt="" width="64" height="64">';
  };
  img.onerror = function(){ URL.revokeObjectURL(url); toast('That file is not a picture we can read. Try a PNG or JPG.'); };
  img.src = url;
}

/* ---------- People (up to 3; only the first account manages them) ---------- */
function viewPeople(s){
  var me = ADM.me || {}, list = ADM.people || [];
  return '<section class="pn"><div class="lb">People</div><ul class="people">' + list.map(function(p){
      return '<li><span class="avatar" style="--c:' + esc(p.color) + '">' + face(p) + '</span><span class="pname">' + esc(p.name) + (p.id === me.id ? ' <span class="hint">(you)</span>' : '') + (p.locked ? ' <span class="hint">· locked for now</span>' : '') + '</span>' +
        ((me.admin || p.id === me.id || ADM.me && ADM.me.dev) ? '<span class="btns"><label class="btn"><input type="file" accept="image/png,image/jpeg,image/webp" hidden data-photo="' + esc(p.id) + '">' + (p.photo ? 'Change picture' : 'Add picture') + '</label>' + (p.photo ? '<button type="button" class="btn ghost" data-act="photoClear" data-id="' + esc(p.id) + '">Remove picture</button>' : '') + '</span>' : '') +
        (me.admin ? '<span class="btns"><button type="button" class="btn" data-act="resetPin" data-id="' + esc(p.id) + '">Reset PIN</button>' + (p.id !== me.id ? '<button type="button" class="btn danger" data-act="removePerson" data-id="' + esc(p.id) + '">Remove</button>' : '') + '</span>' : '') + '</li>';
    }).join('') + '</ul>' + (me.admin ? '' : '<p class="hint">Only ' + esc((list[0] || {}).name || 'the first account') + ' can add people or reset PINs.</p>') + '</section>' +
    (me.admin && list.length < 3 ? '<form novalidate class="pn" data-form="person"><div class="lb">Add a person</div><div class="row2">' + field('name', 'Name', '<input id="f-name" name="name" maxlength="40">') + field('pin', 'Their 6-digit PIN', '<input id="f-pin" name="pin" inputmode="numeric" maxlength="6" autocomplete="new-password">', 'Tell them in person; they can’t see it here again.') + '</div><button class="btn primary" type="submit">Add</button></form>' : '');
}
function loadPeople(){ return fetch('/api/auth/profiles').then(function(r){ return r.json(); }).then(function(p){ ADM.people = p.profiles || []; }, function(){}); }

/* ---------- Hazards & Exposure (2D / 3D map + municipality & barangay exposure) ---------- */
ADM.hz = { layer: 'flood', lifelines: false, cpf: false, view3d: false, sat: false, town: '', q: '', data: null, loading: null, t3: null };
function loadHazards(){
  if (ADM.hz.data) return Promise.resolve(ADM.hz.data);
  if (!ADM.hz.loading) ADM.hz.loading = fetch('data/hazards.json?v=' + APP_VER).then(function(r){ return r.json(); }).then(function(d){ ADM.hz.data = d; return d; }).catch(function(){ return null; });
  return ADM.hz.loading;
}
function hzStat(obj, layer){
  if (!obj) return { exposed: 0, high: 0, score: 0 };
  if (layer && obj[layer]) return obj[layer];
  var maxE = 0, maxH = 0, sumS = 0;
  HAZARD_IDS.forEach(function(k){ var x = obj[k]; if (!x) return; if (x.exposed > maxE) maxE = x.exposed; if (x.high > maxH) maxH = x.high; sumS += x.score; });
  return { exposed: maxE, high: maxH, score: Math.round(sumS * 10) / 10 };
}
function viewHazards(s){
  var h = ADM.hz, m = h.layer ? HAZARD_META[h.layer] : null;
  var layerOpts = [['', 'None']].concat(HAZARD_IDS.map(function(id){ return [id, HAZARD_META[id].short]; }));
  var leg = m ? m.classes.map(function(c){ return '<span class="hz-k"><i style="background:' + c.color + '"></i>' + esc(c.label) + '</span>'; }).join('') : '<span class="hint">Select a hazard layer to view susceptibility zones on the map.</span>';
  if (h.lifelines) leg += '<span class="hz-k"><i class="hz-line"></i>National road</span>';
  if (h.cpf) leg += '<span class="hz-k"><i class="hz-cpf-dot"></i>Critical facilities</span>';
  return '<section class="pn hz-map-pn">' +
    '<div class="hz-bar">' +
      '<div class="hz-ctrl"><span class="flabel">Hazard layer</span><div class="seg" role="radiogroup">' +
        layerOpts.map(function(o){ return '<button type="button" class="chip' + (h.layer === o[0] ? ' on' : '') + '" data-act="hzLayer" data-v="' + o[0] + '" aria-pressed="' + (h.layer === o[0]) + '">' + esc(o[1]) + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="hz-ctrl"><span class="flabel">View</span><div class="seg small" role="radiogroup">' +
        '<button type="button" data-act="hzView" data-v="2d" aria-checked="' + (!h.view3d) + '">2D</button>' +
        '<button type="button" data-act="hzView" data-v="3d" aria-checked="' + (!!h.view3d) + '">3D</button>' +
      '</div></div>' +
      '<div class="hz-ctrl"><span class="flabel">Base map</span><div class="seg small" role="radiogroup">' +
        '<button type="button" data-act="hzSat" data-v="0" aria-checked="' + (!h.sat) + '">Simple</button>' +
        '<button type="button" data-act="hzSat" data-v="1" aria-checked="' + (!!h.sat) + '">Satellite</button>' +
      '</div></div>' +
      '<label class="switch"><input type="checkbox" data-act="hzLife"' + (h.lifelines ? ' checked' : '') + '><span class="knob" aria-hidden="true"></span><span>Lifeline roads</span></label>' +
      '<label class="switch"><input type="checkbox" data-act="hzCpf"' + (h.cpf ? ' checked' : '') + '><span class="knob" aria-hidden="true"></span><span>Critical facilities</span></label>' +
    '</div>' +
    '<div class="hz-stage" id="hz-map"><p class="hint">Loading map…</p></div>' +
    '<div class="hz-leg-bar"><div class="hz-lk">' + leg + '</div><span class="hint">Source: CN-PPDO / PDRRMO (2025, 1:50,000) · NAMRIA · GeoRiskPH</span></div>' +
  '</section>' +
  '<section class="pn hz-table-pn" id="hz-tables"><div class="lb">Disaster-prone municipalities & barangays</div><p class="hint">Loading exposure data…</p></section>';
}
/* the bar and the key are swapped for fresh copies; the map (2D or 3D) is only told what changed */
function hzRefresh(){
  var pn = document.querySelector('.hz-map-pn'); if (!pn){ render(true); return; }
  var tmp = document.createElement('div'); tmp.innerHTML = viewHazards(ADM.state);
  ['.hz-bar', '.hz-leg-bar'].forEach(function(sel){ var a = pn.querySelector(sel), b = tmp.querySelector(sel); if (a && b) a.replaceWith(b); });
  drawHazardView();
}
/* the five overlay pictures are fetched once, so the first switch to each layer is not a blank moment */
function preloadHazards(){
  if (ADM.hz.pre) return; ADM.hz.pre = HAZARD_IDS.concat(['lifelines', 'cpf']).map(function(k){ var im = new Image(); im.src = 'data/hazard-' + k + '.png?v=' + APP_VER; return im; });
}
/* 2D: the new map waits until its pictures are decoded, then fades in over the old one (no blank moment between layers).
   A newer change cancels an older one still waiting. */
function hzSwap2D(box, html){
  var old = box.querySelector('svg.map-svg');
  if (!old || lessMotion()){ box.innerHTML = html; return; }
  var h = ADM.hz, token = h.swap = (h.swap || 0) + 1, v = '.png?v=' + APP_VER;
  var srcs = [h.layer ? 'data/hazard-' + h.layer + v : '', h.lifelines ? 'data/hazard-lifelines' + v : '', h.cpf ? 'data/hazard-cpf' + v : '', h.sat ? 'data/satellite.jpg?v=' + APP_VER : ''].filter(Boolean);
  Promise.all(srcs.map(function(u){ var im = new Image(); im.src = u; return im.decode ? im.decode().catch(function(){}) : Promise.resolve(); })).then(function(){
    if (token !== h.swap || !box.isConnected) return;
    var tmp = document.createElement('div'); tmp.innerHTML = html; var nw = tmp.firstElementChild; if (!nw) return;
    nw.classList.add('hz-swap'); box.appendChild(nw);
    requestAnimationFrame(function(){ requestAnimationFrame(function(){ nw.classList.add('on'); }); });
    setTimeout(function(){ if (token !== h.swap) return; box.querySelectorAll('svg.map-svg').forEach(function(x){ if (x !== nw) x.remove(); }); nw.classList.remove('hz-swap', 'on'); }, 320);
  });
}
function drawHazardView(){
  preloadHazards();
  var box = document.getElementById('hz-map'); if (!box) return;
  var h = ADM.hz;
  loadGeo().then(function(g){
    if (!document.getElementById('hz-map')) return;
    if (h.view3d && !window.Terrain3D) load3D().then(function(){ if (window.Terrain3D && document.getElementById('hz-map')) drawHazardView(); });   // the flat map shows until 3D arrives
    if (h.view3d && use3D()){
      if (!h.t3 || !box.contains(h.t3.el)){
        if (h.t3){ h.t3.destroy(); h.t3 = null; }
        box.innerHTML = '';
        h.t3 = Terrain3D.create(box, { towns: g.towns, orbit: true, seeThrough: false, intro: false, satellite: h.sat, hazard: h.layer, lifelines: h.lifelines, cpf: h.cpf });
      }
      h.t3.set({ satellite: h.sat, hazard: h.layer, lifelines: h.lifelines, cpf: h.cpf, spotlight: h.town || null, heat: '#5BD077', scene: 'clear-hot', night: false, signal: 0 });
      h.t3.fly(h.town || null);
    } else {
      if (h.t3){ h.t3.destroy(); h.t3 = null; }
      var sel = {}; if (h.town) sel[h.town] = true;
      hzSwap2D(box, mapSVG(g.towns, g.neighbors, { hazard: h.layer, lifelines: h.lifelines, cpf: h.cpf, satellite: h.sat, spotlight: h.town || null, selected: sel, labels: 'full', interactive: true }));
    }
  }, function(){ box.innerHTML = '<p class="hint">Map data unavailable.</p>'; });
  loadHazards().then(renderHazardTables);
}
function renderHazardTables(d){
  var wrap = document.getElementById('hz-tables'); if (!wrap) return;
  if (!d){ wrap.innerHTML = '<div class="lb">Disaster-prone municipalities & barangays</div><p class="hint">Exposure data unavailable.</p>'; return; }
  var h = ADM.hz, layer = h.layer, metricLabel = layer ? HAZARD_META[layer].short + ' exposed' : 'Peak hazard exposed';
  var towns = TOWNS.map(function(t){
    var td = d.towns[t.id], st = hzStat(td, layer), cpfExp = layer && td && td[layer] ? (td[layer].cpf || 0) : (td ? td.cpf || 0 : 0);
    return { id: t.id, name: t.name, exposed: st.exposed, high: st.high, score: st.score, cpf: cpfExp, cpfTot: td ? td.cpf || 0 : 0 };
  }).sort(function(a, b){ return b.high - a.high || b.exposed - a.exposed; });
  var townCards = towns.map(function(t){
    var on = h.town === t.id;
    return '<button type="button" class="hz-town' + (on ? ' on' : '') + '" data-act="hzTown" data-id="' + t.id + '">' +
      '<div class="hz-th"><b>' + esc(t.name) + '</b><span class="num">' + t.exposed.toFixed(1) + '%</span></div>' +
      '<div class="hz-bar-bg"><i style="width:' + Math.min(100, t.exposed) + '%"></i>' + (t.high > 0 ? '<b style="width:' + Math.min(100, t.high) + '%"></b>' : '') + '</div>' +
      '<small class="num">' + (t.high > 0 ? t.high.toFixed(1) + '% high/v.high' : 'Low/mod only') + (t.cpfTot ? ' · ' + (layer ? t.cpf + '/' + t.cpfTot : t.cpfTot) + ' CPF' : '') + '</small>' +
    '</button>';
  }).join('');
  var q = (h.q || '').trim().toLowerCase();
  var bgys = d.barangays.filter(function(b){
    if (h.town && b.town !== h.town) return false;
    if (q && b.name.toLowerCase().indexOf(q) < 0 && townById(b.town).name.toLowerCase().indexOf(q) < 0) return false;
    return true;
  }).map(function(b){
    var st = hzStat(b.hazards, layer), cpfExp = layer && b.hazards[layer] ? (b.hazards[layer].cpf || 0) : (b.cpf || 0);
    var topH = '', topV = 0;
    HAZARD_IDS.forEach(function(k){ var v = b.hazards[k] ? b.hazards[k].exposed : 0; if (v > topV){ topV = v; topH = k; } });
    return { town: b.town, name: b.name, exposed: st.exposed, high: st.high, score: st.score, cpf: cpfExp, cpfTot: b.cpf || 0, top: topH, topV: topV, hazards: b.hazards };
  }).sort(function(a, b){ return layer ? (b.high - a.high || b.exposed - a.exposed) : (b.score - a.score); });
  var rows = bgys.slice(0, 60).map(function(b){
    var tn = townById(b.town).name;
    var badges = HAZARD_IDS.map(function(k){
      var v = b.hazards[k] ? b.hazards[k].exposed : 0;
      return v >= 10 ? '<span class="hz-pill hz-' + k + '">' + esc(HAZARD_META[k].short) + ' ' + Math.round(v) + '%</span>' : '';
    }).filter(Boolean).join('') || '<span class="hint">Minimal</span>';
    var cpfCell = b.cpfTot ? (layer ? b.cpf + '/' + b.cpfTot : String(b.cpfTot)) : '—';
    return '<tr><td><b>' + esc(b.name) + '</b></td><td>' + esc(tn) + '</td><td class="num">' + b.exposed.toFixed(1) + '%</td><td class="num">' + b.high.toFixed(1) + '%</td><td class="num">' + cpfCell + '</td><td class="hz-pills">' + badges + '</td></tr>';
  }).join('');
  /* the filter box is drawn once and never replaced while it is on the page: replacing it took the cursor out after one letter.
     Everything around it (heading, town cards, count, table) is refreshed in place. */
  var parts = {
    'hz-title': 'Municipalities prone to ' + esc(layer ? HAZARD_META[layer].name.toLowerCase() : 'disasters'),
    'hz-towns': townCards,
    'hz-bgy-lb': 'Barangays (' + bgys.length + (bgys.length > 60 ? ', top 60 shown' : '') + ')',
    'hz-all': h.town ? '<button type="button" class="btn ghost" data-act="hzTown" data-id="">All towns</button>' : '',
    'hz-metric': esc(metricLabel),
    'hz-rows': rows || '<tr><td colspan="6" class="hint">No matching barangays.</td></tr>'
  };
  if (!wrap.querySelector('#hz-q')){
    wrap.innerHTML = '<div class="lb" id="hz-title"></div>' +
      '<p class="hint">Click a municipality to inspect its barangays and focus the map. Bar shows total % exposed (bright = high / very high).</p>' +
      '<div class="hz-towns" id="hz-towns"></div>' +
      '<div class="hz-bgy-head"><div class="lb" id="hz-bgy-lb" aria-live="polite"></div>' +
        '<div class="hz-filters"><span id="hz-all"></span>' +
          '<input type="search" id="hz-q" placeholder="Filter barangay or town…" aria-label="Filter barangays by barangay or town name" value="' + esc(h.q) + '">' +
        '</div></div>' +
      '<div class="hz-tbl-wrap"><table class="hz-tbl"><thead><tr><th>Barangay</th><th>Municipality</th><th id="hz-metric"></th><th>High / Very High</th><th>CPF</th><th>Notable hazards (≥10%)</th></tr></thead><tbody id="hz-rows"></tbody></table></div>';
  }
  Object.keys(parts).forEach(function(id){ var el = document.getElementById(id); if (el && el.innerHTML !== parts[id]) el.innerHTML = parts[id]; });
}

/* ---------- drawing ---------- */
var TABS = { onair: viewOnAir, heat: viewHeat, announcements: viewAnnouncements, hazards: viewHazards, fuel: viewFuel, people: viewPeople, settings: viewSettings };
var TAB_TITLE = { onair: 'On air', heat: 'Heat index', announcements: 'Announcements', hazards: 'Hazards', fuel: 'Fuel prices', people: 'People', settings: 'Settings' };   // People is part of Settings now
function tab(){ var t = location.hash.slice(1); if (t === 'people') return 'settings'; if (t === 'heat') return 'onair'; return TABS[t] ? t : 'onair'; }
/* Redraws the current tab when new data arrives, but never under someone who is typing in a form there.
   On the On air tab only the switches are updated, so the preview keeps playing. */
function render(force){
  if (!ADM.state) return;
  applyKinds(ADM.state);
  var view = $('#view'), t = tab();
  document.querySelectorAll('.tabs a').forEach(function(a){ a.setAttribute('aria-current', a.getAttribute('href') === '#' + t ? 'page' : 'false'); });
  if (!force && view.querySelector('form.dirty')){ var hn = document.getElementById('heat-now'); if (hn) hn.outerHTML = heatNow(ADM.state); return; }
  var sum = document.getElementById('now-sum'), sumHtml = sum && nowSummary(ADM.state);
  if (sum && sum.innerHTML !== sumHtml){ var fa = document.activeElement, fi = sum.contains(fa) ? fa.getAttribute('data-act') + (fa.getAttribute('data-to') || '') : null; sum.innerHTML = sumHtml;
    if (fi) [].some.call(sum.querySelectorAll('[data-act]'), function(b){ if (b.getAttribute('data-act') + (b.getAttribute('data-to') || '') === fi){ b.focus({ preventScroll: true }); return true; } }); }
  if (!force && t === 'onair' && ADM.rendered === 'onair'){ syncOnAir(); return; }
  if (!force && t === 'hazards' && ADM.rendered === 'hazards') return;
  /* if a section ever fails to draw, say so on the page instead of leaving it blank */
  if (t !== 'hazards' && ADM.hz && ADM.hz.t3){ ADM.hz.t3.destroy(); ADM.hz.t3 = null; }
  if (!view.querySelector('#pg')) view.innerHTML = previewSection(ADM.state) + '<div id="pg"></div>';
  var pg = view.querySelector('#pg'); view.querySelector('#pv-keep').hidden = t !== 'onair';
  try { pg.innerHTML = TABS[t](ADM.state); } catch (e) { pg.innerHTML = '<div class="pn"><p><b>This section could not be shown.</b> Reload the page; if it keeps happening, send this to whoever maintains Bantayog Watch:</p><p class="hint">' + esc(t + ': ' + (e && e.message)) + '</p></div>'; if (window.console) console.error(e); }
  ADM.rendered = t; view.className = 'pnl-main v-' + t;   // each section can lay itself out (see app.css: wide screens)
  var ttl = document.getElementById('page-title'); if (ttl) ttl.textContent = TAB_TITLE[t];
  if (!ADM.drawnOnce){ ADM.drawnOnce = true; staggerIn(view); }
  afterDraw();
  fitPreview(); moveTabInd();
}

/* the menu folds to icons only (remembered on this computer); the page slides to fill the room */
function setSide(min){
  document.documentElement.classList.toggle('side-min', min);
  var t = document.querySelector('.side-toggle'); if (t){ t.setAttribute('aria-expanded', String(!min)); t.setAttribute('aria-label', min ? 'Open the menu' : 'Collapse the menu'); }
  try { localStorage.setItem('bw_side', min ? 'min' : 'full'); } catch (e) {}
  setTimeout(function(){ fitPreview(); moveTabInd(); }, 380);
}
/* ---------- the section being edited is enlarged ----------
   Typing into a section's form (ticker, banner, heat index, fuel prices, settings) makes that section full width,
   zooming from where it was, with the rest of the page dimmed. Saving, Esc or a click outside puts it back. */
function focusTile(tile){
  if (!tile || tile.classList.contains('is-focus') || tile.closest('.ann-edit') || tile.id === 'pv-keep') return;
  unfocusTile();
  var r = tile.getBoundingClientRect(); tile.style.setProperty('--fx', (r.left + r.width / 2) + 'px'); tile.style.setProperty('--fy', (r.top + 40) + 'px');
  tile.classList.add('is-focus'); $('#view').classList.add('has-focus');
}
function unfocusTile(){
  var v = $('#view'); if (!v) return; v.classList.remove('has-focus');
  v.querySelectorAll('.is-focus').forEach(function(t){ t.classList.remove('is-focus'); });
}
document.addEventListener('focusin', function(ev){
  var t = ev.target; if (!t.matches || !t.matches('input:not([type=checkbox]):not([type=radio]):not([type=hidden]),textarea,select')) return;
  if (t.hasAttribute('data-live') || t.hasAttribute('data-fuel-week')) return;   // instant controls don't need it
  var tile = t.closest('#pg > .pn'); if (tile) focusTile(tile);
});
document.addEventListener('mousedown', function(ev){ if (!ev.target.closest('.is-focus') && !ev.target.closest('.ask-back') && !ev.target.closest('.toast')) unfocusTile(); });
document.addEventListener('keydown', function(ev){ if (ev.key === 'Escape' && $('#view.has-focus')) unfocusTile(); });

/* ---------- events ---------- */
function onChange(ev){
  var t = ev.target;
  if (t.hasAttribute('data-fuel-week')){ ADM.fuelWeek = t.value; render(true); return; }
  if (t.id === 'f-logo'){ readLogo(t); return; }
  if (t.hasAttribute('data-photo')){ readPhoto(t); t.value = ''; return; }
  if (t.hasAttribute('data-tauto')){ var ta = {}; ta[t.getAttribute('data-tauto')] = t.checked; send({ type: 'live.set', tickerAuto: ta }); return; }
  if (t.hasAttribute('data-widget')){ var w = {}; w[t.getAttribute('data-widget')] = t.checked; send({ type: 'live.set', widgets: w }); return; }
  var k = t.getAttribute('data-live');
  if (k){ var a = { type: 'live.set' }; a[k] = t.type === 'checkbox' ? t.checked : k === 'signal' || k === 'pageSeconds' || k === 'tickerSpeed' ? Number(t.value) : t.value; send(a); return; }
  if (t.closest('form') && !t.hasAttribute('data-live')) t.closest('form').classList.add('dirty');   // switches that apply at once (speed, banner place) leave nothing unsaved
  if (t.name === 'kind' && t.closest('[data-form="announce"]')) t.closest('form').setAttribute('data-kind', t.value);
  if (COVERS[t.name] && t.closest('[data-form="announce"]')) syncLevels(t.closest('form'));
  if (t.closest('[data-form="announce"]')) formChanged(t.closest('form'));
}
/* any change in the announcement form: redraw the preview and map, keep a draft */
var draftTimer = null;
/* class and work suspensions: all towns come from the Governor, a single town from its Mayor (staff can still type their own) */
function autoDeclared(form){
  var d = form.querySelector('#f-declaredBy'); if (!d || d.dataset.touched) return;
  var f = readForm(form); if (f.kind !== 'class' && f.kind !== 'work') return;
  var towns = f.allTowns ? 'all' : (f.towns || []);
  var v = towns === 'all' ? 'the Governor' : towns.length === 1 ? 'the Mayor of ' + townById(towns[0]).name : towns.length > 1 ? 'the Mayors of ' + towns.map(function(id){ return townById(id).name; }).join(', ').replace(/, ([^,]*)$/, ' and $1') : '';
  if (v && d.value !== v){ d.value = v; d.classList.add('auto-filled'); }
}
function formChanged(form){
  if (!form || form.getAttribute('data-form') !== 'announce') return;
  autoDeclared(form);
  form.classList.add('dirty'); drawPreview(form); drawPickMap(form); drawAreas(form);
  clearTimeout(draftTimer); draftTimer = setTimeout(function(){ var f = readForm(form); f.id = form.getAttribute('data-id') || undefined; saveDraft(draftKey(f.id), draftToEditing(f)); }, 400);
}
/* a draft is stored in the same shape the form is drawn from */
function draftToEditing(f){ var a = formToAction('announce', f); var o = { id: f.id, kind: a.kind, title: a.title, towns: a.towns, areas: a.areas, barangays: a.barangays, start: Date.parse(a.start) || serverNow(), end: a.end && a.end !== 'invalid' ? Date.parse(a.end) : null, part: a.part, declaredBy: a.declaredBy, reason: a.reason, levels: a.levels, schools: a.schools, shiftModular: a.shiftModular, alsoWork: a.alsoWork, sourceUrl: a.sourceUrl, help: a.help, details: a.details }; if (!o.id) delete o.id; return o; }

function onInput(ev){
  var t = ev.target;
  if (t.type === 'color' && t.closest('.kind-row')){ var kb = t.closest('.kind-row').querySelector('.icon-btn'); if (kb) kb.style.background = t.value; }
  if (t.id === 'f-declaredBy'){ t.dataset.touched = '1'; t.classList.remove('auto-filled'); } if (t.closest('form') && !t.hasAttribute('data-live')) t.closest('form').classList.add('dirty');   // switches that apply at once (speed, banner place) leave nothing unsaved
  if (t.closest('[data-form="announce"]')) formChanged(t.closest('form'));
  if (t.closest('[data-form="fuelPrices"]') && t.type === 'number'){
    var was = t.parentNode.querySelector('.fp-was'); if (was){ var b0 = Number(was.getAttribute('data-was')); was.innerHTML = 'Last week ' + fmtPeso(b0) + fuelDelta(t.value === '' ? null : Number(t.value), b0); }
    var rows = t.closest('form').querySelectorAll('tbody tr'), got = 0;
    rows.forEach(function(r){ if ([].some.call(r.querySelectorAll('input'), function(i){ return i.value !== ''; })) got++; });
    var c = document.getElementById('fp-count'); if (c) c.textContent = got + ' of ' + rows.length + ' entered';
  }
  if (t.id === 'hz-q'){ ADM.hz.q = t.value; if (ADM.hz.data) renderHazardTables(ADM.hz.data); return; }
  if (t.id === 'f-value'){ var n = Number(t.value), L = heatLevel(n); $('#lvl-out').textContent = t.value === '' ? '' : !(n >= 15 && n <= 70) || n % 1 ? 'Check the number: PAGASA heat index is a whole number from 15 to 70' : (L.level ? L.level + ' · ' : '') + L.name; }
}
function onSubmit(ev){
  ev.preventDefault();
  if (ev.target.getAttribute('data-form') === 'login'){ submitPin(ev.target); return; }
  var form = ev.target, kind = form.getAttribute('data-form'), f = readForm(form), action;
  if (kind === 'heat' || kind === 'announce'){ if (form.getAttribute('data-id')) f.id = form.getAttribute('data-id'); action = formToAction(kind, f); }
  else if (kind === 'ticker') action = { type: 'live.set', ticker: f.ticker.split('\n').map(function(x){ return x.trim(); }).filter(Boolean) };
  else if (kind === 'breaking') action = { type: 'live.set', breaking: { text: f.text, kind: f.kind }, widgets: { breaking: !!f.text.trim() } };
  else if (kind === 'settings') action = { type: 'settings.set', releaseTimes: f.releaseTimes.split(/[\s,]+/).filter(Boolean), station: f.station, office: f.office };
  else if (kind === 'person') action = { type: 'people.add', name: f.name, pin: f.pin };
  else if (kind === 'kind') action = { type: 'kind.save', id: form.getAttribute('data-id') || undefined, label: f.label, color: f.color, icon: f.icon };
  else if (kind === 'fuelPrices'){ var prices = {}; Object.keys(f).forEach(function(k){ var m = /^p-(.+)-(diesel|gas91)$/.exec(k); if (!m) return; (prices[m[1]] = prices[m[1]] || {})[m[2]] = f[k] === '' ? null : Number(f[k]); }); action = { type: 'fuel.prices.set', week: f.week, prices: prices }; }
  else if (kind === 'station') action = { type: 'fuel.station.save', id: form.getAttribute('data-id') || undefined, name: f.name, town: f.town, logo: f.logo === '' ? null : f.logo === 'none' ? '' : f.logo };
  else if (kind === 'setup'){
    fetch('/api/auth/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: f.code, name: f.name, pin: f.pin }) }).then(function(r){ return r.json(); }).then(function(res){
      if (res.ok){ welcome({ name: f.name, initials: String(f.name || '').trim().split(/\s+/).map(function(w){ return w[0]; }).join('').slice(0, 2).toUpperCase() }); $('#signin').hidden = true; document.body.classList.remove('signed-out'); start(); } else showError(form, res.field, res.error);
    });
    return;
  }
  var btn = form.querySelector('[type="submit"]'); btn.disabled = true; btn.classList.add('saving'); btn.setAttribute('aria-busy', 'true');
  send(action, form).then(function(res){
    btn.disabled = false; btn.classList.remove('saving'); btn.removeAttribute('aria-busy');
    if (!res.ok) return;
    form.classList.remove('dirty'); unfocusTile(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    toast(kind === 'heat' ? 'Heat index saved and on air' : kind === 'announce' ? 'Announcement saved and on air' : 'Saved');
    if (kind === 'announce') clearDraft(formKey(form));
    if (kind === 'announce' || kind === 'heat'){ ADM.editing = null; render(true); }
    if (kind === 'station' || kind === 'fuelPrices'){ ADM.editStation = null; render(true); }
    if (kind === 'kind'){ render(true); }
    if (kind === 'person'){ ADM.people = res.people; render(true); }
  });
}
function onClick(ev){
  var opener = ev.target.closest('[data-act="newAnn"],[data-act="editAnn"],[data-act="newTpl"],[data-act="resumeDraft"]');
  if (opener){ var rr = opener.getBoundingClientRect(); document.documentElement.style.setProperty('--zx', (rr.left + rr.width / 2) + 'px'); document.documentElement.style.setProperty('--zy', (rr.top + rr.height / 2) + 'px'); }
  var town = ev.target.closest('#pick-map [data-town]');
  if (town){ var fm = town.closest('form'), cb = fm.querySelector('[name="towns"][value="' + town.getAttribute('data-town') + '"]'); if (cb){ fm.querySelector('[name="allTowns"]').checked = false; cb.checked = !cb.checked; formChanged(fm); } return; }
  var hzTown = ev.target.closest('#hz-map [data-town]');
  if (hzTown){ var tid = hzTown.getAttribute('data-town'); ADM.hz.town = ADM.hz.town === tid ? '' : tid; drawHazardView(); return; }
  var b = ev.target.closest('[data-act]'); if (!b) return;
  var act = b.getAttribute('data-act'), id = b.getAttribute('data-id');
  if (act === 'widgetsAll'){ var w = {}, on = b.getAttribute('data-on') === '1'; WIDGET_LABEL.forEach(function(x){ w[x[0]] = on; }); send({ type: 'live.set', widgets: w }); return; }
  if (act === 'hzLayer'){ ADM.hz.layer = b.getAttribute('data-v'); hzRefresh(); return; }
  if (act === 'hzView'){ ADM.hz.view3d = b.getAttribute('data-v') === '3d'; render(true); return; }
  if (act === 'hzSat'){ ADM.hz.sat = b.getAttribute('data-v') === '1'; hzRefresh(); return; }
  if (act === 'hzLife'){ ADM.hz.lifelines = b.checked; hzRefresh(); return; }
  if (act === 'hzCpf'){ ADM.hz.cpf = b.checked; hzRefresh(); return; }
  if (act === 'hzTown'){ ADM.hz.town = ADM.hz.town === id ? '' : id; drawHazardView(); return; }
  if (act === 'reload') location.reload();
  if (act === 'liveView'){ liveView(); return; }
  if (act === 'sideToggle'){ setSide(!document.documentElement.classList.contains('side-min')); return; }
  if (act === 'stEdit'){ ADM.editStation = b.getAttribute('data-id'); render(true); var nf = document.getElementById('f-name'); if (nf) nf.focus(); return; }
  if (act === 'stCancel'){ ADM.editStation = null; render(true); return; }
  if (act === 'stLogoClear'){ var lf = b.closest('form'); lf.querySelector('#f-logoData').value = 'none'; lf.classList.add('dirty'); document.getElementById('logo-prev').innerHTML = '<span class="st-logo none big">' + ic('fuel') + '</span>'; return; }
  if (act === 'stDel'){ var sid = b.getAttribute('data-id'); askInPage('Remove this station and its prices?', 'Remove', 'Keep it').then(function(ok){ if (ok) send({ type: 'fuel.station.delete', id: sid }).then(function(r){ if (r.ok) toast('Station removed'); }); }); return; }
  if (act === 'townFilter'){ var tid = b.getAttribute('data-id'); ADM.townFilter = tid && tid !== ADM.townFilter ? tid : null; render(true); return; }
  if (act === 'newTpl'){ var nt = findTemplate(b.getAttribute('data-tpl')); ADM.editing = 'new'; render(true); var nf = document.querySelector('form[data-form="announce"]'); if (nt && nf) applyTemplate(nf, nt); return; }
  if (act === 'newAnn' || act === 'resumeDraft'){ var d = loadDraft(draftKey(null)); ADM.restored = !!d; ADM.editing = d ? d : 'new'; render(true); ADM.restored = false; }
  if (act === 'discardNew'){ clearDraft(draftKey(null)); render(true); }
  if (act === 'saveTpl'){ var tf = b.closest('form'), ta = formToAction('announce', readForm(tf)); if (!ta.title){ toast('Give it a title first: the quick start is named after it.'); return; }
    send({ type: 'template.save', label: ta.title, fields: ta }).then(function(r){ if (r.ok) toast('Saved as a quick start: ' + ta.title); }); return; }
  if (act === 'tplDel'){ var tid = b.getAttribute('data-id'); askInPage('Remove this quick start?', 'Remove', 'Keep it').then(function(ok){ if (ok) send({ type: 'template.delete', id: tid }); }); return; }
  if (act === 'stormClasses'){ stormStart({ kind: 'class', title: 'No face-to-face classes today', towns: 'all', part: 'whole', reason: 'typhoon', declaredBy: 'the Governor', levels: ['all'], schools: 'both', shiftModular: true }); return; }
  if (act === 'stormWork'){ stormStart({ kind: 'work', title: 'Work in government offices is suspended', towns: 'all', reason: 'typhoon', declaredBy: 'the Governor' }); return; }
  if (act === 'stormLift'){
    var nowL = serverNow(), lift = ADM.state.announcements.filter(function(a){ return (a.kind === 'class' || a.kind === 'work') && announcementStatus(a, nowL) === 'in-effect'; });
    askInPage('Lift all ' + lift.length + ' class and work suspension' + (lift.length > 1 ? 's' : '') + '? They show as all clear on the stream.', 'Lift them', 'Cancel').then(function(ok){
      if (!ok) return;
      lift.reduce(function(p, a){ return p.then(function(){ return send({ type: 'announce.lift', id: a.id }); }); }, Promise.resolve()).then(function(){ toast('Lifted: classes and work resume (shown as all clear)'); render(true); });
    });
    return;
  }
  if (act === 'pasteFill'){ pasteFill(b.closest('form')); return; }
  if (act === 'areaMode'){ var mode = b.getAttribute('data-mode'); areaChange(b.closest('form'), b.getAttribute('data-town'), function(z){ return mode === 'all' ? { mode: 'all' } : mode === 'some' ? { mode: 'some', in: z.mode === 'some' ? z.in : [], part: z.mode === 'some' ? z.part : [] } : { mode: 'except', out: z.mode === 'except' ? z.out : [] }; }); return; }
  if (act === 'areaChip'){
    var bn = b.getAttribute('data-name');
    areaChange(b.closest('form'), b.getAttribute('data-town'), function(z){
      var drop = function(l){ return l.filter(function(x){ return x !== bn; }); };
      if (z.mode === 'some'){ if (z.in.indexOf(bn) >= 0){ z.in = drop(z.in); z.part.push(bn); } else if (z.part.indexOf(bn) >= 0) z.part = drop(z.part); else z.in.push(bn); }
      else if (z.mode === 'except'){ if (z.out.indexOf(bn) >= 0) z.out = drop(z.out); else z.out.push(bn); }
      return z;
    });
    return;
  }
  if (act === 'rowMore'){ openRowMenu(b); return; }
  if (act === 'iconPick'){ openIconPick(b); return; }
  if (act === 'iconChoose'){ chooseIcon(b); return; }
  if (act === 'kindHide'){ var hid = b.getAttribute('data-id'); askInPage('Remove “' + (KIND_LABEL[hid] || hid) + '” from the lists? You can bring it back here any time.', 'Remove', 'Keep it').then(function(ok){ if (ok) send({ type: 'kind.hide', id: hid, hidden: true }).then(function(r){ if (r.ok) toast('Removed. Bring it back from “Removed” any time.'); else if (r.error) toast(r.error); }); }); return; }
  if (act === 'kindShow'){ send({ type: 'kind.hide', id: b.getAttribute('data-id'), hidden: false }); return; }
  if (act === 'kindReset'){ var kid = b.getAttribute('data-id'), own = b.getAttribute('data-own') === '1'; askInPage(own ? 'Remove this type?' : 'Put this type back to its own name and colour?', own ? 'Remove' : 'Reset', 'Cancel').then(function(ok){ if (ok) send({ type: 'kind.delete', id: kid }).then(function(r){ if (!r.ok && r.error) toast(r.error); }); }); return; }
  if (act === 'tpl'){ var t = findTemplate(b.getAttribute('data-tpl')); if (t) applyTemplate(b.closest('form'), t); }
  if (act === 'discardDraft'){ var fd = b.closest('form'), did = fd && fd.getAttribute('data-id'); clearDraft(draftKey(did)); ADM.editing = did || 'new'; render(true); }
  if (act === 'dupAnn'){ var src = ADM.state.announcements.filter(function(x){ return x.id === id; })[0]; if (src){ var copy = JSON.parse(JSON.stringify(src)); delete copy.id; delete copy.lifted; delete copy.liftedAt; copy.start = serverNow(); copy.end = null; ADM.editing = copy; render(true); } }
  if (act === 'when' && b.getAttribute('data-w') === 'lifted'){ var lf = b.closest('form'); lf.querySelector('[name="endDate"]').value = ''; lf.querySelector('[name="endTime"]').value = ''; lf.classList.add('dirty'); formChanged(lf); return; }   // no end: it stays on until someone presses Lift
  if (act === 'when'){ var w = timeShortcut(b.getAttribute('data-w')), fm = b.closest('form'), tg = b.getAttribute('data-t'); fm.querySelector('[name="' + tg + 'Date"]').value = w.date; fm.querySelector('[name="' + tg + 'Time"]').value = w.time; fm.classList.add('dirty'); formChanged(fm); }
  if (act === 'clearTowns'){ var fc = b.closest('form'); writeAreas(fc, {}); fc.querySelectorAll('[name="towns"]').forEach(function(c){ c.checked = false; }); fc.querySelector('[name="allTowns"]').checked = false; formChanged(fc); }
  if (act === 'step'){ var vi = document.getElementById('f-value'), n = Number(vi.value || lastValue(ADM.state) || 40) + Number(b.getAttribute('data-d')); vi.value = Math.max(15, Math.min(70, n)); vi.dispatchEvent(new Event('input', { bubbles: true })); }
  if (act === 'sameAsLast'){ var vs = document.getElementById('f-value'); vs.value = b.getAttribute('data-v'); vs.dispatchEvent(new Event('input', { bubbles: true })); }
  if (act === 'editAnn'){ var de = loadDraft(draftKey(id)); ADM.restored = !!de; ADM.editing = de || id; render(true); ADM.restored = false; }
  if (act === 'cancelAnn'){ clearDraft(formKey(b.closest('form'))); ADM.editing = null; render(true); }
  if (act === 'liftAnn') send({ type: 'announce.lift', id: id }).then(function(r){ if (r.ok){ toast('Lifted: shown as all clear for 12 hours'); render(true); } });
  if (act === 'clearBanner') send({ type: 'live.set', breaking: { text: '', kind: 'general' }, widgets: { breaking: false } }).then(function(){ render(true); });
  if (act === 'sugTicker'){ var ta = document.getElementById('f-ticker'); ta.value = (ta.value.trim() ? ta.value.replace(/\s+$/, '') + '\n' : '') + b.getAttribute('data-t'); ta.closest('form').classList.add('dirty'); ta.focus(); }
  if (act === 'sugBanner'){ var bi = document.getElementById('f-breaking'), bk = document.getElementById('f-kind'); bi.value = b.getAttribute('data-t'); bk.value = b.getAttribute('data-k'); bi.closest('form').classList.add('dirty'); bi.focus(); }
  if (act === 'pickProfile'){ if (b.getAttribute('aria-disabled') === 'true') return; var pid = b.getAttribute('data-id'), av = b.querySelector('.pfx-av'); document.querySelectorAll('.pfx-tile .pfx-av').forEach(function(x){ x.style.viewTransitionName = ''; }); if (av) av.style.viewTransitionName = 'pf-user'; goSign(function(){ SIGN.pick = pid; SIGN.last = pid; }); }
  if (act === 'unpick') goSign(function(){ SIGN.pick = null; }, true);
  if (act === 'signOut') fetch('/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(function(){ location.hash = ''; location.reload(); });
  if (act === 'resetPin'){ var np = prompt('New 6-digit PIN for this person:'); if (np !== null) send({ type: 'people.reset', id: id, pin: np.trim() }).then(function(r){ if (r.ok){ ADM.people = r.people; toast('PIN reset. Their other sessions were signed out.'); render(true); } }); }
  if (act === 'goTab'){ location.hash = '#' + b.getAttribute('data-to'); return; }
  if (act === 'oaTab'){ setOaTab(b.getAttribute('data-t')); return; }
  if (act === 'goStorm') setOaTab('storm');
  if (act === 'goHeat' || act === 'goStorm'){ var tg = document.querySelector(act === 'goHeat' ? 'form[data-form="heat"]' : '.pn.storm'); if (tg){ tg.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); if (act === 'goHeat'){ var fv = document.getElementById('f-value'); if (fv) setTimeout(function(){ fv.focus({ preventScroll: true }); }, 350); } } return; }
  if (act === 'loadPreview'){ b.parentNode.innerHTML = previewFrame(); fitPreview(); return; }
  if (act === 'photoClear'){ setPhoto(id, null); return; }
  if (act === 'removePerson') askInPage('Remove this person? They will be signed out everywhere.', 'Remove', 'Keep them').then(function(ok){ if (ok) send({ type: 'people.remove', id: id }).then(function(r){ if (r.ok){ ADM.people = r.people; render(true); } }); });
  if (act === 'delAnn'){
    flushDelete();
    ADM.pending = { id: id, timer: setTimeout(flushDelete, 6000) };
    render(true); toast('Announcement deleted', true);
  }
  if (act === 'undo' && ADM.pending){ clearTimeout(ADM.pending.timer); ADM.pending = null; $('#toast').hidden = true; render(true); }
}
/* the live link: quiet while it works (a small green "Live"), clear when it doesn't, so nobody saves into a dead link */
function setLink(st){
  var el = document.getElementById('link'); if (!el) return;
  if (!navigator.onLine) st = 'offline';
  el.hidden = false; el.className = 'link-pill ' + st;
  el.innerHTML = '<i aria-hidden="true"></i>' + (st === 'live' ? 'Live' : st === 'offline' ? 'No internet: changes won\u2019t save' : 'Reconnecting\u2026');
  el.title = st === 'live' ? 'Connected: changes go on air at once' : 'Changes may not go on air until the link is back';
}
addEventListener('offline', function(){ setLink('offline'); });
addEventListener('online', function(){ setLink('retrying'); });
/* signed in? then load people and follow the live link; otherwise show "Who's editing?" */
function start(){
  fetch('/api/admin/whoami').then(function(r){ return r.status === 403 ? null : r.json(); }).then(function(w){
    if (!w){ signInNeeded(); return; }
    ADM.me = w; drawWho();
    loadPeople().then(function(){ if (ADM.started) return; ADM.started = true; connect({ live: true, onLink: setLink, onState: function(s){ ADM.state = s; render(); } });
      /* quietly, once the panel is idle: the 3D map, and the Hazards tables and maps, so those tabs open at once */
      var later = function(){ load3D(); loadHazards(); preloadHazards(); };
      if (window.requestIdleCallback) requestIdleCallback(later, { timeout: 6000 }); else setTimeout(later, 3000); });
  }, function(){ toast('Couldn’t reach the server.'); });
}

/* the delete is only sent after the 6 seconds (or when leaving the page) */
function flushDelete(){
  if (!ADM.pending) return;
  var id = ADM.pending.id; clearTimeout(ADM.pending.timer); ADM.pending = null;
  fetch('/api/admin/action', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'announce.delete', id: id }) });
}

if (document.getElementById('view')){
  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('click', onClick);
  var lastHash = location.hash;
  addEventListener('hashchange', function(){
    /* no "leave without saving?": an announcement being written is kept as a draft (Resume brings it back) */
    if (document.querySelector('form.dirty[data-form="announce"]')) toast('Draft kept. Resume it from Announcements.');
    lastHash = location.hash; unfocusTile();
    ADM.editing = null; render(true); tabFade(); var h = $('#view .lb'); if (h){ h.setAttribute('tabindex', '-1'); h.focus(); } });
  addEventListener('pagehide', flushDelete);
  addEventListener('resize', function(){ fitPreview(); moveTabInd(); });
  document.addEventListener('keydown', function(ev){
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName) || ev.target.isContentEditable;
    if (ev.key === 'Escape' && LV_OPEN){ liveView(false); return; }
    if ((ev.key === 'l' || ev.key === 'L') && !typing && !ev.ctrlKey && !ev.metaKey && !ev.altKey){ ev.preventDefault(); liveView(); }
  });
  document.getElementById('liveview').addEventListener('mousemove', nudgeIdle);
  /* each menu item: its icon, its name (hidden when the menu is collapsed; the name then shows as a tooltip) */
  document.querySelectorAll('.side a[data-ic]').forEach(function(a){ var name = a.textContent.trim(); a.title = name; a.innerHTML = ic(a.getAttribute('data-ic')) + '<span class="sl">' + esc(name) + '</span>'; });
  var st = document.querySelector('.side-toggle'); if (st) st.innerHTML = ic('back');
  try { if (localStorage.getItem('bw_side') === 'min') setSide(true); } catch (e) {}
  /* Esc on the PIN step goes back to the names */
  document.addEventListener('keydown', function(ev){ if (ev.key === 'Escape' && !$('#signin').hidden && SIGN.pick) goSign(function(){ SIGN.pick = null; }, true); });
  start();
}

/* arrow keys move between the On air tabs */
document.addEventListener('keydown', function(ev){
  var t = ev.target.closest && ev.target.closest('.oa-tabs [role="tab"]'); if (!t || (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft')) return;
  var all = [].slice.call(document.querySelectorAll('.oa-tabs [role="tab"]')), i = all.indexOf(t) + (ev.key === 'ArrowRight' ? 1 : -1);
  var n = all[(i + all.length) % all.length]; ev.preventDefault(); setOaTab(n.getAttribute('data-t')); n.focus();
});
