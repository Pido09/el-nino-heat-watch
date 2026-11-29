# PIO Bantayog Watch

Government programs, the heat index, class and work suspensions, water and power interruptions and other announcements for each town in Camarines Norte, shown on a livestream screen and run from a staff control panel. Made by the Provincial Information Office (PIO); it started as an El Niño heat watch.

It has three parts:

| Link | What it is | Who uses it |
|---|---|---|
| `/live` | The broadcast screen, 1920×1080. OBS loads it as a browser source for the livestream. | OBS on the streaming computer |
| `/admin` | The control panel: heat index, announcements, what's on the stream, people. | PIO staff (up to 3, sign in with a PIN) |
| `/` | Opens the control panel (there is no public site; the stream is what the public sees). | Staff |

It runs on Cloudflare (free plan). Changes from the control panel reach the stream in under a second.

## Files

| File | What it is |
|---|---|
| `site/live.html`, `site/admin.html` | The two pages (`site/index.html` only forwards to the control panel). |
| `site/app.css` | All the styles: colors, the stream and the control panel. |
| `site/js/core.js` | Shared by every page: towns, heat levels, Philippine time, the "next PAGASA update" countdown, announcement cards and the live link. |
| `site/js/map.js` | Draws the map of the 12 towns from `site/data/towns.geojson` (and the neighbouring provinces in grey). |
| `site/js/live.js` | The broadcast screen. |
| `site/js/admin.js` | The control panel. |
| `site/assets/pio-logo.webp` | The PIO seal. Replace it with a file of the same name to change it. |
| `worker/worker.js` | The Cloudflare Worker: answers `/api/*`. |
| `worker/board.js` | The "Board": where all the data is kept, and what sends changes to the stream. |
| `worker/logic.js` | The rules for saving (what's allowed, and the messages when something isn't). |
| `worker/auth.js` | Staff accounts: PINs (hashed), the 5-tries lockout, 30-day sessions. |
| `site/data/terrain.png` | The height of the ground (metres = (red × 256 + green) ÷ 4), for the 3D map. Made once with `node tools/build-terrain.js`. |
| `site/js/terrain3d.js` | The 3D map (three.js, saved in `site/vendor/`). Devices without WebGL get the flat map. |
| `site/data/satellite.jpg` | The satellite picture of the area (Sentinel-2 cloudless 2016 by EOX), used by the Satellite map option. |
| `wrangler.toml` | Cloudflare settings. |
| `tests/run.js` | Automatic checks. Run `node tests/run.js` (or `npm test`). |
| `tools/bump.js` | Sets a new version everywhere at once, then runs the checks. |
| `docs/` | The design, the build plan and the approved mockup. |

## Setup (once)

### 1. GitHub
Create a repository (for example `heat-watch`) and push this folder to it.

### 2. Cloudflare
1. Sign in to <https://dash.cloudflare.com> with the office account.
2. **Workers & Pages > Create > Import a repository.** Pick the repository.
   - Build command: leave empty.
   - Deploy command: `npx wrangler deploy`
3. Save and deploy. After a minute the site is live at `https://heat-watch.<your-account>.workers.dev`.
   From now on, every push to `main` updates it by itself.

### 3. Staff accounts (up to 3 people)
1. Pick a long, random setup code and give it to Cloudflare as a secret (it is never stored in GitHub):
   `npx wrangler secret put SETUP_CODE`, then paste the code.
2. Open `<your site>/admin`. It shows **Set up Bantayog Watch**: enter the setup code, your name and a 6-digit PIN. That is the first account.
3. In **People**, add the other two staff with their own 6-digit PINs (tell them in person). The first account can also reset PINs and remove people.

Signing in afterwards: open `/admin`, tap your face in **Who’s editing?**, type your PIN. It remembers the device for 30 days; **Sign out** is at the bottom of the sidebar.
Five wrong PINs lock that profile for 15 minutes. PINs are stored only as a scrambled hash.

### 4. OBS
Add a **Browser** source: URL `https://<your site>/live`, width **1920**, height **1080**. Tick "Refresh browser when scene becomes active" if you like.
The stream screen never shows errors: if the internet drops, it keeps the last information and catches up when it's back.

### 5. Settings to check before going live
In the control panel, **Settings**:
- **PAGASA release times.** The defaults (05:00, 11:00, 17:00) are placeholders. Set them to PAGASA's actual heat index release times. The countdown and the "Waiting for PAGASA's … release" note use them.
- **Heat tips** for each level, in the words you want on air.

## Everyday use

| To do this | Go to |
|---|---|
| Enter PAGASA's heat index | Control panel > **Heat index**. Type the value, pick Today or Tomorrow, check the release time, then **Save and put on air**. |
| Announce a class suspension (or water/power interruption, cooling station…) | Control panel > **Announcements > New announcement**. |
| Classes resume / water restored | Open the announcement and tap **Lift**. It shows as "all clear" in green for 12 hours, then hides itself. |
| Change what's on the stream | Control panel > **On air**: switches for each part, the weather scene, the spotlight town, the ticker and the breaking banner. The preview shows exactly what's on the stream. |
| Make the stream move from town to town | **On air > Spotlight: Town tour** (the default) visits each town with an announcement, about 15 s each. **Off** keeps the whole province; or pin one town. |
| A typhoon | **On air > PAGASA wind signal**: pick the signal number. The stream turns to the Typhoon look and the waves grow with the signal. Set it back to None when it is lifted. |
| Satellite or simple map | **On air > Map** for the stream. |
| See the stream full screen | The red **Live view** button at the top of the control panel (or press **L**). **Esc** comes back; nothing you typed is lost. |
| Start an announcement quickly | **New announcement**, then a **Start from** template. Tap towns on the small map, use the time chips (Now, This afternoon, Until 5 PM…). The preview on the side shows the card exactly as viewers will see it. Unsaved work is kept if the page reloads. |
| Repeat an announcement | **Duplicate** on a past one. |

**The weather look.** The map and the pages change with the weather: clear and hot, extreme heat, cloudy, rain, thunderstorm, night. On **Auto** it follows the time of day, the heat level and the current weather over Daet from Open-Meteo (checked every 15 minutes). That only changes the look, never a number. Lock any look in **On air > Weather scene**.

Changing the spotlight town flies the stream's 3D map into it. On the **Announcements** page, **By town** shows how many announcements each town has; tap a town to see only its own.

**Colors have one meaning each.** Yellow, orange and red only ever mean the heat level. Blue means a decision (suspension, interruption). Green with a check means all clear.

### Fuel prices (every Tuesday)

1. **Fuel prices > Stations**: add each gas station once, with its town and logo (any PNG, JPG or WebP; it is made small before saving).
2. Every Tuesday, open **Fuel prices**, check the week says this Tuesday, and type each station's **Diesel** and **Gasoline (RON 91)** price. Leave a box empty if there is no price. Press **Save prices**.
3. The stream shows the fuel board in the right column, taking turns with the announcements (one 15-second turn in four, or all the time when there are no announcements). Each price shows ▲ or ▼ and the change since the Tuesday before. Switch it off under **On air > On screen > Fuel prices**.

### The ticker

The ticker writes itself from what is on: the heat index, the next PAGASA update, each announcement and the fuel prices, as short lines like *CLASS SUSPENSION · Daet, Labo · afternoon · until lifted*. Under **On air > Ticker**, pick which of these it includes, and add short lines of your own if needed.

### App icon

The PIO seal shows in browser tabs and on phones. To add the control panel to a phone, open it in Chrome (Android) or Safari (iPhone) and choose **Add to Home Screen**. The icons are made from `site/assets/pio-logo.webp` with `sh tools/make-icons.sh` (needs ffmpeg).

## Updating the code

1. Make the change, then run `node tools/bump.js v2 "What changed"`. It sets the new version on every file (so browsers don't mix old and new files) and runs the checks.
2. Commit and push. Cloudflare deploys it in about a minute.

To try changes on your computer first: copy `.dev.vars.example` to `.dev.vars` (`ALLOW_DEV_ADMIN=yes` lets you edit without signing in, **only on your computer**; remove that line to try the real sign-in with the `SETUP_CODE` in that file), then run `npm install` once and `npm run dev`. Open <http://localhost:5174/admin>.

## Free plan notes

- Pages read a copy of the data that Cloudflare keeps for 15 seconds, so many viewers never slow the stream.
- Only the stream and the control panel keep a live connection.

## Credits

- Town boundaries: NAMRIA and PSA, via [faeldon/philippines-json-maps](https://github.com/faeldon/philippines-json-maps) (MIT license).
- Heat index: PAGASA (Daet station). Entered by PIO staff from PAGASA's releases.
- Weather look: [Open-Meteo](https://open-meteo.com) (current conditions over Daet; only used for the look).
- Terrain heights: AWS Terrain Tiles (open data; NASA SRTM for the Philippines). 3D drawing: three.js (MIT licence).
- Satellite imagery: Sentinel-2 cloudless by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016), CC BY 4.0.
- Font: Plus Jakarta Sans (SIL Open Font License). Icons: Lucide (ISC license).
