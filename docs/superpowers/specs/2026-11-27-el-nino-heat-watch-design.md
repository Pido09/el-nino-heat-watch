# El Niño Heat Watch: design

Working name: **Heat Watch** (Camarines Norte). Status: draft for approval. Date: 2026-11-27.

## Why

The Provincial Information Office (PIO) of Camarines Norte needs a way to tell people about the heat during El Niño. The plan is a livestream: a full-screen map of the province, kept up to date while the team is on air. The same app is also a public website, where people can tap their municipality and see what matters to them: the heat index, water distribution schedules, ongoing projects and advisories such as class suspensions. Later it should carry other weather updates too.

Success: viewers of the stream and visitors to the site can see their town's heat index and what to do about it, with a clear "as of" time and the time of PAGASA's next update. The team can change what's on the stream from a phone or laptop without touching the streaming computer.

## Goals

1. **Broadcast screen** (`/live`): a 1920×1080 dashboard that OBS loads as a browser source. It has a map, widgets the team turns on and off, and a weather "scene" that changes the look of the map.
2. **Public site** (`/`): the same map, interactive and phone-first. Tapping a municipality shows its details.
3. **Control panel** (`/admin`): only PIO staff can use it. They enter data and run the stream from it. Changes appear on the stream in under a second.
4. **PAGASA regional advisories** (thunderstorm advisories and heavy rainfall warnings for Camarines Norte) are picked up automatically.
5. **Next-update countdown** based on PAGASA's release times.

## Non-goals (for this version)

- No automatic heat index. PAGASA publishes one official value for Camarines Norte, from the Daet station, as images. **Staff type in that one value.** It applies to the whole province and is labelled "PAGASA · Daet station · applies province-wide" (decided by the user).
- No values per town. Towns differ in advisories, water schedules and projects, not in heat index. The data keeps room for a per-town value later (for example, if PAGASA grants PANaHON access), but v1 doesn't show one.
- English only (decided by the user).
- No model-based estimates or third-party forecasts (AccuWeather, Open-Meteo) presented as heat index.
- No reading PANaHON's locked data feed. If PAGASA later grants access through its data request portal, the data can be added as a new source.
- No logins for LGUs or water districts. Only PIO staff edit.
- No photo uploads for projects in v1 (text and an optional link only).
- No push notifications. Overwatch's push-worker could be reused later.

## Anti-goals (failures even if it "works")

- **Stale data presented as current.** Every value shows its "as of" time. When PAGASA's release time passes without a new value, the screen says so.
- **Unofficial numbers that look official.** Every heat index shown is one staff entered from a PAGASA release, with its source line.
- **Glitches on air.** A lost connection, an error or a reload must never show a blank map, a broken layout, a spinner or an error message on the stream. The stream keeps the last good state and catches up quietly.
- **Color as the only signal.** Heat categories always show the label and number, not just the color.

## Constraints

- **Hosting:** Cloudflare (free plan) plus a GitHub repo.
- **Built like PIO Overwatch** (`../PIO Overwatch`):
  - plain JavaScript with no build step and no framework;
  - a few script files in `js/`, loaded in order by `index.html`;
  - one CSS file with color tokens, for light and dark;
  - `data-act` click handling;
  - plain-English comments and a plain-English README with setup steps;
  - `tools/bump.js` for versions and `node tests/run.js` for checks;
  - a Worker written like `push-worker/worker.js`.
- **Audience:** residents of the 12 municipalities, mostly on phones, often on slow mobile data. The stream is watched on phones too, so its text must be readable when the 1080p frame is shrunk.
- **Municipalities (12):** Basud, Capalonga, Daet, Jose Panganiban, Labo, Mercedes, Paracale, San Lorenzo Ruiz, San Vicente, Santa Elena, Talisay, Vinzons.

## Approaches considered

| | How changes reach the stream | Trade-off |
|---|---|---|
| **A. Live link (chosen)** | The stream, the public site and the control panel keep a WebSocket open to one Cloudflare **Durable Object** that holds all the data. A change is pushed to everyone at once. | Instant on air. Somewhat more code: reconnecting, and falling back to polling. |
| B. Polling D1 | Pages ask the Worker for updates every 2 s (stream) or 30 s (public); data is in D1. | Simpler, but a visible beat between clicking and the change on air. |
| C. Firebase for data, Cloudflare for the PAGASA check | Reuses the Overwatch setup. | Two platforms to run. The user chose Cloudflare. |

The user picked **A**. If the WebSocket can't connect, pages poll `GET /api/state` every 5 s (stream) or 30 s (public) until it comes back.

## How it's built

### One Cloudflare Worker, with the static files included

One Worker serves both the static files (Workers Static Assets: `index.html`, `live.html`, `admin.html`, `app.css`, `js/`, map data) and the API. It deploys from GitHub through Cloudflare's Git integration (Workers Builds), so a push to `main` goes live.

- **Durable Object `Board`** (one instance, SQLite-backed storage). It holds all the data, accepts WebSocket connections and sends each change to every connected page. It uses the hibernation API so idle connections cost nothing.
- **Cron trigger, every 15 minutes:** fetches the Southern Luzon PRSD page (`https://www.pagasa.dost.gov.ph/regional-forecast/slprsd`), reads the thunderstorm advisory and heavy rainfall warning sections, and stores them, including any Camarines Norte municipalities named. It records whether the check worked. If the check fails twice in a row, or the page layout changes and nothing can be read, the control panel shows a warning and the app keeps the last good copy with its time. A failed check never shows "no advisory" when the result is unknown.
- **Cloudflare Access** protects `/admin` and `/api/admin/*` with an email one-time code. Staff emails go on an allow list in the Cloudflare dashboard. The Worker also checks the Access token (`Cf-Access-Jwt-Assertion`) on every admin write, so a write can't skip Access.

### API

| Route | Who | What |
|---|---|---|
| `GET /api/state` | anyone | All public data (no staff names or emails). Served through Cloudflare's edge cache (about 15 s), and cleared whenever data changes, so a rush of visitors doesn't reach the Board. |
| `GET /api/live` (WebSocket) | `/live` and `/admin` only | First sends the full state, then each change as it happens. Read-only. |

*Builder's call (traffic):* the public site does **not** hold a WebSocket. It loads `/api/state` and checks again every 60 s, plus whenever the tab is brought back into view. Only the stream and the control panel use the live link. This keeps a surge on the public site (for example, after a class suspension is announced) from reaching the free plan's daily limits or slowing the stream.
| `POST /api/admin/<action>` | staff (Access) | Saves a change, then the Board sends it to everyone. Actions are listed in Data below. |

### Data (held by the Board)

- **heat:** one province-wide reading with: value in °C, valid-for date, PAGASA release date and time, whether it's a forecast or an observation, the source line (default "PAGASA · Daet station · applies province-wide"), entered by, and entered at. **History:** the last 60 days of daily values, for the trend widget.
  - (Stored under a `province` key, so per-town values can be added later without moving data.)
  - *Builder's call (time):*
  - There are at most two values at once: one for today and one for tomorrow (a forecast). At midnight, tomorrow's value becomes today's.
  - Saving a value for a date replaces the earlier value for that date.
  - The history keeps the last value saved for each date.
  - "As of" is the release time. "Stale" is worked out from today's value only.
- **announcements** (the "Decision" family), made by staff. Every announcement has:
  - **Type:** class suspension, work suspension, water interruption (from the water district), power interruption (CANORECO), cooling or water refill station, health advisory, or general announcement.
  - **Status:** Upcoming, In effect, or Lifted. The status follows the start and end times on its own; staff can also lift an announcement early.
  - **Title:** in plain words, for example "No face-to-face classes this afternoon".
  - **Towns:** one, several or all, with optional barangays.
  - **When:** start and end; for class suspensions, also whole day, AM or PM.
  - **Declared by:** for example the Governor, the Mayor of a named town, the DepEd Schools Division, the water district or CANORECO.
  - **Reason:** heat (which shows the current heat level chip), rain, typhoon signal, or other.
  - **Source link:** the official post. Optional, but encouraged.
  - **Details** and **extra help**, for example "Water truck at the plaza, 10 AM".
  - **Class suspensions** also record:
    - levels: Kinder, Elementary, Junior High, Senior High, College, or All;
    - schools: public, private, or both;
    - a "**Shift to modular / alternative learning**" option, for when schools switch modes instead of fully suspending.
  - **Lifting an announcement** creates its "all clear" (for example "Classes resume", "Water restored"). It shows in mint with a check icon for a set time (default 12 hours), then hides itself.
- **pagasa:** the thunderstorm and rainfall advisories from the regional page, with the time checked and the time of the last good check.
- **water:** schedules per town. Each has: barangay(s), days or dates, time window, provider (e.g. the water district), and notes.
- **projects:** per town. Each has: name, type, status (ongoing, done, delayed), a short description, and an optional link.
- **live:** what the stream shows: widgets on/off, layout preset, scene (Auto or a fixed one), spotlight town, ticker lines, and the "breaking" banner.
- **settings:**
  - PAGASA release times, used for the countdown. By default it's a list of daily times staff can edit;
  - the heat category text and tips;
  - the station name;
  - the office name and logo.

### Heat categories (PAGASA's own)

| °C | Level | Category | Color | Text on it |
|---|---|---|---|---|
| < 27 | – | Not hazardous | neutral gray | – |
| 27–32 | 1 | Caution | `#FFEE00` | `#2A0C00` |
| 33–41 | 2 | Extreme Caution | `#FFAA00` | `#2A0C00` |
| 42–51 | 3 | Danger | `#FF5A00` | `#2A0C00` |
| ≥ 52 | 4 | Extreme Danger | `#CC0001` | `#FFFFFF` |

**Why these colors aren't exactly PAGASA's.** PAGASA's own colors (`#FFFF00`, `#FFCC00`, `#FF6600`, `#CC0001`) were run through the dataviz palette validator. Its Caution and Extreme Caution yellows fail: they are too close to tell apart even with normal color vision (ΔE 12.6), and worse once the stream is compressed. The steps above keep the same hues, pass color-blind separation (worst ΔE 11.7), and keep the normal-vision difference above 15. Extreme Danger red sits below 3:1 against the dark background, so it's only ever used as a solid card or chip with white text, never as thin lines or small text.

**Color is never the only signal.** Every heat color comes with its level number (1–4) and the category name.

Each category has short "what to do" tips (staff can edit them in Settings). The heat level shows as:
- a glow around the province outline;
- a warm glow at the edges of the screen;
- the town dots;
- the level chip and the 4-step scale on the reading card;
- the ticker badge.

The towns themselves stay PIO green. An earlier idea tinted them with the heat color, but orange over green read as a muddy brown in the mockup. The towns on the map are for finding your town (labels, tap targets) and for showing per-town items: a blue announcement marker, or a water-schedule icon today.

### Color families (one job each)

| Family | Colors | Means | Used for |
|---|---|---|---|
| Hazard | the 4 heat colors above; later PAGASA's Yellow, Orange and Red rainfall warnings | How dangerous the weather is | Heat level, PAGASA warnings. **Nothing else may use yellow, orange or red**: not buttons, not the brand, and not the breaking banner unless it's a hazard message. |
| Decision | blue `#378ADD` (lines, tags), `#185FA5` (solid) | What the government has decided | Class and work suspensions, water and power interruptions, cooling stations, health advisories, general announcements |
| All clear | bright mint `#5BD077`, **always with a check icon and the words "Lifted", "Resumed" or "Restored"** | Back to normal | Classes resume, water restored, advisory lifted. Shown for a set time, then stepped aside. |
| Brand and chrome | PIO forest greens (from Overwatch's dark theme) | Nothing: it's the frame | Background, panels, lines, labels |

The **breaking banner** can't take an arbitrary color: it's warm for a hazard message and blue for a decision. The brand is green and "all clear" is green too, so "all clear" is told apart by its brightness, its icon and its words.

### "Next update" countdown

Settings holds PAGASA's release times (a list of daily times). The app shows "Next PAGASA update: 5:00 PM (in 1 h 12 m)".
- When staff save new values, the countdown moves on to the next release time.
- If a release time passes and no newer value has been saved, the label becomes "Waiting for PAGASA's 5:00 PM release" and the values get a muted "as of yesterday 5:00 PM" tag. The numbers never vanish.

### Screens

**1. Broadcast screen (`/live`)**, fixed at 1920×1080 and scaled to fit:
- **Map:** in the middle, filling most of the frame. It's drawn as plain inline SVG from the GeoJSON in the repo: no Leaflet, no map tiles, nothing loaded from outside. The working mockup is `docs/mockups/live.html`.
  - **The 12 towns:** filled with PIO green, with light borders between towns. The spotlight town gets a lighter fill and a white outline. Labels sit at each town's center, with small hand-set nudges where the eastern towns crowd together.
  - **The land around the province:** Quezon and Camarines Sur are drawn flat grey with faint borders and spaced-out capital-letter labels.
  - **The sea:** dark, with a "Philippine Sea" label. A faint green grid sits behind everything.
  - **Islands:** Calaguas (Vinzons) and Mercedes' islands are included.
  - **Credit:** "Boundaries: NAMRIA / PSA" in a corner.
- **Widget slots:** around the map; the layout preset decides where each widget goes. Widgets:
  - **Heat reading:** the province-wide value, large: category, source line, "as of", and tomorrow's forecast if it has been entered.
  - **Town spotlight:** one town, large: active advisories, today's water schedule, ongoing projects, and the province heat category as a reminder.
  - **Advisories:** class or work suspensions and others that are active now.
  - **PAGASA advisory banner:** thunderstorm or rainfall, when active.
  - **Next update:** the countdown and the "as of" time.
  - **Clock and date** (Philippine time).
  - **Ticker:** a line of text scrolling across the bottom.
  - **Heat tips:** rotates through the category tips.
  - **Breaking banner:** an urgent message across the top.
  - **Office bug:** the PIO logo in a corner.
  - **Trend:** a small 7-day chart of the province reading.
- **Scenes:** Auto, Clear and hot, Extreme heat, Cloudy, Rain, Thunderstorm, Night. Auto picks from the province heat category and any active PAGASA advisory; the team can lock a scene.
  - Scenes are drawn in CSS and canvas over the map: heat shimmer and a warm color grade, drifting cloud shadows, rain streaks, an occasional lightning flash (never strobing: at most one flash every 8 s, and lightning is off when Reduce motion is set), and a dark night palette.
  - Switching scenes fades over about 1.5 s.
- **Showing changes:** widgets enter and leave with a short fade and slight rise, not a slide. A changed value cross-fades. Numbers use fixed-width digits (from make-interfaces-feel-better). The stream never shows its connection state.

**2. Public site (`/`)**, phone first:
- At the top is the province heat reading card: value, category, tips, "as of" time and next update. Below it is the map, then an A–Z list of the 12 towns, which also works as the text version of the map; each town shows a count of its active items. Tapping a town on the map or the list opens its page.
- **Town page:** each town has its own link (`/#town/labo`). It shows:
  - the province heat reading (a compact copy);
  - active advisories for that town, PAGASA's included;
  - water schedule;
  - projects.
  - A Share button.
- There is a banner for province-wide advisories (e.g. "No classes, all levels, all towns").
- Light and dark themes, following the device.
- A small "Live" pill appears when the stream is on air (staff set this). It links to the office's Facebook page.

**3. Control panel (`/admin`)**, behind Access; works on a phone:
- **On air:**
  - widget switches;
  - layout preset;
  - scene;
  - spotlight town;
  - ticker lines;
  - breaking banner;
  - an "On air" switch for the public Live pill.
  - A **preview** (a scaled-down copy of `/live`) shows exactly what's on the stream.
- **Heat index:** one form: the value, valid for (today or tomorrow), forecast or observed, and the PAGASA release date and time. The previous value is shown beside it. Saving puts it on air at once.
- **Advisories:** add, edit or end an advisory. Pick towns, or "All towns".
- **Water schedules** and **Projects:** a list per town, with add, edit and remove. Removing has an Undo, as in Overwatch.
- **PAGASA check:** the last check time, whether it worked, and what was read, plus a "Check now" button.
- **Settings:**
  - release times;
  - category tips;
  - station name;
  - office name;
  - which staff are allowed (a pointer to Cloudflare Access).

### Look and feel

*Approved by the user from the mockup `docs/mockups/live.html`.*

- **Style:** a restrained HUD, inspired by a reference image the user shared:
  - thin lines at low opacity, with small circles where they end;
  - section labels in brackets, `[ HEAT INDEX TODAY ]`, in tracked capitals;
  - a faint grid behind the map, and big numbers.
  - **Left out on purpose:** neon glow, scanlines and glitch effects. ui-ux-pro-max rates the sci-fi HUD style high-risk for readability, and glow smears once the stream is compressed for Facebook. Older viewers watch on phones.
  - The ui-ux-pro-max "Accessible & Ethical" rules still apply: high contrast, large text, visible focus, and Reduce motion respected.
- **Font:** **Plus Jakarta Sans** (400–800) for everything, with tabular figures for numbers. The user found the first choice, Atkinson Hyperlegible, not pleasing enough. Plus Jakarta Sans is a friendly, modern choice from ui-ux-pro-max's "Friendly SaaS" pairing and stays readable when the 1080p stream is shrunk on a phone. If needed, Overwatch's Montserrat and Public Sans pairing is the fallback.
- **Brand: PIO green**, from Overwatch's dark theme:

  | Token | Value |
  |---|---|
  | `--bg` | `#06120C` |
  | `--panel` | `rgba(16,34,25,.78)` |
  | `--line` | `rgba(91,208,119,.26)` |
  | `--mint` | `#5BD077` (labels, corner nodes) |
  | `--brand` | `#2FA34E` |
  | land fill | `#123A26`, spotlight `#1B5634` |
  | ink | `#E9F2EC` |
  | secondary ink | `#C3D3C9` |
  | muted | `#8FA699` |
  | neighbours | `#2A302C` |

- **Logo:** the PIO seal (`assets/pio-logo.webp`, copied from Overwatch), top left, with a 3 px white ring so it stands out on dark green. It doubles as the office bug.
- **Stream (`/live`):** always dark.
- **Public site:** *builder's call, open to change:* a light version with the same lines, brackets, font and colors, easier to read outdoors in bright sun. Dark follows the phone's setting.
- **Icons:** one SVG icon set (Lucide or Phosphor), using `currentColor`, with no emoji.
- **Polish rules** (make-interfaces-feel-better):
  - nested corners are concentric;
  - shadows, not borders, give depth;
  - transitions name the exact properties, never `all`;
  - `text-wrap: balance` on headings;
  - presses scale to 0.96;
  - tap areas are at least 44 px on phones.

### Files (following Overwatch)

```
index.html  live.html  admin.html   page shells
app.css                              styles and tokens (light, dark, stream)
js/core.js                           state, helpers, live connection + polling fallback, heat categories, countdown
js/map.js                            SVG map from the GeoJSON: towns, neighbours, labels, markers
js/scenes.js                         weather scenes for the map
js/widgets.js                        stream widgets
js/public.js                         public site screens
js/admin.js                          control panel
site/data/towns.geojson              boundaries of the 12 towns (already in the repo, under data/ until the build moves it)
site/data/neighbors.geojson          Quezon, Camarines Sur, Albay outlines near the province (same)
site/assets/pio-logo.webp            PIO seal (same)
(the served files, i.e. the HTML, CSS, js/, data/ and assets/, all live under site/, so the Worker never serves docs, tests or worker code)
docs/mockups/live.html               the approved look (reference only, not served)
worker/worker.js                     API, Board Durable Object, cron PAGASA check
worker/pagasa.js                     reading the regional page (kept apart so it's easy to fix)
wrangler.toml                        Worker, assets, Durable Object, cron
tools/bump.js  tests/run.js          version bump; checks (categories, countdown, PAGASA parsing from saved pages)
README.md                            plain-English setup and updating
```

## Phases (decided by the user: soon, in phases)

**Phase 1: on air fast**
- The Worker and the Board with the live link, the cached `/api/state`, and Cloudflare Access on `/admin`.
- `/live`:
  - the map with town borders, the greyed neighbours and the heat glow;
  - Heat reading, Next update countdown, Clock, Ticker, Breaking banner, Advisories and the Office bug.
  - Scenes: Auto with Clear and hot and Extreme heat only.
- `/admin`: On air (widgets, ticker, breaking banner, preview), Heat index, Advisories, Settings (release times, tips).
- `/`: the heat reading card, the map, the town list, and town pages with advisories.
- README setup and the tests for heat categories and the countdown.

**Phase 2: depth**
- Water schedules and Projects, in admin, on town pages, and in the Town spotlight.
- The PAGASA regional advisory check (cron, PAGASA banner, check status in admin).
- The rest of the scenes (Cloudy, Rain, Thunderstorm, Night), the Trend widget and Heat tips rotation.
- Layout presets beyond the default, and the public Live pill.

The user hasn't given a go-live date yet. Phase 1 is sized to ship first.

## Phase 1.5: 3D town zoom, easier editing, weather mood (added 2026-11-28)

The user asked for these after seeing Phase 1. They come before Phase 2.

### 3D zoom into a town
- **On the public site:** tapping or clicking a town (or pressing Enter on it) plays a camera move:
  - the map plane tilts back (CSS `perspective` with `rotateX` about 35–45°);
  - the camera glides to the town's centre and scales up to fit it;
  - the chosen town lifts off the plane as a raised tile: a copy of its shape drawn above the map, with a stacked-shadow edge for the side walls, a soft drop shadow and a light top edge;
  - the other towns dim to about 35%;
  - the town's details slide in beside it on wide screens, or below it on phones.
- **Going back:** Back, Escape or "All towns" reverses the move. The link stays `#town/<id>`, so links and the Back button work as before.
- **On the stream:** changing the spotlight town in the control panel plays the same glide, with no tilt beyond 30° so labels stay readable.
- **Built with the browser's own 3D** (CSS transforms on the existing SVG), not a 3D engine. It's light on phones and OBS and keeps the approved look. three.js was considered and set aside: about 600 KB more, and a rebuilt map.
- **Motion:** about 700 ms in and 450 ms out, eased. The move can be interrupted: a new tap retargets it.
- **Reduce motion:** no tilt and no glide; the town page simply opens.

### Easier editing in the control panel
- **Templates** on New announcement, which prefill the form:
  - "Class suspension: heat, afternoon, the Governor";
  - "Class suspension: whole day";
  - "Work suspension";
  - "Water interruption";
  - "Power interruption (CANORECO)";
  - "Cooling or water refill station".
- **Live preview:** the announcement card, exactly as the stream and the public site draw it, updates as staff type.
- **Picking towns:** a mini map to tap towns on, as well as the checkboxes, plus "All towns" and "Clear".
- **Time shortcuts:** Now, This afternoon (12:00 NN), Tomorrow, Until 5 PM, Until end of day.
- **Duplicate** a past announcement.
- **Heat entry:**
  - a large number field with −1 and +1 buttons;
  - a "Same as yesterday" button;
  - the level chip previews the value as staff type.
- **Saving:**
  - a Save bar that stays on screen;
  - a warning when leaving a form with unsaved changes;
  - drafts kept in the browser (localStorage), so a reload doesn't lose them.

### Weather mood (decided by the user: automatic, staff can override)
- **Scenes:**
  - Clear and hot;
  - Extreme heat;
  - Cloudy: slow cloud shadows over the towns;
  - Rain: fine streaks and a cooler grade;
  - Thunderstorm: rain plus at most one lightning flash every 8 s, never strobing;
  - Night: a darker map with small lights at the town centres.
- **Auto** picks the scene in this order:
  1. a scene staff have locked;
  2. thunderstorm or rain, from current conditions;
  3. night (Manila time, 18:00 to 05:30);
  4. cloudy;
  5. extreme heat at level 3 and up;
  6. clear and hot.
- **Where current conditions come from:** Open-Meteo's free forecast API, current weather for Daet (14.11, 122.95): `weather_code`, `cloud_cover` and `precipitation`.
  - The Worker fetches it every 15 minutes (a cron trigger) and stores it on the Board.
  - It drives **the look only**. It's never shown as a number or as an official condition.
  - If the fetch fails, the scene falls back to time and heat level.
  - Credit: "Weather look: Open-Meteo" in small print on the public site.
- **Not only the map:** the stream and the public site both change their page background tone and glow with the scene. The public site keeps light and dark themes; the scene only tints them.
- **Restraint:**
  - weather layers sit behind all text;
  - they're drawn on one canvas and pause when the tab is hidden;
  - Reduce motion turns them into still versions;
  - heat colors still mean heat only (rain is shown in cool greys and blues, never with the heat colors).

### The whole app in the HUD look, with eased motion (asked 2026-11-28)
- **The HUD look everywhere:** the control panel and the public site use the same language as the stream and the user's reference image:
  - near-black PIO-green background;
  - thin line panels with corner nodes;
  - `[ BRACKET ]` labels in tracked capitals;
  - a faint grid behind the map;
  - big tabular numbers;
  - color only for meaning.
  - **The public site is dark by default**, like the reference. This replaces the earlier light default. The light palette stays in the CSS for a later "Light" switch.
- **Motion tokens** (make-interfaces-feel-better):
  - `--ease-out: cubic-bezier(.22,1,.36,1)` for arriving;
  - `--ease-in-out: cubic-bezier(.65,0,.35,1)` for moving across the screen;
  - durations 150 ms (presses, hovers), 250 ms (state changes), 450 ms (panels), 700 ms (camera), 1.5 s (scenes);
  - exits are about 65% of entrances.
- **Where motion is used:**
  - panels come in staggered by about 80 ms, only on the first load of a page;
  - tab and page changes cross-fade with a 12 px rise (View Transitions where the browser has them, otherwise a CSS fade);
  - the tab underline slides to the chosen tab;
  - a changed heat value counts up or down to the new number on the stream (600 ms);
  - cards rise in and fade out;
  - presses scale to 0.96.
  - Transitions name their properties, never `all`. Everything turns still with Reduce motion.
- **Switching between the control panel and the stream:**
  - a **Live view** button in the control panel header (shortcut **L**) opens the stream full-screen over the panel, live and moving;
  - a floating **Back to control panel** button (or **Esc**, or **L** again) returns to the same tab with nothing lost;
  - the switch is a quick scale and fade;
  - the stream page itself (`/live`) never shows a button, because OBS captures it.

## Phase 1.6: accounts, a livelier stream, satellite view (asked 2026-11-29)

### Accounts (decided by the user: Netflix-style picker with a PIN; this replaces Cloudflare Access)
- **Up to 3 staff accounts**, each with a name, initials, a colour and a 6-digit PIN.
- **Signing in:** `/admin` shows "Who's editing?" with one big tile per person. Tap your tile, then type your PIN on a keypad.
- **Security:**
  - PINs are stored hashed (PBKDF2-SHA-256, 100,000 rounds, random salt per account);
  - 5 wrong PINs lock that profile for 15 minutes;
  - a session is a random token in an HttpOnly, Secure, SameSite=Strict cookie, valid for 30 days on that device;
  - Sign out ends it.
- **Accounts and sessions** live in the Board's storage, never in the public data.
- **The first account** is created with a one-time setup code: the Worker secret `SETUP_CODE`, set with `wrangler secret put`. That account can add the other two and reset PINs in **People**.
- The `ALLOW_DEV_ADMIN` bypass stays, for local development only.

### The stream comes alive
- **Spotlight** becomes one of three choices (decided by the user):
  - **Town tour** (the default): the camera visits each town with an announcement in effect, about 15 s each, with that town's cards beside it, then 15 s on the whole province, then repeats. If no town has an announcement, the map stays on the province.
  - **Off**: no spotlight.
  - **Pin a town**: the camera stays on that town.
- **Announcements:**
  - a page now holds for 14 s (was 8);
  - outgoing cards slide and fade out (300 ms), then the new ones rise in, staggered;
  - the type is a large capital-letter bar on each card, with its icon (CLASS SUSPENSION, WATER INTERRUPTION, POWER INTERRUPTION, ANNOUNCEMENT…).
- **The clock shows seconds.**
- **Heat tips are removed** from the screen, the ticker and the public site. The ticker carries only what staff type, following the authorities' advisories.
- **Breaking banner:** staff pick the type of message (class, work, water, power, cooling, health, typhoon or general), which sets its icon. This replaces the Hazard / Decision choice. The banner is always decision blue (typhoon in deep navy); the heat colors still mean heat only.
- **Suggestions:** the ticker and banner editors offer ready-made lines from today's heat reading, the next release time and the active announcements. Tapping one adds it.

### The map comes alive
- **Clicks on the public site:** while zoomed in on a town, tapping another town switches to it, and tapping the same town zooms back out to the province.
- **3D details** appear when zoomed in, popping up in a short stagger:
  - stylised mountains at the real high ground (Mt. Labo, the hills of Capalonga, Jose Panganiban, Paracale and Santa Elena);
  - clusters of trees inland, placed the same way on every load;
  - small houses around each town centre.
  - They're drawn about 1.27× taller so they read upright on the tilted map.
- **Sea:** soft wave lines move in the sea around the province (a canvas behind the land).
- **Typhoon scene:** staff set the PAGASA Tropical Cyclone Wind Signal (0–5) in On air. Any signal above 0 makes Auto show **Typhoon**: dark sky, heavy rain, and waves whose speed and height grow with the signal.
- **Birds:** on clear days (not at night), a few birds drift across the map now and then.
- **Satellite view** (decided by the user: Sentinel-2 cloudless):
  - a Simple / Satellite switch in On air, for the stream; the public site has its own toggle on the map;
  - Satellite uses one saved image of the area from EOX's Sentinel-2 cloudless 2016 mosaic (CC BY 4.0), kept in the project as `site/data/satellite.jpg`, so nothing loads from outside;
  - town borders are drawn over the image, with neighbours dimmed;
  - credit line: "Sentinel-2 cloudless by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016)".

### Control panel
- **A sidebar** like Overwatch's: On air, Heat index, Announcements, People, Settings, with icons, plus the signed-in person at the bottom with Sign out. On phones it becomes a bottom bar.

## Left to the builder

- Exactly how the PAGASA page is read, as long as it's tested against saved copies and fails loudly.
- Layout preset details and the exact scene artwork.
- The icon set.
- Town label nudges for the public map at phone widths.

## Sources

- **Boundaries:** `data/towns.geojson` and `data/neighbors.geojson` come from [faeldon/philippines-json-maps](https://github.com/faeldon/philippines-json-maps) (MIT license). That repository is built from NAMRIA and PSA boundaries, and uses the low-resolution files: `latest/geojson/provdists/lowres/municities-provdist-501600000.0.001.json`, and the Bicol and CALABARZON region files cut to the area around the province. Credit appears on the map.
- How many ticker lines, and how fast it scrolls.
