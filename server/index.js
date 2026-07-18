const path = require("path");
const express = require("express");
const { WebSocketServer } = require("ws");

const { tryLoadIracingReader } = require("./irsdk-reader");
const { MockReader } = require("./mock-reader");
const { normalizeTelemetry } = require("./telemetry-map");
const { FuelTracker } = require("./fuel-tracker");

const PORT = process.env.PORT || 8899;
const TICK_MS = 100; // 10Hz - plenty for a dashboard, easy on the SDK

const forceMock = process.env.IRACING_MOCK === "1";
const realReader = forceMock ? null : tryLoadIracingReader();
const usingMock = !realReader;
const reader = realReader || new MockReader();

if (usingMock) {
  console.log(
    forceMock
      ? "[server] IRACING_MOCK=1 set - serving simulated telemetry."
      : "[server] iRacing SDK not available on this platform - serving simulated telemetry."
  );
}

const fuelTracker = new FuelTracker();
let lastRaw = null;

const app = express();
app.use(express.static(path.join(__dirname, "..", "public")));

// Dump the last raw telemetry snapshot - handy for checking real iRacing
// variable names/values if something on the dashboard shows "--".
app.get("/api/raw", (req, res) => {
  res.json(lastRaw || {});
});

const server = app.listen(PORT, () => {
  console.log(`[server] iRacing dashboard listening on http://localhost:${PORT}`);
});

const wss = new WebSocketServer({ server });

function broadcast(payload) {
  const json = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) client.send(json);
  }
}

wss.on("connection", (ws) => {
  // Give new clients something immediately instead of waiting for the next tick.
  ws.send(JSON.stringify(buildPayload()));
});

function buildPayload() {
  if (!lastRaw) {
    return { connected: false, mock: usingMock };
  }
  const normalized = normalizeTelemetry(lastRaw, fuelTracker);
  return { ...normalized, connected: true, mock: usingMock };
}

// Keep trying to (re)connect to iRacing in the background if we're not
// already hooked up. No-op for the mock reader.
if (reader.ensureStarted) {
  const tryConnect = () => {
    if (!reader.isRunning()) {
      reader.ensureStarted().catch((err) => {
        console.warn("[server] failed to connect to iRacing:", err.message);
      });
    }
  };
  tryConnect();
  setInterval(tryConnect, 2000);
}

setInterval(() => {
  const raw = reader.getTelemetry();
  if (raw) {
    lastRaw = raw;
    broadcast(buildPayload());
  } else if (!usingMock) {
    // Real reader with no data this tick (not running / lost connection).
    broadcast({ connected: false, mock: usingMock });
  }
}, TICK_MS);
