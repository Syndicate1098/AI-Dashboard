# iRacing Second-Monitor Dashboard

A custom, no-frills dashboard for a second monitor while racing in iRacing.
Deliberately leaves out speed/gear/RPM (you've got those on your wheel/main
screen) and focuses on the stuff worth a glance while driving:

- **Delta** to your best lap, plus last/best/current lap times
- **Tyres** — temps (inner/middle/outer), pressures, wear per corner
- **Fuel** — level, average usage per lap, laps remaining
- **Track & weather** — air/track temp, humidity, wind, sky, rain chance, track wetness

It talks directly to iRacing's telemetry SDK — no SimHub required.

## How it works

```
iRacing  →  irsdk-node (shared memory)  →  Node server  →  WebSocket  →  browser dashboard
```

`server/index.js` reads live telemetry, normalizes it (`server/telemetry-map.js`),
tracks fuel-per-lap itself (`server/fuel-tracker.js`), and pushes updates to any
connected browser 10 times a second over a WebSocket. `public/` is the dashboard
itself — plain HTML/CSS/JS, easy to restyle.

## Requirements

- **Windows**, with **iRacing** installed (the telemetry SDK is Windows-only and
  only produces data while iRacing is running).
- **Node.js 18+** — https://nodejs.org

## Setup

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
`server/telemetry-map.js` (each field pulls from a documented iRacing
variable name, e.g. `LFtempCL`, `FuelLevel`, `LapDeltaToBestLap`).

## Tailoring it

- **Colour thresholds** (tyre temp bands, wear/fuel warning levels) live at the
  top of `public/app.js`.
- **Layout** is a plain CSS grid in `public/styles.css` — panels are
  independent, easy to resize, reorder, or replace.
- **Port** defaults to `8899` (set `PORT=xxxx` to change it).
