/* Heat Watch · admin.js · the control panel (/admin), for PIO staff signed in through Cloudflare Access.
   Four tabs, each with its own link: #onair, #heat, #announcements, #settings.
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
    if (f.kind === 'class'){ a.part = f.part || 'whole'; a.levels = f.levels || []; a.schools = f.schools || ''; a.shiftModular = !!f.shiftModular; }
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

var ADM = { state: null, email: '', editing: null, pending: null, rendered: '' };
var $ = function(sel){ return document.querySelector(sel); };

/* sends one change; shows the reason under the field when it's refused */
function send(action, form){
  if (form) form.querySelectorAll('.err').forEach(function(e){ e.remove(); });
  return fetch('/api/admin/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action) })
    .then(function(r){
      if (r.status === 403) { signInNeeded(); return { ok: false }; }
      return r.json();
    }, function(){ toast('Couldn’t reach the server. Check the connection and try again.'); return { ok: false }; })
    .then(function(res){
      if (!res.ok && res.error) showError(form, res.field, res.error);
      return res;
    });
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
function signInNeeded(){ $('#view').innerHTML = '<div class="pn"><h2>Please sign in through Cloudflare Access.</h2><p>Your sign-in may have expired.</p><button type="button" class="btn primary" data-act="reload">Sign in again</button></div>'; }

/* ---------- small form pieces ---------- */
function field(name, label, inner, hint){ return '<div class="field" data-field="' + name + '"><label for="f-' + name + '">' + label + '</label>' + inner + (hint ? '<p class="hint">' + hint + '</p>' : '') + '</div>'; }
function radios(name, opts, val){ return '<div class="seg" role="radiogroup">' + opts.map(function(o){ return '<label><input type="radio" name="' + name + '" value="' + o[0] + '"' + (o[0] === val ? ' checked' : '') + '><span>' + o[1] + '</span></label>'; }).join('') + '</div>'; }
function toggle(name, label, on, attrs){ return '<label class="switch"><input type="checkbox" ' + (attrs || '') + ' data-bool name="' + name + '"' + (on ? ' checked' : '') + '><span class="knob" aria-hidden="true"></span><span>' + label + '</span></label>'; }
function partsOf(ms){ var p = manilaParts(ms); return { date: p.dateKey, time: (p.hh < 10 ? '0' : '') + p.hh + ':' + (p.mm < 10 ? '0' : '') + p.mm }; }
function options(list, val){ return list.map(function(o){ return '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); }

/* ---------- On air ---------- */
var WIDGET_LABEL = [['heat', 'Heat index'], ['next', 'Next PAGASA update'], ['clock', 'Clock and date'], ['announcements', 'Announcements'], ['ticker', 'Ticker'], ['bug', 'PIO logo'], ['breaking', 'Breaking banner']];
function viewOnAir(s){
  var L = s.live;
  return '<section class="pn"><div class="lb">On air</div>' + toggle('onAir', 'Show the LIVE sign (stream and public site)', L.onAir, 'data-live="onAir"') +
    '<div class="preview"><iframe src="/live" title="Preview of the stream" tabindex="-1"></iframe></div></section>' +
    '<section class="pn"><div class="lb">On screen</div><div class="switches">' + WIDGET_LABEL.map(function(w){ return toggle('w-' + w[0], w[1], L.widgets[w[0]], 'data-widget="' + w[0] + '"'); }).join('') + '</div>' +
    '<div class="row2">' + field('scene', 'Weather scene', '<select id="f-scene" data-live="scene">' + options([['auto', 'Auto (from the heat level)'], ['clear-hot', 'Clear and hot'], ['extreme-heat', 'Extreme heat']], L.scene) + '</select>') +
    field('spotlight', 'Spotlight town', '<select id="f-spotlight" data-live="spotlight">' + options(TOWNS.map(function(t){ return [t.id, t.name]; }), L.spotlight) + '</select>') + '</div></section>' +
    '<form novalidate class="pn" data-form="ticker"><div class="lb">Ticker</div>' + field('ticker', 'Ticker lines', '<textarea id="f-ticker" name="ticker" rows="4">' + esc(L.ticker.join('\n')) + '</textarea>', 'One line each, up to 8. The heat tips for the current level follow them on screen.') +
    '<button class="btn primary" type="submit">Save ticker</button></form>' +
    '<form novalidate class="pn" data-form="breaking"><div class="lb">Breaking banner</div>' + field('breaking', 'Banner text', '<input id="f-breaking" name="text" maxlength="120" value="' + esc(L.breaking.text) + '">') +
    field('family', 'Kind of message', radios('family', [['decision', 'Decision (blue)'], ['hazard', 'Hazard (heat color)']], L.breaking.family)) +
    '<div class="btns"><button class="btn primary" type="submit">Show banner</button><button class="btn" type="button" data-act="clearBanner">Clear banner</button></div></form>';
}
function syncOnAir(){
  var L = ADM.state.live;
  document.querySelectorAll('[data-widget]').forEach(function(i){ i.checked = !!L.widgets[i.getAttribute('data-widget')]; });
  var o = document.querySelector('[data-live="onAir"]'); if (o) o.checked = L.onAir;
  ['scene', 'spotlight'].forEach(function(k){ var e = document.querySelector('[data-live="' + k + '"]'); if (e && document.activeElement !== e) e.value = L[k]; });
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
    var b = document.querySelector('.ad-links [data-act="liveView"]'); if (b) b.focus();
  }
}
/* the Back button fades back after 2.5 s without the mouse moving, so the view stays clean */
function nudgeIdle(){ var box = document.getElementById('liveview'); box.classList.remove('idle'); clearTimeout(LV_IDLE); LV_IDLE = setTimeout(function(){ box.classList.add('idle'); }, 2500); }

function fitPreview(){ var p = $('.preview'); if (p) p.style.setProperty('--s', p.clientWidth / 1920); }

/* ---------- Heat index ---------- */
function viewHeat(s){
  var last = partsOf(lastRelease(serverNow(), s.settings.releaseTimes));
  return '<form novalidate class="pn" data-form="heat"><div class="lb">Heat index</div>' +
    field('value', 'Heat index (°C)', '<input id="f-value" name="value" type="number" inputmode="numeric" min="15" max="70" step="1"><output class="lvl-out" id="lvl-out"></output>', 'As released by PAGASA for the Daet station.') +
    '<div class="row2">' + field('validFor', 'For', radios('validFor', [['today', 'Today'], ['tomorrow', 'Tomorrow']], 'today')) +
    field('kind', 'Type', radios('kind', [['forecast', 'Forecast'], ['observed', 'Observed']], 'forecast')) + '</div>' +
    '<div class="row2">' + field('releasedAt', 'PAGASA release date', '<input id="f-releasedAt" name="releasedDate" type="date" value="' + last.date + '">') +
    field('releasedTime', 'Release time', '<input id="f-releasedTime" name="releasedTime" type="time" value="' + last.time + '">') + '</div>' +
    '<button class="btn primary" type="submit">Save and put on air</button></form>' + heatNow(s);
}
function heatNow(s){
  var hs = heatStatus(s, serverNow());
  var reading = function(r, label){ return r ? '<p><b>' + label + ':</b> ' + r.value + '°C · ' + esc(heatLevel(r.value).name) + ' · ' + esc(r.kind) + ', released ' + esc(fmtDate(r.releasedAt)) + ' ' + esc(fmtTime(r.releasedAt)) + '</p>' : '<p><b>' + label + ':</b> none yet</p>'; };
  return '<section class="pn" id="heat-now"><div class="lb">On air now</div>' + reading(hs.today, 'Today') + reading(hs.tomorrow, 'Tomorrow') +
    (hs.waiting ? '<p class="warn">The stream says “Waiting for PAGASA’s ' + hs.waiting + ' release”.</p>' : '') + '</section>';
}

/* ---------- Announcements ---------- */
var STATUS_TITLE = { 'in-effect': 'In effect', upcoming: 'Upcoming', 'all-clear': 'All clear (shown for 12 hours)', ended: 'Ended' };
function viewAnnouncements(s){
  if (ADM.editing) return annForm(ADM.editing === 'new' ? null : s.announcements.find(function(a){ return a.id === ADM.editing; }));
  var now = serverNow(), groups = { 'in-effect': [], upcoming: [], 'all-clear': [], ended: [] };
  s.announcements.forEach(function(a){ if (ADM.pending && ADM.pending.id === a.id) return; groups[announcementStatus(a, now)].push(a); });
  var html = '<div class="bar"><button class="btn primary" type="button" data-act="newAnn">New announcement</button></div>';
  Object.keys(groups).forEach(function(k){
    if (!groups[k].length) return;
    html += '<section class="pn"><div class="lb">' + STATUS_TITLE[k] + '</div><ul class="ann-list">' + groups[k].sort(function(a, b){ return b.start - a.start; }).map(function(a){
      return '<li><div><b>' + esc(a.title) + '</b><span>' + esc(KIND_LABEL[a.kind]) + ' · ' + esc(townsText(a.towns)) + ' · ' + esc(whenText(a)) + '</span></div><div class="btns">' +
        (k !== 'ended' ? '<button class="btn" type="button" data-act="editAnn" data-id="' + esc(a.id) + '">Edit</button>' : '') +
        (!a.lifted && k !== 'ended' ? '<button class="btn" type="button" data-act="liftAnn" data-id="' + esc(a.id) + '">Lift</button>' : '') +
        '<button class="btn danger" type="button" data-act="delAnn" data-id="' + esc(a.id) + '">Delete</button></div></li>';
    }).join('') + '</ul></section>';
  });
  return html;
}
function annForm(a){
  var st = partsOf(a ? a.start : serverNow()), en = a && a.end ? partsOf(a.end) : { date: '', time: '' };
  a = a || { kind: 'class', towns: [], part: 'whole', reason: 'heat', levels: [], schools: 'both' };
  var towns = a.towns === 'all' ? [] : a.towns;
  var checks = function(name, list, chosen){ return '<div class="checks">' + list.map(function(o){ return '<label><input type="checkbox" name="' + name + '" value="' + o[0] + '"' + (chosen.indexOf(o[0]) >= 0 ? ' checked' : '') + '><span>' + esc(o[1]) + '</span></label>'; }).join('') + '</div>'; };
  return '<form novalidate class="pn ann-form" data-form="announce"' + (a.id ? ' data-id="' + esc(a.id) + '"' : '') + ' data-kind="' + esc(a.kind) + '"><div class="lb">' + (a.id ? 'Edit announcement' : 'New announcement') + '</div>' +
    field('kind', 'Type', '<select id="f-kind" name="kind">' + options(Object.keys(KIND_LABEL).map(function(k){ return [k, KIND_LABEL[k]]; }), a.kind) + '</select>') +
    field('title', 'Title', '<input id="f-title" name="title" maxlength="90" value="' + esc(a.title || '') + '">', 'In plain words, like “No face-to-face classes this afternoon”.') +
    field('towns', 'Towns', toggle('allTowns', 'All towns', a.towns === 'all') + checks('towns', TOWNS.map(function(t){ return [t.id, t.name]; }), towns)) +
    field('barangays', 'Barangays (optional)', '<input id="f-barangays" name="barangays" value="' + esc(a.barangays || '') + '">') +
    '<div class="row2">' + field('start', 'Starts', '<div class="dt"><input id="f-start" name="startDate" type="date" value="' + st.date + '"><input name="startTime" type="time" value="' + st.time + '" aria-label="Start time"></div>') +
    field('end', 'Ends (optional)', '<div class="dt"><input id="f-end" name="endDate" type="date" value="' + en.date + '"><input name="endTime" type="time" value="' + en.time + '" aria-label="End time"></div>') + '</div>' +
    '<fieldset class="class-only"><legend>For class suspensions</legend>' +
      field('part', 'Part of the day', radios('part', [['whole', 'Whole day'], ['am', 'Morning'], ['pm', 'Afternoon']], a.part || 'whole')) +
      field('levels', 'Levels', checks('levels', Object.keys(LEVEL_LABEL).map(function(l){ return [l, LEVEL_LABEL[l]]; }), a.levels || [])) +
      field('schools', 'Schools', radios('schools', [['public', 'Public'], ['private', 'Private'], ['both', 'Both']], a.schools || 'both')) +
      toggle('shiftModular', 'Shift to modular / alternative learning', a.shiftModular) +
    '</fieldset>' +
    '<div class="row2">' + field('declaredBy', 'Declared by', '<input id="f-declaredBy" name="declaredBy" placeholder="the Governor" value="' + esc(a.declaredBy || '') + '">') +
    field('reason', 'Reason', '<select id="f-reason" name="reason">' + options([['heat', 'Heat'], ['rain', 'Rain'], ['typhoon', 'Typhoon signal'], ['other', 'Other']], a.reason) + '</select>') + '</div>' +
    field('sourceUrl', 'Link to the official post (optional)', '<input id="f-sourceUrl" name="sourceUrl" type="url" placeholder="https://facebook.com/…" value="' + esc(a.sourceUrl || '') + '">') +
    field('help', 'Extra help (optional)', '<input id="f-help" name="help" placeholder="Water truck at the plaza, 10 AM" value="' + esc(a.help || '') + '">') +
    field('details', 'Details (public site only, optional)', '<textarea id="f-details" name="details" rows="3">' + esc(a.details || '') + '</textarea>') +
    '<div class="btns"><button class="btn primary" type="submit">Save and put on air</button><button class="btn" type="button" data-act="cancelAnn">Cancel</button></div></form>';
}

/* ---------- Settings ---------- */
function viewSettings(s){
  var S = s.settings;
  return '<form novalidate class="pn" data-form="settings"><div class="lb">PAGASA release times</div>' +
    field('releaseTimes', 'Release times', '<textarea id="f-releaseTimes" name="releaseTimes" rows="3">' + esc(S.releaseTimes.join('\n')) + '</textarea>', 'One time per line, like 05:00 or 17:00 (Philippine time). The countdown and the “Waiting for PAGASA” note use these.') +
    '<div class="lb sub-lb">Heat tips</div>' + [1, 2, 3, 4].map(function(l){ return field(l === 1 ? 'tips' : 'tips' + l, l + ' · ' + HEAT_LEVELS[l].name, '<textarea id="f-tips' + (l === 1 ? '' : l) + '" name="tips' + l + '" rows="4">' + esc((S.tips[l] || []).join('\n')) + '</textarea>'); }).join('') +
    '<div class="lb sub-lb">Lines on screen</div>' + field('station', 'Heat index source line', '<input id="f-station" name="station" value="' + esc(S.station) + '">') +
    field('office', 'Office name', '<input id="f-office" name="office" value="' + esc(S.office) + '">') +
    '<p class="hint">Who can sign in is set in Cloudflare Zero Trust > Access (see the README).</p>' +
    '<button class="btn primary" type="submit">Save settings</button></form>';
}

/* ---------- drawing ---------- */
var TABS = { onair: viewOnAir, heat: viewHeat, announcements: viewAnnouncements, settings: viewSettings };
function tab(){ var t = location.hash.slice(1); return TABS[t] ? t : 'onair'; }
/* Redraws the current tab when new data arrives, but never under someone who is typing in a form there.
   On the On air tab only the switches are updated, so the preview keeps playing. */
function render(force){
  if (!ADM.state) return;
  var view = $('#view'), t = tab();
  document.querySelectorAll('.tabs a').forEach(function(a){ a.setAttribute('aria-current', a.getAttribute('href') === '#' + t ? 'page' : 'false'); });
  if (!force && view.querySelector('form.dirty')){ var hn = document.getElementById('heat-now'); if (hn) hn.outerHTML = heatNow(ADM.state); return; }
  if (!force && t === 'onair' && ADM.rendered === 'onair'){ syncOnAir(); return; }
  view.innerHTML = TABS[t](ADM.state); ADM.rendered = t;
  if (!ADM.drawnOnce){ ADM.drawnOnce = true; staggerIn(view); }
  fitPreview(); moveTabInd();
}

/* ---------- events ---------- */
function onChange(ev){
  var t = ev.target;
  if (t.hasAttribute('data-widget')){ var w = {}; w[t.getAttribute('data-widget')] = t.checked; send({ type: 'live.set', widgets: w }); return; }
  var k = t.getAttribute('data-live');
  if (k){ var a = { type: 'live.set' }; a[k] = t.type === 'checkbox' ? t.checked : t.value; send(a); return; }
  if (t.closest('form')) t.closest('form').classList.add('dirty');
  if (t.name === 'kind' && t.closest('[data-form="announce"]')) t.closest('form').setAttribute('data-kind', t.value);
}
function onInput(ev){
  var t = ev.target; if (t.closest('form')) t.closest('form').classList.add('dirty');
  if (t.id === 'f-value'){ var n = Number(t.value), L = heatLevel(n); $('#lvl-out').textContent = t.value === '' ? '' : !(n >= 15 && n <= 70) || n % 1 ? 'Check the number: PAGASA heat index is a whole number from 15 to 70' : (L.level ? L.level + ' · ' : '') + L.name; }
}
function onSubmit(ev){
  ev.preventDefault();
  var form = ev.target, kind = form.getAttribute('data-form'), f = readForm(form), action;
  if (kind === 'heat' || kind === 'announce'){ if (form.getAttribute('data-id')) f.id = form.getAttribute('data-id'); action = formToAction(kind, f); }
  else if (kind === 'ticker') action = { type: 'live.set', ticker: f.ticker.split('\n').map(function(x){ return x.trim(); }).filter(Boolean) };
  else if (kind === 'breaking') action = { type: 'live.set', breaking: { text: f.text, family: f.family }, widgets: { breaking: !!f.text.trim() } };
  else if (kind === 'settings') action = { type: 'settings.set', releaseTimes: f.releaseTimes.split(/[\s,]+/).filter(Boolean), station: f.station, office: f.office,
    tips: { 1: f.tips1.split('\n'), 2: f.tips2.split('\n'), 3: f.tips3.split('\n'), 4: f.tips4.split('\n') } };
  var btn = form.querySelector('[type="submit"]'); btn.disabled = true;
  send(action, form).then(function(res){
    btn.disabled = false;
    if (!res.ok) return;
    form.classList.remove('dirty');
    toast(kind === 'heat' ? 'Heat index saved and on air' : kind === 'announce' ? 'Announcement saved and on air' : 'Saved');
    if (kind === 'announce' || kind === 'heat'){ ADM.editing = null; render(true); }
  });
}
function onClick(ev){
  var b = ev.target.closest('[data-act]'); if (!b) return;
  var act = b.getAttribute('data-act'), id = b.getAttribute('data-id');
  if (act === 'reload') location.reload();
  if (act === 'liveView'){ liveView(); return; }
  if (act === 'newAnn'){ ADM.editing = 'new'; render(true); }
  if (act === 'editAnn'){ ADM.editing = id; render(true); }
  if (act === 'cancelAnn'){ ADM.editing = null; render(true); }
  if (act === 'liftAnn') send({ type: 'announce.lift', id: id }).then(function(r){ if (r.ok){ toast('Lifted: shown as all clear for 12 hours'); render(true); } });
  if (act === 'clearBanner') send({ type: 'live.set', breaking: { text: '', family: 'decision' }, widgets: { breaking: false } }).then(function(){ render(true); });
  if (act === 'delAnn'){
    flushDelete();
    ADM.pending = { id: id, timer: setTimeout(flushDelete, 6000) };
    render(true); toast('Announcement deleted', true);
  }
  if (act === 'undo' && ADM.pending){ clearTimeout(ADM.pending.timer); ADM.pending = null; $('#toast').hidden = true; render(true); }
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
  addEventListener('hashchange', function(){ ADM.editing = null; softSwap(function(){ render(true); }); var h = $('#view .lb'); if (h){ h.setAttribute('tabindex', '-1'); h.focus(); } });
  addEventListener('pagehide', flushDelete);
  addEventListener('resize', function(){ fitPreview(); moveTabInd(); });
  document.addEventListener('keydown', function(ev){
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName) || ev.target.isContentEditable;
    if (ev.key === 'Escape' && LV_OPEN){ liveView(false); return; }
    if ((ev.key === 'l' || ev.key === 'L') && !typing && !ev.ctrlKey && !ev.metaKey && !ev.altKey){ ev.preventDefault(); liveView(); }
  });
  document.getElementById('liveview').addEventListener('mousemove', nudgeIdle);
  fetch('/api/admin/whoami').then(function(r){ return r.status === 403 ? null : r.json(); }).then(function(w){
    if (!w){ signInNeeded(); return; }
    ADM.email = w.email; $('#who').textContent = w.email;
    connect({ live: true, onState: function(s){ ADM.state = s; render(); } });
  }, function(){ toast('Couldn’t reach the server.'); });
}
