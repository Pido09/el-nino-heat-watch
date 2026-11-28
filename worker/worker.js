/* Heat Watch · worker/worker.js
   The Cloudflare Worker. The site's files (site/) are served by Cloudflare directly; this only answers /api/*.

   GET  /api/state           the public data, cached at the edge for 15 s (the public site reads this)
   GET  /api/live            WebSocket: the full data now, then again on every change (the stream and the control panel)
   POST /api/admin/action    a change from the control panel; needs a Cloudflare Access sign-in
   GET  /api/admin/whoami    the signed-in staff email

   All the data lives in one Durable Object, the Board (worker/board.js). */
import { verifyAccess, getJwks } from './access.js';
import { fetchWeather } from './weather.js';
export { Board } from './board.js';

const STATE_CACHE = 'https://cache/heat-watch/state';
const json = function(body, status, extra){ return new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, extra) }); };

export function routeOf(method, path){
  if (path === '/api/state' && method === 'GET') return 'state';
  if (path === '/api/live' && method === 'GET') return 'live';
  if (path === '/api/admin/action' && method === 'POST') return 'action';
  if (path === '/api/admin/whoami' && method === 'GET') return 'whoami';
  return 'notfound';
}

/* Who is making this change: a staff email from Cloudflare Access, or null.
   ALLOW_DEV_ADMIN=yes is only ever set in .dev.vars on a computer running `npm run dev`. */
export async function isAdmin(request, env){
  if (env.ALLOW_DEV_ADMIN === 'yes') return 'dev@localhost';
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || !env.ACCESS_TEAM || !env.ACCESS_AUD) return null;
  try {
    return await verifyAccess(token, { jwks: await getJwks(env.ACCESS_TEAM), aud: env.ACCESS_AUD, issuer: 'https://' + env.ACCESS_TEAM + '.cloudflareaccess.com' });
  } catch (e) { return null; }
}

function board(env){ return env.BOARD.get(env.BOARD.idFromName('main')); }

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
      const res = new Response(r.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=15' } });
      ctx.waitUntil(cache.put(STATE_CACHE, res.clone()));
      return res;
    }
    if (route === 'live'){
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'WebSocket only' }, 426);
      return board(env).fetch('https://board/live', request);
    }
    /* changes must be real JSON: a plain web form on another site can't send that, so it can't act for a signed-in staff member */
    if (route === 'action' && (request.headers.get('Content-Type') || '').toLowerCase().indexOf('application/json') !== 0) return json({ ok: false, error: 'Send JSON' }, 415);
    if (route === 'action' || route === 'whoami'){
      const who = await isAdmin(request, env);
      if (!who) return json({ error: 'Please sign in through Cloudflare Access.' }, 403);
      if (route === 'whoami') return json({ email: who });
      let action; try { action = await request.json(); } catch (e) { return json({ ok: false, error: 'Bad request' }, 400); }
      const r = await board(env).fetch('https://board/action', { method: 'POST', body: JSON.stringify({ action: action, who: who }) });
      const out = await r.json();
      if (out.ok) ctx.waitUntil(caches.default.delete(STATE_CACHE));
      return json(out, out.ok ? 200 : 400);
    }
    return json({ error: 'Not found' }, 404);
  }
};
