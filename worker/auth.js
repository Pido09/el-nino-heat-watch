/* Bantayog Watch · worker/auth.js
   Staff accounts: up to 3 people, each signing in by tapping their tile ("Who's editing?") and typing a 6-digit PIN.
   - PINs are never stored, only a PBKDF2-SHA-256 hash (100,000 rounds) with a random salt per account.
   - Wrong PINs are limited two ways. Per device (IP address): 5 wrong PINs lock that device for 15 minutes, doubling
     each time it happens again, up to 24 hours. Per profile: 20 wrong PINs within 24 hours, from any devices, lock the
     profile for 1 hour. One person typing wrong PINs on purpose can therefore not lock the staff out, and guessing a
     6-digit PIN is not practical.
   - A sign-in gives a random session token, kept in an HttpOnly, Secure, SameSite=Strict cookie for 30 days.
   - The first account is made with the one-time setup code (Worker secret SETUP_CODE) and manages the others.
   Pure functions apart from the crypto, so tests/run.js can check them. */

export const MAX_ACCOUNTS = 3;
const ITER = 100000, SESSION_MS = 30 * 86400000;
const IP_TRIES = 5, IP_LOCK_MS = 15 * 60000, IP_LOCK_MAX = 86400000, IP_TTL = 86400000;   // per device
const PROFILE_TRIES = 20, PROFILE_WINDOW = 86400000, PROFILE_LOCK_MS = 3600000;  // per profile
const COLORS = ['#2FA34E', '#378ADD', '#B07CE0'];

const hex = function(buf){ return Array.from(new Uint8Array(buf)).map(function(b){ return b.toString(16).padStart(2, '0'); }).join(''); };
const randomHex = function(n){ const a = new Uint8Array(n); crypto.getRandomValues(a); return hex(a); };

export function validPin(pin){ return typeof pin === 'string' && /^\d{6}$/.test(pin); }

async function derive(pin, salt, iter){
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: iter }, key, 256);
  return hex(bits);
}
export async function hashPin(pin){ const salt = randomHex(16); return { salt: salt, iter: ITER, hash: await derive(pin, salt, ITER) }; }
export async function verifyPin(pin, rec){
  if (!validPin(pin) || !rec || !rec.hash) return false;
  const got = await derive(pin, rec.salt, rec.iter || ITER);
  let diff = got.length ^ rec.hash.length;                       // same time whatever the answer
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ (rec.hash.charCodeAt(i) || 0);
  return diff === 0;
}

/* what the "Who's editing?" screen may see */
export function profiles(accounts, now){
  return accounts.map(function(a){ return { id: a.id, name: a.name, initials: a.initials, color: a.color, photo: a.photo || null, locked: (a.lockedUntil || 0) > now }; });
}

export function newSession(id, now){ return { token: randomHex(32), id: id, exp: now + SESSION_MS }; }

/* one sign-in attempt; returns the accounts with the profile's failure count updated.
   counted: true when it was a wrong PIN (so the device count goes up too). */
export async function login(accounts, id, pin, now){
  const list = accounts.map(function(a){ return Object.assign({}, a); });
  const a = list.find(function(x){ return x.id === id; });
  if (!a) return { ok: false, accounts: accounts, error: 'Pick your name first.' };
  if ((a.lockedUntil || 0) > now) return { ok: false, accounts: accounts, error: 'This profile is locked for a while after too many wrong PINs. Try again later.' };
  if (await verifyPin(pin, a)){ a.fails = 0; a.failsSince = 0; a.lockedUntil = 0; const s = newSession(a.id, now); return { ok: true, accounts: list, token: s.token, session: s }; }
  if (!a.failsSince || now - a.failsSince > PROFILE_WINDOW){ a.fails = 0; a.failsSince = now; }   // only the last 24 hours count
  a.fails = (a.fails || 0) + 1;
  if (a.fails >= PROFILE_TRIES){ a.fails = 0; a.failsSince = 0; a.lockedUntil = now + PROFILE_LOCK_MS; return { ok: false, counted: true, accounts: list, error: 'Too many wrong PINs for this profile today. It is locked for 1 hour.' }; }
  return { ok: false, counted: true, accounts: list, error: 'Wrong PIN. Check it and try again.' };
}

/* ---------- per device (IP address) ---------- */
function waitText(ms){ var m = Math.round(ms / 60000); return m < 60 ? m + ' minutes' : Math.round(m / 60) + (m < 120 ? ' hour' : ' hours'); }
export function ipCheck(table, ip, now){
  const e = table[ip];
  if (e && e.lockedUntil > now) return { ok: false, error: 'Too many wrong PINs from this device. Try again in ' + waitText(e.lockedUntil - now) + '.' };
  return { ok: true };
}
export function ipPrune(table, now, keepIp){
  const out = {};
  for (const k in (table || {})){
    const e = table[k];
    if (k === keepIp || (e && ((e.lockedUntil || 0) > now || (now - (e.at || 0)) < IP_TTL))) out[k] = e;
  }
  return out;
}
export function ipFail(table, ip, now){
  const t = ipPrune(table, now, ip), e = Object.assign({ n: 0, locks: 0, lockedUntil: 0, at: now }, t[ip]);
  e.n++; e.at = now;
  if (e.n >= IP_TRIES){ e.n = 0; e.locks++; e.lockedUntil = now + Math.min(IP_LOCK_MAX, IP_LOCK_MS * Math.pow(2, e.locks - 1)); }
  t[ip] = e;
  return t;
}
export function ipClear(table, ip){ const t = Object.assign({}, table); delete t[ip]; return t; }
/* sessions are kept under a hash of the token, so the stored list can't be used to sign in */
export async function tokenKey(token){ return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(token)))); }

export function canSetup(accounts, code, expected){
  if (accounts.length || !expected || typeof code !== 'string') return false;
  let diff = code.length ^ expected.length;
  for (let i = 0; i < Math.max(code.length, expected.length); i++) diff |= (code.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  return diff === 0;
}

function initials(name){ const p = String(name).trim().split(/\s+/); return ((p[0] || '')[0] + ((p[1] || p[0] || '')[p[1] ? 0 : 1] || '')).toUpperCase(); }
export async function makeAccount(name, pin, isAdmin, index){
  const n = String(name || '').trim().slice(0, 40);
  return Object.assign({ id: 'p' + randomHex(4), name: n, initials: initials(n), color: COLORS[index % COLORS.length], admin: !!isAdmin, fails: 0, lockedUntil: 0 }, await hashPin(pin));
}

/* People: only the first (admin) account may add, reset or remove */
/* a profile picture: a small webp or jpeg (the panel shrinks it to 160 px before sending) */
export const MAX_PHOTO = 60000;
export function validPhoto(p){ return p === null || (typeof p === 'string' && p.length <= MAX_PHOTO && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+\/=]+$/.test(p)); }
export async function peopleAction(accounts, act, whoId){
  const me = accounts.find(function(a){ return a.id === whoId; });
  /* anyone may change their own picture; the first account may change anyone's */
  if (act.type === 'people.photo'){
    const j = accounts.findIndex(function(a){ return a.id === (act.id || whoId); });
    if (!me || j < 0) return { ok: false, field: 'photo', error: 'That person no longer exists.' };
    if (accounts[j].id !== me.id && !me.admin) return { ok: false, field: 'photo', error: 'You can only change your own picture.' };
    if (!validPhoto(act.photo)) return { ok: false, field: 'photo', error: 'That picture can’t be used. Try a smaller JPG or PNG.' };
    const list = accounts.slice(); list[j] = Object.assign({}, list[j], { photo: act.photo || null });
    return { ok: true, accounts: list };
  }
  if (!me || !me.admin) return { ok: false, field: 'people', error: 'Only the first account can manage people.' };
  if (act.type === 'people.add'){
    if (accounts.length >= MAX_ACCOUNTS) return { ok: false, field: 'name', error: 'There can be up to 3 people.' };
    if (!String(act.name || '').trim()) return { ok: false, field: 'name', error: 'Enter a name.' };
    if (!validPin(act.pin)) return { ok: false, field: 'pin', error: 'The PIN must be 6 digits.' };
    return { ok: true, accounts: accounts.concat([await makeAccount(act.name, act.pin, false, accounts.length)]) };
  }
  const i = accounts.findIndex(function(a){ return a.id === act.id; });
  if (i < 0) return { ok: false, field: 'people', error: 'That person no longer exists.' };
  if (act.type === 'people.reset'){
    if (!validPin(act.pin)) return { ok: false, field: 'pin', error: 'The PIN must be 6 digits.' };
    const list = accounts.slice(); list[i] = Object.assign({}, list[i], await hashPin(act.pin), { fails: 0, lockedUntil: 0 });
    return { ok: true, accounts: list };
  }
  if (act.type === 'people.remove'){
    if (accounts[i].admin) return { ok: false, field: 'people', error: 'The first account can’t remove itself.' };
    return { ok: true, accounts: accounts.filter(function(a, j){ return j !== i; }) };
  }
  return { ok: false, error: 'Unknown action' };
}

export function sessionCookie(token){ return 'hw_s=' + token + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + SESSION_MS / 1000; }
export function clearCookie(){ return 'hw_s=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'; }
export function tokenFromCookie(header){ const m = /(?:^|;\s*)hw_s=([0-9a-f]+)/.exec(header || ''); return m ? m[1] : null; }
