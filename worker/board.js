/* Bantayog Watch · worker/board.js
   The Board: one Durable Object that holds all the data and keeps the stream and control panels up to date.
   - Saves the data in its own storage (one record, "state").
   - Holds the WebSockets of /live and /admin, and sends everyone the full public data after each change.
   - Uses WebSocket hibernation, so idle connections cost nothing.
   - At midnight (Manila) it drops yesterday's reading and tells everyone.
   - Keeps the staff accounts ("accounts") and their sessions ("sessions") apart from the data: never sent to anyone. */
import { defaultState, applyAction, rollover, publicState, dateKey, migrate } from './logic.js';
import { login, profiles, canSetup, makeAccount, newSession, peopleAction, validPin, ipCheck, ipFail, ipClear, ipPrune, tokenKey } from './auth.js';

const msg = function(state, now){ return JSON.stringify({ t: 'state', s: publicState(state, now) }); };

export class Board {
  constructor(ctx, env){ this.ctx = ctx; this.env = env; this.state = null; this.queue = Promise.resolve(); }
  /* sign-in and people changes run strictly one at a time, so two attempts at the same moment both count */
  serial(fn){ const run = this.queue.then(fn, fn); this.queue = run.catch(function(){}); return run; }

  async load(){
    const now = Date.now();
    if (!this.state){ const saved = await this.ctx.storage.get('state'); this.state = saved ? migrate(saved) : defaultState(now); if (saved && saved !== this.state && saved.v !== this.state.v) await this.ctx.storage.put('state', this.state); }
    const rolled = rollover(this.state, now);
    if (rolled !== this.state){ this.state = rolled; await this.ctx.storage.put('state', rolled); }
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(nextMidnight(now));
    return this.state;
  }

  broadcast(){
    const data = msg(this.state, Date.now());
    this.ctx.getWebSockets().forEach(function(ws){ try { ws.send(data); } catch (e) {} });
  }

  async fetch(request){
    const path = new URL(request.url).pathname;
    await this.load();
    if (path === '/state') return new Response(JSON.stringify(publicState(this.state, Date.now())), { headers: { 'Content-Type': 'application/json' } });
    if (path === '/live'){
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      pair[1].send(msg(this.state, Date.now()));
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (path === '/weather'){
      const w = (await request.json()).weather, self = this;
      if (!w || !w.kind) return Response.json({ ok: false });
      return Response.json(await this.serial(async function(){
        self.state = Object.assign({}, self.state, { weather: w });
        await self.ctx.storage.put('state', self.state);
        self.broadcast();
        return { ok: true };
      }));
    }
    if (path.indexOf('/auth/') === 0){ const body = await request.json(), self = this; return Response.json(await this.serial(function(){ return self.auth(path.slice(6), body); })); }
    if (path === '/action'){
      const body = await request.json(), who = body.who || {}, self = this;
      if (String((body.action || {}).type).indexOf('people.') === 0){ return Response.json(await this.serial(function(){ return self.people(body.action, who); })); }
      return Response.json(await this.serial(async function(){
        const r = applyAction(self.state, body.action, who.name || 'staff', Date.now());
        if (!r.ok) return { ok: false, field: r.field, error: r.error };
        self.state = r.state;
        await self.ctx.storage.put('state', r.state);
        self.broadcast();
        return { ok: true, rev: r.state.rev };
      }));
    }
    return new Response('Not found', { status: 404 });
  }

  /* ---------- accounts and sessions ---------- */
  async accounts(){ return (await this.ctx.storage.get('accounts')) || []; }
  async sessions(){ const now = Date.now(), all = (await this.ctx.storage.get('sessions')) || {}, live = {}; for (const t in all) if (all[t].exp > now) live[t] = all[t]; return live; }
  async auth(what, body){
    const now = Date.now(), accounts = await this.accounts();
    if (what === 'profiles') return { profiles: profiles(accounts, now), needsSetup: !accounts.length };
    if (what === 'login'){
      const ip = String(body.ip || 'unknown'), ips = (await this.ctx.storage.get('ipfails')) || {};
      const gate = ipCheck(ips, ip, now); if (!gate.ok) return { ok: false, field: 'pin', error: gate.error };   // a blocked device never touches the profile
      const r = await login(accounts, body.id, body.pin, now);
      await this.ctx.storage.put('accounts', r.accounts);
      await this.ctx.storage.put('ipfails', r.ok ? ipClear(ips, ip) : r.counted ? ipFail(ips, ip, now) : ips);
      if (!r.ok) return { ok: false, field: 'pin', error: r.error };
      const ss = await this.sessions(); ss[await tokenKey(r.session.token)] = { id: r.session.id, exp: r.session.exp }; await this.ctx.storage.put('sessions', ss);
      return { ok: true, token: r.token, name: r.accounts.find(function(a){ return a.id === body.id; }).name };
    }
    if (what === 'setup'){
      const ip = String(body.ip || 'unknown'), ips = (await this.ctx.storage.get('ipfails')) || {};
      const gate = ipCheck(ips, ip, now); if (!gate.ok) return { ok: false, field: 'code', error: gate.error };
      if (!canSetup(accounts, body.code, body.expected)){
        if (!accounts.length && body.expected) await this.ctx.storage.put('ipfails', ipFail(ips, ip, now));
        return { ok: false, field: 'code', error: accounts.length ? 'Accounts are already set up.' : !body.expected ? 'Setup isn’t switched on yet: the SETUP_CODE secret is missing on the server (see the README).' : 'That setup code isn’t right.' };
      }
      if (!String(body.name || '').trim()) return { ok: false, field: 'name', error: 'Enter your name.' };
      if (!validPin(body.pin)) return { ok: false, field: 'pin', error: 'The PIN must be 6 digits.' };
      await this.ctx.storage.put('ipfails', ipClear(ips, ip));
      const a = await makeAccount(body.name, body.pin, true, 0), s = newSession(a.id, now);
      await this.ctx.storage.put('accounts', [a]);
      const ss = await this.sessions(); ss[await tokenKey(s.token)] = { id: a.id, exp: s.exp }; await this.ctx.storage.put('sessions', ss);
      return { ok: true, token: s.token, name: a.name };
    }
    if (what === 'session'){
      const ss = await this.sessions(), s = ss[await tokenKey(body.token)]; if (!s) return {};
      const a = accounts.find(function(x){ return x.id === s.id; }); if (!a) return {};
      return { id: a.id, name: a.name, admin: !!a.admin, initials: a.initials, color: a.color, photo: a.photo || null };
    }
    if (what === 'logout'){ const ss = await this.sessions(); delete ss[await tokenKey(body.token)]; await this.ctx.storage.put('sessions', ss); return { ok: true }; }
    return { ok: false, error: 'Unknown' };
  }
  async people(action, who){
    const accounts = await this.accounts();
    /* on a developer's computer (ALLOW_DEV_ADMIN) the developer acts as the first account */
    const asId = who.dev ? ((accounts.find(function(a){ return a.admin; }) || {}).id) : who.id;
    if (who.dev && !asId && action.type === 'people.add'){ await this.ctx.storage.put('accounts', [await makeAccount(action.name, action.pin, true, 0)]); return { ok: true, people: profiles(await this.accounts(), Date.now()) }; }
    const r = await peopleAction(accounts, action, asId);
    if (!r.ok) return { ok: false, field: r.field, error: r.error };
    await this.ctx.storage.put('accounts', r.accounts);
    if (action.type === 'people.remove' || action.type === 'people.reset'){   // their sessions end
      const ss = await this.sessions(); for (const t in ss) if (ss[t].id === action.id) delete ss[t]; await this.ctx.storage.put('sessions', ss);
    }
    return { ok: true, people: profiles(r.accounts, Date.now()) };
  }

  async webSocketMessage(ws, message){ if (message === 'ping') ws.send('pong'); }
  async webSocketClose(ws, code){ try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch (e) {} }
  async webSocketError(){}

  async alarm(){
    const now = Date.now();
    this.state = null; await this.load();   // load() applies the rollover and saves it
    const ips = await this.ctx.storage.get('ipfails'); if (ips) await this.ctx.storage.put('ipfails', ipPrune(ips, now));
    await this.ctx.storage.put('sessions', await this.sessions());
    await this.ctx.storage.setAlarm(nextMidnight(now));
    if (this.ctx.getWebSockets().length) this.broadcast();
  }
}

/* the next 00:00:30 in Manila (UTC+8) */
function nextMidnight(now){
  const tomorrow = dateKey(now + 86400000);
  return Date.parse(tomorrow + 'T00:00:30+08:00');
}
