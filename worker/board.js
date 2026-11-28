/* Heat Watch · worker/board.js
   The Board: one Durable Object that holds all the data and keeps the stream and control panels up to date.
   - Saves the data in its own storage (one record, "state").
   - Holds the WebSockets of /live and /admin, and sends everyone the full public data after each change.
   - Uses WebSocket hibernation, so idle connections cost nothing.
   - At midnight (Manila) it drops yesterday's reading and tells everyone. */
import { defaultState, applyAction, rollover, publicState, dateKey } from './logic.js';

const msg = function(state, now){ return JSON.stringify({ t: 'state', s: publicState(state, now) }); };

export class Board {
  constructor(ctx, env){ this.ctx = ctx; this.env = env; this.state = null; }

  async load(){
    const now = Date.now();
    if (!this.state) this.state = (await this.ctx.storage.get('state')) || defaultState(now);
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
      const w = (await request.json()).weather;
      if (!w || !w.kind) return Response.json({ ok: false });
      this.state = Object.assign({}, this.state, { weather: w });
      await this.ctx.storage.put('state', this.state);
      this.broadcast();
      return Response.json({ ok: true });
    }
    if (path === '/action'){
      const body = await request.json();
      const r = applyAction(this.state, body.action, body.who, Date.now());
      if (!r.ok) return Response.json({ ok: false, field: r.field, error: r.error });
      this.state = r.state;
      await this.ctx.storage.put('state', r.state);
      this.broadcast();
      return Response.json({ ok: true, rev: r.state.rev });
    }
    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws, message){ if (message === 'ping') ws.send('pong'); }
  async webSocketClose(ws, code){ try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch (e) {} }
  async webSocketError(){}

  async alarm(){
    this.state = null; await this.load();   // load() applies the rollover and saves it
    await this.ctx.storage.setAlarm(nextMidnight(Date.now()));
    if (this.ctx.getWebSockets().length) this.broadcast();
  }
}

/* the next 00:00:30 in Manila (UTC+8) */
function nextMidnight(now){
  const tomorrow = dateKey(now + 86400000);
  return Date.parse(tomorrow + 'T00:00:30+08:00');
}
