/* Bantayog Watch · live.js · the broadcast screen (/live), loaded by OBS as a 1920×1080 browser source.
   It follows the live link and redraws only the parts that changed. It never shows a spinner, an error,
   or its connection state: if the link drops it keeps the last good data and catches up quietly. */

/* how long a page of announcements stays up (long enough to read) */
var ANN_PAGE_MS = 14000, TOUR_SLOT_MS = 15000, CLEAR_ON_MAP_MS = 2 * 3600000;
/* the map key's name for a type ('clear' is the green check left after a lift) */
function keyLabel(k){ if (k.indexOf('soon-') === 0) return (KIND_LABEL[k.slice(5)] || 'Announcement') + ' (scheduled)'; if (k.indexOf('wide-') === 0) return (KIND_LABEL[k.slice(5)] || 'Announcement') + ' · all towns'; return k === 'clear' ? 'All clear' : KIND_LABEL[k] || 'Announcement'; }
/* The town tour: each town with an announcement in effect (A to Z) for 15 s, then the whole province for 15 s,
   and around again. Spotlight "none" never picks a town; a pinned town is always that town. */
/* the tour's visits: each town stays 15 s, or longer when it has more cards (14 s a page), then the province */
function tourPlan(state, now){
  var seen = {};
  (state.announcements || []).forEach(function(a){ if (announcementStatus(a, now) === 'in-effect') (a.towns === 'all' ? [] : a.towns).forEach(function(id){ seen[id] = 1; }); });
  var slots = TOWNS.map(function(t){ return t.id; }).filter(function(id){ return seen[id]; }).map(function(id){
    var pages = Math.ceil(activeAnnouncements(state, now, id).length / 2);
    return { town: id, ms: Math.max(TOUR_SLOT_MS, pages * ANN_PAGE_MS) };
  });
  if (slots.length) slots.push({ town: null, ms: TOUR_SLOT_MS });
  return { slots: slots, cycle: slots.reduce(function(n, x){ return n + x.ms; }, 0) };
}
/* where the tour is now: the town, and which page of its cards (pages turn inside the visit) */
function tourPage(state, now){
  var sp = (state.live && state.live.spotlight) || 'tour';
  if (sp === 'none') return { town: null, page: null };
  if (sp !== 'tour') return { town: sp, page: null };
  var plan = tourPlan(state, now); if (!plan.cycle) return { town: null, page: null };
  var t = now % plan.cycle;
  for (var i = 0; i < plan.slots.length; i++){ if (t < plan.slots[i].ms) return { town: plan.slots[i].town, page: plan.slots[i].town ? Math.floor(t / ANN_PAGE_MS) : null }; t -= plan.slots[i].ms; }
  return { town: null, page: null };
}
function tourTown(state, now){ return tourPage(state, now).town; }
/* the areas to colour on the map: every town (or its barangays) under an announcement in effect, and schedules
   starting within a day (striped). Province-wide ones are kept light so the specific ones stand out. */
function areaFills(state, now){
  var out = [];
  (state.announcements || []).forEach(function(a){
    var st = announcementStatus(a, now), soon = st === 'upcoming' && a.start - now < 86400000;
    if (st !== 'in-effect' && !soon) return;
    var wide = a.towns === 'all', ids = wide ? TOWNS.map(function(t){ return t.id; }) : a.towns || [];
    ids.forEach(function(id){ var z = a.areas && a.areas[id];
      out.push({ town: id, kind: a.kind, soon: soon, wide: wide, mode: z ? z.mode : 'all', in: z && z.in || [], part: z && z.part || [], out: z && z.out || [] }); });
  });
  return out;
}
/* where the tour is, for the little line under the map's title: which stop, how many, how long it stays */
function tourNow(state, now){
  if (((state.live && state.live.spotlight) || 'tour') !== 'tour') return null;
  var plan = tourPlan(state, now); if (!plan.cycle) return null;
  var t = now % plan.cycle, at = now - t, towns = plan.slots.length - 1;
  for (var i = 0; i < plan.slots.length; i++){
    var sl = plan.slots[i];
    if (t < sl.ms) return { town: sl.town, i: i, towns: towns, ms: sl.ms, into: t, key: at + ':' + i, next: plan.slots[(i + 1) % plan.slots.length].town };
    t -= sl.ms; at += sl.ms;
  }
  return null;
}
/* where in this town an announcement applies: the whole town, a few barangays by name, or how many */
function townWhere(a, town){
  var z = a.areas && a.areas[town];
  if (!z) return a.towns === 'all' ? 'Whole province' : 'Whole town';
  if (z.mode === 'except') return z.out.length <= 2 ? 'All but ' + andList(z.out) : 'All but ' + z.out.length + ' barangays';
  var names = z.in.concat(z.part.map(function(n){ return n + ' (part)'; }));
  return names.length <= 3 ? andList(names) : names.length + ' barangays';
}
/* while the camera is down at a town, the box under the map's title lists what is on there (most pressing first) */
var TOWN_NOTE_MAX = 4;
function townNote(state, now, town){
  if (!town) return '';
  var list = activeAnnouncements(state, now, town).filter(function(a){ return announcementStatus(a, now) === 'in-effect'; })
    .sort(function(a, b){ return (KIND_RANK[a.kind] == null ? 9 : KIND_RANK[a.kind]) - (KIND_RANK[b.kind] == null ? 9 : KIND_RANK[b.kind]); });
  if (!list.length) return '';
  var rows = list.slice(0, TOWN_NOTE_MAX).map(function(a){
    return '<li class="k-' + esc(a.kind || 'general') + '"><i class="tn-k">' + ic(KIND_ICON[a.kind] || 'general') + '</i><span><b>' + esc(a.title || KIND_LABEL[a.kind] || 'Announcement') + '</b><em>' + esc(townWhere(a, town)) + '</em></span></li>';
  }).join('');
  return '<ul class="tn-list">' + rows + (list.length > TOWN_NOTE_MAX ? '<li class="tn-more">+' + (list.length - TOWN_NOTE_MAX) + ' more</li>' : '') + '</ul>';
}
function setTourNow(tn, town, note){
  var box = document.getElementById('tournow'); if (!box) return;
  var key = (tn ? tn.key : town ? 'pin:' + town : '') + '|' + note; if (box._key === key) return; box._key = key;
  if (!tn && !town){ box.innerHTML = ''; return; }
  var head = !tn ? '<b>' + esc(townById(town).name) + '</b>'
    : tn.town ? '<b>' + esc(townById(tn.town).name) + '</b><span>Town ' + (tn.i + 1) + ' of ' + tn.towns + '</span>'
    : '<b>Whole province</b><span>Next: ' + esc(townById(tn.next).name) + '</span>';
  box.innerHTML = head + note + (tn ? '<i class="tn-bar"><i style="animation-duration:' + tn.ms + 'ms;animation-delay:-' + tn.into + 'ms"></i></i>' : '');
  box.classList.toggle('has-note', !!note);
}

/* which announcements are on screen now: 2 at a time, turning every 8 s */
function pageAnnouncements(list, now, perPage, everyMs){
  perPage = perPage || 2; everyMs = everyMs || 8000;
  if (list.length <= perPage) return list.slice();
  var pages = Math.ceil(list.length / perPage), p = Math.floor(now / everyMs) % pages;
  return list.slice(p * perPage, p * perPage + perPage);
}

var LIVE = { state: null, geo: null, last: {}, tickerText: '' };

/* set a region's HTML only when it changed, so nothing flickers */
function setRegion(id, html){
  if (LIVE.last[id] === html) return;
  LIVE.last[id] = html;
  var el = document.getElementById(id); if (el) el.innerHTML = html;
}
/* the left card: a soft fade when it changes to the other card (not on every redraw) */
function setTips(html){
  var el = document.getElementById('tips'); if (!el || LIVE.last.tips === html) return;
  var swap = LIVE.last.tips !== undefined && !lessMotion(); LIVE.last.tips = html;
  el.innerHTML = html;
  if (swap){ el.classList.remove('turn'); void el.offsetWidth; el.classList.add('turn'); }
}
function show(id, on){ var el = document.getElementById(id); if (el) el.classList.toggle('off', !on); }

function renderLive(){
  var s = LIVE.state; if (!s) return;
  applyKinds(s);
  var now = serverNow(), hs = heatStatus(s, now), L = hs.level, W = s.live.widgets, stage = document.getElementById('stage');
  /* storm mode: while a wind signal is up, pages stay 40% longer, the signal card replaces the heat tips and fuel prices pause */
  var rain = s.live.rainfall || '', severe = (s.live.signal || 0) > 0 || rain === 'orange' || rain === 'red';
  stage.classList.toggle('severe', severe);
  ANN_PAGE_MS = TOUR_SLOT_MS = Math.round((s.live.pageSeconds || 15) * 1000 * (severe ? 1.4 : 1));   // how long each page stays (On air > Page time)
  stage.style.setProperty('--heat', L.level ? L.fill : '#8FA699');
  /* the big number: a brighter tone of the level's colour, so deep red and orange read on the dark-green screen */
  stage.style.setProperty('--heat-text', ({ 1: '#FFF04D', 2: '#FFB733', 3: '#FF7433', 4: '#FF4040' })[L.level] || '#B8CCBF');
  stage.style.setProperty('--heat-ink', L.ink);
  var scene = sceneFor(s, L.level, now);
  if (scene !== LIVE.scene){ LIVE.scene = scene; applyScene(stage, scene); if (WX) WX.kick(); }   // wakes the weather layer (and redraws its still frame)

  setRegion('office', esc(s.settings.office));
  setRegion('clock', esc(fmtDate(now)) + ' · ' + esc(fmtTimeSec(now)));
  show('clock', W.clock); show('onair', !!s.live.onAir); show('logo', W.bug);

  setRegion('heat', heatCard(s, now, { next: W.next !== false }) + heatTrend(s, now)); show('heat', W.heat);
  countTo(hs.shown ? hs.shown.value : null);
  /* the card under the heat index takes turns: the heat tips (or, in a storm, the wind signal) and "Right now" */
  var sigCard = s.live.signal ? signalCard(s.live.signal) : '', rCard = rain ? rainCard(rain) : '';
  var first = sigCard || rCard ? '' : W.tips !== false ? tipsCard(s, now) : '', summary = nowCard(s, now);
  var turns = [sigCard, rCard, first, summary].filter(Boolean), pick = turns.length ? turns[Math.floor(now / ANN_PAGE_MS) % turns.length] : '';
  setTips(pick); show('tips', !!pick);
  var tipsEl = document.getElementById('tips');
  tipsEl.classList.toggle('sig-card', !!sigCard && pick === sigCard); tipsEl.classList.toggle('rain-card', !!rCard && pick === rCard);
  tipsEl.style.setProperty('--rain', rain && RAINFALL[rain] ? RAINFALL[rain].color : '');

  var active = activeAnnouncements(s, now), marked = {}, wideKinds = {};
  /* a town's marker shows what is on in that town; one that covers the whole province is not repeated on all 12 towns
     (the same icon everywhere was noise): the province gets a light wash of its colour and the key says "all towns" */
  active.forEach(function(a){ if (announcementStatus(a, now) !== 'in-effect') return;
    if (a.towns === 'all'){ wideKinds[a.kind] = 1; return; }
    a.towns.forEach(function(id){ marked[id] = pickKind(marked[id], a.kind); }); });
  /* all clear: for 2 hours after an announcement is lifted, its towns show a green check (unless something else is on there) */
  (s.announcements || []).forEach(function(a){
    if (announcementStatus(a, now) !== 'all-clear' || now - a.liftedAt > CLEAR_ON_MAP_MS) return;
    (a.towns === 'all' ? TOWNS.map(function(t){ return t.id; }) : a.towns || []).forEach(function(id){ if (!marked[id]) marked[id] = 'clear'; });
  });
  var tp = LIVE.geo ? tourPage(s, now) : { town: null, page: null }, target = tp.town;
  setTourNow(LIVE.geo ? tourNow(s, now) : null, target, LIVE.geo ? townNote(s, now, target) : '');
  var byFresh = function(list){ return list.slice().sort(function(a, b){ return (freshness(b, now) ? 1 : 0) - (freshness(a, now) ? 1 : 0); }); };
  var pool = byFresh(target ? activeAnnouncements(s, now, target) : active);
  var shown = tp.page !== null ? pool.slice(tp.page * 2, tp.page * 2 + 2) : pageAnnouncements(pool, now, 2, ANN_PAGE_MS);
  if (!shown.length) shown = pool.slice(0, 2);   /* keeps turning with Reduce motion too: it changes content, it is not decoration */
  /* fuel prices take turns in this column: one 15 s slot in four, or all the time when there are no announcements */
  var fb = W.fuel !== false ? fuelBoard(s, now) : null, fuelTurn = !!fb && !severe && (!shown.length || !W.announcements || Math.floor(now / ANN_PAGE_MS) % 4 === 3);
  /* the pager under the cards: one segment per page of cards; the current one fills up until the cards turn.
     Only while the column will change (more cards waiting, fuel prices taking a turn, or the tour moving on). */
  var tnow = LIVE.geo ? tourNow(s, now) : null;
  var turning = pool.length > 2 || (!!fb && !severe && W.announcements && shown.length > 0) || !!tnow;
  var into = tnow && tp.page !== null ? tnow.into % ANN_PAGE_MS : now % ANN_PAGE_MS;
  var pages = fuelTurn ? 1 : Math.max(1, Math.ceil(pool.length / 2)), cur = fuelTurn ? 0 : tp.page !== null ? Math.min(tp.page, pages - 1) : Math.floor(now / ANN_PAGE_MS) % pages;
  var pager = turning && (fuelTurn || shown.length > 0) ? '<div class="pager" aria-hidden="true">' + Array.apply(null, Array(pages)).map(function(_, i){ return '<i class="' + (i < cur ? 'done' : i === cur ? 'now' : '') + '"><i></i></i>'; }).join('') + '</div>' : '';
  if (fuelTurn) setAnn(fuelBoardHTML(fb) + pager); else setAnn(shown.length ? shown.map(function(a){ return announcementCard(a, now, { level: L }); }).join('') + pager : '');
  /* how many there are: on the map's bottom line, level with the key (the column itself is full of cards) */
  var many = !fuelTurn && W.announcements && pool.length > 2;
  setRegion('mapcount', many ? '<b>' + pool.length + '</b> announcements · taking turns' : '');
  show('ann', fuelTurn || (W.announcements && shown.length > 0));
  /* the time left on this page: a thin line along the top of the first card, like the one in the town box. Only
     while the column will change (more cards waiting, fuel prices taking a turn, or the tour moving on). */
  setPageBar({ ms: ANN_PAGE_MS, into: into, key: (tnow ? tnow.key : '') + ':' + Math.floor((now - into) / 1000) });

  if (LIVE.geo){
    var sat = s.live.mapStyle === 'satellite';
    if (use3D()){
      /* the 3D terrain: built once, then only told what changed; it glides to the tour's town by itself */
      if (!LIVE.t3){ var box = document.getElementById('map'); box.innerHTML = ''; LIVE.mapSvg = null; LIVE.t3 = Terrain3D.create(box, { towns: LIVE.geo.towns, orbit: true, seeThrough: true, intro: location.search.indexOf('preview') < 0, preview: location.search.indexOf('preview') >= 0, lite: /[?&]lite=1/.test(location.search) ? true : /[?&]lite=0/.test(location.search) ? false : undefined }); if (LIVE.insets) LIVE.t3.inset(LIVE.insets[0], LIVE.insets[1]); }
      LIVE.t3.set({ scene: LIVE.scene, night: isNight(now), spotlight: target, marked: marked, fills: areaFills(s, now), satellite: sat, signal: s.live.signal || 0, heat: L.fill });
      LIVE.t3.fly(target);
    } else drawMap(mapSVG(LIVE.geo.towns, LIVE.geo.neighbors, { heatLevel: L.level, spotlight: target, lift: target, marked: marked, labels: 'full', satellite: sat }));
    document.querySelector('.map-panel').classList.toggle('sat-on', sat);
    var kinds = {}; Object.keys(marked).forEach(function(id){ kinds[marked[id]] = 1; });
    /* schedules coming within a day show striped on the map: they get their own entry in the key */
    areaFills(s, now).forEach(function(f){ if (f.soon && !kinds[f.kind]) kinds['soon-' + f.kind] = 1; });
    Object.keys(wideKinds).forEach(function(k){ if (!kinds[k]) kinds['wide-' + k] = 1; });
    var rank = function(k){ var p = /^(soon|wide)-/.test(k) ? k.slice(5) : k, r = KIND_RANK[p] == null ? 9 : KIND_RANK[p]; return r + (k.indexOf('soon-') === 0 ? 0.5 : k.indexOf('wide-') === 0 ? 0.25 : 0); };   // class suspension is rank 0, so not "|| 9"
    setLegend(Object.keys(kinds).sort(function(a, b){ return rank(a) - rank(b); }));
    /* the satellite and OpenStreetMap licences ask for these credits (the rest are in the README) */
    setRegion('attrib', (sat ? 'Satellite: Sentinel-2 cloudless by EOX · ' : '') + 'Roads © OpenStreetMap contributors');
    if (!LIVE.t3 && target !== LIVE.camTarget){ LIVE.camTarget = target; aimCamera(target); }
    LIVE.lights = LIVE.t3 ? [] : mapLights('#map');   // the 3D map draws its own lights on the ground   // measured once a second, not every frame
  }

  var b = s.live.breaking || {};
  var bk = b.kind || 'general';
  setRegion('breaking', '<span class="bk">' + ic(bk === 'typhoon' ? 'typhoon' : KIND_ICON[bk] || 'general') + '<span>' + esc(bk === 'typhoon' ? 'TYPHOON' : (KIND_LABEL[bk] || 'Announcement').toUpperCase()) + '</span></span><span>' + esc(b.text || '') + '</span>');
  var brk = document.getElementById('breaking'); brk.classList.toggle('typhoon', bk === 'typhoon');
  show('breaking', W.breaking && !!b.text);

  var lines = tickerLines(s, now);   // built from what is on, plus any lines staff typed
  var text = lines.map(esc).join('<em>●</em>');
  if (text !== LIVE.tickerText){
    LIVE.tickerText = text;
    var track = document.getElementById('track');
    track.innerHTML = '<span>' + text + '<em>●</em></span><span aria-hidden="true">' + text + '<em>●</em></span>';
    var w = track.firstChild.getBoundingClientRect().width || 2000;
    track.style.setProperty('--dur', Math.max(20, w / 80) + 's');   // about 80 px a second
  }
  setRegion('tickbadge', esc(fmtTime(now)));
  show('ticker', W.ticker && lines.length > 0);
  layoutStage(W.heat || !!tipsHtml, fuelTurn || (W.announcements && shown.length > 0), W.ticker && lines.length > 0, W.breaking && !!b.text, s.live.bannerPos === 'below');
}

/* Whatever is switched off gives its room to the map: the side columns and the ticker row close up
   (the change glides over 0.6 s), so the screen never shows an empty gap. */
function layoutStage(left, right, ticker, banner, below){
  var st = document.getElementById('stage'); if (!st) return;
  var key = [left, right, ticker, banner, below].join(); if (key === LIVE.layout) return; LIVE.layout = key;
  /* the banner has its own row, above or below the ticker; the row opens and closes smoothly */
  st.classList.toggle('bn-below', !!below);
  st.style.setProperty('--bn', banner ? '72px' : '0px');
  st.style.setProperty('--lw', left ? '460px' : '0px'); st.style.setProperty('--gl', left ? '32px' : '0px');
  st.style.setProperty('--rw', right ? '460px' : '0px'); st.style.setProperty('--gr', right ? '32px' : '0px');
  st.style.setProperty('--tk', ticker ? '72px' : '0px');
  LIVE.insets = [44 + (left ? 460 + 32 : 0), 44 + (right ? 460 + 32 : 0)];   // stage px covered on each side (padding + column + gap)
  if (LIVE.t3) LIVE.t3.inset(LIVE.insets[0], LIVE.insets[1]);
}

/* The camera is built once; only the map inside it is redrawn, so a change mid-flight never makes it jump. */
function drawMap(svg){
  var box = document.getElementById('map'); if (!box) return;
  if (!box.querySelector('.cam')){ box.innerHTML = camHTML(''); LIVE.mapSvg = null; }
  if (svg !== LIVE.mapSvg){ box.querySelector('.plane').innerHTML = svg; LIVE.mapSvg = svg; }
}
/* the camera glides to the tour's town (or back to the whole province). The camera is never rebuilt, so a new
   target mid-glide simply retargets. With Reduce motion it doesn't move: the town is lifted and the cards change. */
function aimCamera(id){
  if (lessMotion()) return;
  LIVE.boxes = LIVE.boxes || townBoxes(LIVE.geo.towns);
  setCamera(document.querySelector('#map .cam'), LIVE.boxes, id, { tilt: 30, fill: 0.8 });
}

/* The announcement column: when its cards change, the old ones slide out (300 ms) before the new ones rise in,
   so nothing blinks. */
/* the line is kept apart from the cards' HTML (it changes every second) and put back on the first card whenever
   the cards are redrawn; a new page starts it from empty */
function setPageBar(p){
  var pg = document.querySelector('#ann .pager:not(.leaving)'); if (!pg || pg.dataset.k === p.key) return;
  pg.dataset.k = p.key;
  pg.style.setProperty('--pg-ms', p.ms + 'ms'); pg.style.setProperty('--pg-into', '-' + Math.round(p.into) + 'ms');
}
function setAnn(html){
  if (LIVE.annHtml === html) return;
  LIVE.annHtml = html;
  var col = document.getElementById('ann'); if (!col) return;
  var old = col.querySelectorAll('.card,.ann-town,.pages,.pager');
  /* the same cards with something changed inside (an edit, a status): swap just those cards, in place,
     with the UPDATED glow, so the column never blinks */
  var tmp = document.createElement('div'); tmp.innerHTML = html;
  var keys = function(root){ return Array.prototype.map.call(root.children, function(c){ return c.getAttribute('data-id') || c.className.replace(/ (leaving|stay)/g, '') + (c.classList.contains('ann-town') ? c.textContent : ''); }).join('|'); };
  if (old.length && !col.querySelector('.leaving') && keys(col) === keys(tmp)){
    Array.prototype.forEach.call(tmp.children, function(n, i){ var o = col.children[i]; n.classList.add('stay'); if (o && o.innerHTML !== n.innerHTML) o.replaceWith(n.cloneNode(true)); });
    return;
  }
  if (!old.length || lessMotion()){ col.innerHTML = html; return; }
  old.forEach(function(c){ c.classList.add('leaving'); });
  clearTimeout(LIVE.annT); LIVE.annT = setTimeout(function(){ col.innerHTML = LIVE.annHtml; }, 320);
}

/* the map key, kept in step with the markers: a new type fades in where it belongs, an ended one fades out,
   and the rest slide over to make room (measured before and after, then moved with transform: no jumping) */
function setLegend(keys){
  var box = document.getElementById('legend'); if (!box) return;
  var sig = keys.map(function(k){ return k + ':' + keyLabel(k); }).join('|'); if (box._sig === sig) return;
  var animate = box._sig !== undefined && !lessMotion(); box._sig = sig;
  var have = {}, before = {}, base = box.getBoundingClientRect();
  Array.prototype.forEach.call(box.children, function(c){ if (c.classList.contains('lg-out')) return; have[c.dataset.k] = c; var r = c.getBoundingClientRect(); before[c.dataset.k] = [r.left, r.top]; });
  /* leaving: taken out of the row at once (so the rest can move), fading where it was */
  Object.keys(have).forEach(function(k){
    if (keys.indexOf(k) >= 0) return;
    var c = have[k]; delete have[k];
    if (!animate){ c.remove(); return; }
    c.style.left = (before[k][0] - base.left) + 'px'; c.style.top = (before[k][1] - base.top) + 'px'; c.classList.add('lg-out');
    setTimeout(function(){ c.remove(); }, 320);
  });
  /* staying and arriving, in rank order */
  keys.forEach(function(k){
    var c = have[k];
    if (!c){ c = document.createElement('span'); c.dataset.k = k; c.innerHTML = '<i class="lg-ann ' + (k.indexOf('soon-') === 0 ? 'k-' + k.slice(5) + ' soon' : k.indexOf('wide-') === 0 ? 'k-' + k.slice(5) + ' wide' : 'k-' + k) + '"></i><b></b>'; if (animate) c.classList.add('lg-in'); }
    c.querySelector('b').textContent = keyLabel(k);
    box.appendChild(c);
  });
  if (!animate) return;
  Object.keys(have).forEach(function(k){
    var c = have[k], r = c.getBoundingClientRect(), dx = before[k][0] - r.left, dy = before[k][1] - r.top; if (!dx && !dy) return;
    c.style.transition = 'none'; c.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    void c.offsetWidth;
    c.style.transition = 'transform .5s cubic-bezier(.22,1,.36,1)'; c.style.transform = '';
  });
}

/* a changed heat value counts up or down to the new number (600 ms), so the change is noticed */
function countTo(v){
  var prev = LIVE.heatShown; LIVE.heatShown = v;
  var el = document.querySelector('#heat .big'); if (!el || v == null || prev == null || prev === v || lessMotion()) return;
  var node = el.firstChild, t0 = performance.now(), from = prev;
  (function step(t){
    var k = Math.min(1, (t - t0) / 600), e = 1 - Math.pow(1 - k, 3);
    if (el.firstChild !== node) return;   // the card was redrawn meanwhile: it already shows the new value
    node.nodeValue = String(Math.round(from + (v - from) * e));
    if (k < 1) requestAnimationFrame(step);
  })(t0);
}

/* the 1920×1080 stage, scaled to fit the window (OBS sets the window to 1920×1080) */
function fitStage(){ var s = Math.min(innerWidth / 1920, innerHeight / 1080); document.getElementById('stage').style.transform = 'translate(-50%,-50%) scale(' + s + ')'; }

function getGeo(){ loadGeo().then(function(g){ LIVE.geo = g; renderLive(); }, function(){ setTimeout(getGeo, 10000); }); }

if (document.getElementById('stage')){
  fitStage(); addEventListener('resize', fitStage);
  /* the editor button shows while the mouse moves, then hides after 3 s */
  var hint = document.getElementById('edit-hint'), hintT = 0;
  if (hint){ hint.insertAdjacentHTML('afterbegin', ic('gear')); addEventListener('mousemove', function(){ hint.classList.add('on'); clearTimeout(hintT); hintT = setTimeout(function(){ if (!hint.matches(':hover,:focus-visible')) hint.classList.remove('on'); }, 3000); }); hint.addEventListener('focus', function(){ hint.classList.add('on'); }); }
  getGeo();
  document.addEventListener('terrain3d-ready', function(){ if (LIVE.geo) renderLive(); });   // the 3D map arrived after the flat one: switch over
  startWeather(function(){ return document.getElementById('wx'); }, function(){ return LIVE.scene; }, function(){ return LIVE.lights; },
    { seaOf: function(){ return document.getElementById('sea'); }, seaAlways: true, birds: true, signal: function(){ return LIVE.state ? LIVE.state.live.signal || 0 : 0; } });
  connect({ live: true, onState: function(s){ LIVE.state = s; renderLive(); } });
  setInterval(renderLive, 1000);
}
