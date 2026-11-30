/* Makes site/data/places.json: the main roads and the barangay borders drawn on the 3D map.

     node tools/make-places.js <folder with the 12 barangay files> <roads.json from Overpass>

   Barangays: faeldon/philippines-json-maps (MIT licence, from PSA boundaries), one file per town:
     latest/geojson/municities/medres/bgysubmuns-municity-5016NN000.0.01.json  (NN = 01 … 12)
   Roads: OpenStreetMap (© OpenStreetMap contributors, ODbL), trunk / primary / secondary / tertiary roads,
     fetched from the Overpass API for the satellite picture's box:
     [out:json];way["highway"~"^(trunk|primary|secondary|tertiary)$"](13.59564,121.92303,14.73597,123.47007);out geom tags;

   Output (small: whole numbers, each point as the step from the one before, q = 10000 means 0.0001°, about 11 m):
     { q, roads: [ { c: 0 main | 1 secondary | 2 tertiary, p: [lon0, lat0, dlon, dlat, …] } ],
       bgy:   [ { n: name, m: town PSGC, p: [ring, …] } ] } */
const fs = require('fs'), path = require('path');
const [bgyDir, roadsFile] = process.argv.slice(2);
if (!bgyDir || !roadsFile){ console.error('Usage: node tools/make-places.js <barangay folder> <roads.json>'); process.exit(1); }
const Q = 10000;

/* Douglas-Peucker: drops points that lie within tol (degrees) of the line through their neighbours */
function simplify(pts, tol){
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length){
    const [a, b] = stack.pop(); let far = -1, fd = 0;
    const ax = pts[a][0], ay = pts[a][1], dx = pts[b][0] - ax, dy = pts[b][1] - ay, len = Math.hypot(dx, dy) || 1e-12;
    for (let i = a + 1; i < b; i++){ const d = Math.abs(dy * (pts[i][0] - ax) - dx * (pts[i][1] - ay)) / len; if (d > fd){ fd = d; far = i; } }
    if (fd > tol){ keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return pts.filter(function(p, i){ return keep[i]; });
}
function pack(pts){
  const out = []; let px = 0, py = 0;
  pts.forEach(function(p, i){ const x = Math.round(p[0] * Q), y = Math.round(p[1] * Q); if (i && x === px && y === py) return; out.push(i ? x - px : x, i ? y - py : y); px = x; py = y; });
  return out.length >= 4 ? out : null;
}

/* barangays */
const bgy = [];
fs.readdirSync(bgyDir).filter(function(f){ return /\.json$/.test(f); }).sort().forEach(function(f){
  const fc = JSON.parse(fs.readFileSync(path.join(bgyDir, f), 'utf8'));
  fc.features.forEach(function(ft){
    const g = ft.geometry, polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    /* outer rings only; a ring starts and ends on the same point, so it is thinned open and closed again */
    const rings = []; polys.forEach(function(poly){ const open = poly[0].slice(0, -1), s = simplify(open, 0.00015); const r = pack(s.concat([s[0]])); if (r) rings.push(r); });
    if (rings.length) bgy.push({ n: ft.properties.adm4_en, m: ft.properties.adm3_psgc, p: rings });
  });
});

/* roads */
const CLASS = { trunk: 0, primary: 0, secondary: 1, tertiary: 2 };
const roads = [];
JSON.parse(fs.readFileSync(roadsFile, 'utf8')).elements.forEach(function(w){
  if (w.type !== 'way' || !w.geometry || !(w.tags && w.tags.highway in CLASS)) return;
  const p = pack(simplify(w.geometry.map(function(g){ return [g.lon, g.lat]; }), 0.0001));
  if (p) roads.push({ c: CLASS[w.tags.highway], p: p });
});

const out = path.join(__dirname, '..', 'site', 'data', 'places.json');
fs.writeFileSync(out, JSON.stringify({ q: Q, source: 'Barangays: faeldon/philippines-json-maps (PSA). Roads: © OpenStreetMap contributors (ODbL).', roads: roads, bgy: bgy }));
console.log(bgy.length + ' barangays, ' + roads.length + ' roads → ' + out + ' (' + Math.round(fs.statSync(out).size / 1024) + ' KB)');
