# iRacing Second-Monitor Dashboard

A custom, no-frills dashboard for a second monitor while racing in iRacing.
Deliberately leaves out speed/gear/RPM (you've got those on your wheel/main
screen) and focuses on the stuff worth a glance while driving:

- **Delta** to your best lap, plus last/best/current lap times
- **Tyres** — temps (inner/middle/outer), pressures, wear per corner
- **Fuel** — level, average usage per lap, laps remaining
- **Track & weather** — air/track temp, humidity, wind, sky, rain chance, track wetness
- **Spotify** — now playing, play/pause, skip, and volume control

It talks directly to iRacing's telemetry SDK — no SimHub required.

## How it works

```
iRacing  →  irsdk-node (shared memory)  →  Node server  →  WebSocket  →  browser dashboard
```

`server/index.ts` reads live telemetry, normalizes it (`server/telemetry-map.ts`),
tracks fuel-per-lap itself (`server/fuel-tracker.ts`), and pushes updates to any
connected browser 10 times a second over a WebSocket. The whole app is written in
TypeScript — server sources live in `server/`, the browser client source is
`client/app.ts`. `npm start`/`npm run mock` compile everything with `tsc` first
(server → `dist/`, client → `public/app.js`) before running, so `public/` ends up
holding the static HTML/CSS plus the compiled dashboard script, easy to restyle.

## Requirements

- **Windows**, with **iRacing** installed (the telemetry SDK is Windows-only and
  only produces data while iRacing is running).
- **Node.js 18+** — https://nodejs.org

## Setup

**Double-click launchers (no command prompt needed):**

- `start-dashboard.bat` — installs dependencies on first run, then starts the
  real dashboard (connects to iRacing if it's running).
- `start-dashboard-mock.bat` — same, but in mock mode (simulated telemetry,
  no iRacing needed).

Each opens a console window showing server logs; close it to stop the
server. Use these to quickly try a version of the dashboard without typing
npm commands each time.

**Command line, if you prefer:**

```sh
npm install
npm start
```

Then open **http://localhost:8899** in a browser on your second monitor and go
fullscreen (`F11` in Chrome/Edge). Start an iRacing session and the dashboard
will pick up live data automatically — it retries the connection every couple
of seconds, so you can start the dashboard before or after iRacing.

To put the browser window on your second monitor: drag it over, or on Windows
use `Win + Shift + →/←` to snap the focused window to the other monitor before
pressing F11.

### Trying it without iRacing running

Double-click `start-dashboard-mock.bat`, or from the command line:

```sh
npm run mock
```

This serves simulated telemetry (a fake lap loop, tyres heating up, fuel
burning down) so you can see the dashboard working without a Windows PC or an
active iRacing session.

## If a value shows "--"

iRacing's SDK is stable, but not every field is populated on every
car/track/build. Open **http://localhost:8899/api/raw** while iRacing is
running to see the exact raw telemetry variable names and values iRacing is
sending. If something you expect is named differently, update the mapping in
`server/telemetry-map.ts` (each field pulls from a documented iRacing
variable name, e.g. `LFtempCL`, `FuelLevel`, `LapDeltaToBestLap`).

## Spotify integration

The Spotify panel lets you play/pause, skip tracks, and control volume without
alt-tabbing out of the sim. It uses Spotify's Web API, so it needs:

1. **A Spotify Premium account** — playback control endpoints return errors on
   Free tier (you'll still be able to see track info once authorized).
2. **A device with Spotify open** somewhere (desktop app, phone, etc.) — the
   Web API controls whatever device is currently active.
3. **A Spotify Developer app**, free to create at
   https://developer.spotify.com/dashboard:
   - Create an app, check **Web API** under "Which API/SDKs are you planning to use?"
   - Add a Redirect URI matching `SPOTIFY_REDIRECT_URI` below exactly
     (Spotify requires `127.0.0.1`, not `localhost`)
   - Copy the **Client ID** and **Client Secret** from the app's Settings

Then create a `.env` file in the project root (copy `.env.example`):

```
SPOTIFY_CLIENT_ID=your_client_id
SPOTIFY_CLIENT_SECRET=your_client_secret
SPOTIFY_REDIRECT_URI=http://127.0.0.1:8899/auth/spotify/callback
```

Restart the server, then click **Connect Spotify** in the panel to authorize.
The refresh token is cached locally in `.spotify-tokens.json` (gitignored) so
you won't need to reauthorize on every restart.

## TeamSpeak integration

The TeamSpeak panel lets you switch channels and mute/deafen without
alt-tabbing, plus a real Windows Volume Mixer slider for TeamSpeak's app
volume. It talks to TeamSpeak's local **ClientQuery** plugin, so it needs:

1. **ClientQuery enabled in TeamSpeak**: *Settings → Addons → ClientQuery*,
   tick it on, then use **"Show API key"** (or the on-screen key shown the
   first time an app connects) to get your key. Also make sure the "Client
   query does not require anonymous connections" / permission prompt is
   allowed the first time this dashboard connects.
2. TeamSpeak must be **running** — the panel shows "Waiting for TeamSpeak..."
   until it detects the ClientQuery port (`25639` by default) is open.

Then add to your `.env` (see `.env.example`):

```
TEAMSPEAK_APIKEY=your_clientquery_api_key
TEAMSPEAK_HOST=127.0.0.1
TEAMSPEAK_PORT=25639
TEAMSPEAK_PROCESS_NAME=ts3client_win64
```

Restart the server and the panel will connect automatically (it retries every
few seconds in the background, same as the iRacing connection).

**Channel switching / mic mute / deafen** go through ClientQuery and are
reliable. **App volume** is a different mechanism: TeamSpeak doesn't expose
volume over ClientQuery at all, so the slider instead drives the Windows
per-app volume (the same one you'd control in the Windows Volume Mixer) via
a small PowerShell script (`server/scripts/app-volume.ps1`) using the Core
Audio API. That script only works on Windows and only while a TeamSpeak
audio session exists (i.e. TeamSpeak has connected to voice at least once) —
if it can't find one, the slider will show "n/a". If `TEAMSPEAK_PROCESS_NAME`
doesn't match your install (e.g. a different TeamSpeak generation/build),
check the exact process name in Task Manager and update it.

## Tailoring it

- **Colour thresholds** (tyre temp bands, wear/fuel warning levels) live at the
  top of `public/app.js`.
- **Layout** is a plain CSS grid in `public/styles.css` — panels are
  independent, easy to resize, reorder, or replace.
- **Port** defaults to `8899` (set `PORT=xxxx` to change it).
