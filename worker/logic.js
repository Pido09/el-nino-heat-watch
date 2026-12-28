/* Bantayog Watch · worker/logic.js
   The rules for the data the Board keeps: what a valid change looks like, and how it's applied.
   Pure functions only: no storage, no network, no clock (the time is passed in), so tests/run.js can check them.
   applyAction never changes the state it's given; it returns a new one. */

export const TOWN_IDS = ['basud', 'capalonga', 'daet', 'jose-panganiban', 'labo', 'mercedes', 'paracale', 'san-lorenzo-ruiz', 'san-vicente', 'santa-elena', 'talisay', 'vinzons'];
export const KINDS = ['class', 'work', 'water', 'power', 'cooling', 'health', 'program', 'general'];
const LEVELS = ['kinder', 'elementary', 'jhs', 'shs', 'college', 'all'];
const SCHOOLS = ['public', 'private', 'both'];
const SCENES = ['auto', 'clear-hot', 'extreme-heat', 'cloudy', 'rain', 'thunderstorm', 'night', 'typhoon'];
const RAIN_LEVELS = ['', 'yellow', 'orange', 'red'];
const HAZARD_LAYERS = ['', 'flood', 'landslide', 'liquefaction', 'tsunami'];
const BANNER_KINDS = ['class', 'work', 'water', 'power', 'cooling', 'health', 'program', 'typhoon', 'general'];
/* the types staff added in Settings (and their own names and colours for the built-in ones) */
function customKinds(s){ const K = (s.settings && s.settings.kinds) || {}; return Object.keys(K).filter(function(k){ return K[k].custom; }); }
const ICON_NAMES = /^[a-z]{2,20}$/, COLOR = /^#[0-9a-fA-F]{6}$/;
const MAX_TEMPLATES = 24, MAX_CUSTOM_KINDS = 8;
const WIDGETS = ['heat', 'next', 'clock', 'ticker', 'announcements', 'bug', 'breaking', 'fuel', 'tips'];
/* fuel prices: the two fuels tracked, what the ticker may build itself from, and the limits */
export const FUELS = ['diesel', 'gas91'];
const TICKER_AUTO = ['heat', 'next', 'announcements', 'fuel'];
const LOGO_MAX = 24000;            // characters of the data: address of a station logo (a 96×96 picture is about 4,000)
const MAX_STATIONS = 20, KEEP_WEEKS = 8;
/* true when YYYY-MM-DD is a Tuesday (fuel prices change every Tuesday in the Philippines) */
export function isTuesday(key){ const p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || ''); return !!p && new Date(Date.UTC(+p[1], +p[2] - 1, +p[3])).getUTCDay() === 2; }
const DAY = 86400000, HISTORY_DAYS = 60, ALL_CLEAR_MS = 12 * 3600000;

/* ---------- Manila dates (UTC+8 all year) ---------- */
export function dateKey(ms){ return new Date(ms + 8 * 3600000).toISOString().slice(0, 10); }

export function defaultState(now){
  return {
    heat: { province: { readings: {}, history: [] } },
    announcements: [],
    fuel: { stations: [], weeks: {} },
    live: {
      widgets: { heat: true, next: true, clock: true, ticker: true, announcements: true, bug: true, breaking: false, fuel: true, tips: true },
      bannerPos: 'above', pageSeconds: 15, tickerSpeed: 80,
      scene: 'auto', spotlight: 'tour', signal: 0, rainfall: '', mapStyle: 'simple', hazardLayer: '', hazardLifelines: false, hazardCpf: false, ticker: [],
      tickerAuto: { heat: true, next: true, announcements: true, fuel: true },
      breaking: { text: '', kind: 'general' },
      onAir: false
    },
    settings: {
      releaseTimes: ['05:00', '11:00', '17:00'],
      tips: {
        1: ['Drink water often', 'Take breaks in the shade', 'Wear light, loose clothes'],
        2: ['Drink water often', 'Stay in the shade from 10 AM to 4 PM', 'Check on older family members'],
        3: ['Drink water often', 'Stay indoors or in the shade from 10 AM to 4 PM', 'Check on older family members and children', 'Watch for signs of heat stroke: confusion, hot dry skin, fainting'],
        4: ['Stay indoors as much as you can', 'Drink water even if you are not thirsty', 'Check on older family members and children', 'Watch for signs of heat stroke: confusion, hot dry skin, fainting']
      },
      station: 'PAGASA · Daet station · applies province-wide',
      office: 'Provincial Information Office · Camarines Norte'
    },
    rev: 0, v: 20
  };
}

/* Keep in step with announcementStatus in site/js/core.js (a test checks they agree). */
export function announcementStatus(a, now){
  if (a.lifted) return now < a.liftedAt + ALL_CLEAR_MS ? 'all-clear' : 'ended';
  if (now < a.start) return 'upcoming';
  if (a.end && now >= a.end) return 'ended';
  return 'in-effect';
}

/* ---------- helpers ---------- */
const copy = function(x){ return JSON.parse(JSON.stringify(x)); };
const no = function(field, error){ return { ok: false, field: field, error: error }; };
const text = function(v){ return typeof v === 'string' ? v.trim() : ''; };
function time(v){ if (v === '' || v == null) return null; const t = typeof v === 'number' ? v : Date.parse(v); return isNaN(t) ? NaN : t; }

/* ---------- the actions ---------- */
const ACTIONS = {
  'heat.set': function(s, a, who, now){
    const v = a.value;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 15 || v > 70) return no('value', 'Enter the heat index in °C, between 15 and 70.');
    if (a.validFor !== dateKey(now) && a.validFor !== dateKey(now + DAY)) return no('validFor', 'A reading can only be for today or tomorrow.');
    if (a.kind !== 'forecast' && a.kind !== 'observed') return no('kind', 'Pick Forecast or Observed.');
    const rel = time(a.releasedAt);
    if (!rel || isNaN(rel)) return no('releasedAt', 'Enter the PAGASA release date and time.');
    if (rel > now + 5 * 60000) return no('releasedAt', 'The release time can’t be in the future.');
    const p = s.heat.province;
    p.readings[a.validFor] = { value: v, validFor: a.validFor, kind: a.kind, releasedAt: rel, source: s.settings.station, by: who, at: now };
    p.history = p.history.filter(function(h){ return h.date !== a.validFor; }).concat([{ date: a.validFor, value: v, releasedAt: rel, source: s.settings.station }])
      .sort(function(x, y){ return x.date < y.date ? -1 : 1; }).slice(-HISTORY_DAYS);
  },
  'announce.save': function(s, a, who, now){
    if (KINDS.indexOf(a.kind) < 0 && customKinds(s).indexOf(a.kind) < 0) return no('kind', 'Pick the type of announcement.');
    if ((s.settings.hiddenKinds || []).indexOf(a.kind) >= 0 && !s.announcements.some(function(x){ return x.id === a.id && x.kind === a.kind; })) return no('kind', 'That type was removed in Settings. Pick another, or bring it back there.');
    const title = text(a.title);
    if (!title || title.length > 90) return no('title', 'Write a title of up to 90 characters.');
    let towns = a.towns;
    if (towns !== 'all'){
      if (!Array.isArray(towns) || !towns.length) return no('towns', 'Pick at least one town, or All towns.');
      if (towns.some(function(t){ return TOWN_IDS.indexOf(t) < 0; })) return no('towns', 'One of the towns isn’t known.');
      towns = TOWN_IDS.filter(function(t){ return towns.indexOf(t) >= 0; });
    }
    const start = time(a.start), end = time(a.end);
    if (!start || isNaN(start)) return no('start', 'Enter when it starts.');
    if (Number.isNaN(end)) return no('end', 'Enter a valid end time, or leave it empty.');
    if (end !== null && end <= start) return no('end', 'The end time must be after the start time.');
    const caps = { barangays: 120, help: 120, declaredBy: 120, details: 2000 }, capLabel = { barangays: 'Barangays', help: 'Extra help', declaredBy: 'Declared by', details: 'Details' };
    for (const k in caps) if (text(a[k]).length > caps[k]) return no(k, capLabel[k] + ': keep it to ' + caps[k] + ' characters.');
    const src = text(a.sourceUrl);
    if (src && !/^https:\/\/\S+$/.test(src)) return no('sourceUrl', 'The source link must start with https://');
    /* areas: for some towns, only some barangays (or all except some); "part" = only part of that barangay */
    const areas = {};
    if (a.areas && typeof a.areas === 'object'){
      for (const t in a.areas){
        if (TOWN_IDS.indexOf(t) < 0 || (towns !== 'all' && towns.indexOf(t) < 0)) continue;
        const z = a.areas[t] || {}, list = function(v){ return Array.isArray(v) ? v.filter(function(x){ return typeof x === 'string' && x.trim(); }).map(function(x){ return text(x).slice(0, 60); }).slice(0, 80) : []; };
        if (z.mode === 'some'){ const inn = list(z.in), part = list(z.part); if (inn.length || part.length) areas[t] = { mode: 'some', in: inn, part: part }; }
        else if (z.mode === 'except'){ const out = list(z.out); if (out.length) areas[t] = { mode: 'except', out: out }; }
      }
    }
    const out = { id: a.id || 'a' + now.toString(36) + (s.rev || 0).toString(36), kind: a.kind, title: title, towns: towns, barangays: text(a.barangays),
      start: start, end: end, part: ['whole', 'am', 'pm'].indexOf(a.part) >= 0 ? a.part : 'whole',
      declaredBy: text(a.declaredBy), reason: ['heat', 'rain', 'typhoon', 'other'].indexOf(a.reason) >= 0 ? a.reason : 'other',
      sourceUrl: src, details: text(a.details), help: text(a.help), by: who, at: now };
    if (Object.keys(areas).length) out.areas = areas;
    if (a.kind === 'class'){
      if (!Array.isArray(a.levels) || !a.levels.length || a.levels.some(function(l){ return LEVELS.indexOf(l) < 0; })) return no('levels', 'Pick the school levels.');
      if (SCHOOLS.indexOf(a.schools) < 0) return no('schools', 'Pick public, private or both.');
      out.levels = LEVELS.filter(function(l){ return a.levels.indexOf(l) >= 0; }); out.schools = a.schools; out.shiftModular = !!a.shiftModular; out.alsoWork = !!a.alsoWork;
    }
    const i = s.announcements.findIndex(function(x){ return x.id === out.id; });
    if (a.id && i < 0) return no('id', 'That announcement no longer exists.');
    out.created = i >= 0 ? (s.announcements[i].created || s.announcements[i].at) : now;   // when it first went on air (NEW on the stream)
    if (i >= 0){ out.lifted = s.announcements[i].lifted; out.liftedAt = s.announcements[i].liftedAt; s.announcements[i] = out; }
    else s.announcements.push(out);
  },
  'announce.lift': function(s, a, who, now){
    const x = s.announcements.find(function(y){ return y.id === a.id; }); if (!x) return no('id', 'That announcement no longer exists.');
    x.lifted = true; x.liftedAt = now; x.by = who;
  },
  'announce.delete': function(s, a){
    const n = s.announcements.length; s.announcements = s.announcements.filter(function(y){ return y.id !== a.id; });
    if (s.announcements.length === n) return no('id', 'That announcement no longer exists.');
  },
  'live.set': function(s, a){
    const L = s.live;
    if ('scene' in a){ if (SCENES.indexOf(a.scene) < 0) return no('scene', 'That scene isn’t available yet.'); L.scene = a.scene; }
    if ('spotlight' in a){ if (a.spotlight !== 'tour' && a.spotlight !== 'all-tour' && a.spotlight !== 'none' && TOWN_IDS.indexOf(a.spotlight) < 0) return no('spotlight', 'Pick Town tour, Towns with announcements, Off, or a town.'); L.spotlight = a.spotlight; }
    if ('rainfall' in a){ if (RAIN_LEVELS.indexOf(a.rainfall) < 0) return no('rainfall', 'Pick no warning, yellow, orange or red.'); L.rainfall = a.rainfall; }
    if ('signal' in a){ if (!Number.isInteger(a.signal) || a.signal < 0 || a.signal > 5) return no('signal', 'The wind signal is 0 (none) to 5.'); L.signal = a.signal; }
    if ('mapStyle' in a){ if (a.mapStyle !== 'simple' && a.mapStyle !== 'satellite') return no('mapStyle', 'Pick Simple or Satellite.'); L.mapStyle = a.mapStyle; }
    if ('hazardLayer' in a){ if (HAZARD_LAYERS.indexOf(a.hazardLayer) < 0) return no('hazardLayer', 'Pick a hazard layer or None.'); L.hazardLayer = a.hazardLayer; }
    if ('hazardLifelines' in a) L.hazardLifelines = !!a.hazardLifelines;
    if ('hazardCpf' in a) L.hazardCpf = !!a.hazardCpf;
    if ('widgets' in a){ for (const k in a.widgets){ if (WIDGETS.indexOf(k) < 0) return no('widgets', 'Unknown widget.'); L.widgets[k] = !!a.widgets[k]; } }
    if ('tickerAuto' in a){ for (const k in a.tickerAuto){ if (TICKER_AUTO.indexOf(k) < 0) return no('tickerAuto', 'Unknown ticker source.'); L.tickerAuto[k] = !!a.tickerAuto[k]; } }
    if ('ticker' in a){
      if (!Array.isArray(a.ticker) || a.ticker.length > 8) return no('ticker', 'Up to 8 ticker lines.');
      const lines = a.ticker.map(text).filter(Boolean);
      if (lines.some(function(l){ return l.length > 140; })) return no('ticker', 'Keep each ticker line to 140 characters.');
      L.ticker = lines;
    }
    if ('breaking' in a){
      const b = a.breaking || {};
      if (BANNER_KINDS.indexOf(b.kind) < 0 && customKinds(s).indexOf(b.kind) < 0) return no('breaking', 'Pick the type of message.');
      if (text(b.text).length > 120) return no('breaking', 'Keep the banner to 120 characters.');
      L.breaking = { text: text(b.text), kind: b.kind };
    }
    if ('onAir' in a) L.onAir = !!a.onAir;
    if ('bannerPos' in a){ if (a.bannerPos !== 'above' && a.bannerPos !== 'below') return no('bannerPos', 'Pick above or below the ticker.'); L.bannerPos = a.bannerPos; }
    if ('tickerSpeed' in a){ if (!Number.isInteger(a.tickerSpeed) || a.tickerSpeed < 30 || a.tickerSpeed > 200) return no('tickerSpeed', 'Pick a ticker speed from the list.'); L.tickerSpeed = a.tickerSpeed; }
    if ('pageSeconds' in a){ if (!Number.isInteger(a.pageSeconds) || a.pageSeconds < 6 || a.pageSeconds > 120) return no('pageSeconds', 'Pick 6 to 120 seconds.'); L.pageSeconds = a.pageSeconds; }
  },
  /* a gas station: name, town and a small logo (a data: picture made small in the browser) */
  'fuel.station.save': function(s, a, who, now){
    const name = text(a.name);
    if (!name || name.length > 40) return no('name', 'Enter the station name, up to 40 characters.');
    const town = a.town || '';
    if (town && TOWN_IDS.indexOf(town) < 0) return no('town', 'Pick a town.');
    const logo = a.logo == null ? null : String(a.logo);
    if (logo && (logo.length > LOGO_MAX || !/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo))) return no('logo', 'Use a PNG, JPG or WebP picture.');
    const list = s.fuel.stations, i = a.id ? list.findIndex(function(x){ return x.id === a.id; }) : -1;
    if (a.id && i < 0) return no('id', 'That station no longer exists.');
    if (i < 0 && list.length >= MAX_STATIONS) return no('name', 'Up to ' + MAX_STATIONS + ' stations.');
    const st = { id: a.id || 'f' + now.toString(36) + (s.rev || 0).toString(36), name: name, town: town, logo: logo === null ? (i >= 0 ? list[i].logo : '') : logo };
    if (i >= 0) list[i] = st; else list.push(st);
  },
  'fuel.station.delete': function(s, a){
    const n = s.fuel.stations.length; s.fuel.stations = s.fuel.stations.filter(function(x){ return x.id !== a.id; });
    if (s.fuel.stations.length === n) return no('id', 'That station no longer exists.');
    for (const w in s.fuel.weeks) delete s.fuel.weeks[w][a.id];
  },
  /* one week's prices (the week is named by its Tuesday). Empty boxes are simply not saved. */
  'fuel.prices.set': function(s, a, who, now){
    if (!isTuesday(a.week)) return no('week', 'Pick the Tuesday the prices took effect.');
    if (a.week > dateKey(now + 6 * DAY)) return no('week', 'That Tuesday is too far ahead.');
    const ids = s.fuel.stations.map(function(x){ return x.id; }), out = {};
    for (const id in (a.prices || {})){
      if (ids.indexOf(id) < 0) continue;
      const row = {};
      for (const f of FUELS){
        const v = a.prices[id][f];
        if (v === null || v === undefined || v === '') continue;
        const n = Number(v);
        if (!isFinite(n) || n < 20 || n > 250 || Math.round(n * 100) !== n * 100) return no('p-' + id + '-' + f, 'Enter a price in pesos, like 58.20.');
        row[f] = n;
      }
      if (Object.keys(row).length) out[id] = row;
    }
    s.fuel.weeks[a.week] = out;
    Object.keys(s.fuel.weeks).sort().reverse().slice(KEEP_WEEKS).forEach(function(w){ delete s.fuel.weeks[w]; });
  },
  /* a type of announcement: rename or recolour a built-in one, or add your own (name, colour, icon) */
  'kind.save': function(s, a, who, now){
    const K = s.settings.kinds = s.settings.kinds || {};
    const label = text(a.label);
    if (!label || label.length > 32) return no('label', 'Enter a name, up to 32 characters.');
    if (!COLOR.test(a.color || '')) return no('color', 'Pick a colour.');
    if (a.icon && !ICON_NAMES.test(a.icon)) return no('icon', 'Pick an icon.');
    let id = a.id;
    if (!id){ if (customKinds(s).length >= MAX_CUSTOM_KINDS) return no('label', 'Up to ' + MAX_CUSTOM_KINDS + ' types of your own.'); id = 'k' + now.toString(36); }
    else if (KINDS.indexOf(id) < 0 && !(K[id] && K[id].custom)) return no('id', 'That type no longer exists.');
    K[id] = { label: label, color: a.color.toUpperCase(), icon: a.icon || (K[id] && K[id].icon) || 'general', custom: KINDS.indexOf(id) < 0 };
  },
  /* a built-in type goes back to its own name and colour; a type of your own is removed (unless it is in use) */
  'kind.delete': function(s, a, who, now){
    const K = s.settings.kinds || {};
    if (!K[a.id]) return no('id', 'Nothing to reset.');
    if (K[a.id].custom && s.announcements.some(function(x){ return x.kind === a.id && announcementStatus(x, now) !== 'ended'; })) return no('id', 'Some announcements still use this type. Change or delete them first.');
    delete K[a.id];
  },
  /* a built-in type taken off the lists (or brought back). Announcements already using it keep it. */
  'kind.hide': function(s, a, who, now){
    if (KINDS.indexOf(a.id) < 0) return no('id', 'That type no longer exists.');
    const H = (s.settings.hiddenKinds || []).filter(function(k){ return k !== a.id; });
    if (a.hidden){
      const left = KINDS.concat(customKinds(s)).filter(function(k){ return k !== a.id && H.indexOf(k) < 0; });
      if (!left.length) return no('id', 'Keep at least one type, so announcements can still be made.');
      if (s.announcements.some(function(x){ return x.kind === a.id && announcementStatus(x, now) !== 'ended'; })) return no('id', 'Some announcements still use this type. Change or end them first.');
      H.push(a.id);
    }
    s.settings.hiddenKinds = H;
  },
  /* a quick start saved from the announcement form */
  'template.save': function(s, a, who, now){
    const T = s.settings.templates = s.settings.templates || [];
    const label = text(a.label).slice(0, 48); if (!label) return no('label', 'Give the quick start a name.');
    const f = a.fields || {};
    if (KINDS.indexOf(f.kind) < 0 && customKinds(s).indexOf(f.kind) < 0) return no('kind', 'Pick the type of announcement.');
    if (T.length >= MAX_TEMPLATES) return no('label', 'Up to ' + MAX_TEMPLATES + ' quick starts. Remove one in Settings first.');
    const keep = {}; ['kind', 'title', 'part', 'reason', 'declaredBy', 'help', 'barangays', 'schools'].forEach(function(k){ if (typeof f[k] === 'string') keep[k] = text(f[k]).slice(0, 140); });
    ['levels', 'towns'].forEach(function(k){ if (Array.isArray(f[k])) keep[k] = f[k].filter(function(x){ return typeof x === 'string'; }).slice(0, 12); });
    if (f.towns === 'all') keep.towns = 'all';
    ['shiftModular', 'alsoWork'].forEach(function(k){ if (k in f) keep[k] = !!f[k]; });
    T.push({ id: 't' + now.toString(36), label: label, fields: keep });
  },
  'template.delete': function(s, a){
    const T = s.settings.templates || [], n = T.length; s.settings.templates = T.filter(function(t){ return t.id !== a.id; });
    if (s.settings.templates.length === n) return no('id', 'That quick start no longer exists.');
  },
  'settings.set': function(s, a){
    const S = s.settings;
    if ('releaseTimes' in a){
      const t = a.releaseTimes;
      if (!Array.isArray(t) || !t.length || t.length > 8 || t.some(function(x){ return !/^([01]\d|2[0-3]):[0-5]\d$/.test(x); })) return no('releaseTimes', 'Enter 1 to 8 times like 05:00 or 17:00.');
      S.releaseTimes = Array.from(new Set(t)).sort();
    }
    if ('tips' in a){
      for (const l of [1, 2, 3, 4]){ const list = (a.tips || {})[l]; if (!list) continue;
        if (!Array.isArray(list) || list.length > 6) return no('tips', 'Up to 6 tips per level.');
        S.tips[l] = list.map(text).filter(Boolean).map(function(x){ return x.slice(0, 120); }); }
    }
    if ('station' in a){ if (!text(a.station)) return no('station', 'Enter the source line.'); S.station = text(a.station).slice(0, 80); }
    if ('office' in a){ if (!text(a.office)) return no('office', 'Enter the office name.'); S.office = text(a.office).slice(0, 80); }
  }
};

export function applyAction(state, action, who, now){
  const fn = ACTIONS[action && action.type];
  if (!fn) return { ok: false, error: 'Unknown action' };
  const s = copy(state), err = fn(s, action, who, now);
  if (err) return err;
  s.rev = (state.rev || 0) + 1;
  return { ok: true, state: s };
}

/* Data saved by an older version gets this version's new settings once (Town tour, no signal, simple map,
   banner with a type). Never touches a choice made since. */
export function migrate(state){
  if (state.v === 20) return state;
  const s = copy(state), L = s.live;
  /* v20: hazard layer overlay */
  if (HAZARD_LAYERS.indexOf(L.hazardLayer) < 0) L.hazardLayer = '';
  if (typeof L.hazardLifelines !== 'boolean') L.hazardLifelines = false;
  if (typeof L.hazardCpf !== 'boolean') L.hazardCpf = false;
  /* v19: rainfall warning */
  if (RAIN_LEVELS.indexOf(L.rainfall) < 0) L.rainfall = '';
  /* v18: safety tips card, banner above or below the ticker, page time */
  if (!('tips' in L.widgets)) L.widgets.tips = true;
  if (L.bannerPos !== 'below') L.bannerPos = 'above';
  if (!Number.isInteger(L.pageSeconds)) L.pageSeconds = 15;
  if (!Number.isInteger(L.tickerSpeed)) L.tickerSpeed = 80;
  /* v17: fuel prices, and the ticker that builds itself */
  if (!s.fuel) s.fuel = { stations: [], weeks: {} };
  if (!('fuel' in L.widgets)) L.widgets.fuel = true;
  if (!L.tickerAuto) L.tickerAuto = { heat: true, next: true, announcements: true, fuel: true };
  /* v17 moved a pinned town to the tour once. Only data from before v17 gets that; later choices (all-towns tour, a pinned town) stay */
  if ((state.v || 0) < 17 && L.spotlight !== 'none' && L.spotlight !== 'tour') L.spotlight = 'tour';
  if (L.spotlight !== 'none' && L.spotlight !== 'tour' && L.spotlight !== 'all-tour' && TOWN_IDS.indexOf(L.spotlight) < 0) L.spotlight = 'tour';
  if (!Number.isInteger(L.signal)) L.signal = 0;
  if (L.mapStyle !== 'satellite') L.mapStyle = 'simple';
  if (!L.breaking || !L.breaking.kind) L.breaking = { text: (L.breaking && L.breaking.text) || '', kind: 'general' };
  s.v = 20;
  return s;
}

/* Readings for days that have passed are dropped (the history keeps their values). */
export function rollover(state, now){
  const today = dateKey(now), r = state.heat.province.readings, keep = {};
  let changed = false;
  for (const k in r){ if (k >= today) keep[k] = r[k]; else changed = true; }
  if (!changed) return state;
  const s = copy(state); s.heat.province.readings = keep; return s;
}

/* What anyone may see: no staff emails, no long-finished announcements, plus the server's clock. */
export function publicState(state, now){
  const s = copy(state);
  for (const k in s.heat.province.readings) delete s.heat.province.readings[k].by;
  s.announcements = s.announcements.filter(function(a){
    if (announcementStatus(a, now) !== 'ended') return true;
    const endedAt = a.lifted ? a.liftedAt + ALL_CLEAR_MS : a.end;
    return now - endedAt < 7 * DAY;
  }).map(function(a){ delete a.by; return a; });
  s.now = now;
  return s;
}
