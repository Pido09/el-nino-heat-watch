/* Heat Watch · worker/auth.js
   Staff accounts: up to 3 people, each signing in by tapping their tile ("Who's editing?") and typing a 6-digit PIN.
   - PINs are never stored, only a PBKDF2-SHA-256 hash (100,000 rounds) with a random salt per account.
   - 5 wrong PINs lock that profile for 15 minutes.
   - A sign-in gives a random session token, kept in an HttpOnly, Secure, SameSite=Strict cookie for 30 days.
   - The first account is made with the one-time setup code (Worker secret SETUP_CODE) and manages the others.
   Pure functions apart from the crypto, so tests/run.js can check them. */

export const MAX_ACCOUNTS = 3;
const ITER = 100000, LOCK_MS = 15 * 60000, MAX_FAILS = 5, SESSION_MS = 30 * 86400000;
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
  return accounts.map(function(a){ return { id: a.id, name: a.name, initials: a.initials, color: a.color, locked: (a.lockedUntil || 0) > now }; });
}

export function newSession(id, now){ return { token: randomHex(32), id: id, exp: now + SESSION_MS }; }

/* one sign-in attempt; returns the accounts with the failure count updated */
export async function login(accounts, id, pin, now){
  const list = accounts.map(function(a){ return Object.assign({}, a); });
  const a = list.find(function(x){ return x.id === id; });
  if (!a) return { ok: false, accounts: accounts, error: 'Pick your name first.' };
  if ((a.lockedUntil || 0) > now) return { ok: false, accounts: accounts, error: 'Too many wrong PINs. This profile is locked for a while; try again later.' };
  if (await verifyPin(pin, a)){ a.fails = 0; a.lockedUntil = 0; const s = newSession(a.id, now); return { ok: true, accounts: list, token: s.token, session: s }; }
  a.fails = (a.fails || 0) + 1;
  if (a.fails >= MAX_FAILS){ a.fails = 0; a.lockedUntil = now + LOCK_MS; return { ok: false, accounts: list, error: 'Too many wrong PINs. This profile is locked for 15 minutes.' }; }
  var left = MAX_FAILS - a.fails;
  return { ok: false, accounts: list, error: 'Wrong PIN. ' + left + (left === 1 ? ' try' : ' tries') + ' left.' };
}

export function canSetup(accounts, code, expected){ return !accounts.length && !!expected && typeof code === 'string' && code === expected; }

function initials(name){ const p = String(name).trim().split(/\s+/); return ((p[0] || '')[0] + ((p[1] || p[0] || '')[p[1] ? 0 : 1] || '')).toUpperCase(); }
export async function makeAccount(name, pin, isAdmin, index){
  const n = String(name || '').trim().slice(0, 40);
  return Object.assign({ id: 'p' + randomHex(4), name: n, initials: initials(n), color: COLORS[index % COLORS.length], admin: !!isAdmin, fails: 0, lockedUntil: 0 }, await hashPin(pin));
}

/* People: only the first (admin) account may add, reset or remove */
export async function peopleAction(accounts, act, whoId){
  const me = accounts.find(function(a){ return a.id === whoId; });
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
