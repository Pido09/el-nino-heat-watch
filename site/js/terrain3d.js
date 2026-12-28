/* Bantayog Watch · terrain3d.js · the 3D map (WebGL, three.js), loaded as a module after map.js.
   The ground is a real surface built from site/data/terrain.png (heights from AWS Terrain Tiles / NASA SRTM),
   lit by a low sun so hills and valleys show. The province is PIO green, its neighbours grey, the sea dark;
   in Satellite mode the Sentinel-2 picture is draped over the same surface. Town borders are painted onto the
   ground; names and markers are HTML on top, so they stay sharp. The camera glides into a town and back out.
   It only draws when something moves (the camera, the clouds and birds) — otherwise it sits idle.
   If WebGL is not available, the pages keep the flat SVG map (map.js). */
import * as THREE from '../vendor/three.module.min.js';

const BOX = { x: -300, y: -228, w: 1600, h: 1216 };     // map units covered by terrain.png and satellite.jpg (same as map.js SAT_BOX)
const EXAG = 3.4;                                         // relief exaggeration, so hills read at province scale

function webglOK(){ try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } }
function loadImage(src){ return new Promise(function(ok, no){ const i = new Image(); i.onload = function(){ ok(i); }; i.onerror = no; i.src = src; }); }
const ease = function(t){ return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };   // ease in and out
/* the camera's glides: smoother still at both ends (no jolt as it sets off or arrives), steady in the middle */
const glide = function(t){ return t * t * t * (t * (t * 6 - 15) + 10); };

/* heights: metres for each pixel of terrain.png (R*256+G)/4 */
let HEIGHTS = null;
async function loadHeights(){
  if (HEIGHTS) return HEIGHTS;
  const img = await loadImage('data/terrain.png?v=' + APP_VER), c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data, h = new Float32Array(c.width * c.height);
  for (let i = 0; i < h.length; i++) h[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 4;
  HEIGHTS = { w: c.width, h: c.height, m: h };
  return HEIGHTS;
}
/* metres at a map-unit point (bilinear) */
function metresAt(H, x, y){
  const fx = (x - BOX.x) / BOX.w * H.w - 0.5, fy = (y - BOX.y) / BOX.h * H.h - 0.5;
  const x0 = Math.max(0, Math.min(H.w - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(H.h - 1, Math.floor(fy)));
  const x1 = Math.min(H.w - 1, x0 + 1), y1 = Math.min(H.h - 1, y0 + 1), tx = Math.max(0, Math.min(1, fx - x0)), ty = Math.max(0, Math.min(1, fy - y0));
  const m = H.m;
  return m[y0 * H.w + x0] * (1 - tx) * (1 - ty) + m[y0 * H.w + x1] * tx * (1 - ty) + m[y1 * H.w + x0] * (1 - tx) * ty + m[y1 * H.w + x1] * tx * ty;
}

/* a phone, a tablet, or a computer with little memory or few cores */
function lowEndDevice(){
  const n = navigator, mem = n.deviceMemory || 8, cores = n.hardwareConcurrency || 8;
  const touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  return mem <= 4 || cores <= 4 || (touch && Math.min(screen.width, screen.height) < 900) || /Android|iPhone|iPad|Mobile/i.test(n.userAgent || '');
}
function create(el, opts){
  const towns = opts.towns, pt = mapProjector(towns);
  /* metres per map unit, from the projection (0.1° of latitude ≈ 11.1 km) */
  const mpu = 11100 / Math.abs(pt([122.9, 14.0])[1] - pt([122.9, 14.1])[1]);
  const lift = function(metres){ return Math.max(0, metres) / mpu * EXAG; };
  const W = function(x, y){ return new THREE.Vector3(x - 500, 0, y - 380); };   // map units → world (centre of the map at 0,0)

  /* the towns in map units, for painting and for knowing which town was tapped */
  const shapes = towns.features.map(function(f){
    const t = townFor(f); if (!t) return null;
    const polys = mapPolys(f).map(function(p){ return p.map(function(r){ return r.map(pt); }); });
    let big = polys[0][0]; polys.forEach(function(p){ if (mapArea(p[0]) > mapArea(big)) big = p[0]; });
    const c = mapCentroid(big), n = MAP_NUDGE[t.id] || [0, 0];
    return { id: t.id, name: t.name, polys: polys, big: big, anchor: [c[0] + n[0], c[1] + n[1]] };
  }).filter(Boolean);
  const inPoly = function(p, ring){ let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++){ const a = ring[i], b = ring[j]; if (((a[1] > p[1]) !== (b[1] > p[1])) && (p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0])) c = !c; } return c; };
  const townAt = function(x, y){ const s = shapes.find(function(sh){ return sh.polys.some(function(p){ return inPoly([x, y], p[0]); }); }); return s ? s.id : null; };

  /* ---------- scene ---------- */
  /* lighter on phones, tablets and modest computers (and in the panel's small preview): fewer pixels,
     a coarser ground, fewer clouds, about 30 frames a second. The stream computer keeps the full picture. */
  const LITE = opts.lite != null ? !!opts.lite : lowEndDevice();
  const TEX_W = (LITE || opts.preview) ? 1024 : 2048, TEX_H = Math.round(TEX_W * BOX.h / BOX.w);
  let destroyed = false;
  const FPS = opts.preview ? 24 : LITE ? 30 : 0;
  const renderer = new THREE.WebGLRenderer({ antialias: !LITE && !opts.preview, alpha: !!opts.seeThrough, powerPreference: LITE ? 'default' : 'high-performance' });
  if (opts.seeThrough) renderer.setClearColor(0x000000, 0);   // the stream: the page's moving green shows round the map
  /* the preview is shown at about a third of its size, so it is drawn with fewer pixels too */
  renderer.setPixelRatio(opts.preview ? 0.5 : Math.min(LITE ? 1.25 : 2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement; canvas.className = 't3-canvas';
  const labels = document.createElement('div'); labels.className = 't3-labels';
  el.innerHTML = ''; el.appendChild(canvas); el.appendChild(labels); el.classList.add('t3-on');

  const scene = new THREE.Scene();
  scene.background = opts.seeThrough ? null : new THREE.Color('#071a14');
  scene.fog = new THREE.Fog(opts.seeThrough ? '#06120C' : '#071a14', 1400, 2600);
  const camera = new THREE.PerspectiveCamera(32, 1, 5, 6000);
  const hemi = new THREE.HemisphereLight('#d8f0e0', '#0a1a12', 0.7); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff4e0', 2.9); sun.position.set(-700, 420, -500); scene.add(sun);   // low sun from the north-west

  /* the ground texture (painted on a canvas) */
  const tex = document.createElement('canvas'); tex.width = TEX_W; tex.height = TEX_H;
  const tg = tex.getContext('2d');
  const prevTex = document.createElement('canvas'); prevTex.width = TEX_W; prevTex.height = TEX_H;
  let texBlend = null, fadeGround = null, fadeMat = null;
  const texture = new THREE.CanvasTexture(tex); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const prevTexture = new THREE.CanvasTexture(prevTex); prevTexture.colorSpace = THREE.SRGBColorSpace; prevTexture.anisotropy = texture.anisotropy;
  const groundMat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95, metalness: 0 });
  /* see-through mode: the ground fades out towards its edges (no straight cut where the picture ends) */
  const edgeFade = function(mx, my){ const u = (mx - BOX.x) / BOX.w, v = (my - BOX.y) / BOX.h, d = Math.min(u, 1 - u, v, 1 - v), k = Math.max(0, Math.min(1, d / 0.14)); return k * k * (3 - 2 * k); };
  if (opts.seeThrough){
    const ac = document.createElement('canvas'); ac.width = ac.height = 256; const ag = ac.getContext('2d'), img = ag.createImageData(256, 256);
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++){ const a = Math.round(255 * edgeFade(BOX.x + (i + 0.5) / 256 * BOX.w, BOX.y + (j + 0.5) / 256 * BOX.h)), o = (j * 256 + i) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = a; img.data[o + 3] = 255; }
    ag.putImageData(img, 0, 0); groundMat.alphaMap = new THREE.CanvasTexture(ac); groundMat.transparent = true;
  }

  let ground = null, H = null, sat = null, state = { spotlight: null, marked: {}, satellite: !!opts.satellite, hazard: opts.hazard || '', lifelines: !!opts.lifelines, cpf: !!opts.cpf, signal: 0, heat: '#8FA699' };
  const hzImgs = {}, hzLoading = {}, hzFailed = {};
  function ensureHazardImg(key){
    if (!key || hzImgs[key] || hzLoading[key]) return;
    hzLoading[key] = loadImage('data/hazard-' + key + '.png?v=' + APP_VER).then(function(img){ hzImgs[key] = img; if (!destroyed && H) paintGround(true); }).catch(function(){ hzFailed[key] = 1; if (!destroyed && H) paintGround(true); });
  }
  if (state.hazard) ensureHazardImg(state.hazard);
  if (state.lifelines) ensureHazardImg('lifelines');
  if (state.cpf) ensureHazardImg('cpf');
  const labelEls = {};

  /* hillshade: how much each slope faces a sun low in the north-west, as grey (flat ground = middle grey).
     Laid over the colours, it makes every ridge and valley show, the way relief maps do. Made once. */
  let shadeCanvas = null;
  function hillshade(){
    if (shadeCanvas) return shadeCanvas;
    const w = H.w, h = H.h, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data, m = H.m;
    const cell = BOX.w / w * mpu, z = 2.2;   // metres per pixel, and how strongly slopes show
    const az = (360 - 315 + 90) * Math.PI / 180, alt = 40 * Math.PI / 180, flat = Math.sin(alt);
    const at = function(x, y){ return m[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))]; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++){
      const dx = (at(x + 1, y) - at(x - 1, y)) / (2 * cell) * z, dy = (at(x, y + 1) - at(x, y - 1)) / (2 * cell) * z;
      const slope = Math.atan(Math.hypot(dx, dy)), aspect = Math.atan2(dy, -dx);
      const lit = Math.sin(alt) * Math.cos(slope) + Math.cos(alt) * Math.sin(slope) * Math.cos(az - aspect);
      const v = Math.max(0, Math.min(255, 128 + (lit - flat) * 330)), o = (y * w + x) * 4;
      d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = 255;
    }
    g.putImageData(img, 0, 0); shadeCanvas = c; return c;
  }
  /* which texture pixels are Camarines Norte (made once) */
  let provMask = null;
  function provinceMask(){
    if (provMask) return provMask;
    const c = document.createElement('canvas'); c.width = TEX_W; c.height = TEX_H; const g = c.getContext('2d');
    g.beginPath(); shapes.forEach(function(s){ s.polys.forEach(function(poly){ poly.forEach(function(r){ r.forEach(function(p, i){ const x = (p[0] - BOX.x) * TEX_W / BOX.w, y = (p[1] - BOX.y) * TEX_H / BOX.h; if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); }); }); });
    g.fillStyle = '#fff'; g.fill('evenodd'); provMask = g.getImageData(0, 0, TEX_W, TEX_H).data; return provMask;
  }

  /* the ground picture without borders, made once per look (Simple, Satellite) and kept, so switching towns
     only redraws the borders: no pause at the start of a glide */
  const bases = {};
  function baseFor(look){
    if (bases[look]) return bases[look];
    const c = document.createElement('canvas'); c.width = TEX_W; c.height = TEX_H; const tg = c.getContext('2d');
    const sx = TEX_W / BOX.w, sy = TEX_H / BOX.h, toTex = function(p){ return [(p[0] - BOX.x) * sx, (p[1] - BOX.y) * sy]; };
    const tracePolys = function(list){ list.forEach(function(poly){ poly.forEach(function(r){ r.forEach(function(p, i){ const q = toTex(p); if (i) tg.lineTo(q[0], q[1]); else tg.moveTo(q[0], q[1]); }); tg.closePath(); }); }); };
    if (look === 'satellite'){
      tg.drawImage(sat, 0, 0, TEX_W, TEX_H);
      tg.save(); tg.globalAlpha = 0.55; tg.globalCompositeOperation = 'overlay'; tg.drawImage(hillshade(), 0, 0, TEX_W, TEX_H); tg.restore();
      tg.save(); tg.beginPath(); tg.rect(0, 0, TEX_W, TEX_H); shapes.forEach(function(s){ tracePolys(s.polys); }); tg.fillStyle = 'rgba(0,0,0,.45)'; tg.fill('evenodd'); tg.restore();
    } else {
      /* Camarines Norte by height: low plains deep green, rising to pale sage on the peaks.
         Neighbouring provinces in dim grey, the sea dark blue-green. */
      const img = tg.createImageData(TEX_W, TEX_H), d = img.data, mask = provinceMask();
      for (let j = 0; j < TEX_H; j++){
        const my = BOX.y + (j + 0.5) / sy;
        for (let i = 0; i < TEX_W; i++){
          const o = (j * TEX_W + i) * 4, m = metresAt(H, BOX.x + (i + 0.5) / sx, my), k = Math.min(1, m / 1100);
          if (mask[o] > 127){ d[o] = 24 + k * 120; d[o + 1] = 74 + k * 110; d[o + 2] = 46 + k * 92; }
          else if (m <= 0.5){ d[o] = 9; d[o + 1] = 27; d[o + 2] = 34; }
          else { const gr = 32 + k * 44; d[o] = gr; d[o + 1] = gr + 3; d[o + 2] = gr + 2; }
          d[o + 3] = 255;
        }
      }
      tg.putImageData(img, 0, 0);
      tg.save(); tg.globalCompositeOperation = 'overlay'; tg.drawImage(hillshade(), 0, 0, TEX_W, TEX_H); tg.restore();
    }
    bases[look] = c; return c;
  }
  /* ---------- areas coloured by announcement type ----------
     Each town (or only its barangays) under an announcement is filled with that type's colour on the ground:
     solid while in effect, striped while it is a schedule starting within a day, lighter when it covers every town.
     The most pressing type is painted last, so it shows on top. Barangays the map doesn't know are skipped. */
  const bgyPolys = {}, fillLayer = document.createElement('canvas'); fillLayer.width = TEX_W; fillLayer.height = TEX_H;
  const fl = fillLayer.getContext('2d');
  function stripes(color){
    const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d');
    g.strokeStyle = color; g.lineWidth = 5; g.beginPath(); g.moveTo(-4, 20); g.lineTo(20, -4); g.moveTo(-4, 4); g.lineTo(4, -4); g.moveTo(12, 20); g.lineTo(20, 12); g.stroke();
    return fl.createPattern(c, 'repeat');
  }
  function paintFills(toTex){
    /* whole towns first, then barangays on top (the finer detail is never hidden); within each, the most pressing type last */
    const rk = function(f){ return (f.mode === 'some' ? 100 : 0) - (KIND_RANK[f.kind] == null ? 9 : KIND_RANK[f.kind]); };
    const list = (state.fills || []).slice().sort(function(a, b){ return rk(a) - rk(b); });
    const path = function(rings){ rings.forEach(function(r){ r.forEach(function(p, i){ const q = toTex(p); if (i) fl.lineTo(q[0], q[1]); else fl.moveTo(q[0], q[1]); }); fl.closePath(); }); };
    const townRings = function(id){ const s = shapes.find(function(x){ return x.id === id; }); return s ? s.polys.reduce(function(all, p){ return all.concat(p); }, []) : []; };
    const bgy = function(id, name){ return (bgyPolys[id] || {})[normBgy(name)] || null; };
    list.forEach(function(f){
      const color = KIND_COLOR[f.kind] || '#4A5D6B', dark = f.kind === 'power' && !f.soon;   // no power: the area is shown dark, like a blackout
      fl.clearRect(0, 0, TEX_W, TEX_H);
      fl.fillStyle = f.soon ? stripes(color) : dark ? '#04070B' : color;
      if (f.mode === 'some'){
        fl.beginPath(); f.in.forEach(function(n){ const r = bgy(f.town, n); if (r) path(r); }); fl.fill('evenodd');
        fl.fillStyle = stripes(color); fl.beginPath(); f.part.forEach(function(n){ const r = bgy(f.town, n); if (r) path(r); }); fl.fill('evenodd');
        fl.strokeStyle = color; fl.lineWidth = 2.5; fl.setLineDash(dark ? [7, 5] : []); fl.beginPath(); f.in.concat(f.part).forEach(function(n){ const r = bgy(f.town, n); if (r) path(r); }); fl.stroke(); fl.setLineDash([]);
      } else {
        fl.beginPath(); path(townRings(f.town)); fl.fill('evenodd');
        if (dark){ fl.strokeStyle = color; fl.lineWidth = 3; fl.setLineDash([8, 6]); fl.stroke(); fl.setLineDash([]); }
        if (f.mode === 'except' && f.out.length){ fl.globalCompositeOperation = 'destination-out'; fl.beginPath(); f.out.forEach(function(n){ const r = bgy(f.town, n); if (r) path(r); }); fl.fill('evenodd'); fl.globalCompositeOperation = 'source-over'; }
      }
      tg.globalAlpha = f.wide ? 0.12 : f.soon ? 0.45 : dark ? 0.62 : f.mode === 'some' ? 0.5 : 0.34; tg.drawImage(fillLayer, 0, 0); tg.globalAlpha = 1;
    });
  }
  function paintGround(crossfade){
    if (!H || destroyed) return;
    const animate = crossfade && !lessMotion() && ground && fadeGround;
    if (animate){ prevTex.getContext('2d').drawImage(tex, 0, 0); prevTexture.needsUpdate = true; }
    const sx = TEX_W / BOX.w, sy = TEX_H / BOX.h, toTex = function(p){ return [(p[0] - BOX.x) * sx, (p[1] - BOX.y) * sy]; };
    tg.drawImage(baseFor(state.satellite && sat ? 'satellite' : 'simple'), 0, 0);
    paintFills(toTex); blackout();
    if (state.hazard && hzImgs[state.hazard]){ tg.save(); tg.globalAlpha = 0.84; tg.drawImage(hzImgs[state.hazard], 0, 0, TEX_W, TEX_H); tg.restore(); }
    if (state.lifelines && hzImgs.lifelines){ tg.save(); tg.globalAlpha = 0.92; tg.drawImage(hzImgs.lifelines, 0, 0, TEX_W, TEX_H); tg.restore(); }
    if (state.cpf && hzImgs.cpf){ tg.save(); tg.globalAlpha = 0.98; tg.drawImage(hzImgs.cpf, 0, 0, TEX_W, TEX_H); tg.restore(); }
    /* the spotlight town a touch brighter; all borders cased (dark halo + crisp light line) so they read over hazards */
    shapes.forEach(function(s){
      const spot = s.id === state.spotlight;
      tg.beginPath();
      s.polys.forEach(function(poly){ poly.forEach(function(r){ r.forEach(function(p, i){ const q = toTex(p); if (i) tg.lineTo(q[0], q[1]); else tg.moveTo(q[0], q[1]); }); tg.closePath(); }); });
      if (spot){ tg.fillStyle = 'rgba(255,255,255,.10)'; tg.fill('evenodd'); }
      /* a faint fine line in the picture (seen before the sharp 3D border lines are built, and as a soft glow under them) */
      const sharp = !!places.townBy; tg.lineJoin = 'round'; tg.strokeStyle = spot ? 'rgba(255,255,255,' + (sharp ? '.5' : '.95') + ')' : 'rgba(233,242,236,' + (sharp ? '.28' : '.7') + ')'; tg.lineWidth = spot ? 2 : 1.3; tg.stroke();
    });
    texture.needsUpdate = true;
    if (animate){
      fadeMat.opacity = 1; fadeGround.visible = true;
      texBlend = { t0: performance.now(), ms: 460 };
      kick();
    } else if (fadeGround){
      texBlend = null; fadeGround.visible = false;
    }
  }

  function buildGround(){
    const segX = LITE || opts.preview ? 239 : 399, segY = Math.round(segX * BOX.h / BOX.w);
    const geo = new THREE.PlaneGeometry(BOX.w, BOX.h, segX, segY); geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++){ const mx = pos.getX(i) + 500, my = pos.getZ(i) + 380; const m = metresAt(H, mx, my) * (opts.seeThrough ? edgeFade(mx, my) : 1); pos.setY(i, m > 0.5 ? lift(m) + 0.12 : 0); }   // land sits just above the water
    geo.translate(BOX.x + BOX.w / 2 - 500, 0, BOX.y + BOX.h / 2 - 380);
    geo.computeVertexNormals();
    ground = new THREE.Mesh(geo, groundMat); scene.add(ground);
    fadeMat = new THREE.MeshStandardMaterial({ map: prevTexture, alphaMap: groundMat.alphaMap || null, roughness: 0.95, metalness: 0, transparent: true, opacity: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
    fadeGround = new THREE.Mesh(geo, fadeMat); fadeGround.visible = false; fadeGround.renderOrder = 0; scene.add(fadeGround);
  }

  /* ---------- the sky: drifting clouds and a few birds ----------
     Clouds are layered cumulus banks floating well above the hills, between the province view and the town
     views, so the camera passes through them when it moves. Each bank is a pile of soft puffs, brighter on top
     and greyer underneath, so it reads as a 3D cloud rather than a flat blob. While the camera rests, any cloud
     over the middle of the picture thins out almost completely, so it never sits on top of the towns.
     How many, how grey and how fast follows the weather look. */
  const CLOUD_LOW = 330, CLOUD_HIGH = 640;
  const puffTex = (function(){
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    const rnd = seeded(7);
    for (let i = 0; i < 26; i++){   // many small soft blobs in a flattened heap: a fluffy edge, not a circle
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()), x = 128 + Math.cos(a) * d * 74, y = 140 + Math.sin(a) * d * 40 - (1 - d) * 18, r = 22 + rnd() * 30;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,.42)'); gr.addColorStop(0.6, 'rgba(255,255,255,.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    }
    /* a little shade on the underside */
    g.globalCompositeOperation = 'source-atop';
    const sh = g.createLinearGradient(0, 90, 0, 200); sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(150,165,175,.55)');
    g.fillStyle = sh; g.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const clouds = new THREE.Group(); scene.add(clouds);
  const SKY = {   // per weather look: how many cloud banks show, their colour, opacity and drift speed
    'clear-hot': { n: 6, color: '#ffffff', op: 0.55, wind: 5 }, 'extreme-heat': { n: 4, color: '#fff6ec', op: 0.45, wind: 3 },
    cloudy: { n: 24, color: '#e4ebe8', op: 0.75, wind: 8 }, rain: { n: 28, color: '#a7b2b8', op: 0.82, wind: 11 },
    thunderstorm: { n: 30, color: '#7b8790', op: 0.86, wind: 15 }, typhoon: { n: 32, color: '#86929b', op: 0.86, wind: 30 },
    night: { n: 10, color: '#56646e', op: 0.5, wind: 5 }
  };
  (function(){
    const rnd = seeded(42), span = { x0: -760, x1: 760, z0: -560, z1: 560 };
    for (let i = 0; i < (LITE || opts.preview ? 14 : 32); i++){
      const bank = new THREE.Group(), y = CLOUD_LOW + rnd() * (CLOUD_HIGH - CLOUD_LOW), w = 0.7 + rnd() * 0.8;
      bank.position.set(span.x0 + rnd() * (span.x1 - span.x0), y, span.z0 + rnd() * (span.z1 - span.z0));
      const parts = 7 + Math.floor(rnd() * 5);
      for (let p = 0; p < parts; p++){
        /* a heap: bigger puffs in the middle and higher up, smaller ones low at the sides */
        const u = (rnd() - 0.5) * 2, edge = Math.abs(u), size = (150 - edge * 70 + rnd() * 40) * w;
        const m = new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0, fog: false });
        const sp = new THREE.Sprite(m);
        sp.scale.set(size * 1.7, size * 0.95, 1);
        sp.position.set(u * 150 * w, (1 - edge) * 34 * w + rnd() * 10, (rnd() - 0.5) * 110 * w);
        sp.userData.shade = 1;   // one tint for all (the picture itself is greyer underneath): no flicker from draw order
        bank.add(sp);
      }
      clouds.add(bank);
    }
  })();
  const tmpColor = new THREE.Color(), tmpV = new THREE.Vector3(), tmpP = new THREE.Vector3();
  const skyNow = { op: 0, color: new THREE.Color('#ffffff') };
  function skyLook(){ return SKY[state.scene] || SKY['clear-hot']; }
  let cloudFly = 0;   // 0 resting … 1 flying, eased
  function tickClouds(dt){
    const look = skyLook(), still = lessMotion(), k = Math.min(1, dt * 1.5);
    cloudFly += ((fly ? 1 : 0) - cloudFly) * Math.min(1, dt * 0.7);
    skyNow.op += (look.op - skyNow.op) * k;
    skyNow.color.lerp(tmpColor.set(look.color), k);
    clouds.children.forEach(function(bank, i){
      if (!still){ bank.position.x += look.wind * dt; if (bank.position.x > 820) bank.position.x = -820; }
      const v = bank.userData.v = (bank.userData.v || 0) + ((i < look.n ? 1 : 0) - (bank.userData.v || 0)) * Math.min(1, dt * 0.8);
      /* resting: clouds near the middle of the picture almost vanish; towards the edges they can show.
         Flying: they all show, so the camera visibly passes through them. Blended, never switched. */
      tmpP.copy(bank.position).project(camera);
      const off = Math.max(Math.abs(tmpP.x), Math.abs(tmpP.y));
      const rest = 0.06 + Math.min(1, Math.max(0, (off - 0.45) / 0.5)) * 0.5;
      const op = rest + (0.6 - rest) * cloudFly;
      const target = skyNow.op * v * op;
      bank.userData.op = (bank.userData.op == null ? target : bank.userData.op + (target - bank.userData.op) * Math.min(1, dt * 2));   // eased, so nothing pops
      /* hidden clouds are not drawn at all (they used to be drawn at zero opacity) */
      bank.visible = bank.userData.op > 0.004;
      if (!bank.visible) return;
      bank.children.forEach(function(sp){
        const d = tmpV.copy(sp.position).add(bank.position).distanceTo(camera.position), s = sp.scale.x;
        sp.material.opacity = bank.userData.op * Math.min(1, Math.max(0, (d - s * 0.25) / (s * 0.6)));   // each puff thins as the camera goes into it
        sp.material.color.copy(skyNow.color);
      });
    });
  }

  /* a soft white-out over the whole view while the camera is inside the cloud layer */
  const veil = document.createElement('div'); veil.className = 't3-veil'; el.appendChild(veil);

  /* birds: a few small flocks gliding over the land on clear days. Each bird has bent wings (inner and outer part)
     and alternates a few flaps with a glide, like real birds; far ones fade into the haze. */
  const birds = new THREE.Group(); scene.add(birds);
  const birdMat = new THREE.MeshBasicMaterial({ color: '#13211a', side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
  const innerGeo = new THREE.BufferGeometry(); innerGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.9, 0, 0, 0.7, 2.2, 0, 0.1], 3));
  const outerGeo = new THREE.BufferGeometry(); outerGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.45, 0, 0, 0.35, 2.4, 0, -0.5], 3));
  const bodyGeo = new THREE.BufferGeometry(); bodyGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.25, 0, -1.2, 0.25, 0, -1.2, 0, 0, 1.4], 3));
  function wing(side){
    const inner = new THREE.Group(), outer = new THREE.Group();
    inner.add(new THREE.Mesh(innerGeo, birdMat)); outer.add(new THREE.Mesh(outerGeo, birdMat));
    outer.position.x = 2.2; inner.add(outer); inner.scale.x = side; return { inner: inner, outer: outer };
  }
  const flocks = [{ cx: 120, cz: -90, r: 110, y: 95, sp: 0.05 }, { cx: -330, cz: -170, r: 90, y: 80, sp: -0.04 }, { cx: 380, cz: 40, r: 75, y: 88, sp: 0.06 }].map(function(f, fi){
    const g = new THREE.Group(), rnd = seeded(fi + 11), list = [];
    for (let i = 0; i < 5; i++){
      const b = new THREE.Group(), l = wing(1), r = wing(-1);
      b.add(new THREE.Mesh(bodyGeo, birdMat)); b.add(l.inner); b.add(r.inner); b.scale.setScalar(0.95);
      const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1;   // a loose V
      b.userData = { ph: rnd() * 6, l: l, r: r, home: new THREE.Vector3(side * row * 7 + (rnd() - 0.5) * 3, (rnd() - 0.5) * 3, -row * 8), wob: rnd() * 6 };
      b.position.copy(b.userData.home);
      g.add(b); list.push(b);
    }
    birds.add(g); return { f: f, g: g, list: list, a: fi * 2 };
  });
  function tickBirds(t, dt){
    const on = !state.scene || state.scene === 'clear-hot' || state.scene === 'extreme-heat';
    birds.visible = on; if (!on) return;
    flocks.forEach(function(k){
      k.a += k.f.sp * dt * 2;
      k.g.position.set(k.f.cx + Math.cos(k.a) * k.f.r, k.f.y + Math.sin(k.a * 3) * 4, k.f.cz + Math.sin(k.a) * k.f.r * 0.7);
      k.g.rotation.y = -k.a + (k.f.sp > 0 ? 0 : Math.PI);   // heading along the circle
      k.list.forEach(function(b){
        const u = b.userData, s = t / 1000 + u.ph;
        const flapping = Math.max(0, Math.sin(s * 0.9));                // flap for a while, then glide
        const beat = Math.sin(s * 9) * 0.55 * flapping + 0.12;          // a slight upward set while gliding
        u.l.inner.rotation.z = beat; u.r.inner.rotation.z = beat;
        u.l.outer.rotation.z = beat * 0.6; u.r.outer.rotation.z = beat * 0.6;
        b.position.set(u.home.x + Math.sin(s * 0.7 + u.wob) * 1.2, u.home.y + Math.sin(s * 1.3 + u.wob) * 0.8, u.home.z);
      });
    });
  }

  /* ---------- night lights: house lights seen from above, like a night satellite picture ----------
     Small warm dots on the ground itself, so they stay put as the camera moves. Dense round each town centre
     (the poblacion), smaller clusters for barangays in the lowlands, none on the sea or high in the mountains.
     The same places every time (seeded), and only at night. */
  const glowTex = (function(){
    const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c);
  })();
  const lightMat = new THREE.PointsMaterial({ size: 2.4, map: glowTex, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false });
  let lights = null, lightsOn = 0;
  const TOWN_SIZE = { daet: 2.2, labo: 1.4, 'jose-panganiban': 1.4, paracale: 1.2, mercedes: 1.1, vinzons: 1.0 };
  function buildLights(){
    const pos = [], col = [], info = [], warm = new THREE.Color('#ffc861'), white = new THREE.Color('#fff0c8'), c = new THREE.Color();
    shapes.forEach(function(s, si){
      const rnd = seeded(1000 + si * 97), inside = function(x, y){ return s.polys.some(function(p){ return inPoly([x, y], p[0]); }); };
      const gauss = function(){ return Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd()); };
      const add = function(x, y, bright){
        if (!inside(x, y)) return false;
        const m = metresAt(H, x, y); if (m <= 1 || m > 420) return false;
        const p = W(x, y); pos.push(p.x, lift(m) + 0.5, p.z);
        c.copy(rnd() < 0.2 ? white : warm).multiplyScalar(1.5 * bright * (0.55 + rnd() * 0.45)); col.push(c.r, c.g, c.b); info.push(s.id, x, y);
        return true;
      };
      const k = TOWN_SIZE[s.id] || 0.85;
      /* the poblacion: a bright core and a looser ring of houses */
      for (let i = 0; i < 90 * k; i++) add(s.anchor[0] + gauss() * 3.2, s.anchor[1] + gauss() * 3.2, 1);
      for (let i = 0; i < 110 * k; i++) add(s.anchor[0] + gauss() * 9, s.anchor[1] + gauss() * 9, 0.8);
      /* barangays: small clusters on low ground, with a thin line of houses back toward the town centre (the road) */
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; s.big.forEach(function(p){ x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
      let made = 0;
      for (let t = 0; t < 400 && made < 16 * k; t++){
        const bx = x0 + rnd() * (x1 - x0), by = y0 + rnd() * (y1 - y0);
        if (!inside(bx, by) || metresAt(H, bx, by) > 160 || metresAt(H, bx, by) <= 1) continue;
        made++;
        for (let i = 0; i < 12; i++) add(bx + gauss() * 1.8, by + gauss() * 1.8, 0.7);
        for (let i = 0; i < 10; i++){ const f = rnd(); add(bx + (s.anchor[0] - bx) * f + gauss() * 0.8, by + (s.anchor[1] - by) * f + gauss() * 0.8, 0.45); }
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    lights = new THREE.Points(geo, lightMat); lights.renderOrder = 2; scene.add(lights);
    lights.userData = { base: Float32Array.from(col), info: info };
    blackout();
  }
  /* a power interruption switches the house lights off where it is: the whole town, only its listed barangays
     (half-lit where only part of a barangay is out), or all but the barangays that still have power.
     A scheduled one leaves the lights on until it starts. */
  function blackout(){
    if (!lights) return;
    const base = lights.userData.base, info = lights.userData.info, attr = lights.geometry.attributes.color, arr = attr.array;
    const out = {}; (state.fills || []).forEach(function(f){ if (f.kind === 'power' && !f.soon) (out[f.town] = out[f.town] || []).push(f); });
    const inB = function(town, names, x, y){ return names.some(function(n){ const r = (bgyPolys[town] || {})[normBgy(n)]; return r && r.some(function(ring){ return inPoly([x, y], ring); }); }); };
    const left = function(f, x, y){ return f.mode === 'some' ? (inB(f.town, f.in, x, y) ? 0 : inB(f.town, f.part, x, y) ? 0.45 : 1) : f.mode === 'except' ? (inB(f.town, f.out, x, y) ? 1 : 0) : 0; };
    for (let i = 0, j = 0; i < base.length; i += 3, j += 3){
      const fs = out[info[j]]; let k = 1;
      if (fs) fs.forEach(function(f){ k = Math.min(k, left(f, info[j + 1], info[j + 2])); });
      arr[i] = base[i] * k; arr[i + 1] = base[i + 1] * k; arr[i + 2] = base[i + 2] * k;
    }
    attr.needsUpdate = true;
  }
  /* fades in at night and out by day (about 1.5 s) */
  function tickLights(dt){
    if (!lights) return false;
    const want = state.night || state.scene === 'night' ? 1 : 0;   // by the clock (rain at night still has its lights), or when staff lock the Night look
    lightsOn += (want - lightsOn) * (dt >= 1 ? 1 : Math.min(1, dt * 2));
    lightMat.opacity = lightsOn * 0.95; lights.visible = lightsOn > 0.01;
    lightMat.size = Math.max(1.8, view.dist * 0.0062);   // about the same few pixels whether the camera is near or far
    sun.intensity = 2.9 - lightsOn * 2.3; hemi.intensity = 0.7 - lightsOn * 0.42;   // the ground goes dark at night so the lights show
    return Math.abs(want - lightsOn) > 0.01;
  }

  /* ---------- names and markers (HTML over the 3D view) ---------- */
  function buildLabels(){
    shapes.forEach(function(s){
      const e = document.createElement('div'); e.className = 't3-label';
      e.innerHTML = '<span class="t3-ann" hidden></span><i class="t3-dot mk"><i class="dot"></i></i><b>' + esc(MAP_SHORT[s.id] || s.name) + '</b>';
      if (opts.interactive){ e.tabIndex = 0; e.setAttribute('role', 'button'); e.setAttribute('aria-label', s.name + ': open town page'); e.setAttribute('data-town', s.id); }
      labels.appendChild(e); labelEls[s.id] = e;
    });
    /* other places viewers know by name (not towns): written in italics, like names on a sea chart */
    PLACE_NAMES.forEach(function(p){ const e = document.createElement('div'); e.className = 't3-place'; e.textContent = p.name; labels.appendChild(e); p.el = e; p.at = null; });
  }
  const PLACE_NAMES = [{ name: 'Calaguas Islands', lonlat: [123.03, 14.505] }];
  const labelAt = {}, labelWas = {}, pv = new THREE.Vector3();
  let boxW = 0, boxH = 0;
  function placeLabels(){
    const w = boxW || el.clientWidth, h = boxH || el.clientHeight;
    shapes.forEach(function(s){
      const e = labelEls[s.id]; if (!e) return;
      let at = labelAt[s.id];
      if (!at || (H && !at.h)){ at = labelAt[s.id] = W(s.anchor[0], s.anchor[1]); at.y = H ? lift(metresAt(H, s.anchor[0], s.anchor[1])) + 2 : 2; at.h = !!H; }
      pv.copy(at).project(camera);
      const vis = pv.z < 1 && pv.x > -1.1 && pv.x < 1.1 && pv.y > -1.1 && pv.y < 1.1;
      const tr = 'translate(' + ((pv.x + 1) / 2 * w).toFixed(1) + 'px,' + ((1 - pv.y) / 2 * h).toFixed(1) + 'px) translate(-50%,-50%)';
      const was = labelWas[s.id] || (labelWas[s.id] = {});
      if (was.vis !== vis){ was.vis = vis; e.style.visibility = vis ? 'visible' : 'hidden'; }
      if (vis && was.tr !== tr){ was.tr = tr; e.style.transform = tr; }
      const spot = s.id === state.spotlight; if (was.spot !== spot){ was.spot = spot; e.classList.toggle('spot', spot); }
    });
    PLACE_NAMES.forEach(function(p){
      if (!p.el) return;
      if (!p.at){ const m = pt(p.lonlat); p.at = W(m[0], m[1]); p.at.y = 4; }
      pv.copy(p.at).project(camera);
      const vis = pv.z < 1 && pv.x > -1.05 && pv.x < 1.05 && pv.y > -1.05 && pv.y < 1.05;
      if (p.vis !== vis){ p.vis = vis; p.el.style.visibility = vis ? 'visible' : 'hidden'; }
      const tr = 'translate(' + ((pv.x + 1) / 2 * w).toFixed(1) + 'px,' + ((1 - pv.y) / 2 * h).toFixed(1) + 'px) translate(-50%,-50%)';
      if (vis && p.tr !== tr){ p.tr = tr; p.el.style.transform = tr; }
    });
  }
  /* a town's marker: the first drawing just shows them; after that a new one pops in with a ripple (so a new
     announcement is seen on air), a changed type flips over, and an ended one shrinks away */
  const markWas = {}; let markedOnce = false;
  function paintLabels(){
    const animate = markedOnce && !lessMotion();
    shapes.forEach(function(s){
      const e = labelEls[s.id]; if (!e) return; const kind = state.marked[s.id] || null, a = e.querySelector('.t3-ann'), was = markWas[s.id] || null;
      markWas[s.id] = kind;
      e.querySelector('.dot').style.background = state.heat;
      if (!kind){
        if (was && animate){ a.className = a.className.replace(/ (pop|swap)/g, '') + ' out'; setTimeout(function(){ if (!markWas[s.id]){ a.hidden = true; a.classList.remove('out'); } }, 320); }
        else if (!was || !animate) a.hidden = true;
        return;
      }
      const motion = !animate ? '' : !was ? ' pop' : was !== kind ? ' swap' : (a.className.match(/ (pop|swap)/) || [''])[0];
      a.hidden = false;
      a.className = 't3-ann' + (typeof kind === 'string' ? ' k-' + kind : '') + motion;
      a.innerHTML = ic(kind === 'clear' ? 'check' : typeof kind === 'string' ? KIND_ICON[kind] || 'general' : 'general');
      if (motion === ' pop' || motion === ' swap'){ void a.offsetWidth; setTimeout(function(){ a.classList.remove('pop', 'swap'); }, 3400); }
    });
    markedOnce = true;
  }

  /* ---------- roads and barangays (data/places.json, made by tools/make-places.js) ----------
     Main roads are thin pale lines laid on the ground, always there but quiet; at night they glow warm, like the
     house lights. Barangay borders and names only come in when the camera is down at a town, so the province view
     stays clean. They are real lines (not painted into the ground picture), so they stay sharp up close. */
  const places = { roads: null, bgy: null, names: [], town: null, near: 0 };
  function groundY(mx, my){ if (!H) return 0; const m = metresAt(H, mx, my) * (opts.seeThrough ? edgeFade(mx, my) : 1); return m > 0.5 ? lift(m) + 0.12 : 0; }
  /* a line of points (map units) laid on the ground: long steps are split so the line follows the hills */
  /* inside the province or not, from a small picture of the towns (quicker than testing each point against each town) */
  let inMask = null, bgyMask = null;
  function inside(x, y){
    if (!inMask){
      const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.beginPath(); shapes.forEach(function(sh){ sh.polys.forEach(function(p){ p.forEach(function(r){ r.forEach(function(q, i){ const X = (q[0] - BOX.x) / BOX.w * S, Y = (q[1] - BOX.y) / BOX.h * S; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.closePath(); }); }); }); g.fill('evenodd');
      const d = g.getImageData(0, 0, S, S).data; inMask = { S: S, d: d };
    }
    const X = Math.floor((x - BOX.x) / BOX.w * inMask.S), Y = Math.floor((y - BOX.y) / BOX.h * inMask.S);
    return X >= 0 && Y >= 0 && X < inMask.S && Y < inMask.S && inMask.d[(Y * inMask.S + X) * 4] > 128;
  }
  /* strictly inside a municipality, clear of town borders and coastlines (so barangay lines stop at the border) */
  function strictlyInside(x, y){
    if (!bgyMask){
      const W2 = 1024, H2 = Math.round(1024 * BOX.h / BOX.w), c = document.createElement('canvas'); c.width = W2; c.height = H2; const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.beginPath(); shapes.forEach(function(sh){ sh.polys.forEach(function(p){ p.forEach(function(r){ r.forEach(function(q, i){ const X = (q[0] - BOX.x) / BOX.w * W2, Y = (q[1] - BOX.y) / BOX.h * H2; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.closePath(); }); }); }); g.fill('evenodd');
      g.strokeStyle = '#000'; g.lineWidth = 5; g.lineJoin = 'round'; g.stroke();
      bgyMask = { w: W2, h: H2, d: g.getImageData(0, 0, W2, H2).data };
    }
    const X = Math.floor((x - BOX.x) / BOX.w * bgyMask.w), Y = Math.floor((y - BOX.y) / BOX.h * bgyMask.h);
    return X >= 0 && Y >= 0 && X < bgyMask.w && Y < bgyMask.h && bgyMask.d[(Y * bgyMask.w + X) * 4] > 128;
  }
  function drape(points, alpha, pos, col, dimOutside, yOff, clipTown){
    const liftY = yOff || 0.7;
    for (let i = 1; i < points.length; i++){
      const a = points[i - 1], b = points[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3));
      for (let j = 0; j < n; j++){
        const t0 = j / n, t1 = (j + 1) / n;
        const mx = a[0] + (b[0] - a[0]) * ((t0 + t1) / 2), my = a[1] + (b[1] - a[1]) * ((t0 + t1) / 2);
        if (clipTown && !strictlyInside(mx, my)) continue;
        [t0, t1].forEach(function(t){
          const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, w = W(x, y);
          pos.push(w.x, groundY(x, y) + liftY, w.z); col.push(1, 1, 1, alpha * (opts.seeThrough ? edgeFade(x, y) : 1) * (dimOutside && !inside(x, y) ? 0.22 : 1));
        });
      }
    }
  }
  function lineMesh(pos, col, mat, order){
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    const m = new THREE.LineSegments(g, mat); m.renderOrder = order || 1; scene.add(m); return m;
  }
  const later = window.requestIdleCallback ? function(fn){ requestIdleCallback(fn, { timeout: 120 }); } : function(fn){ setTimeout(fn, 16); };
  function buildPlaces(data){
    const q = data.q || 1, unpack = function(f){ const out = []; let x = 0, y = 0; for (let i = 0; i < f.length; i += 2){ x += f[i]; y += f[i + 1]; out.push(pt([x / q, y / q])); } return out; };
    const rp = [], rc = [], bgyP = {}, byTown = {}, idOf = {}, jobs = [], tp = {};
    TOWNS.forEach(function(t){ idOf[t.psgc] = t.id; });
    /* roads: main ones a little stronger than the smaller ones; neighbouring provinces' roads stay faint */
    (data.roads || []).forEach(function(r){ jobs.push(function(){ drape(unpack(r.p), r.c === 0 ? 1 : r.c === 1 ? 0.7 : 0.45, rp, rc, true); }); });
    /* the town borders: sharp lines laid on the hills, crisp at any zoom (a line in the ground picture blurs when the camera is close) */
    shapes.forEach(function(sh){ jobs.push(function(){ const o = tp[sh.id] = { p: [], c: [] }; sh.polys.forEach(function(poly){ poly.forEach(function(r){ drape(r.concat([r[0]]), 1, o.p, o.c, false, 1.1); }); }); }); });
    (data.bgy || []).forEach(function(b){ jobs.push(function(){
      let big = null, bigA = 0;
      const rings = b.p.map(unpack);
      rings.forEach(function(ring){ const a = mapArea(ring); if (a > bigA){ bigA = a; big = ring; } });
      const id = idOf[b.m]; if (!id || !big) return;
      const c = mapCentroid(big), clip = inside(c[0], c[1]);
      const bl = bgyP[id] = bgyP[id] || { p: [], c: [] };
      rings.forEach(function(ring){ drape(ring, 1, bl.p, bl.c, false, 0.95, clip); });
      (bgyPolys[id] = bgyPolys[id] || {})[normBgy(b.n)] = rings;   // for colouring barangays
      (byTown[id] = byTown[id] || []).push({ name: b.n, at: W(c[0], c[1]).setY(groundY(c[0], c[1]) + 2), area: bigA });
    }); });
    let i = 0;
    (function work(){
      if (destroyed) return;
      const end = performance.now() + 6;
      while (i < jobs.length && performance.now() < end) jobs[i++]();
      if (i < jobs.length){ later(work); return; }
      places.roadMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, opacity: 0.5, color: '#F4E8C8', fog: true });
      places.roads = lineMesh(rp, rc, places.roadMat);
      /* barangay borders: drawn once where two barangays meet (the second copy fails the depth test) */
      places.bgyMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth, opacity: 0, color: '#DDEFE3', fog: true });
      /* one set of barangay lines per town: only the town on screen shows its own (all 282 at once was a web) */
      places.bgyBy = {}; Object.keys(bgyP).forEach(function(id){ const m = lineMesh(bgyP[id].p, bgyP[id].c, places.bgyMat, 2); m.visible = false; places.bgyBy[id] = m; });
      places.bgy = true;
      /* town borders: spotlight town renders last (renderOrder 4) so it always sits cleanly on top */
      places.townMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth, opacity: 0.65, color: '#E9F2EC', fog: true });
      places.spotMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth, opacity: 1, color: '#FFFFFF', fog: true });
      places.townBy = {}; Object.keys(tp).forEach(function(id){ places.townBy[id] = lineMesh(tp[id].p, tp[id].c, places.townMat, 3); });
      places.spotOn = undefined;
      places.byTown = byTown;
      paintPlaces(); paintGround(); prewarm(); kick();   // the ground again: barangay fills can be drawn now
    })();
  }
  /* the map's drawing programs (ground, clouds, lines) and its ground picture are prepared in the background, so the
     moment the globe hands over to the map, and the first time clouds show, there is no pause */
  function prewarm(){
    clouds.children.forEach(function(bk){ bk.visible = true; });   // hidden things are skipped; the clouds put themselves right on the next frame
    try { renderer.initTexture(texture); } catch (e) {}
    try { if (renderer.compileAsync) renderer.compileAsync(scene, camera).catch(function(){}); else renderer.compile(scene, camera); } catch (e) {}
  }
  /* day: pale roads; night: warm glow */
  function paintPlaces(){
    if (!places.roads) return;
    const night = state.night || state.scene === 'night';
    places.roadMat.color.set(night ? '#FFC870' : '#F4E8C8');
    places.roadMat.opacity = night ? 0.6 : 0.42;
  }
  /* the names of the barangays of the town the camera is at, with names that would overlap left out */
  const bgyBox = document.createElement('div'); bgyBox.className = 't3-bgys'; labels.appendChild(bgyBox);
  function tickPlaces(){
    if (!places.bgy) return;
    const town = state.flyTarget || null;
    if (places.spotOn !== state.spotlight){ const was = places.townBy[places.spotOn], now = places.townBy[state.spotlight]; if (was){ was.material = places.townMat; was.renderOrder = 3; } if (now){ now.material = places.spotMat; now.renderOrder = 4; } places.spotOn = state.spotlight; }
    if (town && places.refFor !== town){ places.refFor = town; places.refDist = goal(town).dist; }
    const refDist = town ? places.refDist : 0;
    const near = town ? Math.min(1, Math.max(0, 1 - Math.max(0, view.dist - refDist) / 350)) : 0;
    places.near = near;
    places.bgyMat.opacity = near * 0.42;
    Object.keys(places.bgyBy).forEach(function(id){ const v = id === town && near > 0.01; if (places.bgyBy[id].visible !== v) places.bgyBy[id].visible = v; });
    const hitKey = town ? JSON.stringify((state.fills || []).filter(function(f){ return f.town === town && f.mode === 'some'; })) : '';
    if (town !== places.town || hitKey !== places.hitKey){
      places.town = town; places.hitKey = hitKey; places.turnAt = 0; bgyBox.innerHTML = '';
      /* the barangays an announcement names get its colour and a dot, and are placed first so they are never left out */
      const hit = {};
      (hitKey ? JSON.parse(hitKey) : []).forEach(function(f){ f.in.concat(f.part).forEach(function(n){ const k = normBgy(n), r = KIND_RANK[f.kind] == null ? 9 : KIND_RANK[f.kind];
        if (!hit[k] || r < hit[k].r) hit[k] = { kind: f.kind, r: r, soon: f.soon }; }); });
      places.names = (town && places.byTown[town] || []).slice().sort(function(a, b){ return (hit[normBgy(b.name)] ? 1 : 0) - (hit[normBgy(a.name)] ? 1 : 0) || b.area - a.area; }).map(function(b){
        const h = hit[normBgy(b.name)];
        const e = document.createElement('span'); e.className = 't3-bgy' + (h ? ' hit k-' + h.kind + (h.soon ? ' soon' : '') : ''); e.textContent = b.name; bgyBox.appendChild(e);
        return { el: e, at: b.at, w: b.name.length * (h ? 7.6 : 6.4) + (h ? 26 : 8), tr: '', vis: null, hit: !!h };
      });
    }
    const op = near > 0.45 ? String(Math.min(1, (near - 0.45) / 0.3)) : '0';
    if (bgyBox.style.opacity !== op) bgyBox.style.opacity = op;
    if (op === '0') return;
    const w = boxW || el.clientWidth, h = boxH || el.clientHeight, taken = [];
    places.names.forEach(function(b){
      pv.copy(b.at).project(camera);
      const x = (pv.x + 1) / 2 * w, y = (1 - pv.y) / 2 * h;
      let vis = pv.z < 1 && pv.x > -1 && pv.x < 1 && pv.y > -1 && pv.y < 1;
      /* a name already showing keeps its place unless another truly covers it, and a hidden one waits for some room:
         so names do not blink on and off as the camera pans */
      if (vis){ const pad = b.vis ? -5 : 1, r = [x - b.w / 2 - pad, y - 8 - pad, x + b.w / 2 + pad, y + 8 + pad]; vis = !taken.some(function(o){ return r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1]; }); if (vis) taken.push(r); }
      if (b.vis !== vis){ b.vis = vis; b.el.classList.toggle('on', vis); }   // fades in and out (see .t3-bgy)
      const tr = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-50%)';   // sub-pixel: glides with the pan instead of stepping
      if (b.tr !== tr){ b.tr = tr; b.el.style.transform = tr; }
    });
    /* a town with more names than room (Labo): every 9 s the names left out go first, so each barangay gets its turn on screen.
       Names an announcement points to always stay. */
    const now = performance.now();
    if (!places.turnAt) places.turnAt = now + 9000;
    else if (now > places.turnAt){
      places.turnAt = now + 9000;
      const rest = places.names.filter(function(n){ return !n.hit; }), out = rest.filter(function(n){ return !n.vis; });
      if (out.length) places.names = places.names.filter(function(n){ return n.hit; }).concat(out, rest.filter(function(n){ return n.vis; }));
    }
  }

  /* ---------- camera: province view and town views, with gliding between them ---------- */
  const view = { target: new THREE.Vector3(), dist: 1500, polar: 0.62, azim: 0 };   // polar = tilt from straight down (radians)
  function home(){
    const b = shapes.reduce(function(a, s){ s.big.forEach(function(p){ a[0] = Math.min(a[0], p[0]); a[1] = Math.min(a[1], p[1]); a[2] = Math.max(a[2], p[0]); a[3] = Math.max(a[3], p[1]); }); return a; }, [1e9, 1e9, -1e9, -1e9]);
    return { cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, size: Math.max((b[2] - b[0]) / fitAspect(), b[3] - b[1]) };
  }
  function goal(id){
    const fit = function(size){ return size / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.22; };   // distance at which a span of this height fills the view
    if (!id){ const h = home(); return { target: W(h.cx, h.cy).setY(10), dist: fit(h.size) * (opts.orbit ? 0.9 : 1), polar: opts.flat ? 0 : 0.5 }; }   // the stream: the province a little bigger in the open space
    const s = shapes.find(function(x){ return x.id === id; }); if (!s) return goal(null);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; s.big.forEach(function(p){ x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    const size = Math.max((x1 - x0) / fitAspect(), y1 - y0, 55) * 1.05;
    const g = { target: W((x0 + x1) / 2, (y0 + y1) / 2).setY(H ? lift(metresAt(H, (x0 + x1) / 2, (y0 + y1) / 2)) * 0.6 : 0), dist: fit(size), polar: opts.flat ? 0 : (opts.tilt || 0.72) };
    g.dist = Math.max(fit(55) * 0.7, closeFit(s, g));   // never so close that the ground turns to mush
    return g;
  }
  /* A town fills the open map between the panels, header and ticker: the camera is set by where the town's outline really
     lands on screen (tilt and hills included), checked at the turns the slow orbit swings through, so no turn pushes it off */
  const fitCam = new THREE.PerspectiveCamera(), fitV = new THREE.Vector3();
  function closeFit(s, g){
    const w = el.clientWidth || 1, h = el.clientHeight || 1, fw = Math.max(80, w - insetL - insetR), fh = Math.max(80, h - insetT - insetB);
    const cx = insetL + fw / 2, cy = insetT + fh / 2, FILL = 1;   // at the widest orbit turn the outline just meets the panels; most of the time it sits inside
    const step = Math.max(1, Math.floor(s.big.length / 160)), pts = [];
    for (let i = 0; i < s.big.length; i += step){ const p = s.big[i], v = W(p[0], p[1]); v.y = H ? lift(metresAt(H, p[0], p[1])) : 0; pts.push(v); }
    const turns = opts.orbit ? [-ORBIT_HALF, -ORBIT_HALF / 2, 0, ORBIT_HALF / 2, ORBIT_HALF] : [view.azim];
    fitCam.copy(camera);
    let d = g.dist;
    for (let k = 0; k < 4; k++){
      let worst = 0;
      turns.forEach(function(az){
        const sp = Math.sin(g.polar), cp = Math.cos(g.polar);
        fitCam.position.set(g.target.x + d * sp * Math.sin(az), g.target.y + d * cp, g.target.z + d * sp * Math.cos(az));
        fitCam.lookAt(g.target); fitCam.updateMatrixWorld(); fitCam.updateProjectionMatrix();
        pts.forEach(function(v){ fitV.copy(v).project(fitCam); const x = (fitV.x + 1) / 2 * w, y = (1 - fitV.y) / 2 * h;
          worst = Math.max(worst, Math.abs(x - cx) / (fw / 2), Math.abs(y - cy) / (fh / 2)); });
      });
      if (!(worst > 0)) break;
      const next = d * (0.35 + 0.65 * worst / FILL);   // the eased step settles in a few rounds (perspective is not linear)
      if (Math.abs(next - d) < d * 0.01) break; d = next;
    }
    return d;
  }
  function applyView(){
    const v = view, sp = Math.sin(v.polar), cp = Math.cos(v.polar);
    camera.position.set(v.target.x + v.dist * sp * Math.sin(v.azim), v.target.y + v.dist * cp, v.target.z + v.dist * sp * Math.cos(v.azim));
    camera.lookAt(v.target);
    scene.fog.near = v.dist * 0.9; scene.fog.far = v.dist * 2.6;   // the far hills fade into the haze
  }
  const ORBIT_S = 240, ORBIT_HALF = Math.PI / 2;   // one full swing there and back, in seconds; how far each side
  let orbitT = 0;
  let fly = null, raf = 0, last = 0;
  function flyTo(id, o){
    o = o || {};
    const g = goal(id);
    if (o.instant || lessMotion()){ view.target.copy(g.target); view.dist = g.dist; view.polar = lessMotion() ? 0 : g.polar; fly = null; kick(); return; }
    const from = { target: view.target.clone(), dist: view.dist, polar: view.polar };
    /* between two towns the camera rises in an arc, up through the clouds and down again */
    const across = from.target.distanceTo(g.target), hop = Math.max(0, Math.min(820, across * 1.1) - Math.abs(g.dist - from.dist) * 0.6);
    /* longer trips take longer (2.4 s for a near town or a zoom, up to 4 s across the province), so the speed feels even */
    let ms = o.ms || Math.round(Math.max(2400, Math.min(4000, 2000 + across * 2.4 + Math.abs(g.dist - from.dist) * 0.5)));
    if (opts.preview && !o.ms) ms = Math.min(1200, Math.round(ms * 0.45));   // the control panel's small preview shows a change at once; the stream keeps its slow glide
    fly = { from: from, to: g, hop: hop, t0: performance.now(), ms: ms };
    kick();
  }

  /* ---------- drawing (only while something moves) ---------- */
  /* ---------- the opening: from Earth down to Camarines Norte ----------
     A dark-green globe with a glowing grid and stars; the province's own satellite picture sits on its spot,
     with a pulsing pin. The camera spins in from space, dives through a soft flash, and lands on the map.
     About 6 seconds, once, when the stream page opens (never with Reduce motion, never in the panel's preview). */
  const SATB = { lon0: 121.92303, lon1: 123.47007, lat0: 13.59564, lat1: 14.73597 };   // the satellite picture = BOX
  const KM_PER_UNIT = (SATB.lon1 - SATB.lon0) * 111.32 * Math.cos((SATB.lat0 + SATB.lat1) / 2 * Math.PI / 180) / BOX.w;
  const EARTH_KM = 6371, INTRO_MS = 4800, START_KM = 6.2 * EARTH_KM;
  /* the province's middle, in longitude and latitude, so the globe aims exactly where the map will be */
  let PIN = { lon: 122.75, lat: 14.15 };
  function aimPin(){ const hm = home(); PIN = { lon: SATB.lon0 + (hm.cx - BOX.x) / BOX.w * (SATB.lon1 - SATB.lon0), lat: SATB.lat1 - (hm.cy - BOX.y) / BOX.h * (SATB.lat1 - SATB.lat0) }; }
  function introCurve(k, endKm){ return Math.exp(Math.log(START_KM) + (Math.log(endKm) - Math.log(START_KM)) * ease(Math.min(1, Math.max(0, k)))); }   // km above the ground
  let intro = null;
  function lonLatDir(lon, lat){ const phi = (lon + 180) * Math.PI / 180, th = (90 - lat) * Math.PI / 180; return new THREE.Vector3(-Math.cos(phi) * Math.sin(th), Math.cos(th), Math.sin(phi) * Math.sin(th)); }
  /* the countries of the world, painted onto the globe: land in PIO green with lighter borders, the sea dark.
     The picture is "equirectangular": x is longitude, y is latitude, which is how the sphere is wrapped. */
  let world = null;
  /* data/world.json keeps each outline as whole-number steps (see tools/make-world.js); back to [lon, lat] points */
  function unpackWorld(w){
    if (!w || !w.countries) return null;
    const q = w.q || 1;
    return w.countries.map(function(cn){ return { n: cn.n, p: cn.p.map(function(f){
      if (Array.isArray(f[0])) return f;   // already points
      const pts = []; let x = 0, y = 0; for (let i = 0; i < f.length; i += 2){ x += f[i]; y += f[i + 1]; pts.push([x / q, y / q]); } return pts; }) }; });
  }
  /* paint the countries over a stretch of longitude and latitude (the whole Earth, or a close-up patch) */
  function paintMap(W, Hh, lon0, lon1, lat0, lat1, sea){
    const c = document.createElement('canvas'); c.width = W; c.height = Hh;
    const g = c.getContext('2d'), X = function(lon){ return (lon - lon0) / (lon1 - lon0) * W; }, Y = function(lat){ return (lat1 - lat) / (lat1 - lat0) * Hh; };
    const px = W / (lon1 - lon0);   // pixels per degree
    if (sea){ g.fillStyle = sea; g.fillRect(0, 0, W, Hh); }
    const trace = function(list){ g.beginPath(); list.forEach(function(cn){ cn.p.forEach(function(ring){ ring.forEach(function(pt, i){ i ? g.lineTo(X(pt[0]), Y(pt[1])) : g.moveTo(X(pt[0]), Y(pt[1])); }); g.closePath(); }); }); };
    const near = world.filter(function(cn){ return cn.p.some(function(r){ return r.some(function(p){ return p[0] >= lon0 - 5 && p[0] <= lon1 + 5 && p[1] >= lat0 - 5 && p[1] <= lat1 + 5; }); }); });
    g.lineJoin = 'round';
    trace(near); g.fillStyle = '#1C5A37'; g.fill('evenodd');
    g.strokeStyle = 'rgba(160,230,180,.55)'; g.lineWidth = Math.max(1, Math.min(px / 11, 2)); g.stroke();
    /* the Philippines a little brighter, so the eye finds it on the way in */
    const ph = near.filter(function(cn){ return cn.n === 'Philippines'; });
    if (ph.length){ trace(ph); g.fillStyle = '#2FA34E'; g.fill('evenodd'); g.strokeStyle = 'rgba(210,255,220,.9)'; g.lineWidth = Math.max(1.2, Math.min(px / 8, 2.6)); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  function paintWorld(mat){
    const W = LITE ? 1024 : 2048;
    mat.map = paintMap(W, W / 2, -180, 180, -90, 90, '#05231A'); mat.color.set('#FFFFFF'); mat.needsUpdate = true;
  }
  /* a sharp close-up of the Philippines and its seas, laid just over the globe for the last part of the dive */
  const PH_BOX = [114, 130, 3, 22];
  function phPatch(){
    const b = PH_BOX, W = LITE ? 1024 : 2048, Hh = Math.round(W * (b[3] - b[2]) / (b[1] - b[0]));
    const t = paintMap(W, Hh, b[0], b[1], b[2], b[3], '#05231A');
    const geo = new THREE.SphereGeometry(1.0008, 64, 64, (b[0] + 180) * Math.PI / 180, (b[1] - b[0]) * Math.PI / 180, (90 - b[3]) * Math.PI / 180, (b[3] - b[2]) * Math.PI / 180);
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t }));
  }
  /* the satellite picture with soft edges, so it melts into the map round it */
  function feather(img){
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d');
    g.drawImage(img, 0, 0); g.globalCompositeOperation = 'destination-in';
    const m = Math.min(c.width, c.height) * 0.12;
    [[0, 0, m, 0], [c.width, 0, c.width - m, 0], [0, 0, 0, m], [0, c.height, 0, c.height - m]].forEach(function(e){
      const gr = g.createLinearGradient(e[0], e[1], e[2], e[3]); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)'); g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height);
    });
    return c;
  }
  function buildIntro(){
    aimPin();
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, 0.001, 200);
    const globeMat = new THREE.MeshBasicMaterial({ color: '#06281C' });
    sc.add(new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), globeMat));
    if (world){ paintWorld(globeMat); sc.add(phPatch()); }
    /* the grid: a line every 15° of latitude and longitude */
    const pts = [];
    for (let lat = -75; lat <= 75; lat += 15) for (let lon = -180; lon < 180; lon += 3){ pts.push(lonLatDir(lon, lat).multiplyScalar(1.002), lonLatDir(lon + 3, lat).multiplyScalar(1.002)); }
    for (let lon = -180; lon < 180; lon += 15) for (let lat = -84; lat < 84; lat += 3){ pts.push(lonLatDir(lon, lat).multiplyScalar(1.002), lonLatDir(lon, lat + 3).multiplyScalar(1.002)); }
    sc.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#5BD077', transparent: true, opacity: 0.22 })));
    /* the province's satellite picture, on its own spot of the globe */
    if (sat){
      const t = new THREE.Texture(world ? feather(sat) : sat); t.needsUpdate = true; t.colorSpace = THREE.SRGBColorSpace;
      const lon0 = 121.92303, lon1 = 123.47007, lat0 = 13.59564, lat1 = 14.73597;
      const patchGeo = new THREE.SphereGeometry(1.0015, 48, 48, (lon0 + 180) * Math.PI / 180, (lon1 - lon0) * Math.PI / 180, (90 - lat1) * Math.PI / 180, (lat1 - lat0) * Math.PI / 180);
      sc.add(new THREE.Mesh(patchGeo, new THREE.MeshBasicMaterial({ map: t, transparent: !!world, depthWrite: false })));
    }
    /* a soft green glow round the globe, and stars */
    const gc = document.createElement('canvas'); gc.width = gc.height = 256; const gg = gc.getContext('2d'), gr = gg.createRadialGradient(128, 128, 60, 128, 128, 128);
    gr.addColorStop(0, 'rgba(91,208,119,.55)'); gr.addColorStop(0.5, 'rgba(47,163,78,.18)'); gr.addColorStop(1, 'rgba(47,163,78,0)'); gg.fillStyle = gr; gg.fillRect(0, 0, 256, 256);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(gc), transparent: true, depthWrite: false })); glow.scale.set(2.9, 2.9, 1); glow.renderOrder = -1; sc.add(glow);
    const sp = [], rnd = seeded(5);
    for (let i = 0; i < 1400; i++){ const v = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(60); sp.push(v.x, v.y, v.z); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    sc.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: '#E9F2EC', size: 0.12, transparent: true, opacity: 0.7 })));
    /* the pin, pulsing */
    const pinAt = lonLatDir(PIN.lon, PIN.lat).multiplyScalar(1.004);
    const pin = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#5BD077', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); pin.position.copy(pinAt); sc.add(pin);
    const label = document.createElement('div'); label.className = 't3-intro-label'; label.innerHTML = '<small>Philippines</small><b>Camarines Norte</b>'; el.appendChild(label);
    sc.traverse(function(o){ if (o.material && o.material.map) renderer.initTexture(o.material.map); });
    renderer.compile(sc, cam);
    return { scene: sc, cam: cam, pin: pin, pinAt: pinAt, glow: glow, label: label, t0: 0 };
  }
  function tickIntro(t){
    const I = intro; if (!I.t0) I.t0 = t;
    const w = el.clientWidth || 1, h = el.clientHeight || 1; I.cam.aspect = w / h;
    if (insetL || insetR) I.cam.setViewOffset(w, h, (insetR - insetL) / 2, 0, w, h); else I.cam.clearViewOffset();
    I.cam.updateProjectionMatrix();
    /* the map has to be ready before the hand-over: until then the curve waits just above it */
    if (!I.endKm) I.endKm = goal(state.flyTarget || null).dist * KM_PER_UNIT;
    let k = (t - I.t0) / INTRO_MS;
    const switchKm = I.endKm * 1.5;
    if (!H && introCurve(k, I.endKm) <= switchKm){ I.t0 += t - (I.lastT || t); k = (t - I.t0) / INTRO_MS; }
    I.lastT = t;
    const km = introCurve(k, I.endKm), turn = ease(Math.min(1, k / 0.62)), target = lonLatDir(PIN.lon, PIN.lat);
    /* turned away to the west at first, spinning round while it comes in; straight down by the end */
    const dir = lonLatDir(PIN.lon - 75 * (1 - turn), PIN.lat * turn + 5 * (1 - turn)).normalize();
    I.cam.position.copy(dir.multiplyScalar(1 + km / EARTH_KM));
    I.cam.up.set(0, 1, 0); I.cam.lookAt(new THREE.Vector3().lerpVectors(new THREE.Vector3(), target, Math.min(1, turn * 1.1)));
    const pulse = 0.04 + Math.sin(t / 220) * 0.012; I.pin.scale.set(pulse * (1 + turn * 0.2), pulse * (1 + turn * 0.2), 1);
    I.label.style.opacity = String(Math.max(0, Math.min(1, (k - 0.3) / 0.15)) * (k > 0.62 ? Math.max(0, (0.74 - k) / 0.12) : 1));
    veil.style.opacity = '0';
    renderer.render(I.scene, I.cam);
    if (km <= switchKm && H){   // low enough, and the map is ready: keep this last picture to dissolve from
      const snap = document.createElement('canvas'); snap.width = canvas.width; snap.height = canvas.height; snap.className = 't3-snap';
      try { snap.getContext('2d').drawImage(canvas, 0, 0); el.appendChild(snap); setTimeout(function(){ snap.remove(); }, 1700); } catch (e) {}
      return true;
    }
    return false;
  }
  /* the map half of the same curve: straight down at first, through a cloud deck, tilting into the usual view */
  let landing = null;
  function endIntro(){
    const I = intro; I.label.remove(); intro = null;
    const g = goal(state.flyTarget || null);
    landing = { t0: I.t0, endKm: I.endKm, g: g, deck: buildDeck(g) };
    view.target.copy(g.target); view.polar = 0; view.dist = introCurve((performance.now() - I.t0) / INTRO_MS, I.endKm) / KM_PER_UNIT;
    el.classList.add('t3-landing');
    setTimeout(function(){ labels.style.opacity = ''; }, 900);   // the town names come in below the clouds
  }
  function tickLanding(t){
    const L = landing, k = (t - L.t0) / INTRO_MS;
    view.target.copy(L.g.target);
    view.dist = introCurve(k, L.endKm) / KM_PER_UNIT;
    const tilt = Math.min(1, Math.max(0, (k - 0.78) / 0.22));
    view.polar = L.g.polar * tilt * tilt * (3 - 2 * tilt);
    tickDeck(L.deck);
    if (k >= 1){ view.dist = L.g.dist; view.polar = L.g.polar; dropDeck(L.deck); landing = null; el.classList.remove('t3-landing'); }
  }
  /* a layer of cloud between the hand-over height and the usual view: the camera dives through it */
  function buildDeck(g){
    const deck = new THREE.Group(), rnd = seeded(91), y = g.dist * 1.22, R = g.dist * 0.9;
    for (let i = 0; i < 30; i++){
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * R, size = g.dist * (0.45 + rnd() * 0.35);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0, fog: false, color: '#EEF3F0' }));
      sp.scale.set(size * 1.7, size * 0.95, 1);
      sp.position.set(g.target.x + Math.cos(a) * r, y + (rnd() - 0.5) * g.dist * 0.12, g.target.z + Math.sin(a) * r);
      deck.add(sp);
    }
    scene.add(deck); return deck;
  }
  function tickDeck(deck){
    deck.children.forEach(function(sp){
      const d = sp.position.distanceTo(camera.position), s = sp.scale.x, below = camera.position.y < sp.position.y;
      sp.material.opacity = below ? 0 : 0.85 * Math.min(1, Math.max(0, (d - s * 0.22) / (s * 0.5)));   // thins as the camera passes through
    });
  }
  function dropDeck(deck){ scene.remove(deck); deck.children.forEach(function(sp){ sp.material.dispose(); }); }

  let lastDraw = 0;
  function frame(t){
    raf = 0;
    if (!el.isConnected) return;   // moved off the page for a moment (the page redraws round it); it is put back straight away
    if (FPS && t - lastDraw < 1000 / FPS - 2){ kick(); return; }   // a lighter frame rate on modest devices
    lastDraw = t;
    const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
    if (intro){ if (tickIntro(t)) endIntro(); else { kick(); return; } }
    let moving = false;
    if (landing){ tickLanding(t); moving = true; }
    if (fly){
      const k = Math.min(1, (t - fly.t0) / fly.ms), e = glide(k);
      view.target.lerpVectors(fly.from.target, fly.to.target, e);
      view.dist = fly.from.dist + (fly.to.dist - fly.from.dist) * e + Math.sin(Math.PI * e) * fly.hop;
      view.polar = fly.from.polar + (fly.to.polar - fly.from.polar) * e;
      if (k >= 1) fly = null; else moving = true;
    }
    /* the stream: a slow half orbit. The camera swings from the west, past the south, round to the east and back
       (180° in all), about 2 minutes each way, slowing gently at each end. It keeps going through the glides. */
    /* Down at a town the swing slows to 40% of its pace (a gentle pan, so the barangay names stay easy to read);
       it speeds up again as the camera rises back to the province. */
    if (opts.orbit && !landing && !lessMotion() && !document.hidden){ const pace = 1 - places.near * 0.6; if (pace > 0.001){ orbitT += dt * pace; view.azim = Math.sin(orbitT / ORBIT_S * Math.PI * 2) * ORBIT_HALF; moving = true; } }
    applyView();
    const sky = !lessMotion() && !document.hidden && visible;
    if (sky){ tickClouds(dt); tickBirds(t, dt); moving = true; }
    else { tickClouds(1); birds.visible = false; }
    if (tickLights(lessMotion() ? 1 : dt)) moving = true;
    if (texBlend && fadeGround){
      const k = Math.min(1, (t - texBlend.t0) / texBlend.ms);
      fadeMat.opacity = 1 - ease(k);
      if (k >= 1){ texBlend = null; fadeGround.visible = false; } else moving = true;
    }
    /* the white-out: strongest when the gliding camera is in the middle of the cloud layer */
    const camY = camera.position.y, mid = (CLOUD_LOW + CLOUD_HIGH) / 2, half = (CLOUD_HIGH - CLOUD_LOW) / 2 + 60;
    const vo = el.classList.contains('t3-landing') ? 0 : Math.max(0, 1 - Math.abs(camY - mid) / half) * skyNow.op * 0.55 * cloudFly;
    if (Math.abs(vo - (veil._o || 0)) > 0.002){ veil._o = vo; veil.style.opacity = vo.toFixed(3); }
    tickPlaces();
    renderer.render(scene, camera); placeLabels();
    if (moving && visible) kick();
  }
  function kick(){ if (!raf && !destroyed) raf = requestAnimationFrame(frame); }
  /* side panels covering the map (in px from the left and right edges): the province is framed in the open
     space between them, and the picture's centre moves there too */
  let insetL = 0, insetR = 0, insetT = 0, insetB = 0;
  function fitAspect(){ const w = el.clientWidth || 1, h = el.clientHeight || 1; return Math.max(0.3, (w - insetL - insetR) / h); }
  function applyOffset(){
    const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
    if (insetL || insetR) camera.setViewOffset(w, h, (insetR - insetL) / 2, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  function resize(){
    const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
    boxW = w; boxH = h;
    renderer.setSize(w, h, false); camera.aspect = w / h; applyOffset();
    if (!fly){ const g = goal(state.flyTarget || null); view.target.copy(g.target); view.dist = g.dist; view.polar = lessMotion() ? 0 : g.polar; }
    kick();
  }
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null; if (ro) ro.observe(el);
  document.addEventListener('visibilitychange', kick);
  /* nothing moves while the map is scrolled out of sight */
  let visible = true;
  const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(function(e){ visible = e[e.length - 1].isIntersecting; if (visible) kick(); }) : null; if (io) io.observe(el);

  /* ---------- taps: which town is under the finger ---------- */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  if (opts.interactive){
    canvas.addEventListener('click', function(ev){
      if (!ground) return;
      const r = canvas.getBoundingClientRect(); ndc.set((ev.clientX - r.left) / r.width * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera); const hit = ray.intersectObject(ground)[0]; if (!hit) return;
      const id = townAt(hit.point.x + 500, hit.point.z + 380); if (id && opts.onTown) opts.onTown(id);
    });
    canvas.style.cursor = 'pointer';   /* the names carry data-town, so the page's own click and key handlers open them */
  }

  function destroy(){
    destroyed = true;
    cancelAnimationFrame(raf); raf = 0; if (ro) ro.disconnect(); if (io) io.disconnect();
    document.removeEventListener('visibilitychange', kick);
    try {
      scene.traverse(function(obj){
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material){
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach(function(m){ if (m.map) m.map.dispose(); if (m.alphaMap) m.alphaMap.dispose(); m.dispose(); });
        }
      });
      puffTex.dispose(); texture.dispose(); prevTexture.dispose();
      renderer.dispose(); renderer.forceContextLoss();
    } catch (e) {}
  }

  /* ---------- start ---------- */
  if (opts.intro && !lessMotion()){ labels.style.opacity = '0'; Promise.all([loadImage('data/satellite.jpg?v=' + APP_VER), fetch('data/world.json?v=' + APP_VER).then(function(r){ return r.ok ? r.json() : null; }).catch(function(){ return null; })]).then(function(got){ if (destroyed) return; sat = sat || got[0]; world = unpackWorld(got[1]); intro = buildIntro(); kick(); }, function(){}); }
  const ready = Promise.all([loadHeights(), loadImage('data/satellite.jpg?v=' + APP_VER).catch(function(){ return null; })]).then(function(r){
    if (destroyed) return;
    H = r[0]; sat = r[1];
    buildGround(); buildLights(); buildLabels(); paintGround(); paintLabels();
    prewarm();
    fetch('data/places.json?v=' + APP_VER).then(function(r){ return r.ok ? r.json() : null; }).then(function(d){ if (!destroyed && d) buildPlaces(d); }).catch(function(){});
    resize(); flyTo(state.flyTarget || null, { instant: true });
    if (intro) kick();
  });

  let lastFills = null, lastFillsKey = '', lastMarked = null, lastMarkedKey = '';
  return {
    ready: ready,
    /* { spotlight, marked {town: kind}, satellite, signal, heat: '#hex' } — repaints only what changed */
    set: function(next){
      if (destroyed) return;
      const was = state; state = Object.assign({}, state, next);
      if (state.hazard) ensureHazardImg(state.hazard);
      if (state.lifelines) ensureHazardImg('lifelines');
      if (state.cpf) ensureHazardImg('cpf');
      if (!H) return;
      let fillsChanged = false;
      if (state.fills !== lastFills){ lastFills = state.fills; const fk = JSON.stringify(state.fills || []); fillsChanged = fk !== lastFillsKey; lastFillsKey = fk; }
      let markedChanged = false;
      if (state.marked !== lastMarked){ lastMarked = state.marked; const mk = JSON.stringify(state.marked || {}); markedChanged = mk !== lastMarkedKey; lastMarkedKey = mk; }
      const waiting = (state.hazard && !hzImgs[state.hazard] && !hzFailed[state.hazard]) || (state.lifelines && !hzImgs.lifelines && !hzFailed.lifelines) || (state.cpf && !hzImgs.cpf && !hzFailed.cpf);   // ensureHazardImg repaints when it arrives
      if (!waiting && (was.satellite !== state.satellite || was.spotlight !== state.spotlight || was.hazard !== state.hazard || was.lifelines !== state.lifelines || was.cpf !== state.cpf || fillsChanged)) paintGround(true);
      if (markedChanged || was.heat !== state.heat) paintLabels();
      if (was.night !== state.night || was.scene !== state.scene) paintPlaces();
      kick();
    },
    /* glide to a town (or null: the whole province). Asking again for the town it is already going to does nothing. */
    fly: function(id, o){ o = o || {}; if (id === state.flyTarget && !o.instant) return; state.flyTarget = id; if (H) flyTo(id, o); },
    el: el,
    /* how much of the left and right edges is covered (px); the view glides to the new framing */
    inset: function(l, r, t, b){ t = t || 0; b = b || 0; if (l === insetL && r === insetR && t === insetT && b === insetB) return; insetL = l; insetR = r; insetT = t; insetB = b; places.refFor = null; applyOffset(); if (H) flyTo(state.flyTarget || null, { ms: 700 }); },
    destroy: destroy
  };
}

window.Terrain3D = { ok: webglOK(), create: create };
document.dispatchEvent(new Event('terrain3d-ready'));
