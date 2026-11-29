/* Builds site/data/terrain.png: the height of the ground over the map area, for the 3D map.
   Source: AWS Terrain Tiles (Terrarium format, open data; mostly NASA SRTM for the Philippines).
   Run once:  node tools/build-terrain.js   (downloads about 70 small tiles into a temporary folder)

   The output covers the same box as the satellite picture (map units x -300..1300, y -228..988), in the map's own
   plain lon/lat projection, 800 × 608 pixels. Height in metres = (R * 256 + G) / 4  (0 = sea level or below). */
const fs = require('fs'), path = require('path'), os = require('os');
const { decode, encodeRGB } = require('./png.js');
const root = path.join(__dirname, '..');
const Z = 11, OUT_W = 800, OUT_H = 608, BOX = { x: -300, y: -228, w: 1600, h: 1216 };

/* the map's projection (same numbers as site/js/map.js) */
const towns = JSON.parse(fs.readFileSync(path.join(root, 'site/data/towns.geojson'), 'utf8'));
const K = Math.cos(14.1 * Math.PI / 180), MW = 1000, MH = 760, PAD = 30;
let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
towns.features.forEach(function(f){ (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).forEach(function(p){ p[0].forEach(function(c){ const x = c[0] * K; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, c[1]); maxY = Math.max(maxY, c[1]); }); }); });
const S = Math.min((MW - 2 * PAD) / (maxX - minX), (MH - 2 * PAD) / (maxY - minY)), OX = (MW - (maxX - minX) * S) / 2, OY = (MH - (maxY - minY) * S) / 2;
const toLonLat = function(x, y){ return [((x - OX) / S + minX) / K, maxY - (y - OY) / S]; };

/* web mercator tile pixel for a lon/lat at zoom Z */
const tilePx = function(lon, lat){ const n = Math.pow(2, Z) * 256, r = lat * Math.PI / 180; return [(lon + 180) / 360 * n, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n]; };

async function main(){
  const tl = toLonLat(BOX.x, BOX.y), br = toLonLat(BOX.x + BOX.w, BOX.y + BOX.h);
  const p0 = tilePx(tl[0], tl[1]), p1 = tilePx(br[0], br[1]);
  const tx0 = Math.floor(p0[0] / 256), ty0 = Math.floor(p0[1] / 256), tx1 = Math.floor(p1[0] / 256), ty1 = Math.floor(p1[1] / 256);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terrain-')), tiles = {};
  console.log('tiles', (tx1 - tx0 + 1) * (ty1 - ty0 + 1), 'into', dir);
  for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++){
    const url = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + Z + '/' + tx + '/' + ty + '.png';
    const r = await fetch(url); if (!r.ok) throw new Error(url + ' → ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer()); fs.writeFileSync(path.join(dir, tx + '_' + ty + '.png'), buf);
    tiles[tx + '_' + ty] = decode(buf);
  }
  /* metres at a tile pixel (Terrarium: R*256 + G + B/256 - 32768) */
  const at = function(px, py){
    const t = tiles[Math.floor(px / 256) + '_' + Math.floor(py / 256)]; if (!t) return 0;
    const x = Math.min(255, Math.max(0, Math.floor(px) % 256)), y = Math.min(255, Math.max(0, Math.floor(py) % 256)), i = (y * t.width + x) * t.channels;
    return t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768;
  };
  const bil = function(px, py){ const x = Math.floor(px), y = Math.floor(py), fx = px - x, fy = py - y; return at(x, y) * (1 - fx) * (1 - fy) + at(x + 1, y) * fx * (1 - fy) + at(x, y + 1) * (1 - fx) * fy + at(x + 1, y + 1) * fx * fy; };
  const rgb = new Uint8Array(OUT_W * OUT_H * 3); let top = 0;
  for (let j = 0; j < OUT_H; j++) for (let i = 0; i < OUT_W; i++){
    const ll = toLonLat(BOX.x + (i + 0.5) * BOX.w / OUT_W, BOX.y + (j + 0.5) * BOX.h / OUT_H), p = tilePx(ll[0], ll[1]);
    const m = Math.max(0, bil(p[0], p[1])), v = Math.min(65535, Math.round(m * 4)), o = (j * OUT_W + i) * 3;
    rgb[o] = v >> 8; rgb[o + 1] = v & 255; rgb[o + 2] = 0; top = Math.max(top, m);
  }
  fs.writeFileSync(path.join(root, 'site/data/terrain.png'), encodeRGB(OUT_W, OUT_H, rgb));
  console.log('wrote site/data/terrain.png', OUT_W + 'x' + OUT_H, 'highest point', Math.round(top) + ' m');
}
main().catch(function(e){ console.error(e.message); process.exit(1); });
