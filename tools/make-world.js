/* Makes site/data/world.json (the countries drawn on the Earth at the start of the stream) from the
   world-atlas TopoJSON file (Natural Earth data, public domain): countries-50m.json or countries-110m.json.

     node tools/make-world.js path/to/countries-50m.json

   Output: { countries: [ { n: name, p: [ ring, ring, ... ] } ] } where a ring is [[lon, lat], ...],
   rounded to 0.01° (about 1 km), which is finer than the globe ever shows. */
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
const r2 = function(v){ return Math.round(v * 100) / 100; };
function tidy(rg){
  const out = [];
  rg.forEach(function(p){ const q = [r2(p[0]), r2(p[1])], l = out[out.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) out.push(q); });
  return out.length >= 4 ? out : null;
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
fs.writeFileSync(out, JSON.stringify({ source: 'Natural Earth (public domain), via world-atlas', countries: countries }));
console.log(countries.length + ' countries → ' + out + ' (' + Math.round(fs.statSync(out).size / 1024) + ' KB)');
