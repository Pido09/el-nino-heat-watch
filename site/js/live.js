/* Heat Watch · live.js · the broadcast screen (/live), loaded by OBS as a 1920×1080 browser source.
   It follows the live link and redraws only the parts that changed. It never shows a spinner, an error,
   or its connection state: if the link drops it keeps the last good data and catches up quietly. */

/* which announcements are on screen now: 2 at a time, turning every 8 s */
function pageAnnouncements(list, now, perPage, everyMs){
  perPage = perPage || 2; everyMs = everyMs || 8000;
  if (list.length <= perPage) return list.slice();
  var pages = Math.ceil(list.length / perPage), p = Math.floor(now / everyMs) % pages;
  return list.slice(p * perPage, p * perPage + perPage);
}
/* the weather scene: the team's choice, or (on Auto) extreme heat from Danger up */
function sceneFor(state, level){
  var s = (state.live && state.live.scene) || 'auto';
  if (s !== 'auto') return s;
  return level >= 3 ? 'extreme-heat' : 'clear-hot';
}

var LIVE = { state: null, geo: null, last: {}, tickerText: '' };

/* set a region's HTML only when it changed, so nothing flickers */
function setRegion(id, html){
  if (LIVE.last[id] === html) return;
  LIVE.last[id] = html;
  var el = document.getElementById(id); if (el) el.innerHTML = html;
}
function show(id, on){ var el = document.getElementById(id); if (el) el.classList.toggle('off', !on); }

function renderLive(){
  var s = LIVE.state; if (!s) return;
  var now = serverNow(), hs = heatStatus(s, now), L = hs.level, W = s.live.widgets, stage = document.getElementById('stage');
  stage.style.setProperty('--heat', L.level ? L.fill : '#8FA699');
  stage.style.setProperty('--heat-ink', L.ink);
  var scene = sceneFor(s, L.level);
  stage.classList.toggle('scene-extreme-heat', scene === 'extreme-heat');
  stage.classList.toggle('scene-clear-hot', scene === 'clear-hot');

  setRegion('office', esc(s.settings.office));
  setRegion('clock', esc(fmtDate(now)) + ' · ' + esc(fmtTime(now)));
  show('clock', W.clock); show('onair', !!s.live.onAir); show('logo', W.bug);

  setRegion('heat', heatCard(s, now)); show('heat', W.heat);
  countTo(hs.shown ? hs.shown.value : null);
  setRegion('next', '<div class="lb">Next PAGASA update</div><div class="next num">' + esc(fmtTime(hs.next)) + '</div><div class="sub num">in ' + esc(fmtCountdown(hs.next - now)) + '</div>');
  show('next', W.next);

  var active = activeAnnouncements(s, now), marked = {};
  active.forEach(function(a){ if (announcementStatus(a, now) === 'in-effect') (a.towns === 'all' ? TOWNS.map(function(t){ return t.id; }) : a.towns).forEach(function(id){ marked[id] = true; }); });
  var shown = pageAnnouncements(active, now, 2, 8000)   /* keeps turning with Reduce motion too: it changes content, it is not decoration */;
  setRegion('ann', shown.length ? shown.map(function(a){ return announcementCard(a, now, { level: L }); }).join('') +
    (active.length > 2 ? '<div class="pages num">' + active.length + ' announcements</div>' : '') : '');
  show('ann', W.announcements && shown.length > 0);

  if (LIVE.geo){
    var spotChanged = LIVE.spot !== undefined && LIVE.spot !== s.live.spotlight;
    setRegion('map', camHTML(mapSVG(LIVE.geo.towns, LIVE.geo.neighbors, { heatLevel: L.level, spotlight: s.live.spotlight, lift: LIVE.flying ? s.live.spotlight : null, marked: marked, labels: 'full' })));
    LIVE.spot = s.live.spotlight;
    if (spotChanged) flyTo(s.live.spotlight);
  }

  var b = s.live.breaking || {};
  setRegion('breaking', esc(b.text || ''));
  var brk = document.getElementById('breaking'); brk.classList.toggle('hazard', b.family === 'hazard');
  show('breaking', W.breaking && !!b.text);

  var lines = (s.live.ticker || []).concat(s.settings.tips[L.level] || []);
  var text = lines.map(esc).join('<em>●</em>');
  if (text !== LIVE.tickerText){
    LIVE.tickerText = text;
    setRegion('tickbadge', L.level ? L.level + ' · ' + esc(L.name.toUpperCase()) : 'HEAT WATCH');
    var track = document.getElementById('track');
    track.innerHTML = '<span>' + text + '<em>●</em></span><span aria-hidden="true">' + text + '<em>●</em></span>';
    var w = track.firstChild.getBoundingClientRect().width || 2000;
    track.style.setProperty('--dur', Math.max(20, w / 80) + 's');   // about 80 px a second
  }
  show('ticker', W.ticker && lines.length > 0);
}

/* the camera glides to a new spotlight town, holds for 6 s, then glides back to the whole province */
function flyTo(id){
  if (lessMotion()) return;
  LIVE.boxes = LIVE.boxes || townBoxes(LIVE.geo.towns);
  LIVE.flying = true; LIVE.last.map = null; renderLive();
  var cam = document.querySelector('#map .cam');
  setCamera(cam, LIVE.boxes, id, { tilt: 26, fill: 0.45 });
  clearTimeout(LIVE.flyT); LIVE.flyT = setTimeout(function(){ setCamera(document.querySelector('#map .cam'), LIVE.boxes, null); setTimeout(function(){ LIVE.flying = false; LIVE.last.map = null; renderLive(); }, 750); }, 6000);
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
  getGeo();
  connect({ live: true, onState: function(s){ LIVE.state = s; renderLive(); } });
  setInterval(renderLive, 1000);
}
