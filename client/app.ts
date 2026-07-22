// Tune these to the car/track you race - iRacing doesn't hand us an
// "optimal window", so we approximate one for the colour coding.
const TIRE_TEMP_BANDS = { cold: 75, optimal: 100, warm: 112 }; // °C upper bounds
const WEAR_BANDS = { warning: 0.5, critical: 0.25 }; // fraction remaining
const FUEL_LAP_BANDS = { warning: 3, critical: 1 }; // laps remaining

interface TireData {
  tempI: number | null;
  tempM: number | null;
  tempO: number | null;
  pressure: number | null;
  wearI?: number | null;
  wearM: number | null;
  wearO?: number | null;
}

interface DashboardPayload {
  connected?: boolean;
  mock?: boolean;
  session?: {
    onTrack?: boolean;
    flag?: string;
    position?: number | null;
    lap?: number | null;
    timeRemain?: number | null;
  };
  delta?: {
    toBest?: number | null;
  };
  laps?: {
    current?: number | null;
    last?: number | null;
    best?: number | null;
  };
  fuel?: {
    level?: number | null;
    avgPerLap?: number | null;
    lapsRemaining?: number | null;
    pct?: number | null;
  };
  tires?: {
    lf?: TireData;
    rf?: TireData;
    lr?: TireData;
    rr?: TireData;
  };
  weather?: {
    trackTemp?: number | null;
    airTemp?: number | null;
    humidity?: number | null;
    windKph?: number | null;
    skies?: string | null;
    wetness?: number | null;
    precipPct?: number | null;
  };
}

function byId(id: string): HTMLElement {
  return document.getElementById(id) as HTMLElement;
}

const els = {
  app: byId("app"),
  offlineBanner: byId("offlineBanner"),
  offlineText: byId("offlineText"),
  deltaFill: byId("deltaFill"),
  deltaValue: byId("deltaValue"),
  flagValue: byId("flagValue"),
  posValue: byId("posValue"),
  lapValue: byId("lapValue"),
  timeRemainValue: byId("timeRemainValue"),
  currentLap: byId("currentLap"),
  lastLap: byId("lastLap"),
  bestLap: byId("bestLap"),
  fuelLevel: byId("fuelLevel"),
  fuelPerLap: byId("fuelPerLap"),
  fuelLaps: byId("fuelLaps"),
  fuelMeter: byId("fuelMeter"),
  trackTemp: byId("trackTemp"),
  airTemp: byId("airTemp"),
  humidity: byId("humidity"),
  wind: byId("wind"),
  skyValue: byId("skyValue"),
  wetnessValue: byId("wetnessValue"),
  precipFill: byId("precipFill"),
  precipLabel: byId("precipLabel"),
};

interface TireTileEls {
  tempI: HTMLElement;
  tempM: HTMLElement;
  tempO: HTMLElement;
  pressure: HTMLElement;
  wear: HTMLElement;
  wearPct: HTMLElement;
}

const tireTiles: Record<string, TireTileEls> = {};
for (const tile of document.querySelectorAll<HTMLElement>(".tire-tile")) {
  const corner = tile.dataset.corner as string;
  tireTiles[corner] = {
    tempI: tile.querySelector('[data-slot="tempI"]') as HTMLElement,
    tempM: tile.querySelector('[data-slot="tempM"]') as HTMLElement,
    tempO: tile.querySelector('[data-slot="tempO"]') as HTMLElement,
    pressure: tile.querySelector('[data-slot="pressure"]') as HTMLElement,
    wear: tile.querySelector('[data-slot="wear"]') as HTMLElement,
    wearPct: tile.querySelector('[data-slot="wearPct"]') as HTMLElement,
  };
}

function fmtLapTime(sec: number | null | undefined): string {
  if (sec == null || sec < 0 || !isFinite(sec)) return "--:--.---";
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, "0")}`;
}

function fmtDelta(sec: number | null | undefined): string {
  if (sec == null || !isFinite(sec)) return "--.---";
  const sign = sec > 0 ? "+" : sec < 0 ? "-" : "";
  return `${sign}${Math.abs(sec).toFixed(3)}`;
}

function fmtClock(sec: number | null | undefined): string {
  if (sec == null || !isFinite(sec)) return "--:--:--";
  sec = Math.max(0, sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}

function tempColor(c: number | null | undefined): string {
  if (c == null) return "var(--neutral)";
  if (c < TIRE_TEMP_BANDS.cold) return "var(--cold)";
  if (c < TIRE_TEMP_BANDS.optimal) return "var(--good)";
  if (c < TIRE_TEMP_BANDS.warm) return "var(--warning)";
  return "var(--critical)";
}

function wearColor(frac: number | null | undefined): string {
  if (frac == null) return "var(--neutral)";
  if (frac < WEAR_BANDS.critical) return "var(--critical)";
  if (frac < WEAR_BANDS.warning) return "var(--warning)";
  return "var(--good)";
}

function fuelColor(laps: number | null | undefined): string {
  if (laps == null) return "var(--text-secondary)";
  if (laps < FUEL_LAP_BANDS.critical) return "var(--critical)";
  if (laps < FUEL_LAP_BANDS.warning) return "var(--warning)";
  return "var(--good)";
}

function setTireTile(tile: TireTileEls | undefined, data: TireData | undefined): void {
  if (!tile || !data) return;
  tile.tempI.textContent = data.tempI != null ? Math.round(data.tempI) + "°" : "--";
  tile.tempI.style.background = tempColor(data.tempI);
  tile.tempI.style.color = data.tempI != null ? "#061006" : "var(--text-muted)";
  tile.tempM.textContent = data.tempM != null ? Math.round(data.tempM) + "°" : "--";
  tile.tempM.style.background = tempColor(data.tempM);
  tile.tempM.style.color = data.tempM != null ? "#061006" : "var(--text-muted)";
  tile.tempO.textContent = data.tempO != null ? Math.round(data.tempO) + "°" : "--";
  tile.tempO.style.background = tempColor(data.tempO);
  tile.tempO.style.color = data.tempO != null ? "#061006" : "var(--text-muted)";

  tile.pressure.textContent = data.pressure != null ? data.pressure.toFixed(1) : "--";

  const wearFrac = data.wearM != null ? Math.max(0, Math.min(1, data.wearM)) : null;
  tile.wear.style.width = wearFrac != null ? `${wearFrac * 100}%` : "0%";
  tile.wear.style.background = wearColor(wearFrac);
  tile.wearPct.textContent = wearFrac != null ? `${Math.round(wearFrac * 100)}%` : "--%";
}

function render(payload: DashboardPayload | null): void {
  const offline = !payload || payload.connected === false;
  els.app.classList.toggle("offline", offline);
  if (offline) {
    els.offlineText.textContent =
      payload && payload.mock
        ? "Mock data mode - iRacing not connected"
        : "Waiting for iRacing… start a session to see live data";
    return;
  }
  if (payload.mock) {
    els.offlineBanner.style.display = "none";
  }

  els.app.classList.toggle("in-garage", payload.session?.onTrack === false);

  // Delta
  const delta = payload.delta?.toBest;
  els.deltaValue.textContent = fmtDelta(delta);
  els.deltaValue.classList.remove("ahead", "behind");
  if (delta != null) {
    els.deltaValue.classList.add(delta <= 0 ? "ahead" : "behind");
    const pct = Math.max(-1, Math.min(1, delta / 2)); // +/-2s maps to full bar
    const widthPct = Math.abs(pct) * 50;
    els.deltaFill.style.width = `${widthPct}%`;
    els.deltaFill.style.left = pct < 0 ? `${50 - widthPct}%` : "50%";
    els.deltaFill.style.background = delta <= 0 ? "var(--good)" : "var(--critical)";
  } else {
    els.deltaFill.style.width = "0%";
  }

  // Session
  const flag = payload.session?.flag || "none";
  els.flagValue.textContent = flag.replace(/([A-Z])/g, " $1").trim() || "--";
  els.flagValue.className = `session-value flag flag-${flag}`;
  els.posValue.textContent = String(payload.session?.position ?? "--");
  els.lapValue.textContent = String(payload.session?.lap ?? "--");
  els.timeRemainValue.textContent = fmtClock(payload.session?.timeRemain);

  // Lap times
  els.currentLap.textContent = fmtLapTime(payload.laps?.current);
  els.lastLap.textContent = fmtLapTime(payload.laps?.last);
  els.bestLap.textContent = fmtLapTime(payload.laps?.best);

  // Fuel
  const fuel = payload.fuel || {};
  els.fuelLevel.textContent = fuel.level != null ? fuel.level.toFixed(1) : "--.-";
  els.fuelPerLap.textContent = fuel.avgPerLap != null ? fuel.avgPerLap.toFixed(2) : "--.--";
  els.fuelLaps.textContent = fuel.lapsRemaining != null ? fuel.lapsRemaining.toFixed(1) : "--.-";
  els.fuelLaps.style.color = fuelColor(fuel.lapsRemaining);
  const fuelPct = fuel.pct != null ? Math.max(0, Math.min(1, fuel.pct)) : 0;
  els.fuelMeter.style.width = `${fuelPct * 100}%`;
  els.fuelMeter.style.background = fuelColor(fuel.lapsRemaining);

  // Tires
  const tires = payload.tires || {};
  setTireTile(tireTiles.lf, tires.lf);
  setTireTile(tireTiles.rf, tires.rf);
  setTireTile(tireTiles.lr, tires.lr);
  setTireTile(tireTiles.rr, tires.rr);

  // Weather
  const w = payload.weather || {};
  els.trackTemp.textContent = w.trackTemp != null ? `${Math.round(w.trackTemp)}°` : "--°";
  els.airTemp.textContent = w.airTemp != null ? `${Math.round(w.airTemp)}°` : "--°";
  els.humidity.textContent = w.humidity != null ? `${Math.round(w.humidity * 100)}%` : "--%";
  els.wind.textContent = w.windKph != null ? `${Math.round(w.windKph)} km/h` : "-- km/h";
  els.skyValue.textContent = w.skies ? w.skies.replace(/([A-Z])/g, " $1").trim() : "--";

  const wetnessLabels = ["Dry", "Damp", "Mostly Wet", "Wet", "Very Wet", "Flooded"];
  els.wetnessValue.textContent =
    w.wetness != null ? `Track: ${wetnessLabels[w.wetness] ?? w.wetness}` : "Track: --";

  const precipPct = w.precipPct != null ? Math.max(0, Math.min(1, w.precipPct)) : 0;
  els.precipFill.style.width = `${precipPct * 100}%`;
  els.precipLabel.textContent =
    w.precipPct != null ? `Rain chance ${Math.round(precipPct * 100)}%` : "Rain chance --";
}

// ---------- Spotify widget ----------
interface SpotifyTrackItem {
  name?: string;
  artists?: Array<{ name: string }>;
  album?: { images?: Array<{ url: string }> };
}

interface SpotifyPlaybackState {
  is_playing?: boolean;
  item?: SpotifyTrackItem | null;
  device?: { volume_percent?: number };
}

interface SpotifyStatusResponse {
  authorized?: boolean;
  configured?: boolean;
  error?: string;
  playback?: SpotifyPlaybackState | null;
}

const spotifyEls = {
  connect: byId("spotifyConnect"),
  message: byId("spotifyMessage"),
  nowPlaying: byId("spotifyNowPlaying"),
  art: byId("spotifyArt") as HTMLImageElement,
  trackName: byId("spotifyTrackName"),
  trackArtist: byId("spotifyTrackArtist"),
  prev: byId("spotifyPrev"),
  playPause: byId("spotifyPlayPause"),
  next: byId("spotifyNext"),
  volume: byId("spotifyVolume") as HTMLInputElement,
  volumePct: byId("spotifyVolumePct"),
};

let spotifyDraggingVolume = false;

function renderSpotify(data: SpotifyStatusResponse | null): void {
  if (!data || !data.authorized) {
    spotifyEls.connect.style.display = "flex";
    spotifyEls.nowPlaying.style.display = "none";
    spotifyEls.message.textContent =
      data && data.configured === false
        ? "Spotify isn't configured on the server yet."
        : "Connect your Spotify account to control playback.";
    return;
  }

  const playback = data.playback;
  if (data.error || !playback || !playback.item) {
    spotifyEls.connect.style.display = "none";
    spotifyEls.nowPlaying.style.display = "flex";
    spotifyEls.trackName.textContent = data.error ? "Playback unavailable" : "Nothing playing";
    spotifyEls.trackArtist.textContent = data.error || "Open Spotify on a device to get started";
    spotifyEls.art.style.visibility = "hidden";
    return;
  }

  spotifyEls.connect.style.display = "none";
  spotifyEls.nowPlaying.style.display = "flex";

  const item = playback.item;
  spotifyEls.trackName.textContent = item.name || "--";
  spotifyEls.trackArtist.textContent = (item.artists || []).map((a) => a.name).join(", ") || "--";

  const image = item.album?.images?.[item.album.images.length - 1];
  if (image) {
    spotifyEls.art.src = image.url;
    spotifyEls.art.style.visibility = "visible";
  } else {
    spotifyEls.art.style.visibility = "hidden";
  }

  spotifyEls.playPause.textContent = playback.is_playing ? "⏸" : "▶";
  spotifyEls.playPause.dataset.playing = playback.is_playing ? "1" : "0";

  if (!spotifyDraggingVolume && playback.device?.volume_percent != null) {
    spotifyEls.volume.value = String(playback.device.volume_percent);
    spotifyEls.volumePct.textContent = `${playback.device.volume_percent}%`;
  }
}

async function fetchSpotifyStatus(): Promise<void> {
  try {
    const res = await fetch("/api/spotify/status");
    renderSpotify(await res.json());
  } catch (err) {
    console.error("spotify status fetch failed", err);
  }
}

async function spotifyCall(method: string, endpoint: string, body?: Record<string, unknown>): Promise<void> {
  try {
    await fetch(endpoint, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    console.error("spotify action failed", err);
  }
  setTimeout(fetchSpotifyStatus, 400);
}

spotifyEls.playPause.addEventListener("click", () => {
  const playing = spotifyEls.playPause.dataset.playing === "1";
  spotifyCall("PUT", playing ? "/api/spotify/pause" : "/api/spotify/play");
});
spotifyEls.prev.addEventListener("click", () => spotifyCall("POST", "/api/spotify/previous"));
spotifyEls.next.addEventListener("click", () => spotifyCall("POST", "/api/spotify/next"));

spotifyEls.volume.addEventListener("input", () => {
  spotifyDraggingVolume = true;
  spotifyEls.volumePct.textContent = `${spotifyEls.volume.value}%`;
});
spotifyEls.volume.addEventListener("change", () => {
  spotifyCall("PUT", "/api/spotify/volume", { volume_percent: Number(spotifyEls.volume.value) });
  spotifyDraggingVolume = false;
});

if (location.search.includes("spotify=")) {
  window.history.replaceState({}, "", location.pathname);
}

fetchSpotifyStatus();
setInterval(fetchSpotifyStatus, 5000);

// ---------- TeamSpeak widget ----------
interface TeamspeakChannel {
  cid: string;
  name?: string;
  parentId?: string;
}

interface TeamspeakAppVolume {
  volumePercent?: number;
  muted?: boolean;
  error?: string;
}

interface TeamspeakStatusResponse {
  configured?: boolean;
  connected?: boolean;
  channels?: TeamspeakChannel[];
  cid?: string;
  micMuted?: boolean;
  deafened?: boolean;
  appVolume?: TeamspeakAppVolume | null;
}

const teamspeakEls = {
  message: byId("teamspeakMessage"),
  controls: byId("teamspeakControls"),
  channel: byId("teamspeakChannel") as HTMLSelectElement,
  micMute: byId("teamspeakMicMute") as HTMLButtonElement,
  deafen: byId("teamspeakDeafen") as HTMLButtonElement,
  volume: byId("teamspeakVolume") as HTMLInputElement,
  volumePct: byId("teamspeakVolumePct"),
  volumeIcon: byId("teamspeakVolumeIcon"),
};

let teamspeakDraggingVolume = false;
let teamspeakChannelChangePending = false;

function renderTeamspeak(data: TeamspeakStatusResponse | null): void {
  if (!data || !data.configured) {
    teamspeakEls.message.textContent = "TeamSpeak isn't configured on the server yet.";
    teamspeakEls.message.style.display = "block";
    teamspeakEls.controls.style.display = "none";
    return;
  }
  if (!data.connected) {
    teamspeakEls.message.textContent = "Waiting for TeamSpeak (open the client with Remote Apps enabled, and approve the connection request if prompted)...";
    teamspeakEls.message.style.display = "block";
    teamspeakEls.controls.style.display = "none";
    return;
  }

  teamspeakEls.message.style.display = "none";
  teamspeakEls.controls.style.display = "flex";

  if (!teamspeakChannelChangePending) {
    const channels = (data.channels || []).slice();
    const options = channels.map((c) => `<option value="${c.cid}">${escapeHtml(c.name || c.cid)}</option>`).join("");
    if (teamspeakEls.channel.innerHTML !== options) teamspeakEls.channel.innerHTML = options;
    if (data.cid) teamspeakEls.channel.value = data.cid;
  }

  // Channel switching / mic mute / deafen are read-only for now: TeamSpeak 6
  // Remote Apps doesn't have a publicly documented command for these yet.
  teamspeakEls.channel.disabled = true;
  teamspeakEls.channel.title = "Read-only until TeamSpeak 6 Remote Apps channel-switch command is confirmed";
  teamspeakEls.micMute.disabled = true;
  teamspeakEls.micMute.title = "Read-only until TeamSpeak 6 Remote Apps mute command is confirmed";
  teamspeakEls.deafen.disabled = true;
  teamspeakEls.deafen.title = "Read-only until TeamSpeak 6 Remote Apps deafen command is confirmed";

  teamspeakEls.micMute.classList.toggle("active", Boolean(data.micMuted));
  teamspeakEls.micMute.textContent = data.micMuted ? "🎤🚫" : "🎤";
  teamspeakEls.deafen.classList.toggle("active", Boolean(data.deafened));
  teamspeakEls.deafen.textContent = data.deafened ? "🎧🚫" : "🎧";

  if (!teamspeakDraggingVolume && data.appVolume && data.appVolume.volumePercent != null) {
    teamspeakEls.volume.value = String(data.appVolume.volumePercent);
    teamspeakEls.volumePct.textContent = `${data.appVolume.volumePercent}%`;
    teamspeakEls.volumeIcon.textContent = data.appVolume.muted ? "🔇" : "🔊";
  } else if (data.appVolume && data.appVolume.error) {
    teamspeakEls.volumePct.textContent = "n/a";
  }
}

function escapeHtml(str: unknown): string {
  return String(str).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string)
  );
}

async function fetchTeamspeakStatus(): Promise<void> {
  try {
    const res = await fetch("/api/teamspeak/status");
    renderTeamspeak(await res.json());
  } catch (err) {
    console.error("teamspeak status fetch failed", err);
  }
}

async function teamspeakCall(method: string, endpoint: string, body?: Record<string, unknown>): Promise<void> {
  try {
    await fetch(endpoint, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
  } catch (err) {
    console.error("teamspeak action failed", err);
  }
  setTimeout(fetchTeamspeakStatus, 400);
}

teamspeakEls.channel.addEventListener("change", () => {
  teamspeakChannelChangePending = true;
  teamspeakCall("POST", "/api/teamspeak/channel", { cid: teamspeakEls.channel.value });
  setTimeout(() => (teamspeakChannelChangePending = false), 1000);
});

teamspeakEls.micMute.addEventListener("click", () => {
  const muted = teamspeakEls.micMute.classList.contains("active");
  teamspeakCall("PUT", "/api/teamspeak/mic-mute", { muted: !muted });
});
teamspeakEls.deafen.addEventListener("click", () => {
  const deafened = teamspeakEls.deafen.classList.contains("active");
  teamspeakCall("PUT", "/api/teamspeak/deafen", { deafened: !deafened });
});

teamspeakEls.volume.addEventListener("input", () => {
  teamspeakDraggingVolume = true;
  teamspeakEls.volumePct.textContent = `${teamspeakEls.volume.value}%`;
});
teamspeakEls.volume.addEventListener("change", () => {
  teamspeakCall("PUT", "/api/teamspeak/app-volume", { volume_percent: Number(teamspeakEls.volume.value) });
  teamspeakDraggingVolume = false;
});
teamspeakEls.volumeIcon.addEventListener("click", () => {
  const muted = teamspeakEls.volumeIcon.textContent === "🔇";
  teamspeakCall("PUT", "/api/teamspeak/app-mute", { muted: !muted });
});

fetchTeamspeakStatus();
setInterval(fetchTeamspeakStatus, 5000);

function connect(): void {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${proto}://${location.host}`);

  ws.addEventListener("message", (event: MessageEvent) => {
    try {
      render(JSON.parse(event.data));
    } catch (err) {
      console.error("bad payload", err);
    }
  });

  ws.addEventListener("close", () => {
    render({ connected: false });
    setTimeout(connect, 1500);
  });

  ws.addEventListener("error", () => ws.close());
}

connect();
