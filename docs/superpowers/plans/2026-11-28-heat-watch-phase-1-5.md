# Heat Watch Phase 1.5 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the five Phase 1.5 additions:
- the HUD look and eased motion across the whole app;
- a one-tap switch between the control panel and the stream;
- easier editing in the control panel;
- a 3D zoom into a town;
- a weather-driven mood.

**Architecture:** Same stack and style as Phase 1. The new logic goes into small pure functions, tested in `tests/run.js`:
- `townBoxes` and `zoomTransform` in `map.js`;
- `weatherFrom`, `sceneFor` and `isNight` in `core.js`;
- `TEMPLATES` and `timeShortcut` in `admin.js`;
- the Open-Meteo parsing in `worker/weather.js`.

Drawing and motion are CSS, plus one `<canvas>` for the weather.

**Tech Stack:** Plain JS and CSS, a Cloudflare Worker cron trigger, and the Open-Meteo forecast API (free, no key).

**Spec:** `docs/superpowers/specs/2026-11-27-el-nino-heat-watch-design.md`, in particular the sections *Phase 1.5* and *The whole app in the HUD look*.

## Global Constraints

- Everything in Phase 1's Global Constraints still holds: colors, heat levels, `esc()`, Manila time, no build step.
- **Motion tokens:**
  - `--ease-out: cubic-bezier(.22,1,.36,1)`
  - `--ease-in-out: cubic-bezier(.65,0,.35,1)`
  - `--d-fast: 150ms`, `--d-base: 250ms`, `--d-panel: 450ms`, `--d-camera: 700ms`, `--d-scene: 1.5s`
  - Never `transition: all`.
  - Everything is still under `prefers-reduced-motion: reduce`.
- **Scenes:** `auto`, `clear-hot`, `extreme-heat`, `cloudy`, `rain`, `thunderstorm`, `night`.
- **Weather drives the look only.** It never shows as a number or a condition. The credit line is `Weather look: Open-Meteo`.
- **Lightning:** at most 1 flash every 8 s. None under Reduce motion.
- **Daet coordinates:** 14.11, 122.95. Night is 18:00 to 05:30, Manila time.

## Review Focus

1. **The weather feed is down or returns nonsense.** The scene falls back to time and heat level, and the stream shows nothing broken. Test: Task 4, `weatherFrom` bad input.
2. **Someone taps a second town while the zoom is still running.** The camera retargets with no jump, and the final state is the new town. Test: Task 3, the `zoomTransform` purity test, plus a browser check.
3. **Staff leave the page with a half-filled announcement.** A warning shows, and the draft comes back on reload. Test: Task 2, draft save/restore functions.
4. **Live view is opened while typing in a form.** Coming back keeps the form and its typed text. Browser check in Task 1.
5. **Reduce motion is on.** No tilt, glide, stagger, rain or lightning, and all information is still shown. CSS check plus browser check.

---

### Task 1: HUD look everywhere, motion tokens, and the Live view switch

**Files:** `site/app.css`, `site/admin.html`, `site/js/admin.js`, `site/index.html`, `site/js/public.js`, `tests/run.js`

- [ ] **Tests:**
  - `app.css` defines the five motion tokens and both easings;
  - no `transition: all` anywhere;
  - the reduce-motion block exists;
  - `admin.html` has a `data-act="liveView"` button;
  - `live.html` has no `data-act` buttons.
- [ ] **Implement the HUD on the public site:** dark by default (the light palette stays under `[data-theme="light"]`), the same panel style, and the stream's grid backdrop on the page.
- [ ] **Implement the motion:**
  - staggered first-load entrance (`.enter > *` with `--i` delay 80 ms, only when `document.documentElement.dataset.first`);
  - tab and page cross-fade with `document.startViewTransition` when available;
  - the sliding tab indicator;
  - a count-up on the stream's heat number.
- [ ] **Implement the Live view switch:**
  - a fixed overlay `#liveview` holding an iframe of `/live` (created on first open, then kept);
  - a floating "Back to control panel" button;
  - **L** toggles it and **Esc** closes it;
  - focus returns to the Live view button;
  - the panel underneath is untouched.
- [ ] **Browser check:**
  - start typing in a form, open Live view, come back: the text is still there;
  - the tabs animate;
  - Reduce motion (emulated with a CSS media check through JS) has no transforms.
- [ ] **Commit:** `feat: HUD look across the app, motion tokens, live view switch`

### Task 2: Easier editing

**Files:** `site/js/admin.js`, `site/app.css`, `tests/run.js`

- **Produces:**
  - `TEMPLATES`: an array of `{ id, label, fields }`, with the 6 templates from the spec. For example, `class-heat-pm` has `{kind:'class', title:'No face-to-face classes this afternoon', part:'pm', reason:'heat', declaredBy:'the Governor', levels:['kinder','elementary','jhs','shs'], schools:'both', shiftModular:true}`.
  - `timeShortcut(name, now) -> { date, time }` for `now`, `noon` (today 12:00), `tomorrow` (tomorrow 07:00), `5pm` (today 17:00), `eod` (today 23:59).
  - `saveDraft(key, fields)`, `loadDraft(key)` and `clearDraft(key)`, kept in localStorage under `hw_draft_<key>`; every read and write is wrapped in try/catch.
- [ ] **Tests:**
  - 6 templates with unique ids, and every `fields.kind` is one of the known kinds;
  - `timeShortcut('noon', M(…13:42))` gives `{date:'2026-11-28', time:'12:00'}`;
  - `timeShortcut('tomorrow', …)` gives date `2026-11-29`;
  - a draft round-trips;
  - `loadDraft` returns null when storage throws.
- [ ] **Implement:**
  - a template chip row at the top of a new announcement;
  - a live preview card (`announcementCard`) beside the form on wide screens and below it on phones, updating on each input;
  - a mini map town picker (`mapSVG` with `interactive:true`; tapping a town toggles its checkbox, and selected towns are filled blue) plus All towns and Clear;
  - time shortcut chips;
  - **Duplicate** on each list item (opens the form prefilled, with no id and the start set to now);
  - heat entry: a big field, −1 and +1 buttons, "Same as yesterday", and the level chip preview;
  - a sticky Save bar;
  - `beforeunload` warning while a form is dirty;
  - drafts saved on input (debounced 400 ms) and restored when the form opens.
- [ ] **Browser check:**
  - a template fills the form;
  - the preview updates as you type;
  - tapping towns on the mini map toggles them;
  - reloading mid-form restores the draft;
  - at 375 px nothing scrolls sideways.
- [ ] **Commit:** `feat: templates, live preview, map town picker and drafts in the control panel`

### Task 3: 3D zoom into a town

**Files:** `site/js/map.js`, `site/js/public.js`, `site/js/live.js`, `site/app.css`, `tests/run.js`

- **Produces:**
  - `townBoxes(towns) -> { id: {x, y, w, h} }`, in the 1000×760 map units.
  - `zoomTransform(box, viewW, viewH, fill) -> { tx, ty, s }`: the scale and translation that centre the box and fill `fill` (0.55 on the public site, 0.45 on the stream) of the view, with the scale capped at 4.
  - `mapSVG` gains `opts.lift: townId`, which adds a `<g class="lift">` with 6 stacked offset copies of that town's path (the side walls) and a top copy.
- [ ] **Tests:**
  - Daet's box lies inside the 1000×760 view;
  - `zoomTransform` for Labo puts the box centre at the view centre (within 1 unit) and never scales past 4;
  - the same input gives the same output (it's pure, so a second tap mid-zoom can safely retarget);
  - `mapSVG(…, {lift:'labo'})` contains `class="lift"` and 7 lifted paths.
- [ ] **Implement:**
  - the map sits in `.cam` (`perspective: 1400px`) and `.plane`, which gets `transform: rotateX(38deg) translate(tx,ty) scale(s)` over `--d-camera` with `--ease-in-out` (stream: `rotateX(26deg)`);
  - other towns get `.dim` (opacity .35);
  - the lifted town casts a drop shadow;
  - the public site zooms first, then shows the town page;
  - Back reverses the move;
  - the stream glides when `live.spotlight` changes;
  - Reduce motion skips the transform and opens the page directly.
- [ ] **Browser check:**
  - tapping Labo tilts and glides, then shows the page;
  - tapping Daet halfway through retargets smoothly;
  - Back glides out;
  - the stream glides when the spotlight changes.
- [ ] **Commit:** `feat: 3D zoom into a town on the public site and the stream`

### Task 4: Weather mood

**Files:**
- Create `worker/weather.js`.
- Modify `worker/worker.js` (a `scheduled` handler), `worker/board.js` (a `/weather` route that stores `state.weather` and broadcasts), `worker/logic.js` (the 7 scenes are allowed), `wrangler.toml` (`[triggers] crons = ["*/15 * * * *"]`), `site/js/core.js`, `site/js/live.js`, `site/js/public.js`, `site/app.css` and `tests/run.js`.

- **Produces:**
  - `weatherFrom(json) -> { kind: 'clear'|'cloudy'|'rain'|'thunderstorm', cloud: 0..100, at } | null`. It reads Open-Meteo `current.weather_code`, `cloud_cover` and `precipitation`:
    - codes 95–99 → thunderstorm;
    - 51–67, 80–82, or precipitation > 0.2 → rain;
    - cloud ≥ 70 or codes 2–3, 45, 48 → cloudy;
    - otherwise → clear;
    - anything malformed → null.
  - `isNight(now) -> boolean`: 18:00 to 05:30, Manila time.
  - `sceneFor(state, level, now)` follows the spec order: locked scene, then thunderstorm or rain (from weather no older than 2 h), then night, then cloudy, then extreme heat (level ≥ 3), then clear and hot. It moves from `live.js` into `core.js` and keeps its old two-argument behaviour when `now` is missing.
  - `drawWeather(canvas, scene, t)`: one canvas layer with clouds (soft radial blobs drifting about 8 px/s), rain (about 220 streaks, slanted 12°), lightning (a full-frame flash at 0.35 opacity for 120 ms at most every 8 s, random gap 8–20 s) and night (8 warm lights at town centroids, with a slow breathing glow). It pauses when the page is hidden and draws one still frame under Reduce motion.
- [ ] **Tests:**
  - `weatherFrom` returns rain for code 61, thunderstorm for code 95, cloudy for cloud 85, clear for code 0 with cloud 10, and null for `{}` and for `null`;
  - `isNight` at 19:00 and 05:00 is true, at 13:42 is false;
  - `sceneFor`:
    - locked rain beats everything;
    - auto with thunderstorm weather at noon gives thunderstorm;
    - auto at 19:00 with clear weather gives night;
    - auto with weather 3 h old ignores the weather;
    - auto at level 3, clear, at noon gives extreme heat;
  - `logic.applyAction` accepts `scene:'rain'` and still refuses `scene:'snow'`.
- [ ] **Implement:**
  - the cron fetches `https://api.open-meteo.com/v1/forecast?latitude=14.11&longitude=122.95&current=weather_code,cloud_cover,precipitation&timezone=Asia%2FManila` and posts the result to the Board;
  - when the fetch fails, nothing changes;
  - the stream and the public site add `scene-<name>` on `<html>`, which sets a background tint token and the canvas;
  - the control panel's scene list shows all 7 scenes, plus a line saying what Auto is using now;
  - the public footer gets the credit line.
- [ ] **Browser check:** lock each scene from the control panel and look at the stream and the public site. Then set Reduce motion and check that everything is still.
- [ ] **Commit:** `feat: weather-driven scenes from Open-Meteo, staff can lock any scene`

### Task 5: Version, final checks and review

- [ ] Run `node tools/bump.js v2 "3D town zoom, weather mood, easier editing, HUD look everywhere, live view switch"`. Then run `npx wrangler deploy --dry-run` and check that it lists the cron trigger.
- [ ] Run a fresh reviewer over `c5ed654..HEAD` with this plan's Review Focus. Fix any Critical or Important findings in one pass, each with a test that fails first.
- [ ] **Commit.**
