/* Bantayog Watch · terrain3d.js · the 3D map (WebGL, three.js), loaded as a module after map.js.
   The ground is a real surface built from site/data/terrain.png (heights from AWS Terrain Tiles / NASA SRTM),
   lit by a low sun so hills and valleys show. The province is PIO green, its neighbours grey, the sea dark;
   in Satellite mode the Sentinel-2 picture is draped over the same surface. Town borders are painted onto the
   ground; names and markers are HTML on top, so they stay sharp. The camera glides into a town and back out.
   It only draws when something moves (the camera, the water) — otherwise it sits idle.
   If WebGL is not available, the pages keep the flat SVG map (map.js). */
import * as THREE from '../vendor/three.module.min.js';

const BOX = { x: -300, y: -228, w: 1600, h: 1216 };     // map units covered by terrain.png and satellite.jpg (same as map.js SAT_BOX)
const EXAG = 3.4;                                         // relief exaggeration, so hills read at province scale
const TEX_W = 2048, TEX_H = Math.round(2048 * BOX.h / BOX.w);

function webglOK(){ try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } }
function loadImage(src){ return new Promise(function(ok, no){ const i = new Image(); i.onload = function(){ ok(i); }; i.onerror = no; i.src = src; }); }
const ease = function(t){ return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };   // ease in and out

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
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement; canvas.className = 't3-canvas';
  const labels = document.createElement('div'); labels.className = 't3-labels';
  el.innerHTML = ''; el.appendChild(canvas); el.appendChild(labels); el.classList.add('t3-on');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#071a14');
  scene.fog = new THREE.Fog('#071a14', 1400, 2600);
  const camera = new THREE.PerspectiveCamera(32, 1, 5, 6000);
  const hemi = new THREE.HemisphereLight('#d8f0e0', '#0a1a12', 0.7); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff4e0', 2.9); sun.position.set(-700, 420, -500); scene.add(sun);   // low sun from the north-west

  /* the ground texture (painted on a canvas) */
  const tex = document.createElement('canvas'); tex.width = TEX_W; tex.height = TEX_H;
  const tg = tex.getContext('2d');
  const texture = new THREE.CanvasTexture(tex); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const groundMat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95, metalness: 0 });

  /* moving water just above sea level: faint wave lines that drift, rougher with the wind signal */
  const wc = document.createElement('canvas'); wc.width = 512; wc.height = 512;
  const waterTex = new THREE.CanvasTexture(wc); waterTex.wrapS = waterTex.wrapT = THREE.RepeatWrapping; waterTex.repeat.set(10, 8);
  const waterMat = new THREE.MeshBasicMaterial({ map: waterTex, transparent: true, opacity: 0.4, depthWrite: false });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(BOX.w * 1.6, BOX.h * 1.6), waterMat);
  water.rotation.x = -Math.PI / 2; water.position.set(BOX.x + BOX.w / 2 - 500, 0.06, BOX.y + BOX.h / 2 - 380); scene.add(water);
  function paintWater(signal){
    const g = wc.getContext('2d'); g.clearRect(0, 0, 512, 512);
    g.strokeStyle = signal ? 'rgba(215,235,250,' + (0.18 + signal * 0.06) + ')' : 'rgba(120,190,175,.16)'; g.lineWidth = signal ? 2 + signal * 0.4 : 1.5;
    const amp = 4 + signal * 5;
    for (let y = 16; y < 512; y += 32){ g.beginPath(); for (let x = 0; x <= 512; x += 8){ const yy = y + Math.sin((x + y * 2) / (34 - signal * 3)) * amp; if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy); } g.stroke(); }
    waterTex.needsUpdate = true;
  }

  let ground = null, H = null, sat = null, state = { spotlight: null, marked: {}, satellite: !!opts.satellite, signal: 0, heat: '#8FA699' };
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
  function paintGround(){
    if (!H) return;
    const sx = TEX_W / BOX.w, sy = TEX_H / BOX.h, toTex = function(p){ return [(p[0] - BOX.x) * sx, (p[1] - BOX.y) * sy]; };
    const tracePolys = function(list){ list.forEach(function(poly){ poly.forEach(function(r){ r.forEach(function(p, i){ const q = toTex(p); if (i) tg.lineTo(q[0], q[1]); else tg.moveTo(q[0], q[1]); }); tg.closePath(); }); }); };
    tg.drawImage(baseFor(state.satellite && sat ? 'satellite' : 'simple'), 0, 0);
    /* the spotlight town a touch brighter; all borders as fine light lines */
    shapes.forEach(function(s){
      tg.beginPath(); tracePolys(s.polys);
      if (s.id === state.spotlight){ tg.fillStyle = 'rgba(255,255,255,.10)'; tg.fill('evenodd'); }
      tg.lineJoin = 'round'; tg.strokeStyle = s.id === state.spotlight ? 'rgba(255,255,255,.95)' : 'rgba(233,242,236,.62)'; tg.lineWidth = s.id === state.spotlight ? 2.6 : 1.3; tg.stroke();
    });
    texture.needsUpdate = true;
  }

  function buildGround(){
    const segX = 399, segY = Math.round(segX * BOX.h / BOX.w);
    const geo = new THREE.PlaneGeometry(BOX.w, BOX.h, segX, segY); geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++){ const mx = pos.getX(i) + 500, my = pos.getZ(i) + 380; const m = metresAt(H, mx, my); pos.setY(i, m > 0.5 ? lift(m) + 0.12 : 0); }   // land sits just above the water
    geo.translate(BOX.x + BOX.w / 2 - 500, 0, BOX.y + BOX.h / 2 - 380);
    geo.computeVertexNormals();
    ground = new THREE.Mesh(geo, groundMat); scene.add(ground);
  }

  /* ---------- the sky: drifting clouds and a few birds ----------
     Clouds are soft puffs floating well above the hills, between the province view and the town views, so the
     camera passes through them on its way in and out. How many, and how grey, follows the weather look. */
  const CLOUD_LOW = 330, CLOUD_HIGH = 640;
  const puffTex = (function(){
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const rnd = seeded(7);
    for (let i = 0; i < 9; i++){   // a puff made of a few soft blobs, so it is not a perfect circle
      const x = 64 + (rnd() - 0.5) * 46, y = 64 + (rnd() - 0.5) * 30, r = 26 + rnd() * 22, gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const clouds = new THREE.Group(); scene.add(clouds);
  const SKY = {   // per weather look: how many cloud banks show, their colour and opacity, and how fast they drift
    'clear-hot': { n: 5, color: '#ffffff', op: 0.5, wind: 6 }, 'extreme-heat': { n: 4, color: '#fff3e6', op: 0.4, wind: 4 },
    cloudy: { n: 22, color: '#dfe6e3', op: 0.72, wind: 9 }, rain: { n: 26, color: '#9aa6ad', op: 0.8, wind: 12 },
    thunderstorm: { n: 28, color: '#6f7b84', op: 0.85, wind: 16 }, typhoon: { n: 30, color: '#7d8a93', op: 0.85, wind: 34 },
    night: { n: 10, color: '#4a5862', op: 0.5, wind: 6 }
  };
  (function(){
    const rnd = seeded(42), span = { x0: -760, x1: 760, z0: -560, z1: 560 };
    for (let i = 0; i < 30; i++){
      const bank = new THREE.Group(), y = CLOUD_LOW + rnd() * (CLOUD_HIGH - CLOUD_LOW);
      bank.position.set(span.x0 + rnd() * (span.x1 - span.x0), y, span.z0 + rnd() * (span.z1 - span.z0));
      const parts = 4 + Math.floor(rnd() * 4);
      for (let p = 0; p < parts; p++){
        const m = new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0, fog: false });
        const sp = new THREE.Sprite(m), size = 90 + rnd() * 110;
        sp.scale.set(size * 1.6, size, 1); sp.position.set((rnd() - 0.5) * 220, (rnd() - 0.5) * 30, (rnd() - 0.5) * 120);
        bank.add(sp);
      }
      clouds.add(bank);
    }
  })();
  const tmpColor = new THREE.Color(), tmpV = new THREE.Vector3();
  const skyNow = { op: 0, color: new THREE.Color('#ffffff') };
  function skyLook(){ return SKY[state.scene] || SKY['clear-hot']; }
  function tickClouds(dt){
    const look = skyLook(), still = lessMotion(), k = Math.min(1, dt * 1.5);
    skyNow.op += (look.op - skyNow.op) * k;
    skyNow.color.lerp(tmpColor.set(look.color), k);
    clouds.children.forEach(function(bank, i){
      if (!still){ bank.position.x += look.wind * dt; if (bank.position.x > 800) bank.position.x = -800; }
      const v = bank.userData.v = (bank.userData.v || 0) + ((i < look.n ? 1 : 0) - (bank.userData.v || 0)) * Math.min(1, dt * 0.8);
      const d = tmpV.copy(bank.position).distanceTo(camera.position);
      const near = Math.min(1, Math.max(0, (d - 60) / 260));     // a cloud thins out as the camera gets inside it
      const op = skyNow.op * v * (fly ? Math.max(near, 0.35) : near * 0.2);   // much thinner when the camera is resting, so towns stay clear
      bank.children.forEach(function(sp){ sp.material.opacity = op; sp.material.color.copy(skyNow.color); });
    });
  }

  /* a soft white-out over the whole view while the camera is inside the cloud layer */
  const veil = document.createElement('div'); veil.className = 't3-veil'; el.appendChild(veil);

  /* birds: small flocks circling slowly over the land on clear days, wings flapping */
  const birds = new THREE.Group(); scene.add(birds);
  const birdMat = new THREE.MeshBasicMaterial({ color: '#16241d', side: THREE.DoubleSide });
  const wingGeo = new THREE.BufferGeometry(); wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -1.2, 0, 0, 1.2, 5, 0, 0.6], 3));
  const flocks = [{ cx: 120, cz: -90, r: 120, y: 150, sp: 0.05 }, { cx: -330, cz: -170, r: 95, y: 120, sp: -0.04 }, { cx: 380, cz: 40, r: 80, y: 135, sp: 0.06 }].map(function(f, fi){
    const g = new THREE.Group(), rnd = seeded(fi + 11), list = [];
    for (let i = 0; i < 7; i++){
      const b = new THREE.Group(), l = new THREE.Mesh(wingGeo, birdMat), r = new THREE.Mesh(wingGeo, birdMat);
      r.scale.x = -1; b.add(l); b.add(r); b.scale.setScalar(1.6);
      const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1;   // a loose V
      b.position.set(side * row * 9 + (rnd() - 0.5) * 4, (rnd() - 0.5) * 5, -row * 10);
      b.userData = { ph: rnd() * 6, l: l, r: r };
      g.add(b); list.push(b);
    }
    birds.add(g); return { f: f, g: g, list: list, a: fi * 2 };
  });
  function tickBirds(t, dt){
    const on = !state.scene || state.scene === 'clear-hot' || state.scene === 'extreme-heat';
    birds.visible = on; if (!on) return;
    flocks.forEach(function(k){
      k.a += k.f.sp * dt * 2;
      k.g.position.set(k.f.cx + Math.cos(k.a) * k.f.r, k.f.y + Math.sin(k.a * 3) * 6, k.f.cz + Math.sin(k.a) * k.f.r * 0.7);
      k.g.rotation.y = -k.a + (k.f.sp > 0 ? 0 : Math.PI);   // heading along the circle
      k.list.forEach(function(b){ const flap = Math.sin(t / 110 + b.userData.ph) * 0.7; b.userData.l.rotation.z = flap; b.userData.r.rotation.z = -flap; });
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
    const pos = [], col = [], warm = new THREE.Color('#ffc861'), white = new THREE.Color('#fff0c8'), c = new THREE.Color();
    shapes.forEach(function(s, si){
      const rnd = seeded(1000 + si * 97), inside = function(x, y){ return s.polys.some(function(p){ return inPoly([x, y], p[0]); }); };
      const gauss = function(){ return Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd()); };
      const add = function(x, y, bright){
        if (!inside(x, y)) return false;
        const m = metresAt(H, x, y); if (m <= 1 || m > 420) return false;
        const p = W(x, y); pos.push(p.x, lift(m) + 0.5, p.z);
        c.copy(rnd() < 0.2 ? white : warm).multiplyScalar(1.5 * bright * (0.55 + rnd() * 0.45)); col.push(c.r, c.g, c.b);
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
  }
  /* fades in at night and out by day (about 1.5 s) */
  function tickLights(dt){
    if (!lights) return false;
    const want = state.scene === 'night' ? 1 : 0;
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
  }
  function placeLabels(){
    const w = el.clientWidth, h = el.clientHeight, v = new THREE.Vector3();
    shapes.forEach(function(s){
      const e = labelEls[s.id]; if (!e) return;
      v.copy(W(s.anchor[0], s.anchor[1])); v.y = H ? lift(metresAt(H, s.anchor[0], s.anchor[1])) + 2 : 2;
      v.project(camera);
      const vis = v.z < 1 && v.x > -1.1 && v.x < 1.1 && v.y > -1.1 && v.y < 1.1;
      e.style.visibility = vis ? 'visible' : 'hidden';
      e.style.transform = 'translate(' + ((v.x + 1) / 2 * w).toFixed(1) + 'px,' + ((1 - v.y) / 2 * h).toFixed(1) + 'px) translate(-50%,-50%)';
      e.classList.toggle('spot', s.id === state.spotlight);
    });
  }
  function paintLabels(){
    shapes.forEach(function(s){
      const e = labelEls[s.id]; if (!e) return; const kind = state.marked[s.id], a = e.querySelector('.t3-ann');
      a.hidden = !kind; a.innerHTML = kind ? ic(typeof kind === 'string' ? KIND_ICON[kind] || 'general' : 'general') : '';
      e.querySelector('.dot').style.background = state.heat;
    });
  }

  /* ---------- camera: province view and town views, with gliding between them ---------- */
  const view = { target: new THREE.Vector3(), dist: 1500, polar: 0.62, azim: 0 };   // polar = tilt from straight down (radians)
  function home(){
    const b = shapes.reduce(function(a, s){ s.big.forEach(function(p){ a[0] = Math.min(a[0], p[0]); a[1] = Math.min(a[1], p[1]); a[2] = Math.max(a[2], p[0]); a[3] = Math.max(a[3], p[1]); }); return a; }, [1e9, 1e9, -1e9, -1e9]);
    return { cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, size: Math.max((b[2] - b[0]) / camera.aspect, b[3] - b[1]) };
  }
  function goal(id){
    const fit = function(size){ return size / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.22; };   // distance at which a span of this height fills the view
    if (!id){ const h = home(); return { target: W(h.cx, h.cy).setY(10), dist: fit(h.size), polar: opts.flat ? 0 : 0.5 }; }
    const s = shapes.find(function(x){ return x.id === id; }); if (!s) return goal(null);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; s.big.forEach(function(p){ x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    const size = Math.max((x1 - x0) / camera.aspect, y1 - y0, 70) * 1.3;
    return { target: W((x0 + x1) / 2, (y0 + y1) / 2).setY(H ? lift(metresAt(H, (x0 + x1) / 2, (y0 + y1) / 2)) * 0.6 : 0), dist: fit(size), polar: opts.flat ? 0 : (opts.tilt || 0.72) };
  }
  function applyView(){
    const v = view, sp = Math.sin(v.polar), cp = Math.cos(v.polar);
    camera.position.set(v.target.x + v.dist * sp * Math.sin(v.azim), v.target.y + v.dist * cp, v.target.z + v.dist * sp * Math.cos(v.azim));
    camera.lookAt(v.target);
    scene.fog.near = v.dist * 0.9; scene.fog.far = v.dist * 2.6;   // the far hills fade into the haze
  }
  const ORBIT_S = 240, ORBIT_HALF = Math.PI / 2;   // one full swing there and back, in seconds; how far each side
  let orbitT = 0;
  let fly = null, raf = 0, animateWater = !!opts.water, waterOffset = 0, last = 0;
  function flyTo(id, o){
    o = o || {};
    const g = goal(id);
    if (o.instant || lessMotion()){ view.target.copy(g.target); view.dist = g.dist; view.polar = lessMotion() ? 0 : g.polar; fly = null; kick(); return; }
    const from = { target: view.target.clone(), dist: view.dist, polar: view.polar };
    /* between two towns the camera rises in an arc, up through the clouds and down again */
    const across = from.target.distanceTo(g.target), hop = Math.max(0, Math.min(820, across * 1.1) - Math.abs(g.dist - from.dist) * 0.6);
    fly = { from: from, to: g, hop: hop, t0: performance.now(), ms: o.ms || 2000 };
    kick();
  }

  /* ---------- drawing (only while something moves) ---------- */
  function frame(t){
    raf = 0;
    if (!el.isConnected) return;   // moved off the page for a moment (the page redraws round it); it is put back straight away
    const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
    let moving = false;
    if (fly){
      const k = Math.min(1, (t - fly.t0) / fly.ms), e = ease(k);
      view.target.lerpVectors(fly.from.target, fly.to.target, e);
      view.dist = fly.from.dist + (fly.to.dist - fly.from.dist) * e + Math.sin(Math.PI * e) * fly.hop;
      view.polar = fly.from.polar + (fly.to.polar - fly.from.polar) * e;
      if (k >= 1) fly = null; else moving = true;
    }
    /* the stream: a slow half orbit. The camera swings from the west, past the south, round to the east and back
       (180° in all), about 2 minutes each way, slowing gently at each end. It keeps going through the glides. */
    if (opts.orbit && !lessMotion() && !document.hidden){ orbitT += dt; view.azim = Math.sin(orbitT / ORBIT_S * Math.PI * 2) * ORBIT_HALF; moving = true; }
    applyView();
    const sky = !lessMotion() && !document.hidden && visible;
    if (sky){ tickClouds(dt); tickBirds(t, dt); moving = true; }
    else { tickClouds(1); birds.visible = false; }
    if (tickLights(lessMotion() ? 1 : dt)) moving = true;
    /* the white-out: strongest when the gliding camera is in the middle of the cloud layer */
    const camY = camera.position.y, mid = (CLOUD_LOW + CLOUD_HIGH) / 2, half = (CLOUD_HIGH - CLOUD_LOW) / 2 + 60;
    veil.style.opacity = fly ? (Math.max(0, 1 - Math.abs(camY - mid) / half) * skyNow.op * 0.85).toFixed(3) : '0';
    if (animateWater && !lessMotion() && !document.hidden){ waterOffset += dt * (0.01 + state.signal * 0.012); waterTex.offset.set(waterOffset, waterOffset * 0.35); moving = true; }
    renderer.render(scene, camera); placeLabels();
    if (moving && visible) kick();
  }
  function kick(){ if (!raf) raf = requestAnimationFrame(frame); }
  function resize(){
    const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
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
    cancelAnimationFrame(raf); raf = 0; if (ro) ro.disconnect(); if (io) io.disconnect();
    document.removeEventListener('visibilitychange', kick);
    try { renderer.dispose(); texture.dispose(); waterTex.dispose(); groundMat.dispose(); waterMat.dispose(); if (ground) ground.geometry.dispose(); renderer.forceContextLoss(); } catch (e) {}
  }

  /* ---------- start ---------- */
  const ready = Promise.all([loadHeights(), loadImage('data/satellite.jpg?v=' + APP_VER).catch(function(){ return null; })]).then(function(r){
    H = r[0]; sat = r[1];
    buildGround(); buildLights(); buildLabels(); paintGround(); paintLabels(); paintWater(state.signal);
    resize(); flyTo(state.flyTarget || null, { instant: true });
  });

  return {
    ready: ready,
    /* { spotlight, marked {town: kind}, satellite, signal, heat: '#hex' } — repaints only what changed */
    set: function(next){
      const was = state; state = Object.assign({}, state, next);
      if (!H) return;
      if (was.satellite !== state.satellite || was.spotlight !== state.spotlight) paintGround();
      if (JSON.stringify(was.marked) !== JSON.stringify(state.marked) || was.heat !== state.heat) paintLabels();
      if (was.signal !== state.signal) paintWater(state.signal);
      kick();
    },
    /* glide to a town (or null: the whole province). Asking again for the town it is already going to does nothing. */
    fly: function(id, o){ o = o || {}; if (id === state.flyTarget && !o.instant) return; state.flyTarget = id; if (H) flyTo(id, o); },
    el: el,
    water: function(on){ animateWater = !!on; kick(); },
    destroy: destroy
  };
}

window.Terrain3D = { ok: webglOK(), create: create };
document.dispatchEvent(new Event('terrain3d-ready'));
