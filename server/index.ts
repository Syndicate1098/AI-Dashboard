import "dotenv/config";

import path from "path";
import crypto from "crypto";
import express, { Request, Response } from "express";
import { WebSocketServer, WebSocket } from "ws";

import { tryLoadIracingReader, IracingReader } from "./irsdk-reader";
import { MockReader } from "./mock-reader";
import { normalizeTelemetry } from "./telemetry-map";
import type { RawTelemetry } from "./telemetry-map";
import { FuelTracker } from "./fuel-tracker";
import { SpotifyClient, SpotifyError } from "./spotify";

const PORT = process.env.PORT || 8899;
const TICK_MS = 100; // 10Hz - plenty for a dashboard, easy on the SDK

const forceMock = process.env.IRACING_MOCK === "1";
const realReader = forceMock ? null : tryLoadIracingReader();
const usingMock = !realReader;
const reader: IracingReader | MockReader = realReader || new MockReader();

if (usingMock) {
  console.log(
    forceMock
      ? "[server] IRACING_MOCK=1 set - serving simulated telemetry."
      : "[server] iRacing SDK not available on this platform - serving simulated telemetry."
  );
}

const fuelTracker = new FuelTracker();
let lastRaw: RawTelemetry | null = null;

const spotify = new SpotifyClient({
  clientId: process.env.SPOTIFY_CLIENT_ID,
  clientSecret: process.env.SPOTIFY_CLIENT_SECRET,
  redirectUri: process.env.SPOTIFY_REDIRECT_URI || `http://127.0.0.1:${PORT}/auth/spotify/callback`,
});

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

// Dump the last raw telemetry snapshot - handy for checking real iRacing
// variable names/values if something on the dashboard shows "--".
app.get("/api/raw", (req: Request, res: Response) => {
  res.json(lastRaw || {});
});

app.get("/auth/spotify/login", (req: Request, res: Response) => {
  if (!spotify.isConfigured()) {
    return res
      .status(500)
      .send("Spotify isn't configured - set SPOTIFY_CLIENT_ID/SPOTIFY_CLIENT_SECRET in .env and restart.");
  }
  res.redirect(spotify.getAuthorizeUrl(crypto.randomBytes(16).toString("hex")));
});

app.get("/auth/spotify/callback", async (req: Request, res: Response) => {
  const { code, error } = req.query;
  if (error || !code) {
    return res.redirect("/?spotify=error");
  }
  try {
    await spotify.exchangeCode(code as string);
    res.redirect("/?spotify=connected");
  } catch (err) {
    console.warn("[spotify] auth callback failed:", (err as Error).message);
    res.redirect("/?spotify=error");
  }
});

app.get("/api/spotify/status", async (req: Request, res: Response) => {
  if (!spotify.isAuthorized()) {
    return res.json({ authorized: false, configured: spotify.isConfigured() });
  }
  try {
    const playback = await spotify.getPlaybackState();
    res.json({ authorized: true, playback });
  } catch (err) {
    res
      .status(err instanceof SpotifyError ? err.status : 500)
      .json({ authorized: true, error: (err as Error).message });
  }
});

function spotifyAction(handler: (req: Request) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    try {
      await handler(req);
      res.status(204).end();
    } catch (err) {
      res.status(err instanceof SpotifyError ? err.status : 500).json({ error: (err as Error).message });
    }
  };
}

app.put("/api/spotify/play", spotifyAction(() => spotify.play()));
app.put("/api/spotify/pause", spotifyAction(() => spotify.pause()));
app.post("/api/spotify/next", spotifyAction(() => spotify.next()));
app.post("/api/spotify/previous", spotifyAction(() => spotify.previous()));
app.put(
  "/api/spotify/volume",
  spotifyAction((req) => {
    const pct = Math.round(Number(req.body?.volume_percent));
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      throw new SpotifyError("volume_percent must be a number between 0 and 100", 400);
    }
    return spotify.setVolume(pct);
  })
);

const server = app.listen(PORT, () => {
  console.log(`[server] iRacing dashboard listening on http://localhost:${PORT}`);
});

const wss = new WebSocketServer({ server });

function broadcast(payload: unknown): void {
  const json = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(json);
  }
}

wss.on("connection", (ws: WebSocket) => {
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
if ("ensureStarted" in reader) {
  const tryConnect = () => {
    if (!reader.isRunning()) {
      reader.ensureStarted().catch((err: Error) => {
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
