/* Makes site/data/world.json (the countries drawn on the Earth at the start of the stream) from the
   world-atlas TopoJSON file (Natural Earth data, public domain): countries-50m.json or countries-110m.json.

     node tools/make-world.js path/to/countries-50m.json

   Output: { q: 20, countries: [ { n: name, p: [ ring, ring, ... ] } ] }. Each ring is one flat list of whole numbers:
   the first point (lon, lat) times q, then each next point as the step from the one before. q = 20 means 0.05°
   (about 5 km), finer than the globe ever shows; it keeps the file small (the stream page draws it in a moment). */
const fs = require('fs'), path = require('path');
const src = process.argv[2];
if (!src) { console.error('Usage: node tools/make-world.js countries-50m.json'); process.exit(1); }
const topo = JSON.parse(fs.readFileSync(src, 'utf8'));
const obj = topo.objects.countries;
if (!obj) { console.error('No "countries" object in that file.'); process.exit(1); }

/* the shared borders ("arcs") are stored as small steps from a starting point */
const T = topo.transform;
const arcs = topo.arcs.map(function(arc){
  let x = 0, y = 0;
  return arc.map(function(p){
    if (T){ x += p[0]; y += p[1]; return [x * T.scale[0] + T.translate[0], y * T.scale[1] + T.translate[1]]; }
    return p;
  });
});
function ring(ids){
  const out = [];
  ids.forEach(function(i){
    const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i];
    a.forEach(function(p, k){ if (k || !out.length) out.push(p); });
  });
  return out;
}
const Q = 20, r2 = function(v){ return Math.round(v * Q); };
function tidy(rg){
  const out = [];
  rg.forEach(function(p){ const q = [r2(p[0]), r2(p[1])], l = out[out.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) out.push(q); });
  if (out.length < 4) return null;
  const flat = [out[0][0], out[0][1]];
  for (let i = 1; i < out.length; i++) flat.push(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]);
  return flat;
}
const countries = [];
obj.geometries.forEach(function(g){
  const name = (g.properties && g.properties.name) || '';
  let polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];
  const rings = [];
  polys.forEach(function(poly){ poly.forEach(function(ids){ const r = tidy(ring(ids)); if (r) rings.push(r); }); });
  if (rings.length) countries.push({ n: name, p: rings });
});
const out = path.join(__dirname, '..', 'site', 'data', 'world.json');
fs.writeFileSync(out, JSON.stringify({ source: 'Natural Earth (public domain), via world-atlas', q: Q, countries: countries }));
console.log(countries.length + ' countries → ' + out + ' (' + Math.round(fs.statSync(out).size / 1024) + ' KB)');
