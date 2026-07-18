// Tune these to the car/track you race - iRacing doesn't hand us an
// "optimal window", so we approximate one for the colour coding.
const TIRE_TEMP_BANDS = { cold: 75, optimal: 100, warm: 112 }; // °C upper bounds
const WEAR_BANDS = { warning: 0.5, critical: 0.25 }; // fraction remaining
const FUEL_LAP_BANDS = { warning: 3, critical: 1 }; // laps remaining

const els = {
  app: document.getElementById("app"),
  offlineBanner: document.getElementById("offlineBanner"),
  offlineText: document.getElementById("offlineText"),
  deltaFill: document.getElementById("deltaFill"),
  deltaValue: document.getElementById("deltaValue"),
  flagValue: document.getElementById("flagValue"),
  posValue: document.getElementById("posValue"),
  lapValue: document.getElementById("lapValue"),
  timeRemainValue: document.getElementById("timeRemainValue"),
  currentLap: document.getElementById("currentLap"),
  lastLap: document.getElementById("lastLap"),
  bestLap: document.getElementById("bestLap"),
  fuelLevel: document.getElementById("fuelLevel"),
  fuelPerLap: document.getElementById("fuelPerLap"),
  fuelLaps: document.getElementById("fuelLaps"),
  fuelMeter: document.getElementById("fuelMeter"),
  trackTemp: document.getElementById("trackTemp"),
  airTemp: document.getElementById("airTemp"),
  humidity: document.getElementById("humidity"),
  wind: document.getElementById("wind"),
  skyValue: document.getElementById("skyValue"),
  wetnessValue: document.getElementById("wetnessValue"),
  precipFill: document.getElementById("precipFill"),
  precipLabel: document.getElementById("precipLabel"),
};

const tireTiles = {};
for (const tile of document.querySelectorAll(".tire-tile")) {
  tireTiles[tile.dataset.corner] = {
    tempI: tile.querySelector('[data-slot="tempI"]'),
    tempM: tile.querySelector('[data-slot="tempM"]'),
    tempO: tile.querySelector('[data-slot="tempO"]'),
    pressure: tile.querySelector('[data-slot="pressure"]'),
    wear: tile.querySelector('[data-slot="wear"]'),
    wearPct: tile.querySelector('[data-slot="wearPct"]'),
  };
}

function fmtLapTime(sec) {
  if (sec == null || sec < 0 || !isFinite(sec)) return "--:--.---";
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, "0")}`;
}

function fmtDelta(sec) {
  if (sec == null || !isFinite(sec)) return "--.---";
  const sign = sec > 0 ? "+" : sec < 0 ? "-" : "";
  return `${sign}${Math.abs(sec).toFixed(3)}`;
}

function fmtClock(sec) {
  if (sec == null || !isFinite(sec)) return "--:--:--";
  sec = Math.max(0, sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}

function tempColor(c) {
  if (c == null) return "var(--neutral)";
  if (c < TIRE_TEMP_BANDS.cold) return "var(--cold)";
  if (c < TIRE_TEMP_BANDS.optimal) return "var(--good)";
  if (c < TIRE_TEMP_BANDS.warm) return "var(--warning)";
  return "var(--critical)";
}

function wearColor(frac) {
  if (frac == null) return "var(--neutral)";
  if (frac < WEAR_BANDS.critical) return "var(--critical)";
  if (frac < WEAR_BANDS.warning) return "var(--warning)";
  return "var(--good)";
}

function fuelColor(laps) {
  if (laps == null) return "var(--text-secondary)";
  if (laps < FUEL_LAP_BANDS.critical) return "var(--critical)";
  if (laps < FUEL_LAP_BANDS.warning) return "var(--warning)";
  return "var(--good)";
}

function setTireTile(tile, data) {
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

function render(payload) {
  const offline = !payload || payload.connected === false;
  els.app.classList.toggle("offline", offline);
  if (offline) {
    els.offlineText.textContent = payload && payload.mock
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
  els.posValue.textContent = payload.session?.position ?? "--";
  els.lapValue.textContent = payload.session?.lap ?? "--";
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
  els.wetnessValue.textContent = w.wetness != null
    ? `Track: ${wetnessLabels[w.wetness] ?? w.wetness}`
    : "Track: --";

  const precipPct = w.precipPct != null ? Math.max(0, Math.min(1, w.precipPct)) : 0;
  els.precipFill.style.width = `${precipPct * 100}%`;
  els.precipLabel.textContent = w.precipPct != null
    ? `Rain chance ${Math.round(precipPct * 100)}%`
    : "Rain chance --";
}

function connect() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${proto}://${location.host}`);

  ws.addEventListener("message", (event) => {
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
