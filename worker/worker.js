/* Bantayog Watch · worker/worker.js
   The Cloudflare Worker. The site's files (site/) are served by Cloudflare directly; this only answers /api/*.

   GET  /api/state           the public data, cached at the edge for 15 s (the public site reads this)
   GET  /api/live            WebSocket: the full data now, then again on every change (the stream and the control panel)
   GET  /api/auth/profiles   the "Who's editing?" tiles (names only), and whether the first account still has to be made
   POST /api/auth/login      { id, pin } → sets the session cookie
   POST /api/auth/logout     ends the session
   POST /api/auth/setup      { code, name, pin } → makes the first account (needs the SETUP_CODE secret)
   POST /api/admin/action    a change from the control panel; needs a signed-in staff member
   GET  /api/admin/whoami    who is signed in

   All the data, the accounts and the sessions live in one Durable Object, the Board (worker/board.js). */
import { fetchWeather } from './weather.js';
import { tokenFromCookie, sessionCookie, clearCookie } from './auth.js';
export { Board } from './board.js';

const STATE_CACHE = 'https://cache/bantayog-watch/state';
const json = function(body, status, extra){ return new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' }, extra) }); };

export function routeOf(method, path){
  if (path === '/api/state' && method === 'GET') return 'state';
  if (path === '/api/live' && method === 'GET') return 'live';
  if (path === '/api/admin/action' && method === 'POST') return 'action';
  if (path === '/api/admin/whoami' && method === 'GET') return 'whoami';
  if (path === '/api/auth/profiles' && method === 'GET') return 'profiles';
  if (path === '/api/auth/login' && method === 'POST') return 'login';
  if (path === '/api/auth/logout' && method === 'POST') return 'logout';
  if (path === '/api/auth/setup' && method === 'POST') return 'setup';
  return 'notfound';
}

function board(env){ return env.BOARD.get(env.BOARD.idFromName('main')); }
async function ask(env, path, body){ const r = await board(env).fetch('https://board' + path, { method: 'POST', body: JSON.stringify(body || {}) }); return r.json(); }

/* Who is signed in: { id, name, admin } from the session cookie, or null.
   ALLOW_DEV_ADMIN=yes is only ever set in .dev.vars on a computer running `npm run dev`. */
export async function isAdmin(request, env){
  if (env.ALLOW_DEV_ADMIN === 'yes') return { id: 'dev', name: 'Developer', admin: true, dev: true };
  const token = tokenFromCookie(request.headers.get('Cookie'));
  if (!token || !env.BOARD) return null;
  try { const s = await ask(env, '/auth/session', { token: token }); return s && s.id ? s : null; } catch (e) { return null; }
}

export default {
  /* every 15 minutes (wrangler.toml [triggers]): the current weather over Daet, for the look of the map */
  async scheduled(event, env, ctx){
    const w = await fetchWeather(Date.now());
    if (w) await board(env).fetch('https://board/weather', { method: 'POST', body: JSON.stringify({ weather: w }) });
  },
  async fetch(request, env, ctx){
    const url = new URL(request.url), route = routeOf(request.method, url.pathname);
    if (route === 'state'){
      const cache = caches.default, hit = await cache.match(STATE_CACHE);
      if (hit) return hit;
      const r = await board(env).fetch('https://board/state');
      const res = new Response(r.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=15', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' } });
      ctx.waitUntil(cache.put(STATE_CACHE, res.clone()));
      return res;
    }
    if (route === 'live'){
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'WebSocket only' }, 426);
      return board(env).fetch('https://board/live', request);
    }
    if (route === 'notfound') return json({ error: 'Not found' }, 404);
    /* every POST must be real JSON: a plain web form on another site can't send that, so it can't act for a signed-in staff member */
    if (request.method === 'POST' && (request.headers.get('Content-Type') || '').toLowerCase().indexOf('application/json') !== 0) return json({ ok: false, error: 'Send JSON' }, 415);

    if (route === 'profiles') return json(await ask(env, '/auth/profiles'));
    if (route === 'login' || route === 'setup'){
      let body; try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'Bad request' }, 400); }
      if (route === 'setup') body.expected = env.SETUP_CODE || '';
      body.ip = request.headers.get('CF-Connecting-IP') || 'local';   // for the per-device limit
      const out = await ask(env, '/auth/' + route, body);
      if (!out.ok) return json({ ok: false, field: out.field, error: out.error }, route === 'login' ? 401 : 400);
      return json({ ok: true, name: out.name }, 200, { 'Set-Cookie': sessionCookie(out.token) });
    }
    if (route === 'logout'){
      const token = tokenFromCookie(request.headers.get('Cookie'));
      if (token) await ask(env, '/auth/logout', { token: token });
      return json({ ok: true }, 200, { 'Set-Cookie': clearCookie() });
    }

    const who = await isAdmin(request, env);
    if (!who) return json({ error: 'Please sign in.' }, 403);
    if (route === 'whoami') return json({ id: who.id, name: who.name, admin: !!who.admin, initials: who.initials, color: who.color, photo: who.photo || null });
    let action; try { action = await request.json(); } catch (e) { return json({ ok: false, error: 'Bad request' }, 400); }
    const out = await ask(env, '/action', { action: action, who: who });
    if (out.ok) ctx.waitUntil(caches.default.delete(STATE_CACHE));
    return json(out, out.ok ? 200 : 400);
  }
};
