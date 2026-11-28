# El Niño Heat Watch

The heat index for Camarines Norte, with class suspensions, water interruptions and other announcements for each town. Made by the Provincial Information Office (PIO) for El Niño risk communication.

It has three parts:

| Link | What it is | Who uses it |
|---|---|---|
| `/live` | The broadcast screen, 1920×1080. OBS loads it as a browser source for the livestream. | OBS on the streaming computer |
| `/admin` | The control panel: heat index, announcements, what's on the stream. | PIO staff (sign-in needed) |
| `/` | The public site: today's heat index, the map, and a page for each town. | Everyone |

It runs on Cloudflare (free plan). Changes from the control panel reach the stream in under a second.

## Files

| File | What it is |
|---|---|
| `site/index.html`, `site/live.html`, `site/admin.html` | The three pages. |
| `site/app.css` | All the styles: colors, the stream, the public site and the control panel. |
| `site/js/core.js` | Shared by every page: towns, heat levels, Philippine time, the "next PAGASA update" countdown, announcement cards and the live link. |
| `site/js/map.js` | Draws the map of the 12 towns from `site/data/towns.geojson` (and the neighbouring provinces in grey). |
| `site/js/live.js` | The broadcast screen. |
| `site/js/admin.js` | The control panel. |
| `site/js/public.js` | The public site. |
| `site/assets/pio-logo.webp` | The PIO seal. Replace it with a file of the same name to change it. |
| `worker/worker.js` | The Cloudflare Worker: answers `/api/*`. |
| `worker/board.js` | The "Board": where all the data is kept, and what sends changes to the stream. |
| `worker/logic.js` | The rules for saving (what's allowed, and the messages when something isn't). |
| `worker/access.js` | Checks the staff sign-in (Cloudflare Access). |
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

### 3. Staff sign-in (Cloudflare Access)
1. In Cloudflare, open **Zero Trust > Access > Applications > Add an application > Self-hosted**.
2. Name: "Heat Watch control panel". Add two paths on your site's address:
   - `/admin*`
   - `/api/admin/*`
3. Policy: **Allow**, Include **Emails**: list the staff who may edit. Login method: **One-time PIN** (a code sent to their email).
4. Save. Open the application again and copy:
   - the **Application Audience (AUD) Tag**,
   - your **team name** (Zero Trust > Settings > Custom pages, the part before `.cloudflareaccess.com`).
5. In `wrangler.toml`, paste them into `ACCESS_AUD` and `ACCESS_TEAM`. Commit and push.

Until step 5 is done, nobody can save anything (the control panel says "Please sign in through Cloudflare Access").
To add or remove staff later, edit the email list in the Access policy. No code change needed.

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
| See the stream full screen | The red **Live view** button at the top of the control panel (or press **L**). **Esc** comes back; nothing you typed is lost. |
| Start an announcement quickly | **New announcement**, then a **Start from** template. Tap towns on the small map, use the time chips (Now, This afternoon, Until 5 PM…). The preview on the side shows the card exactly as viewers will see it. Unsaved work is kept if the page reloads. |
| Repeat an announcement | **Duplicate** on a past one. |

**The weather look.** The map and the pages change with the weather: clear and hot, extreme heat, cloudy, rain, thunderstorm, night. On **Auto** it follows the time of day, the heat level and the current weather over Daet from Open-Meteo (checked every 15 minutes). That only changes the look, never a number. Lock any look in **On air > Weather scene**.

**Tap a town** on the public site to fly into it in 3D; changing the spotlight town does the same on the stream.

**Colors have one meaning each.** Yellow, orange and red only ever mean the heat level. Blue means a decision (suspension, interruption). Green with a check means all clear.

## Updating the code

1. Make the change, then run `node tools/bump.js v2 "What changed"`. It sets the new version on every file (so browsers don't mix old and new files) and runs the checks.
2. Commit and push. Cloudflare deploys it in about a minute.

To try changes on your computer first: copy `.dev.vars.example` to `.dev.vars` (this lets you edit without signing in, **only on your computer**), then run `npm install` once and `npm run dev`. Open <http://localhost:5174/admin>.

## Free plan notes

- The public site reads a copy of the data that Cloudflare keeps for 15 seconds, and checks again every minute. A rush of visitors (for example after a class suspension) doesn't reach the stream.
- Only the stream and the control panel keep a live connection.

## Credits

- Town boundaries: NAMRIA and PSA, via [faeldon/philippines-json-maps](https://github.com/faeldon/philippines-json-maps) (MIT license).
- Heat index: PAGASA (Daet station). Entered by PIO staff from PAGASA's releases.
- Weather look: [Open-Meteo](https://open-meteo.com) (current conditions over Daet; only used for the look).
- Font: Plus Jakarta Sans (SIL Open Font License). Icons: Lucide (ISC license).
