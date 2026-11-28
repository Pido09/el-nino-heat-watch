# Heat Watch Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Get Heat Watch on air. This phase builds:
- a `/live` broadcast screen;
- an `/admin` control panel behind Cloudflare Access;
- a public site at `/`.

The data lives in one Cloudflare Durable Object and changes reach the stream in under a second.

**Architecture:** One Cloudflare Worker serves the static site from `site/` (Workers Static Assets) and handles `/api/*`.
- A single Durable Object, `Board`, holds all the data. It sends the full public state over hibernating WebSockets to `/live` and `/admin`.
- The public site reads an edge-cached `GET /api/state` every 60 s.
- The browser code is plain JavaScript, written the way PIO Overwatch is.
- Pure logic lives in files that `node tests/run.js` can test without a browser or Cloudflare: `site/js/core.js`, `site/js/map.js`, `worker/logic.js` and `worker/access.js`.

**Tech Stack:**
- Cloudflare Workers, Durable Objects (SQLite-backed, WebSocket hibernation) and Static Assets;
- `wrangler` (dev dependency only);
- Cloudflare Access;
- plain HTML, CSS and JS;
- Node 20+ for tests and tools;
- Plus Jakarta Sans from Google Fonts.

**Spec:** `docs/superpowers/specs/2026-11-27-el-nino-heat-watch-design.md`. Read it first. This plan covers its **Phase 1** only.

## Global Constraints

- **No framework, no bundler, no build step.**
  - Browser files are plain scripts loaded in order with `?v=vN` tags.
  - Worker files are ES modules that wrangler bundles itself.
  - The only npm dependency is `wrangler` (dev).
- **Overwatch house style:**
  - `var` and function declarations in browser code;
  - `data-act` click delegation;
  - one `app.css` with tokens;
  - plain-English comments;
  - `esc()` on every value placed in HTML.
- **English only.** All times are Philippine time (`Asia/Manila`), computed with `Intl`, never with the device's own time zone.
- **Heat levels:**

  | Level | Range | Name | Fill | Ink |
  |---|---|---|---|---|
  | 0 | < 27 | Not hazardous | – | – |
  | 1 | 27–32 | Caution | `#FFEE00` | `#2A0C00` |
  | 2 | 33–41 | Extreme Caution | `#FFAA00` | `#2A0C00` |
  | 3 | 42–51 | Danger | `#FF5A00` | `#2A0C00` |
  | 4 | ≥ 52 | Extreme Danger | `#CC0001` | `#FFFFFF` |

  Thresholds are `>= 27`, `>= 33`, `>= 42`, `>= 52`. A heat color always comes with its level number and name.
- **Color families:**
  - hazard: the heat colors only;
  - decision: blue `#378ADD` (lines, tags) and `#185FA5` (solid);
  - all clear: mint `#5BD077`, always with a check icon and "Lifted", "Resumed" or "Restored";
  - chrome: PIO greens.
  - Nothing else may be yellow, orange or red.
- **Brand tokens** (copy the values from the spec's *Look and feel* table):
  - `--bg:#06120C`
  - `--panel:rgba(16,34,25,.78)`
  - `--line:rgba(91,208,119,.26)`
  - `--mint:#5BD077`
  - `--brand:#2FA34E`
  - land `#123A26`, spotlight `#1B5634`, neighbours `#2A302C`
  - ink `#E9F2EC`, secondary ink `#C3D3C9`, muted `#8FA699`
- **Font:** Plus Jakarta Sans 400–800, with `font-variant-numeric: tabular-nums` on every changing number.
- **Heat source line, word for word:** `PAGASA · Daet station · applies province-wide`.
- **Stream:** a fixed 1920×1080 stage scaled to fit, always dark. It must never show:
  - a blank map;
  - a spinner;
  - an error;
  - its connection state.
- **Map:** inline SVG built from `site/data/towns.geojson` and `site/data/neighbors.geojson`. No Leaflet and no map tiles. It carries the credit `Boundaries: NAMRIA / PSA`. The look matches `docs/mockups/live.html`.
- **Town ids** (slug of `adm3_en`): `basud`, `capalonga`, `daet`, `jose-panganiban`, `labo`, `mercedes`, `paracale`, `san-lorenzo-ruiz`, `san-vicente`, `santa-elena`, `talisay`, `vinzons`.
- **Polish rules** (make-interfaces-feel-better):
  - transitions name exact properties, never `all`;
  - `text-wrap: balance` on headings;
  - presses `scale(0.96)`;
  - tap areas ≥ 44 px on phones;
  - Reduce motion turns animation off.
- **Writes:** `POST /api/admin/*` must carry a valid Cloudflare Access JWT. The dev bypass is honoured only when `env.ALLOW_DEV_ADMIN === 'yes'`, which lives only in `.dev.vars` (git-ignored).

## Review Focus

1. **The live link drops mid-stream** (network blip, Worker redeploy, Durable Object restart). `/live` keeps showing the last state. It reconnects with backoff (1 s, 2 s, 4 s … up to 30 s) and polls `/api/state` every 5 s while disconnected. It never blanks or shows an error. Test: Task 6 `connect` fallback tests.
2. **PAGASA's release time passes with no new value, or the date rolls over at midnight in Manila.**
   - The heat card says `Waiting for PAGASA's 5:00 PM release`, keeps the old number and shows its "as of" time.
   - At midnight, tomorrow's value becomes today's.
   - Tests: Task 2 `heatStatus` and Task 3 `rollover`.
3. **The stream computer's or a viewer's clock is wrong, or set to another time zone.**
   - Clock, countdown and statuses use Manila time, corrected by the server's `now` sent with every state.
   - Tests: Task 2 (`manilaParts` with a UTC device) and Task 6 (`skew`).
4. **A staff member mistypes or leaves something out.** Examples: heat `440`, an empty value, an announcement with no towns, an end time before its start.
   - The Worker rejects it with a plain-English message shown next to the field. Nothing is saved or sent.
   - Test: Task 3 `applyAction` rejection cases.
5. **Too much text for the stream.** Examples: a long announcement title, six announcements at once, a long ticker line.
   - Titles clamp to 2 lines with an ellipsis.
   - The announcement column shows 2 at a time and rotates every 8 s (it stops rotating under Reduce motion).
   - The ticker scrolls.
   - Nothing leaves the 1080 frame.
   - Test: Task 8 `pageAnnouncements`, plus a browser check.

---

## File structure

```
.gitignore  package.json  wrangler.toml  version.json  README.md
.claude/launch.json                 preview config (wrangler dev on 5174)
site/index.html  site/live.html  site/admin.html
site/app.css                        tokens, HUD panel style, stream, public and admin layouts
site/js/core.js                     shared: TOWNS, heat levels, Manila time, countdown, statuses, esc(), connect()
site/js/map.js                      mapSVG(): towns + neighbours + labels + markers as an SVG string
site/js/live.js                     /live: stage scaling, widgets, Phase 1 scenes
site/js/public.js                   /: heat card, map, town list, town pages
site/js/admin.js                    /admin: on air, heat, announcements, settings
site/data/towns.geojson  site/data/neighbors.geojson  site/assets/pio-logo.webp   (moved from repo root)
worker/package.json                 {"type":"module"} so Node can import worker files in tests
worker/worker.js                    fetch router; exports Board
worker/board.js                     Board Durable Object: storage, WebSockets, broadcast
worker/logic.js                     pure: defaultState, applyAction, rollover, publicState
worker/access.js                    pure: verifyAccess (RS256 JWT against JWKS)
tests/run.js                        all checks
tools/bump.js                       sets the version everywhere, then runs the checks
```

Pages load the scripts in this order:
- `index.html`: `core.js`, `map.js`, `public.js`
- `live.html`: `core.js`, `map.js`, `live.js`
- `admin.html`: `core.js`, `admin.js`

---

### Task 1: Repository skeleton, config and test runner

**Files:**
- Create:
  - `.gitignore`: `node_modules/`, `.dev.vars`, `.wrangler/`
  - `package.json`: scripts `test` = `node tests/run.js` and `dev` = `wrangler dev --port 5174`; devDependency `wrangler`
  - `wrangler.toml`
  - `worker/package.json`
  - `version.json` = `{"ver":"v1","notes":["First version"]}`
  - `tests/run.js`
  - `tools/bump.js`
- Move: `data/` → `site/data/`, `assets/` → `site/assets/`
- Modify: `.claude/launch.json` (the `heat-watch` config runs `npx wrangler dev --port 5174`); delete `.claude/serve.js`

**Interfaces:**
- Produces:
  - `tests/run.js` helpers `check(name, ok, detail)` and `loadBrowser(files) -> sandbox`. `loadBrowser` runs the `site/js` files in a `vm` context with a fake `document` and `window`, like Overwatch's `tests/run.js`.
  - It runs the async section `(async () => { … })()`, prints `N passed` or the list of failures, and exits 1 on failure.
  - `wrangler.toml`:
    - `name = "heat-watch"`
    - `main = "worker/worker.js"`
    - `compatibility_date = "2026-11-01"`
    - `[assets] directory = "./site"`, `binding = "ASSETS"`, `run_worker_first = ["/api/*"]`
    - `[[durable_objects.bindings]] name = "BOARD"`, `class_name = "Board"`
    - `[[migrations]] tag = "v1"`, `new_sqlite_classes = ["Board"]`
    - `[vars]`: `ACCESS_TEAM = ""`, `ACCESS_AUD = ""`
  - `tools/bump.js vN "note" …` updates `var APP_VER` in `site/js/core.js`, every `?v=` in the three HTML files, and `version.json`, then runs the tests (same shape as Overwatch's `tools/bump.js`).

- [ ] **Step 1:** `git init`, create a `main` branch, move `data/` and `assets/` under `site/`, and create the files above. The three HTML files are minimal shells for now: doctype, title, `app.css?v=v1`, and the script tags in the order above. Create the `site/js/*.js` files with a header comment and, in `core.js`, `var APP_VER = 'v1';`.
- [ ] **Step 2: Write the first checks in `tests/run.js`:**
  - every `site/js/*.js` file parses;
  - each HTML file loads its scripts in the listed order;
  - every `?v=` tag equals `APP_VER` and equals `version.json`'s `ver`;
  - `wrangler.toml` contains `directory = "./site"`, `new_sqlite_classes = ["Board"]` and `run_worker_first`, and does **not** contain `ALLOW_DEV_ADMIN`;
  - `site/data/towns.geojson` has 12 features.
- [ ] **Step 3:** Run `npm install` then `node tests/run.js`. Expected: all checks pass.
- [ ] **Step 4:** Run `node tools/bump.js v1` and `git diff --stat`. Expected: "nothing changed" or only the version files change, and the checks pass.
- [ ] **Step 5: Commit** `chore: project skeleton, config and test runner`

### Task 2: Shared client logic (`site/js/core.js`)

**Files:** Modify `site/js/core.js`, `tests/run.js`

**Interfaces:**
- Produces (globals, ES5 style):
  - `TOWNS`: an array of `{ id, name, psgc }` for the 12 towns, in A–Z order (psgc from the geojson `adm3_psgc`).
  - `townById(id) -> town | null`.
  - `heatLevel(c: number|null) -> { level: 0..4, name, fill, ink }`. Uses the values in Global Constraints. `null` gives level 0 with name `No reading yet`.
  - `manilaParts(ms) -> { y, m, d, hh, mm, dateKey: 'YYYY-MM-DD', minutes }`, using `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', hourCycle: 'h23', … })`.
  - `fmtTime(ms) -> '5:00 PM'`, `fmtDate(ms) -> 'Fri, Nov 28'`, `fmtCountdown(msLeft) -> '3 h 18 m' | '12 m' | 'now'`.
  - `nextRelease(nowMs, times: ['HH:MM']) -> ms`: the next scheduled release strictly after now, in Manila time. It wraps to tomorrow.
  - `lastRelease(nowMs, times) -> ms`: the latest scheduled release at or before now (it may be yesterday's).
  - `heatStatus(state, nowMs) -> { today: reading|null, tomorrow: reading|null, level, waiting: false | 'HH:MM label', next: ms }`.
    - `reading` is `{ value, validFor, kind, releasedAt, source }`.
    - `today` is `state.heat.province.readings[dateKey(now)]`.
    - `waiting` is set when `lastRelease(now) > (today ? today.releasedAt : 0)` **and** at least one release time has passed today. The label is `fmtTime(lastRelease)`.
  - `announcementStatus(a, nowMs) -> 'upcoming' | 'in-effect' | 'all-clear' | 'ended'`.
    - `lifted` (with `liftedAt`) shows `all-clear` until `liftedAt + 12 h`, then `ended`.
    - Otherwise: `upcoming` before `start`, `in-effect` until `end` (an empty `end` means open), then `ended`.
  - `activeAnnouncements(state, nowMs, townId?) -> array`. Excludes `ended`. A town filter matches `a.towns` containing the id, or `a.towns === 'all'`. Sort: `in-effect` first, then `upcoming` by start, then `all-clear`.
  - `esc(s)`: same as Overwatch.

- [ ] **Step 1: Write failing tests in `tests/run.js`** (load `core.js` with `loadBrowser`):
  - `heatLevel`: 26 → 0; 27 → 1 Caution `#FFEE00`; 32 → 1; 33 → 2; 41 → 2; 42 → 3 Danger `#FF5A00`; 51 → 3; 52 → 4 ink `#FFFFFF`; `null` → 0 `No reading yet`.
  - `manilaParts(Date.UTC(2026,10,27,16,30))` gives dateKey `2026-11-28`, hh 0, mm 30. Run the sandbox with `process.env.TZ` unset; the result must not depend on the device's zone.
  - With times `['05:00','11:00','17:00']` and now = Manila 13:42 on Nov 28: `nextRelease` → Manila 17:00 Nov 28; `lastRelease` → 11:00 Nov 28. At now = 18:00 → next is 05:00 Nov 29.
  - `heatStatus`, now = 13:42:
    - with today's reading `releasedAt` 11:05 → `waiting === false`;
    - with today's reading released yesterday 17:10 → `waiting === '11:00 AM'`;
    - with no reading for today but one for yesterday → `today === null` and `waiting === '11:00 AM'`.
  - `announcementStatus`:
    - start tomorrow → `upcoming`;
    - start an hour ago with empty end → `in-effect`;
    - lifted 2 h ago → `all-clear`;
    - lifted 13 h ago → `ended`.
  - `activeAnnouncements` filtered for `labo`: includes one for `['daet','labo']` and one for `'all'`, excludes one for `['vinzons']`.
  - `TOWNS.length === 12`, and every id is in the Global Constraints list.
- [ ] **Step 2:** Run `node tests/run.js`. Expected: the new checks FAIL.
- [ ] **Step 3:** Implement the functions above in `site/js/core.js`.
- [ ] **Step 4:** Run `node tests/run.js`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: heat levels, Manila time, release countdown, announcement status`

### Task 3: Worker state logic (`worker/logic.js`)

**Files:** Create `worker/logic.js`. Modify `tests/run.js` (in the async section: `await import(pathToFileURL('worker/logic.js'))`).

**Interfaces:**
- Produces (ES module exports):
  - `TOWN_IDS`: the 12 ids.
  - `defaultState(nowMs)` returns:
    ```js
    {
      heat: { province: { readings: {}, history: [] } },
      announcements: [],
      live: {
        widgets: { heat:true, next:true, clock:true, ticker:true, announcements:true, bug:true, breaking:false },
        scene: 'auto', spotlight: 'daet', ticker: [],
        breaking: { text: '', family: 'decision' },
        onAir: false
      },
      settings: {
        releaseTimes: ['05:00','11:00','17:00'],
        tips: {1:[…],2:[…],3:[…],4:[…]},
        station: 'PAGASA · Daet station · applies province-wide',
        office: 'Provincial Information Office · Camarines Norte'
      },
      rev: 0
    }
    ```
    The default tips are 3 short lines per level, written in the voice of the mockup ticker, for example `Drink water often`, `Stay in the shade from 10 AM to 4 PM`, `Check on older family members`. Level 3 and 4 add `Watch for signs of heat stroke: confusion, hot dry skin, fainting`. Staff edit them later.
  - `applyAction(state, action, who, nowMs) -> { ok: true, state } | { ok: false, field, error }`. It is pure: it returns a new state with `rev + 1` and never mutates its input. Actions:
    - **`heat.set`** `{ value, validFor, kind: 'forecast'|'observed', releasedAt }`
      - `value` must be an integer from 15 to 70. Error: `Enter the heat index in °C, between 15 and 70.`
      - `validFor` must be today or tomorrow (Manila).
      - `releasedAt` must be a time no later than now + 5 minutes.
      - It replaces `readings[validFor]` with the reading plus `source` (from settings), `by: who` and `at: now`.
      - It upserts `history` (one entry per date, keeping the last 60 dates).
    - **`announce.save`** `{ id?, type, title, towns, barangays?, start, end?, part?: 'whole'|'am'|'pm', declaredBy, reason, sourceUrl?, details?, help?, levels?, schools?, shiftModular? }`
      - `type` is one of `class`, `work`, `water`, `power`, `cooling`, `health`, `general`.
      - `title` is 1–90 characters.
      - `towns` is `'all'` or a non-empty array of known ids. Error: `Pick at least one town, or All towns.`
      - `end` must be after `start`. Error: `The end time must be after the start time.`
      - `sourceUrl`, when given, must start with `https://`.
      - Class suspensions also require non-empty `levels` (from `kinder`, `elementary`, `jhs`, `shs`, `college`, `all`) and `schools` (`public`, `private` or `both`).
      - A new announcement gets `id = 'a' + nowMs.toString(36)`.
    - **`announce.lift`** `{ id }`: sets `lifted: true` and `liftedAt: now`.
    - **`announce.delete`** `{ id }`.
    - **`live.set`**: a partial merge into `live`.
      - `scene` is one of `auto`, `clear-hot`, `extreme-heat`.
      - `spotlight` is a town id.
      - `ticker` holds up to 8 lines of up to 140 characters.
      - `breaking.family` is `hazard` or `decision`.
    - **`settings.set`**
      - `releaseTimes` holds 1–8 `HH:MM` entries, which are sorted and de-duplicated.
      - `tips` holds up to 6 lines per level.
    - An unknown action gives `{ ok:false, error:'Unknown action' }`.
  - `rollover(state, nowMs) -> state`: drops `readings` dated before today (Manila). History keeps them.
  - `publicState(state, nowMs) -> object`:
    - deep copy minus every `by` field;
    - announcements whose status is `ended` for more than 7 days are removed;
    - adds `now: nowMs`.
    - Reuse the status rule from Task 2 by copying the small `announcementStatus` function into `logic.js`, with a comment pointing to `core.js`. A test keeps the two copies in step.

- [ ] **Step 1: Write failing tests:**
  - **heat:**
    - valid `heat.set` → `ok`, reading stored with `source === 'PAGASA · Daet station · applies province-wide'`, `rev` 1, and the original state unchanged;
    - value `440` → `ok:false` with `field 'value'`;
    - `''` → `ok:false`;
    - a `validFor` 3 days ahead → `ok:false`;
    - a second `heat.set` for the same date replaces the first, and history has one entry for that date;
    - 61 consecutive dates → history length 60, oldest dropped.
  - **announcements:**
    - towns `[]` → the exact error above;
    - towns `['daet','atlantis']` → `ok:false`;
    - `end` before `start` → the exact error above;
    - class without `levels` → `ok:false`;
    - `sourceUrl` `http://x` → `ok:false`;
    - a valid class suspension → stored with a generated id;
    - `announce.lift` → `lifted` and `liftedAt` set.
  - **live and settings:**
    - `live.set` with `scene 'rain'` → `ok:false` (Phase 2 scene);
    - `ticker` with 9 lines → `ok:false`;
    - `settings.set` with `['17:00','05:00','17:00']` → stored as `['05:00','17:00']`;
    - `'25:00'` → `ok:false`.
  - **rollover:** with readings for yesterday, today and tomorrow at 00:01 Manila → yesterday removed, today and tomorrow kept.
  - **publicState:** no `by` anywhere (search the JSON for `"by"`), includes `now`, drops an announcement that ended 8 days ago.
  - **Status parity:** `announcementStatus` in `core.js` and `logic.js` agree on the 4 cases from Task 2.
- [ ] **Step 2:** Run `node tests/run.js`. Expected: the new checks FAIL.
- [ ] **Step 3:** Implement `worker/logic.js`.
- [ ] **Step 4:** Run `node tests/run.js`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: board state, validation and actions`

### Task 4: Cloudflare Access check (`worker/access.js`)

**Files:** Create `worker/access.js`. Modify `tests/run.js`.

**Interfaces:**
- Produces: `verifyAccess(token, { jwks, aud, issuer, nowMs }) -> Promise<string|null>`. It returns the `email` claim when the token checks out, and `null` otherwise. The token is valid when:
  - the header is RS256 and its `kid` is in `jwks.keys`;
  - the signature verifies with `crypto.subtle` (`RSASSA-PKCS1-v1_5`, SHA-256);
  - `aud` includes `aud`;
  - `iss === issuer`;
  - `exp` is in the future and `nbf` (if present) has passed, with 60 s of leeway.

  Also produces `getJwks(team, cache) -> Promise<jwks>`, which fetches `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs` and keeps the result in a module variable for 1 h.

- [ ] **Step 1: Write failing tests.** The tests generate an RSA key pair with `crypto.subtle.generateKey`, export the public key as JWK with a `kid`, and sign tokens themselves. Cases:
  - valid → returns `staff@example.com`;
  - wrong `aud` → `null`;
  - expired → `null`;
  - tampered payload → `null`;
  - unknown `kid` → `null`;
  - `alg: none` → `null`;
  - garbage string → `null` (no throw).
- [ ] **Step 2:** Run `node tests/run.js`. Expected: FAIL.
- [ ] **Step 3:** Implement `worker/access.js`.
- [ ] **Step 4:** Run `node tests/run.js`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: verify Cloudflare Access tokens for admin writes`

### Task 5: Worker routes and the Board Durable Object

**Files:** Create `worker/worker.js`, `worker/board.js`. Create `.dev.vars.example` (`ALLOW_DEV_ADMIN=yes`). Modify `tests/run.js`.

**Interfaces:**
- Consumes: `applyAction`, `defaultState`, `rollover` and `publicState` (Task 3); `verifyAccess` and `getJwks` (Task 4).
- Produces these HTTP routes:

  | Route | Response |
  |---|---|
  | `GET /api/state` | `200` JSON from `publicState`. Cached with the Cache API under key `https://cache/heat-watch/state` and `Cache-Control: public, max-age=15`. |
  | `GET /api/live` | With `Upgrade: websocket`, goes to the Board. Otherwise `426`. |
  | `POST /api/admin/action` | Body `{ type, ...fields }`. Admin check, then the Board. Results: `200 { ok:true, rev }`, `400 { ok:false, field, error }`, or `403 { error:'Please sign in through Cloudflare Access.' }`. On `ok`, deletes the state cache key. |
  | `GET /api/admin/whoami` | `{ email }` or `403`. |
  | anything else under `/api/` | `404`. |

- **The admin check** reads the `Cf-Access-Jwt-Assertion` header and calls `verifyAccess` with:
  - `aud = env.ACCESS_AUD`;
  - `issuer = 'https://' + env.ACCESS_TEAM + '.cloudflareaccess.com'`.

  If `env.ALLOW_DEV_ADMIN === 'yes'`, it accepts with email `dev@localhost`.
- **The Board** is one instance, from `env.BOARD.idFromName('main')`.
  - It loads the state from `ctx.storage.get('state')`, or `defaultState`, then applies `rollover` on every read.
  - On WebSocket upgrade, it uses `ctx.acceptWebSocket(server)` and sends `{ t:'state', s: publicState }` at once.
  - After a successful action it saves with `ctx.storage.put('state', …)` and sends the same message to every socket from `ctx.getWebSockets()`.
  - It ignores incoming messages except `'ping'`, which it answers with `'pong'`.
  - It uses the alarm to run `rollover` at the next Manila midnight (`ctx.storage.setAlarm`) and broadcasts if anything changed.
- **Exported for tests** from `worker.js`: `routeOf(method, pathname) -> 'state' | 'live' | 'action' | 'whoami' | 'notfound'`, and `isAdmin(request, env) -> Promise<string|null>`.

- [ ] **Step 1: Write failing tests:**
  - `routeOf` for each row of the routes table, plus `GET /api/admin/action` → `notfound`;
  - `isAdmin` with no header and no dev flag → `null`;
  - `isAdmin` with `ALLOW_DEV_ADMIN: 'yes'` → `dev@localhost`;
  - `isAdmin` with `ALLOW_DEV_ADMIN: 'true'` → `null` (only the exact string `yes` counts).
- [ ] **Step 2:** Run `node tests/run.js`. Expected: FAIL.
- [ ] **Step 3:** Implement `worker/worker.js` and `worker/board.js`.
- [ ] **Step 4:** Run `node tests/run.js`. Expected: all pass.
- [ ] **Step 5: Manual check against a running dev server.** Copy `.dev.vars.example` to `.dev.vars`, run `npm run dev`, then:
  - `curl -s localhost:5174/api/state`: JSON with `rev` 0 and `now`;
  - `curl -s -X POST localhost:5174/api/admin/action -H 'content-type: application/json' -d '{"type":"heat.set","value":44,"validFor":"<today>","kind":"forecast","releasedAt":"<now ISO>"}'`: `{"ok":true,"rev":1}`;
  - `curl -s localhost:5174/api/state`: the reading is there, with no `by`;
  - the same POST with `"value":440`: `400` with the value error.
- [ ] **Step 6: Commit** `feat: worker routes, Board durable object, live broadcast`

### Task 6: Live connection in the browser (`connect` in `core.js`)

**Files:** Modify `site/js/core.js`, `tests/run.js` (the sandbox gets a fake `WebSocket` and fake timers).

**Interfaces:**
- Produces:
  - `connect({ live: boolean, onState(s), pollMs })`
    - With `live: true` it opens `wss|ws://<host>/api/live`, sends `'ping'` every 30 s, and calls `onState` on each `{ t:'state' }` message.
    - On close or error it reconnects after 1, 2, 4, 8, 16, then 30 s (resetting after a successful open). While disconnected it polls `GET /api/state` every `pollMs` (default 5000).
    - With `live: false` (public) it only polls, every `pollMs` (default 60000), and also polls on `visibilitychange` to visible.
    - It never throws to the page. A failed fetch is ignored and the last state stays.
  - `skew`: a global number set from each state as `s.now - Date.now()` when the state arrives.
  - `serverNow() -> Date.now() + skew`. All page code uses `serverNow()`, never `Date.now()`.

- [ ] **Step 1: Write failing tests** with a fake `WebSocket` class you can trigger, and controllable timers:
  - message `{t:'state',s:{rev:3,now:X}}` → `onState` called with `rev 3`, and `skew` is set;
  - close → after advancing 1000 ms a new socket is created, and after advancing 5000 ms a `fetch('/api/state')` is made;
  - a second close in a row waits 2000 ms;
  - `fetch` rejecting → no exception, and `onState` is not called with `undefined`;
  - `live:false` → no `WebSocket` is created.
- [ ] **Step 2:** Run `node tests/run.js`. Expected: FAIL.
- [ ] **Step 3:** Implement `connect`, `skew` and `serverNow` in `core.js`.
- [ ] **Step 4:** Run `node tests/run.js`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: live link with reconnect and polling fallback`

### Task 7: Map and shared styles (`map.js`, `app.css`)

**Files:** Modify `site/js/map.js`, `site/app.css`, `tests/run.js`.

**Interfaces:**
- Produces:
  - `mapSVG(towns, neighbors, opts) -> string` (an SVG string).
    - `opts` is `{ heatLevel: 0..4, spotlight: townId|null, marked: {townId:true}, labels: 'full'|'short', interactive: boolean }`.
    - Projection: the same as `docs/mockups/live.html`. Equirectangular, x scaled by `cos(14.1°)`, fitted to the bounds of `towns` in a `1000×760` viewBox with 30 padding, `preserveAspectRatio="xMidYMid meet"`.
    - Draw order: neighbours (`class="other"`, labels `CAMARINES SUR` at 122.88,13.84 and `QUEZON` at 122.28,14.02, `Philippine Sea` at 122.75,14.42), then `<g class="land">` towns, then markers and labels.
    - Each town path carries `data-town="<id>"`, a `<title>`, and, when `interactive`, `tabindex="0" role="button" aria-label="<Name>: open town page"`.
    - Label nudges are as in the mockup: Daet [8,6], Talisay [-6,-14], Vinzons [-20,-16], Mercedes [14,18], San Lorenzo Ruiz [0,10], Basud [6,6], San Vicente [-8,0]. Short labels are `S. L. Ruiz` and `J. Panganiban`.
    - Blue marker `rect.ann` on `marked` towns; the heat dot `circle.dot` gets the level fill.
  - `loadGeo() -> Promise<{ towns, neighbors }>`: fetches both geojson files once and caches them.
  - `app.css`:
    - the brand and heat tokens (Global Constraints) and the `.pn` HUD panel with corner nodes;
    - `.lb` bracket labels and `.lvl` level chip;
    - the decision card `.dec` and the all-clear card `.ok`;
    - map classes (`.town`, `.town.spot`, `.other`, `.ol`, `.sl`, `.dot`, `.ann`, `.tl`, `.land` glow driven by `--heat`);
    - a `prefers-reduced-motion` block.
    - Lift the values from `docs/mockups/live.html`.

- [ ] **Step 1: Write failing tests** (load `map.js` with `core.js`, and pass the parsed geojson directly):
  - the output has exactly 12 `class="town` paths and 12 distinct `data-town` values matching `TOWNS`;
  - it contains `CAMARINES SUR` and `QUEZON`;
  - `spotlight:'daet'` → exactly one `town spot`;
  - `marked:{labo:true,talisay:true}` → 2 `class="ann"`;
  - `interactive:true` → 12 `tabindex="0"`;
  - every number in a `d=` attribute lies between -200 and 1200, so no point is projected wildly off;
  - an `<` inside a town name would be escaped, because the label goes through `esc`.
- [ ] **Step 2:** Run `node tests/run.js`. Expected: FAIL.
- [ ] **Step 3:** Implement `map.js` and the shared parts of `app.css`.
- [ ] **Step 4:** Run `node tests/run.js`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: SVG map with town borders and greyed neighbours`

### Task 8: Broadcast screen (`/live`)

**Files:** Modify `site/live.html`, `site/js/live.js`, `site/app.css` (stream section), `tests/run.js`.

**Interfaces:**
- Consumes: `connect`, `serverNow`, `heatStatus`, `heatLevel`, `activeAnnouncements`, `fmt*` (core); `mapSVG` and `loadGeo` (map).
- Produces:
  - `renderLive(state, nowMs) -> void`, which patches the stage regions.
  - `pageAnnouncements(list, nowMs, perPage = 2, everyMs = 8000) -> list slice`, a pure function for the rotation.
  - `sceneFor(state, level) -> 'clear-hot' | 'extreme-heat'`. When `live.scene` is `auto`, the scene is `extreme-heat` for level ≥ 3 and `clear-hot` otherwise.
- **Layout:** as in `docs/mockups/live.html`.
  - The header carries the logo, the office line, `El Niño Heat Watch`, the clock (`fmtDate · fmtTime`, ticking every second from `serverNow`) and a LIVE pill shown only when `live.onAir`.
  - The left column holds the heat card and the next-update card.
  - The centre holds the map, with `marked` set to the towns of in-effect announcements.
  - The right column holds the announcement cards.
  - The footer holds the ticker: the level badge, then `live.ticker` lines, then the level's tips. It scrolls with a CSS transform animation at about 80 px/s, or stays static under Reduce motion.
- **Widget switches:** each widget in `live.widgets` hides its region with a 250 ms opacity and translateY(8px) transition. The map stays at its size.
- **Breaking banner:** across the top, under the header. Its `family` sets warm (`--heat`) or blue (`#185FA5`).
- **Heat card when waiting:** it shows `Waiting for PAGASA's <time> release` under the number. The number gets the class `.stale` (60% ink) and the "as of" line shows the old release time. With no reading at all, it shows `No reading yet` at level 0 in neutral grey.
- **Announcement cards:**
  - Titles are clamped with `-webkit-line-clamp: 2`.
  - Class suspensions show levels, schools, towns, part of day, "Shift to modular learning" when set, and `Declared by …`.
  - An all-clear card uses mint with a check icon and the word `Lifted`.
- **Scenes (Phase 1):**
  - `clear-hot` is the warm edge glow (`box-shadow inset` driven by `--heat`).
  - `extreme-heat` adds a slow shimmer: an SVG `feTurbulence` displacement on a map overlay, which turns off under Reduce motion.
  - Changes cross-fade over 1.5 s.
- **Stage:** the 1920×1080 stage scales to fit, as in the mockup.
  - Before the first state arrives the stage is drawn with the chrome only. No spinner.
  - If `loadGeo` fails it retries every 10 s and the map panel stays empty with the grid. No error text.

- [ ] **Step 1: Write failing tests:**
  - `pageAnnouncements` with 5 items, `perPage` 2, at t=0 → items 0–1; at t=8000 → items 2–3; at t=16000 → item 4 (and only that); at t=24000 → back to 0–1.
  - `sceneFor({live:{scene:'auto'}}, 3) === 'extreme-heat'`, at level 2 → `'clear-hot'`, and `{scene:'clear-hot'}` at level 4 → `'clear-hot'` (a locked scene wins).
- [ ] **Step 2:** Run `node tests/run.js`. Expected: FAIL.
- [ ] **Step 3:** Implement `live.html`, `live.js` and the stream CSS.
- [ ] **Step 4:** Run `node tests/run.js`. Expected: all pass.
- [ ] **Step 5: Browser check.** Run `npm run dev` and preview `heat-watch` at `/live.html`. Use curl (Task 5) to post a heat reading of 44, a class suspension for `daet, labo, talisay`, and 5 extra announcements. Check that:
  - the layout matches the mockup, with blue markers on 3 towns;
  - the rotation works and the clock ticks;
  - posting a new value updates the screen within 1 s with no reload;
  - after stopping and restarting `wrangler dev`, the screen keeps the last state and picks up a new post after restart;
  - a 90-character title clamps to 2 lines;
  - resizing the window keeps 16:9 with no scrollbars.
- [ ] **Step 6: Commit** `feat: live broadcast screen`

### Task 9: Control panel (`/admin`)

**Files:** Modify `site/admin.html`, `site/js/admin.js`, `site/app.css` (admin section), `tests/run.js`.

**Interfaces:**
- Consumes: `connect({live:true})`, the core formatters, and `POST /api/admin/action` and `GET /api/admin/whoami` (Task 5).
- Produces:
  - `formToAction(kind, formData) -> action object`, a pure function tested below.
  - `send(action) -> Promise<result>`. On `ok:false` it puts `error` under the field named by `field`, linked with `aria-describedby` and announced through `role="alert"`, and focuses that field. On `403` it shows `Please sign in through Cloudflare Access.` with a reload button.
- **Tabs** (each has its own hash, as in Overwatch's back-button handling): `#onair`, `#heat`, `#announcements`, `#settings`.
  - **`#onair`:**
    - switches for each Phase 1 widget;
    - the scene (`Auto`, `Clear and hot`, `Extreme heat`) and spotlight town;
    - ticker lines (up to 8);
    - the breaking banner (text, plus Hazard or Decision);
    - the On air switch.
    - A live preview: an `iframe` of `/live.html` at 1920×1080 scaled to the panel width.
    - Each change sends `live.set` right away (instant saving, as in Overwatch).
  - **`#heat`:**
    - value (number input, `inputmode="numeric"`);
    - valid for (Today or Tomorrow);
    - kind (Forecast or Observed);
    - PAGASA release date and time (defaulting to the latest release time).
    - The previous reading is shown beside the form, and **Save** puts it on air.
    - Below the form: the level the value maps to (`3 · Danger`) as you type.
  - **`#announcements`:**
    - a list grouped by status;
    - New / Edit opens a form with every field from Task 3. Towns are 12 checkboxes plus `All towns`. Class-only fields show only when the type is class;
    - **Lift** and **Delete** buttons. Delete gives a 6 s Undo instead of a confirm, as in Overwatch: the delete is sent after the 6 s.
  - **`#settings`:** release times (add/remove `HH:MM`), tips per level, the station line and the office line.
- The signed-in email from `whoami` shows in the header.

- [ ] **Step 1: Write failing tests:**
  - `formToAction('heat', {value:'44',validFor:'today',kind:'forecast',releasedDate:'2026-11-28',releasedTime:'11:00'})` → `{type:'heat.set', value:44, validFor:'2026-11-28', kind:'forecast', releasedAt:<Manila 11:00 as ISO with +08:00>}`. Use a fixed `serverNow`.
  - `formToAction('announce', …)` with `allTowns` ticked → `towns:'all'`; with `daet` and `labo` ticked → `['daet','labo']`; with a type other than class → no `levels` or `schools` keys.
  - Empty value → `value: null`, so the server answers with the field error.
- [ ] **Step 2:** Run `node tests/run.js`. Expected: FAIL.
- [ ] **Step 3:** Implement `admin.html`, `admin.js` and the admin CSS. It must be usable at 375 px wide.
- [ ] **Step 4:** Run `node tests/run.js`. Expected: all pass.
- [ ] **Step 5: Browser check** with `npm run dev` (dev admin on). Open `/admin.html` and `/live.html` in two tabs. Check that:
  - saving heat `440` shows the error under the field and the stream doesn't change;
  - saving `44` changes the stream within 1 s;
  - a class suspension shows up, and **Lift** turns it into a mint all-clear card;
  - Delete followed by Undo keeps the announcement;
  - toggling the ticker hides it on the stream;
  - at 375 px wide every control is reachable and tap targets are ≥ 44 px.
- [ ] **Step 6: Commit** `feat: control panel`

### Task 10: Public site (`/`)

**Files:** Modify `site/index.html`, `site/js/public.js`, `site/app.css` (public section), `tests/run.js`.

**Interfaces:**
- Consumes: `connect({live:false})`, `heatStatus`, `activeAnnouncements`, `TOWNS`, `mapSVG({interactive:true, labels:'short'})`.
- Produces:
  - `route(hash) -> { page:'home' } | { page:'town', id }`. `#town/labo` gives the town page, and an unknown id falls back to home.
  - `townCounts(state, nowMs) -> { townId: n }`: in-effect plus upcoming announcements per town, counting `'all'` for every town.
- **Home:**
  - a province-wide banner for any in-effect announcement with `towns:'all'`;
  - the heat card (value, level chip, 4-step scale, source line, "as of", next update or waiting);
  - the tips for the current level;
  - the map (tap or Enter on a town opens its page);
  - an A–Z town list with a count badge (`2 announcements`) that doubles as the text version of the map.
  - A LIVE pill shows when `live.onAir`.
- **Town page:**
  - a back link to `#`;
  - the town name (`h1`) and a compact heat card;
  - that town's announcement cards, or `No announcements for <Town> right now.`;
  - a **Share** button (`navigator.share` when available, otherwise copy the link and show `Link copied`).
- **Theme:** light by default (same lines, brackets and font on light surfaces, with light tokens defined next to the dark ones in `app.css`). Dark follows `prefers-color-scheme`. Check contrast of text ≥ 4.5:1 in both.
- The document `<title>` updates per page, and focus moves to the `h1` on route change.

- [ ] **Step 1: Write failing tests:**
  - `route('#town/labo')` → `{page:'town',id:'labo'}`;
  - `route('#town/atlantis')` → home;
  - `route('')` → home;
  - `townCounts` with one announcement for `['daet','labo']` and one for `'all'` → daet 2, labo 2, vinzons 1;
  - an ended announcement isn't counted.
- [ ] **Step 2:** Run `node tests/run.js`. Expected: FAIL.
- [ ] **Step 3:** Implement `index.html`, `public.js` and the public CSS.
- [ ] **Step 4:** Run `node tests/run.js`. Expected: all pass.
- [ ] **Step 5: Browser check** at 375×812 (mobile preset) in light and dark:
  - no horizontal scroll;
  - tapping Labo opens `#town/labo` and Back returns home;
  - the Tab key reaches every town on the map;
  - a heat value posted from admin appears within 60 s, or at once after switching tabs away and back;
  - with the dev server stopped, the page keeps showing the last state with no error.
- [ ] **Step 6: Commit** `feat: public site with town pages`

### Task 11: README, deploy setup and release

**Files:** Create `README.md`. Modify `version.json` (via `tools/bump.js`).

- [ ] **Step 1: Write `README.md`** in the Overwatch voice: a files table, then numbered setup steps.
  1. Create the GitHub repo and push.
  2. In Cloudflare, go to Workers & Pages, Create, and Import a repository. Pick the repo. Build command: none. Deploy command: `npx wrangler deploy`.
  3. In Zero Trust > Access > Applications, add a self-hosted app for `<worker-domain>/admin*` and `<worker-domain>/api/admin/*`. The policy allows the listed staff emails, with a one-time PIN login. Copy the **Application Audience (AUD) tag** and the team name into `wrangler.toml` `[vars]` `ACCESS_AUD` and `ACCESS_TEAM`, then push.
  4. Add the `/live.html` link to OBS as a Browser Source at 1920×1080.
  5. Set the release times in Settings to match PAGASA's current schedule. The defaults `05:00, 11:00, 17:00` are placeholders to confirm.

  Then add:
  - **Updating:** `node tools/bump.js v2 "What changed"`, then commit and push.
  - **Free plan notes:** the public site reads a cached copy, and only the stream and admin hold live links.
  - **Credits:** boundaries (NAMRIA / PSA via faeldon/philippines-json-maps, MIT) and the font (Plus Jakarta Sans, OFL).
- [ ] **Step 2:** Run `node tools/bump.js v1 "First version: heat index, announcements, live stream screen, public site"`. Expected: the checks pass.
- [ ] **Step 3:** Run `npx wrangler deploy --dry-run`. Expected: it bundles with no errors and lists the `BOARD` Durable Object and the assets directory.
- [ ] **Step 4: Commit** `docs: setup and deploy guide; v1`

---

## Not in Phase 1 (from the spec's Phase 2)

- Water schedules and projects.
- The PAGASA regional advisory cron and banner.
- The Cloudy, Rain, Thunderstorm and Night scenes.
- The Trend widget and Heat tips rotation widget.
- Extra layout presets.

Leave no stubs for these beyond what the data shape already allows.
