/* Bantayog Watch · public.js · the public site (/), phone first.
   Home: province-wide notices, the heat reading with tips, the map and the list of towns.
   Town pages (#town/labo): the heat reading, that town's announcements and a Share button.
   It checks for new data every 60 s and when the tab comes back into view. */

/* which page a link points to */
function route(hash){
  var m = /^#town\/([a-z-]+)$/.exec(hash || '');
  return m && townById(m[1]) ? { page: 'town', id: m[1] } : { page: 'home' };
}
/* announcements in effect or coming up, per town (All towns counts for every town) */
function townCounts(state, now){
  var out = {}; TOWNS.forEach(function(t){ out[t.id] = 0; });
  (state.announcements || []).forEach(function(a){
    var st = announcementStatus(a, now); if (st !== 'in-effect' && st !== 'upcoming') return;
    (a.towns === 'all' ? TOWNS.map(function(t){ return t.id; }) : a.towns).forEach(function(id){ if (id in out) out[id]++; });
  });
  return out;
}

var PUB = { state: null, geo: null, last: '', route: null };
function plural(n, one, many){ return n + ' ' + (n === 1 ? one : many); }

function nextLine(s, now){ var hs = heatStatus(s, now); return '<p class="next-line num">Next PAGASA update: <b>' + esc(fmtTime(hs.next)) + '</b> · in ' + esc(fmtCountdown(hs.next - now)) + '</p>'; }
function provinceBanner(s, now){
  var all = activeAnnouncements(s, now).filter(function(a){ return a.towns === 'all' && announcementStatus(a, now) === 'in-effect'; });
  return all.map(function(a){ return '<div class="prov-notice" role="status">' + ic(KIND_ICON[a.kind]) + '<span><b>' + esc(KIND_LABEL[a.kind]) + ', all towns:</b> ' + esc(a.title) + '</span></div>'; }).join('');
}
/* small icons of the types of announcement a town has (class, water, power…) */
function kindsFor(s, now, id){ var seen = {}; return activeAnnouncements(s, now, id).filter(function(a){ var st = announcementStatus(a, now); if (st === 'all-clear' || seen[a.kind]) return false; seen[a.kind] = 1; return true; }).map(function(a){ return ic(KIND_ICON[a.kind]); }).join(''); }

/* Simple or Satellite, remembered on this phone */
function mapToggle(){ return '<div class="map-toggle" role="group" aria-label="Map style"><button type="button" data-act="mapStyle" data-v="simple" aria-pressed="' + !PUB.sat + '">Simple</button><button type="button" data-act="mapStyle" data-v="satellite" aria-pressed="' + !!PUB.sat + '">Satellite</button></div>'; }
function mapCredit(){ return (PUB.sat ? 'NAMRIA / PSA · Sentinel-2 cloudless by EOX (Copernicus 2016)' : 'Boundaries: NAMRIA / PSA') + (use3D() ? ' · Terrain: SRTM via AWS Terrain Tiles' : ''); }

/* the towns with an announcement on, and the type of the first one (for the icon on the map) */
function markedTowns(s, now){ var marked = {}; activeAnnouncements(s, now).forEach(function(a){ if (announcementStatus(a, now) === 'all-clear') return; (a.towns === 'all' ? TOWNS.map(function(t){ return t.id; }) : a.towns).forEach(function(id){ if (!marked[id]) marked[id] = a.kind; }); }); return marked; }
function homePage(s, now){
  var L = heatStatus(s, now).level, counts = townCounts(s, now), marked = markedTowns(s, now);
  return provinceBanner(s, now) +
    '<div class="pub-grid"><section class="pn heat-card">' + heatCard(s, now) + nextLine(s, now) + '</section>' +
    '<section class="pn map-box pub-map' + (PUB.sat ? ' sat-on' : '') + '" aria-labelledby="map-h"><h2 class="lb" id="map-h">Tap your town</h2><canvas class="sea" id="sea" aria-hidden="true"></canvas><div class="map-slot" id="map">' +
      (PUB.geo && !use3D() ? camHTML(mapSVG(PUB.geo.towns, PUB.geo.neighbors, { heatLevel: L.level, spotlight: PUB.from || null, lift: PUB.from || null, marked: marked, labels: 'short', interactive: true, satellite: PUB.sat })) : '') +
      '</div><canvas class="wx" id="wx" aria-hidden="true"></canvas>' + mapToggle() + '<div class="attrib">' + mapCredit() + '</div></section></div>' +
    '<section class="pn"><h2 class="lb">Towns</h2><ul class="town-list">' + TOWNS.map(function(t){
      var n = counts[t.id];
      return '<li><a href="#town/' + t.id + '"><span>' + esc(t.name) + '</span>' + (n ? '<span><span class="kinds" aria-hidden="true">' + kindsFor(s, now, t.id) + '</span><span class="count">' + plural(n, 'announcement', 'announcements') + '</span></span>' : '<span class="none">No announcements</span>') + '</a></li>';
    }).join('') + '</ul></section>';
}
function townPage(s, now, id){
  var t = townById(id), L = heatStatus(s, now).level, list = activeAnnouncements(s, now, id);
  return '<a class="back" href="#">' + ic('back') + 'All towns</a>' +
    '<div class="town-head"><h1 tabindex="-1">' + esc(t.name) + '</h1><button type="button" class="btn share" data-act="share">' + ic('share') + 'Share</button></div>' +
    (PUB.geo ? '<section class="pn map-box pub-map town-map' + (PUB.sat ? ' sat-on' : '') + '" aria-label="Map: tap another town to go there, or ' + esc(t.name) + ' again to see the whole province"><canvas class="sea" id="sea" aria-hidden="true"></canvas><div class="map-slot" id="map">' + (use3D() ? '' : camHTML(mapSVG(PUB.geo.towns, PUB.geo.neighbors, { heatLevel: L.level, spotlight: id, lift: id, marked: {}, labels: 'short', interactive: true, satellite: PUB.sat }))) + '</div><canvas class="wx" id="wx" aria-hidden="true"></canvas>' + mapToggle() + '<div class="attrib">' + mapCredit() + '</div></section>' : '') +
    '<div class="pub-grid"><section class="pn heat-card compact">' + heatCard(s, now, { compact: true }) + nextLine(s, now) + '</section>' +
    '<section class="town-anns">' + (list.length ? list.map(function(a){ return announcementCard(a, now, { level: L, links: true, details: true }); }).join('') :
      '<div class="pn empty"><p>No announcements for ' + esc(t.name) + ' right now.</p></div>') + '</section></div>';
}

function renderPub(force){
  var s = PUB.state; if (!s) return;
  var now = serverNow(), r = route(location.hash), changedPage = !PUB.route || PUB.route.page !== r.page || PUB.route.id !== r.id;
  var html = r.page === 'town' ? townPage(s, now, r.id) : homePage(s, now);
  document.getElementById('onair').hidden = !s.live.onAir;
  var scene = sceneFor(s, heatStatus(s, now).level.level, now);
  if (scene !== PUB.scene){ PUB.scene = scene; applyScene(document.documentElement, scene); if (WX) WX.kick(); }
  if (html !== PUB.last || force){ var v = document.getElementById('view'); v.innerHTML = html; PUB.last = html; PUB.lights = null;
    /* one weather loop for the page; it follows the map's newest canvas. Night lights are measured once per redraw. */
    startWeather(function(){ return document.getElementById('wx'); }, function(){ return PUB.scene; }, function(){ if (PUB.t3) return []; if (!PUB.lights) PUB.lights = mapLights('.pub-map'); return PUB.lights; },
      { seaOf: function(){ return document.getElementById('sea'); }, signal: function(){ return (PUB.state.live || {}).signal || 0; } }); if (!PUB.drawnOnce && s){ PUB.drawnOnce = true; staggerIn(v); } }
  attach3D();
  placeCamera(r, changedPage);
  if (changedPage){
    PUB.from = r.page === 'town' ? r.id : null;
    PUB.route = r;
    document.title = r.page === 'town' ? townById(r.id).name + ' · PIO Bantayog Watch' : 'PIO Bantayog Watch · Camarines Norte';
    var h = document.querySelector('#view h1') || document.getElementById('site-title');
    if (h && PUB.started){
      h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true });
      /* the map stays where the eye was: the page scrolls so it lands at the same height on screen (or the top, if it can't) */
      var m = document.querySelector('.pub-map');
      window.scrollTo(0, m && PUB.mapTop != null ? Math.max(0, m.getBoundingClientRect().top + window.scrollY - PUB.mapTop) : 0);
      PUB.mapTop = null;
    }
    PUB.started = true;
  }
}
/* the camera: on a town page it sits on the town; coming back home it starts there and glides out */
/* the 3D map is made once and moved into each new page's map box, so it never reloads and glides between pages */
function attach3D(){
  var slot = document.getElementById('map'); if (!slot || !PUB.geo || !use3D()) return;
  if (!PUB.t3){ PUB.t3el = document.createElement('div'); PUB.t3el.className = 't3-host'; slot.appendChild(PUB.t3el);
    PUB.t3 = Terrain3D.create(PUB.t3el, { towns: PUB.geo.towns, interactive: true, onTown: function(id){ openTown(id); } }); }
  else if (PUB.t3el.parentNode !== slot) slot.appendChild(PUB.t3el);
}
function placeCamera(r, changedPage){
  if (PUB.t3){
    var s = PUB.state, now = serverNow(), id = r.page === 'town' ? r.id : null;
    PUB.t3.set({ scene: PUB.scene, spotlight: id, marked: id ? {} : markedTowns(s, now), satellite: !!PUB.sat, signal: (s.live || {}).signal || 0, heat: heatStatus(s, now).level.fill });
    PUB.t3.fly(id); return;
  }
  var cam = document.querySelector('#map .cam'); if (!cam || !PUB.geo) return;
  PUB.boxes = PUB.boxes || townBoxes(PUB.geo.towns);
  if (r.page === 'town') setCamera(cam, PUB.boxes, r.id, { instant: true, fill: 0.7, tilt: lessMotion() ? 0 : 38 });
  else if (changedPage && PUB.from && !lessMotion()){
    setCamera(cam, PUB.boxes, PUB.from, { instant: true, fill: 0.7 });
    requestAnimationFrame(function(){ requestAnimationFrame(function(){ setCamera(cam, PUB.boxes, null); }); });
  }
}
/* tapping a town: the map tilts and glides in, the town lifts, then its page opens. A second tap retargets. */
var ZOOM_T = null;
function openTown(el){
  var id = typeof el === 'string' ? el : el && el.getAttribute('data-town'); if (!id) return;
  var here = route(location.hash);
  if (here.page === 'town' && here.id === id){ clearTimeout(ZOOM_T); location.hash = '#'; return; }   // the same town again: back to the whole province
  if (PUB.t3){   // the 3D map glides in first, then the town's page opens
    if (lessMotion()){ location.hash = '#town/' + id; return; }
    PUB.t3.set({ spotlight: id, marked: {} }); PUB.t3.fly(id);
    clearTimeout(ZOOM_T); ZOOM_T = setTimeout(function(){ location.hash = '#town/' + id; }, 760); return;
  }
  var cam = document.querySelector('#map .cam');
  if (!cam || lessMotion() || !PUB.geo){ location.hash = '#town/' + id; return; }
  PUB.boxes = PUB.boxes || townBoxes(PUB.geo.towns);
  var svg = cam.querySelector('.plane');
  svg.innerHTML = mapSVG(PUB.geo.towns, PUB.geo.neighbors, { heatLevel: heatStatus(PUB.state, serverNow()).level.level, spotlight: id, lift: id, marked: {}, labels: 'short', interactive: true, satellite: PUB.sat });
  setCamera(cam, PUB.boxes, id, { fill: 0.7 });
  clearTimeout(ZOOM_T); ZOOM_T = setTimeout(function(){ location.hash = '#town/' + id; }, 760);
}

if (document.getElementById('view')){
  document.addEventListener('click', function(ev){
    var town = ev.target.closest('[data-town]'); if (town){ openTown(town); return; }
    var ms = ev.target.closest('[data-act="mapStyle"]');
    if (ms){ PUB.sat = ms.getAttribute('data-v') === 'satellite'; try { localStorage.setItem('hw_map', PUB.sat ? 'satellite' : 'simple'); } catch (e) {} renderPub(true); return; }
    var b = ev.target.closest('[data-act="share"]'); if (!b) return;
    var url = location.href, title = document.title;
    if (navigator.share) navigator.share({ title: title, url: url }).catch(function(){});
    else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function(){ b.lastChild.textContent = 'Link copied'; });
  });
  document.addEventListener('keydown', function(ev){ if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.hasAttribute && ev.target.hasAttribute('data-town')){ ev.preventDefault(); openTown(ev.target); } });
  addEventListener('hashchange', function(){ var m = document.querySelector('.pub-map'); PUB.mapTop = m ? m.getBoundingClientRect().top : null; softSwap(function(){ renderPub(true); }); });
  try { PUB.sat = localStorage.getItem('hw_map') === 'satellite'; } catch (e) {}
  /* header buttons get their icons; staff who are signed in see "Open editor" instead of "Staff sign in" */
  document.getElementById('go-live').insertAdjacentHTML('afterbegin', ic('radio'));
  var ga = document.getElementById('go-admin'); ga.insertAdjacentHTML('afterbegin', ic('lock'));
  fetch('/api/admin/whoami').then(function(r){ return r.ok ? r.json() : null; }).then(function(w){ if (w && w.name){ ga.innerHTML = ic('gear') + '<span class="hide-sm">Open editor</span><span class="show-sm">Editor</span>'; ga.title = 'Signed in as ' + w.name; } }).catch(function(){});
  loadGeo().then(function(g){ PUB.geo = g; renderPub(true); }, function(){});
  document.addEventListener('terrain3d-ready', function(){ if (PUB.geo) renderPub(true); });   // the 3D map arrived after the flat one: switch over
  connect({ live: false, onState: function(s){ PUB.state = s; renderPub(); } });
  setInterval(function(){ renderPub(); }, 30000);   // keeps the countdown fresh
}
