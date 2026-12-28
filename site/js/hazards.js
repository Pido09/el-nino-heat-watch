/* Bantayog Watch · hazards.js · the Hazards & Exposure tab (#hazards), loaded after map.js and before admin.js.
   Shows the 4 PDRRMO/NAMRIA hazard overlays (Flood, Rain-Induced Landslide, Liquefaction, Tsunami), lifeline roads,
   and Critical Point Facilities (CPF) in both 2D and 3D, with ranked municipality and barangay exposure tables. */

var HZ_STATE = { layer: 'flood', lifelines: false, cpf: false, view3d: false, sat: false, town: '', bgy: '', sort: 'high', q: '', data: null, loading: null, t3: null, places: null, placesLoading: null, filtered: [] };

function loadHazards(){
  if (HZ_STATE.data) return Promise.resolve(HZ_STATE.data);
  if (!HZ_STATE.loading) HZ_STATE.loading = fetch('data/hazards.json?v=' + APP_VER).then(function(r){ return r.json(); }).then(function(d){ HZ_STATE.data = d; return d; }).catch(function(){ return null; });
  return HZ_STATE.loading;
}
function loadHzPlaces(){
  if (HZ_STATE.places) return Promise.resolve(HZ_STATE.places);
  if (!HZ_STATE.placesLoading) HZ_STATE.placesLoading = fetch('data/places.json?v=' + APP_VER).then(function(r){ return r.json(); }).then(function(d){ HZ_STATE.places = d; return d; }).catch(function(){ return null; });
  return HZ_STATE.placesLoading;
}
function hzBgyRings(townId, bgyName){
  if (!townId || !bgyName || !HZ_STATE.places) return null;
  var t = townById(townId); if (!t) return null;
  var q = HZ_STATE.places.q || 1, key = normBgy(bgyName), found = null;
  (HZ_STATE.places.bgy || []).forEach(function(b){
    if (found || b.m !== t.psgc || normBgy(b.n) !== key) return;
    found = b.p.map(function(f){
      var out = [], x = 0, y = 0;
      for (var i = 0; i < f.length; i += 2){ x += f[i]; y += f[i + 1]; out.push([x / q, y / q]); }
      return out;
    });
  });
  return found;
}
function hzStat(obj, layer){
  if (!obj) return { exposed: 0, high: 0, score: 0 };
  if (layer && obj[layer]) return obj[layer];
  var maxE = 0, maxH = 0, sumS = 0;
  HAZARD_IDS.forEach(function(k){ var x = obj[k]; if (!x) return; if (x.exposed > maxE) maxE = x.exposed; if (x.high > maxH) maxH = x.high; sumS += x.score; });
  return { exposed: maxE, high: maxH, score: Math.round(sumS * 10) / 10 };
}
function viewHazards(s){
  var h = HZ_STATE, m = h.layer ? HAZARD_META[h.layer] : null;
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
/* the overlay pictures are fetched once, so the first switch to each layer is not a blank moment */
function preloadHazards(){
  if (HZ_STATE.pre) return; HZ_STATE.pre = HAZARD_IDS.concat(['lifelines', 'cpf']).map(function(k){ var im = new Image(); im.src = 'data/hazard-' + k + '.png?v=' + APP_VER; return im; });
}
/* 2D: the new map waits until its pictures are decoded, then fades in over the old one (no blank moment between layers).
   A newer change cancels an older one still waiting. */
function hzSwap2D(box, html){
  var old = box.querySelector('svg.map-svg');
  if (!old || lessMotion()){ box.innerHTML = html; return; }
  var h = HZ_STATE, token = h.swap = (h.swap || 0) + 1, v = '.png?v=' + APP_VER;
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
  var h = HZ_STATE;
  if (h.bgy && !h.places) loadHzPlaces().then(function(){ if (document.getElementById('hz-map')) drawHazardView(); });
  loadGeo().then(function(g){
    if (!document.getElementById('hz-map')) return;
    if (h.view3d && !window.Terrain3D) load3D().then(function(){ if (window.Terrain3D && document.getElementById('hz-map')) drawHazardView(); });   // the flat map shows until 3D arrives
    var fills = h.town && h.bgy ? [{ town: h.town, kind: 'program', mode: 'some', in: [h.bgy], part: [], out: [] }] : [];
    if (h.view3d && use3D()){
      if (!h.t3 || !box.contains(h.t3.el)){
        if (h.t3){ h.t3.destroy(); h.t3 = null; }
        box.innerHTML = '';
        h.t3 = Terrain3D.create(box, { towns: g.towns, orbit: true, seeThrough: false, intro: false, satellite: h.sat, hazard: h.layer, lifelines: h.lifelines, cpf: h.cpf });
      }
      h.t3.set({ satellite: h.sat, hazard: h.layer, lifelines: h.lifelines, cpf: h.cpf, fills: fills, spotlight: h.town || null, heat: '#5BD077', scene: 'clear-hot', night: false, signal: 0 });
      h.t3.fly(h.town || null);
    } else {
      if (h.t3){ h.t3.destroy(); h.t3 = null; }
      var sel = {}; if (h.town) sel[h.town] = true;
      hzSwap2D(box, mapSVG(g.towns, g.neighbors, { hazard: h.layer, lifelines: h.lifelines, cpf: h.cpf, satellite: h.sat, spotlight: h.town || null, selected: sel, bgyHighlight: hzBgyRings(h.town, h.bgy), labels: 'full', interactive: true }));
    }
  }, function(){ box.innerHTML = '<p class="hint">Map data unavailable.</p>'; });
  loadHazards().then(renderHazardTables);
}
function renderHazardTables(d){
  var wrap = document.getElementById('hz-tables'); if (!wrap) return;
  if (!d){ wrap.innerHTML = '<div class="lb">Disaster-prone municipalities & barangays</div><p class="hint">Exposure data unavailable.</p>'; return; }
  var h = HZ_STATE, layer = h.layer, metricLabel = layer ? HAZARD_META[layer].short + ' exposed' : 'Peak hazard exposed';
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
  }).sort(function(a, b){
    if (h.sort === 'exposed') return b.exposed - a.exposed || b.high - a.high;
    if (h.sort === 'cpf') return b.cpf - a.cpf || b.cpfTot - a.cpfTot || b.high - a.high;
    return layer ? (b.high - a.high || b.exposed - a.exposed) : (b.score - a.score);
  });
  h.filtered = bgys;
  var rows = bgys.slice(0, 60).map(function(b){
    var tn = townById(b.town).name, on = h.town === b.town && h.bgy === b.name;
    var badges = HAZARD_IDS.map(function(k){
      var v = b.hazards[k] ? b.hazards[k].exposed : 0;
      return v >= 10 ? '<span class="hz-pill hz-' + k + '">' + esc(HAZARD_META[k].short) + ' ' + Math.round(v) + '%</span>' : '';
    }).filter(Boolean).join('') || '<span class="hint">Minimal</span>';
    var cpfCell = b.cpfTot ? (layer ? b.cpf + '/' + b.cpfTot : String(b.cpfTot)) : '—';
    return '<tr class="hz-row' + (on ? ' on' : '') + '" data-act="hzBgy" data-town="' + esc(b.town) + '" data-bgy="' + esc(b.name) + '" tabindex="0">' +
      '<td><b>' + esc(b.name) + '</b></td><td>' + esc(tn) + '</td><td class="num">' + b.exposed.toFixed(1) + '%</td><td class="num">' + b.high.toFixed(1) + '%</td><td class="num">' + cpfCell + '</td><td class="hz-pills">' + badges + '</td></tr>';
  }).join('');
  var sortBtn = function(col, lbl){
    var on = h.sort === col;
    return '<button type="button" class="hz-sort' + (on ? ' on' : '') + '" data-act="hzSort" data-col="' + col + '" aria-sort="' + (on ? 'descending' : 'none') + '">' + esc(lbl) + (on ? ' ▼' : '') + '</button>';
  };
  var parts = {
    'hz-title': 'Municipalities prone to ' + esc(layer ? HAZARD_META[layer].name.toLowerCase() : 'disasters'),
    'hz-towns': townCards,
    'hz-bgy-lb': 'Barangays (' + bgys.length + (bgys.length > 60 ? ', top 60 shown' : '') + ')',
    'hz-all': (h.town ? '<button type="button" class="btn ghost" data-act="hzTown" data-id="">All towns</button>' : '') +
      (bgys.length ? '<button type="button" class="btn ghost" data-act="hzCopy">' + ic('copy') + 'Copy advisory list</button>' : ''),
    'hz-metric': sortBtn('exposed', metricLabel),
    'hz-high-th': sortBtn('high', 'High / Very High'),
    'hz-cpf-th': sortBtn('cpf', 'CPF'),
    'hz-rows': rows || '<tr><td colspan="6" class="hint">No matching barangays.</td></tr>'
  };
  if (!wrap.querySelector('#hz-q')){
    wrap.innerHTML = '<div class="lb" id="hz-title"></div>' +
      '<p class="hint">Click a municipality or barangay row to focus and highlight it on the map. Bar shows total % exposed (bright = high / very high).</p>' +
      '<div class="hz-towns" id="hz-towns"></div>' +
      '<div class="hz-bgy-head"><div class="lb" id="hz-bgy-lb" aria-live="polite"></div>' +
        '<div class="hz-filters"><span id="hz-all"></span>' +
          '<input type="search" id="hz-q" placeholder="Filter barangay or town…" aria-label="Filter barangays by barangay or town name" value="' + esc(h.q) + '">' +
        '</div></div>' +
      '<div class="hz-tbl-wrap"><table class="hz-tbl"><thead><tr><th>Barangay</th><th>Municipality</th><th id="hz-metric"></th><th id="hz-high-th"></th><th id="hz-cpf-th"></th><th>Notable hazards (≥10%)</th></tr></thead><tbody id="hz-rows"></tbody></table></div>';
  }
  Object.keys(parts).forEach(function(id){ var el = document.getElementById(id); if (el && el.innerHTML !== parts[id]) el.innerHTML = parts[id]; });
}
function hzAdvisoryText(){
  var h = HZ_STATE, list = (h.filtered || []).filter(function(b){ return b.exposed > 0; }).slice(0, 15);
  var hzName = h.layer ? HAZARD_META[h.layer].name : 'Multi-hazard';
  var scope = h.town ? townById(h.town).name : 'Camarines Norte';
  if (!list.length) return hzName + ' exposure — ' + scope + ': no exposed barangays in filter.';
  var items = list.map(function(b){
    var pct = Math.round(b.high > 0 ? b.high : b.exposed);
    var tag = b.high > 0 ? '% high/very high' : '% exposed';
    return (h.town ? b.name : b.name + ' (' + townById(b.town).name + ')') + ' — ' + pct + tag + (b.cpf ? ', ' + b.cpf + ' CPF' : '');
  });
  return hzName + ' exposure — ' + scope + ' (top ' + items.length + ' barangays):\n• ' + items.join('\n• ');
}
function hzClick(act, b, id){
  if (act === 'hzLayer'){ HZ_STATE.layer = b.getAttribute('data-v'); hzRefresh(); return true; }
  if (act === 'hzView'){ HZ_STATE.view3d = b.getAttribute('data-v') === '3d'; hzRefresh(); return true; }
  if (act === 'hzSat'){ HZ_STATE.sat = b.getAttribute('data-v') === '1'; hzRefresh(); return true; }
  if (act === 'hzLife'){ HZ_STATE.lifelines = b.checked; hzRefresh(); return true; }
  if (act === 'hzCpf'){ HZ_STATE.cpf = b.checked; hzRefresh(); return true; }
  if (act === 'hzTown'){ HZ_STATE.town = HZ_STATE.town === id ? '' : id; HZ_STATE.bgy = ''; drawHazardView(); return true; }
  if (act === 'hzBgy'){
    var bt = b.getAttribute('data-town'), bn = b.getAttribute('data-bgy');
    if (HZ_STATE.town === bt && HZ_STATE.bgy === bn){ HZ_STATE.bgy = ''; }
    else { HZ_STATE.town = bt; HZ_STATE.bgy = bn; }
    drawHazardView(); return true;
  }
  if (act === 'hzSort'){ HZ_STATE.sort = b.getAttribute('data-col') || 'high'; if (HZ_STATE.data) renderHazardTables(HZ_STATE.data); return true; }
  if (act === 'hzCopy'){
    var txt = hzAdvisoryText();
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(function(){ toast('Copied advisory list'); }, function(){ toast('Could not copy to clipboard'); });
    else toast('Clipboard unavailable');
    return true;
  }
  return false;
}
