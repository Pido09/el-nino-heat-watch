/* Bantayog Watch · map.js · the map of Camarines Norte, drawn as plain SVG from site/data/*.geojson.
   Same drawing as the approved mockup (docs/mockups/live.html): the 12 towns in PIO green with light borders,
   Quezon and Camarines Sur greyed out around them, the sea dark, and the heat level as a glow (CSS: .land, --heat).
   No map library and no map tiles: nothing is loaded from outside. */

var MAP_W = 1000, MAP_H = 760, MAP_PAD = 30, MAP_K = Math.cos(14.1 * Math.PI / 180);
/* label nudges where the eastern towns crowd together (in map units) */
var MAP_NUDGE = { daet: [8, 6], talisay: [-6, -14], vinzons: [-20, -16], mercedes: [14, 18], 'san-lorenzo-ruiz': [0, 10], basud: [6, 6], 'san-vicente': [-8, 0] };
var MAP_SHORT = { 'san-lorenzo-ruiz': 'SLR', 'jose-panganiban': 'J. Panganiban' };   // names on the map, kept short
var MAP_TEXT = [['CAMARINES SUR', 122.88, 13.84, 'ol'], ['QUEZON', 122.28, 14.02, 'ol'], ['Philippine Sea', 122.75, 14.42, 'sl']];

function mapPolys(f){ return f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates; }
/* fits the towns into the picture; returns lon/lat → x/y */
function mapProjector(towns){
  var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  towns.features.forEach(function(f){ mapPolys(f).forEach(function(p){ p[0].forEach(function(c){
    var x = c[0] * MAP_K; if (x < minX) minX = x; if (x > maxX) maxX = x; if (c[1] < minY) minY = c[1]; if (c[1] > maxY) maxY = c[1]; }); }); });
  var s = Math.min((MAP_W - 2 * MAP_PAD) / (maxX - minX), (MAP_H - 2 * MAP_PAD) / (maxY - minY));
  var ox = (MAP_W - (maxX - minX) * s) / 2, oy = (MAP_H - (maxY - minY) * s) / 2;
  return function(c){ return [ox + (c[0] * MAP_K - minX) * s, oy + (maxY - c[1]) * s]; };
}
function mapPath(polys, pt){
  var d = '';
  polys.forEach(function(p){ p.forEach(function(ring){ d += 'M' + ring.map(function(c){ var q = pt(c); return q[0].toFixed(1) + ' ' + q[1].toFixed(1); }).join('L') + 'Z'; }); });
  return d;
}
function mapCentroid(ring){
  var a = 0, cx = 0, cy = 0;
  for (var i = 0, j = ring.length - 1; i < ring.length; j = i++){ var c = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; a += c; cx += (ring[j][0] + ring[i][0]) * c; cy += (ring[j][1] + ring[i][1]) * c; }
  a /= 2; return [cx / (6 * a), cy / (6 * a)];
}
function mapArea(ring){ var a = 0; for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]); return Math.abs(a / 2); }

/* the blue announcement marker above a town: with the type's icon when the type is known */
function markerSVG(kind){
  var icon = typeof kind === 'string' && ICONS[KIND_ICON[kind]];
  if (!icon) return '<rect class="ann" x="-9" y="-30" width="18" height="14" rx="3"/>';
  return '<rect class="ann" x="-14" y="-44" width="28" height="28" rx="7"/><g class="ann-ic" transform="translate(-9 -39) scale(.75)">' + icon + '</g>';
}

/* opts: { heatLevel 0..4, spotlight townId|null, marked {townId:true}, labels 'full'|'short', interactive bool } */
function mapSVG(towns, neighbors, opts){
  opts = opts || {}; var pt = mapProjector(towns), marked = opts.marked || {};
  var others = '', shapes = '', labels = '';
  ((neighbors && neighbors.features) || []).forEach(function(f){ others += '<path class="other" d="' + mapPath(mapPolys(f), pt) + '"/>'; });
  MAP_TEXT.forEach(function(t){ var q = pt([t[1], t[2]]); others += '<text class="' + t[3] + '" x="' + q[0].toFixed(1) + '" y="' + q[1].toFixed(1) + '">' + esc(t[0]) + '</text>'; });
  towns.features.forEach(function(f){
    var town = null; for (var i = 0; i < TOWNS.length; i++) if (TOWNS[i].psgc === f.properties.adm3_psgc) town = TOWNS[i];
    if (!town) return;
    var polys = mapPolys(f), big = polys[0][0];
    polys.forEach(function(p){ if (mapArea(p[0]) > mapArea(big)) big = p[0]; });
    var hot = opts.spotlight === town.id, name = esc(town.name);
    shapes += '<path class="town' + ((opts.selected || {})[town.id] ? ' sel' : '') + (hot ? ' spot' : '') + '" data-town="' + town.id + '" d="' + mapPath(polys, pt) + '"' +
      (opts.interactive ? ' tabindex="0" role="button" aria-label="' + name + ': open town page"' : '') + '><title>' + name + '</title></path>';
    var c = pt(mapCentroid(big)), n = MAP_NUDGE[town.id] || [0, 0], x = (c[0] + n[0]).toFixed(1), y = (c[1] + n[1]).toFixed(1);
    var label = opts.labels === 'short' && MAP_SHORT[town.id] ? MAP_SHORT[town.id] : opts.labels === 'short' ? town.name : (MAP_SHORT[town.id] || town.name);
    labels += '<g class="mk" transform="translate(' + x + ' ' + y + ')" aria-hidden="true">' +
      (marked[town.id] ? markerSVG(marked[town.id]) : '') +
      '<circle class="dot" r="' + (hot ? 6 : 4.5) + '"/><text class="tl' + (hot ? ' tl-hot' : '') + '" y="20">' + esc(label) + '</text></g>';
  });
  var ver = typeof APP_VER === 'string' ? APP_VER : '';
  var hzImg = opts.hazard ? '<image class="hz-img" href="data/hazard-' + esc(opts.hazard) + '.png?v=' + ver + '" x="' + SAT_BOX.x + '" y="' + SAT_BOX.y + '" width="' + SAT_BOX.w + '" height="' + SAT_BOX.h + '" preserveAspectRatio="none"/>' : '';
  var lifeImg = opts.lifelines ? '<image class="hz-img hz-life" href="data/hazard-lifelines.png?v=' + ver + '" x="' + SAT_BOX.x + '" y="' + SAT_BOX.y + '" width="' + SAT_BOX.w + '" height="' + SAT_BOX.h + '" preserveAspectRatio="none"/>' : '';
  var cpfImg = opts.cpf ? '<image class="hz-img hz-cpf" href="data/hazard-cpf.png?v=' + ver + '" x="' + SAT_BOX.x + '" y="' + SAT_BOX.y + '" width="' + SAT_BOX.w + '" height="' + SAT_BOX.h + '" preserveAspectRatio="none"/>' : '';
  var bgyHi = opts.bgyHighlight ? '<path class="bgy-hi" d="' + mapPath([opts.bgyHighlight], pt) + '"/>' : '';
  return '<svg class="map-svg' + (opts.lift ? ' zoomed' : '') + (opts.satellite ? ' sat' : '') + (opts.hazard ? ' hz-on' : '') + '" viewBox="0 0 ' + MAP_W + ' ' + MAP_H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Map of the 12 towns of Camarines Norte">' +
    (opts.satellite ? '<image href="data/satellite.jpg?v=' + ver + '" x="' + SAT_BOX.x + '" y="' + SAT_BOX.y + '" width="' + SAT_BOX.w + '" height="' + SAT_BOX.h + '" preserveAspectRatio="none"/>' : '') +
    others + '<g class="land">' + shapes + '</g>' + hzImg + lifeImg + cpfImg + (opts.hazard || opts.lifelines || opts.cpf ? '<g class="land-edges" aria-hidden="true">' + shapes + '</g>' : '') + bgyHi + (opts.props ? propsSVG(towns, pt) : '') + (opts.lift ? liftSVG(towns, opts.lift, pt) : '') + labels + '</svg>';
}

/* ---------- satellite ----------
   One saved image (Sentinel-2 cloudless 2016 by EOX, CC BY 4.0), covering the map box plus a 30% margin all round,
   in the same plain lon/lat projection as the map, so it lines up by simply stretching it over this box. */
var SAT_BOX = { x: -300, y: -228, w: 1600, h: 1216 };

/* ---------- 3D details ----------
   Stylised mountains at the real high ground, trees inland and small houses round each town centre.
   They are drawn about 1.27x taller so they read upright on the tilted map, and only show when zoomed in (CSS).
   Placement uses a fixed seed, so they sit in the same spots on every load. */
var MOUNTAINS = [
  [122.79, 14.035, 1.5],   // Mt. Labo
  [122.73, 14.09, 1.0], [122.84, 14.07, 0.9],    // the Labo range
  [122.47, 14.27, 0.9], [122.53, 14.24, 0.8],    // Capalonga hills
  [122.65, 14.235, 0.8],                          // Jose Panganiban
  [122.76, 14.225, 0.75],                         // Paracale
  [122.43, 14.14, 0.8], [122.48, 14.1, 0.7]       // Santa Elena
];
function seeded(n){ return function(){ n = (n * 1103515245 + 12345) & 0x7fffffff; return n / 0x7fffffff; }; }
function inRing(p, ring){ var c = false; for (var i = 0, j = ring.length - 1; i < ring.length; j = i++){ var a = ring[i], b = ring[j]; if (((a[1] > p[1]) !== (b[1] > p[1])) && (p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0])) c = !c; } return c; }
function mtnSVG(x, y, k, i){
  var w = 34 * k, h = 30 * k * 1.27;
  return '<g class="mtn" transform="translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')" style="--i:' + i + '"><path class="mtn-l" d="M' + (-w) + ' 0L0 ' + (-h) + 'L' + (w * 0.15) + ' 0Z"/><path class="mtn-r" d="M0 ' + (-h) + 'L' + w + ' 0L' + (w * 0.15) + ' 0Z"/><path class="mtn-cap" d="M0 ' + (-h) + 'L' + (-w * 0.28) + ' ' + (-h * 0.72) + 'L' + (w * 0.05) + ' ' + (-h * 0.78) + 'L' + (w * 0.26) + ' ' + (-h * 0.7) + 'Z"/></g>';
}
function treeSVG(x, y, k, i){ return '<g class="tree" transform="translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')" style="--i:' + i + '"><rect class="trunk" x="-1.2" y="-5" width="2.4" height="5"/><ellipse class="crown" cx="0" cy="' + (-9 * k).toFixed(1) + '" rx="' + (5.5 * k).toFixed(1) + '" ry="' + (7.5 * k).toFixed(1) + '"/></g>'; }
function houseSVG(x, y, i){ return '<g class="house" transform="translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')" style="--i:' + i + '"><rect class="wall-h" x="-5" y="-7" width="10" height="7"/><path class="roof" d="M-6.5 -7L0 -13L6.5 -7Z"/></g>'; }
function propsSVG(towns, pt){
  var out = '', n = 0;
  MOUNTAINS.forEach(function(m){ var q = pt([m[0], m[1]]); out += mtnSVG(q[0], q[1], m[2], n++); });
  towns.features.forEach(function(f){
    var t = townFor(f); if (!t) return;
    var big = mapPolys(f)[0][0]; mapPolys(f).forEach(function(p){ if (mapArea(p[0]) > mapArea(big)) big = p[0]; });
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; big.forEach(function(c){ x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); });
    var rnd = seeded(t.psgc % 100000), placed = 0, tries = 0;
    while (placed < 7 && tries++ < 400){
      var p = [x0 + (x1 - x0) * rnd(), y0 + (y1 - y0) * rnd()];
      if (!inRing(p, big)) continue;
      var q = pt(p); if (q[0] < 0 || q[0] > MAP_W || q[1] < 0 || q[1] > MAP_H) continue;
      out += treeSVG(q[0], q[1], 0.8 + rnd() * 0.5, n++); placed++;
    }
    var c = pt(mapCentroid(big)), ring = [[-14, 4], [12, 6], [-4, 14], [16, -6]];
    ring.forEach(function(o){ out += houseSVG(c[0] + o[0], c[1] + o[1], n++); });
  });
  return '<g class="props" aria-hidden="true">' + out + '</g>';
}

/* night lights: the centre of each town dot, relative to the container (skipped while zoomed in) */
/* true once the 3D terrain map (terrain3d.js) has loaded and this device can draw WebGL */
function use3D(){ return !!(window.Terrain3D && window.Terrain3D.ok); }

function mapLights(sel){
  var box = document.querySelector(sel); if (!box || box.querySelector('.zoomed')) return [];
  var r0 = box.getBoundingClientRect(), k = box.clientWidth / (r0.width || 1);   // back to layout pixels when the stage is scaled
  return Array.prototype.map.call(box.querySelectorAll('.mk .dot'), function(d){ var r = d.getBoundingClientRect(); return [(r.left - r0.left + r.width / 2) * k, (r.top - r0.top + r.height / 2) * k]; });
}

/* ---------- the 3D camera ----------
   The chosen town is drawn again above the map: 6 copies stepped upward make its side walls, then a lit top.
   With the map plane tilted back (CSS rotateX), that reads as a raised tile. */
function liftSVG(towns, id, pt){
  var f = null; towns.features.forEach(function(x){ var t = townFor(x); if (t && t.id === id) f = x; });
  if (!f) return '';
  var d = mapPath(mapPolys(f), pt), out = '<g class="lift" aria-hidden="true">';
  for (var k = 1; k <= 6; k++) out += '<path class="wall" d="' + d + '" transform="translate(0 ' + (-k * 2.2).toFixed(1) + ')"/>';
  return out + '<path class="top" d="' + d + '" transform="translate(0 -15)"/></g>';
}
function townFor(f){ for (var i = 0; i < TOWNS.length; i++) if (TOWNS[i].psgc === f.properties.adm3_psgc) return TOWNS[i]; return null; }
/* each town's box in map units (its main island only, so Vinzons isn't stretched by Calaguas) */
function townBoxes(towns){
  var pt = mapProjector(towns), out = {};
  towns.features.forEach(function(f){
    var t = townFor(f); if (!t) return;
    var big = mapPolys(f)[0][0]; mapPolys(f).forEach(function(p){ if (mapArea(p[0]) > mapArea(big)) big = p[0]; });
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    big.forEach(function(c){ var q = pt(c); if (q[0] < x0) x0 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[0] > x1) x1 = q[0]; if (q[1] > y1) y1 = q[1]; });
    out[t.id] = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  });
  return out;
}
/* scale and move so the box sits in the middle and fills "fill" of the view (never more than 4x) */
function zoomTransform(box, W, H, fill){
  var s = Math.max(1, Math.min(fill * W / box.w, fill * H / box.h, 4));
  return { tx: W / 2 - (box.x + box.w / 2) * s, ty: H / 2 - (box.y + box.h / 2) * s, s: s };
}
/* the map inside a camera: .cam (perspective) > .tilt (rotateX) > .plane (move and scale) */
function camHTML(svg){ return '<div class="cam"><div class="tilt"><div class="plane">' + svg + '</div></div></div>'; }
/* points the camera at a town (or back at the whole province with id null). instant skips the glide. */
function setCamera(camEl, boxes, id, o){
  if (!camEl) return;
  o = o || {};
  var tilt = camEl.querySelector('.tilt'), plane = camEl.querySelector('.plane'); if (!tilt || !plane) return;
  if (o.instant){ tilt.style.transition = plane.style.transition = 'none'; }
  else void plane.offsetWidth;   // a freshly drawn map needs one layout pass, or the browser skips the glide
  var k = plane.clientWidth / MAP_W || 1;
  if (id && boxes[id]){
    var z = zoomTransform(boxes[id], MAP_W, MAP_H, o.fill || 0.55);
    tilt.style.transform = 'rotateX(' + (o.tilt == null ? 38 : o.tilt) + 'deg)';
    plane.style.transform = 'translate(' + (z.tx * k).toFixed(1) + 'px,' + (z.ty * k).toFixed(1) + 'px) scale(' + z.s.toFixed(3) + ')';
    camEl.classList.add('zoomed');
  } else {
    tilt.style.transform = ''; plane.style.transform = ''; camEl.classList.remove('zoomed');
  }
  if (o.instant){ void plane.offsetWidth; tilt.style.transition = plane.style.transition = ''; }
}

/* Loads both map files once. Keeps trying on failure (the caller retries); never throws to the page. */
var MAP_GEO = null;
function loadGeo(){
  if (MAP_GEO) return Promise.resolve(MAP_GEO);
  return Promise.all(['data/towns.geojson', 'data/neighbors.geojson'].map(function(u){
    return fetch(u + '?v=' + APP_VER).then(function(r){ if (!r.ok) throw new Error(u); return r.json(); });
  })).then(function(x){ MAP_GEO = { towns: x[0], neighbors: x[1] }; return MAP_GEO; });
}
