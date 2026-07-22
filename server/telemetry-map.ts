// Normalizes raw iRacing SDK telemetry (however the wrapper library shapes it)
// into the flat payload the dashboard frontend consumes.
//
// iRacing telemetry variable names are stable across the SDK, but a couple of
// weather/session vars were added in later SDK versions and may not be present
// on every car/track/build. Everything here degrades to `null` instead of
// throwing so the dashboard never crashes mid-session - it just shows "--".

import type { FuelTracker } from "./fuel-tracker";

type TelemetryValue = number | boolean | string | Array<number | boolean | string> | { value?: unknown } | null | undefined;

export type RawTelemetry = Record<string, TelemetryValue>;

export interface TireTelemetry {
  tempI: number | null;
  tempM: number | null;
  tempO: number | null;
  pressure: number | null;
  wearI: number | null;
  wearM: number | null;
  wearO: number | null;
}

export interface NormalizedTelemetry {
  session: {
    state: string | null;
    flag: string | null;
    timeRemain: number | null;
    lap: number | null;
    lapsCompleted: number | null;
    position: number | null;
    incidents: number | null;
    onTrack: boolean | null;
  };
  delta: {
    toBest: number | null;
    toOptimal: number | null;
  };
  laps: {
    current: number | null;
    last: number | null;
    best: number | null;
  };
  fuel: {
    level: number | null;
    pct: number | null;
    lastLap: number | null;
    avgPerLap: number | null;
    lapsRemaining: number | null;
  };
  tires: {
    lf: TireTelemetry;
    rf: TireTelemetry;
    lr: TireTelemetry;
    rr: TireTelemetry;
  };
  weather: {
    airTemp: number | null;
    trackTemp: number | null;
    humidity: number | null;
    windKph: number | null;
    windDir: number | null;
    skies: string | null;
    precipPct: number | null;
    wetness: number | null;
  };
}

function v(raw: RawTelemetry | null | undefined, name: string): any {
  const entry = raw ? raw[name] : undefined;
  if (entry === undefined || entry === null) return null;
  if (typeof entry === "number" || typeof entry === "boolean") return entry;
  if (Array.isArray(entry)) return entry.length ? entry[0] : null;
  if (typeof entry === "object" && "value" in entry) {
    const val = (entry as { value?: unknown }).value;
    if (Array.isArray(val)) return val.length ? val[0] : null;
    return val;
  }
  return null;
}

const SESSION_STATES: Record<number, string> = {
  0: "invalid",
  1: "getInCar",
  2: "warmup",
  3: "paradeLaps",
  4: "racing",
  5: "checkered",
  6: "coolDown",
};

// Bit flags from irsdk_defines.h, checked in priority order for display.
const FLAG_PRIORITY: Array<[string, number]> = [
  ["checkered", 0x00000001],
  ["red", 0x00000010],
  ["black", 0x00010000],
  ["disqualify", 0x00020000],
  ["cautionWaving", 0x00008000],
  ["caution", 0x00004000],
  ["yellowWaving", 0x00000100],
  ["yellow", 0x00000008],
  ["white", 0x00000002],
  ["oneLapToGreen", 0x00000200],
  ["greenHeld", 0x00000400],
  ["green", 0x00000004],
  ["blue", 0x00000020],
];

function flagFromBitmask(mask: number | null): string | null {
  if (mask == null) return null;
  for (const [name, bit] of FLAG_PRIORITY) {
    if (mask & bit) return name;
  }
  return "none";
}

const SKIES: Record<number, string> = { 0: "clear", 1: "partlyCloudy", 2: "mostlyCloudy", 3: "overcast" };

function clamp01(n: number | null): number | null {
  if (n == null) return null;
  return Math.min(1, Math.max(0, n));
}

export function normalizeTelemetry(raw: RawTelemetry | null, fuelTracker: FuelTracker): NormalizedTelemetry | null {
  if (!raw) return null;

  const lap = v(raw, "Lap");
  const fuelLevel = v(raw, "FuelLevel");
  fuelTracker.update(lap, fuelLevel);

  const deltaOk = v(raw, "LapDeltaToBestLap_OK");
  const deltaToBest = v(raw, "LapDeltaToBestLap");
  const deltaOptOk = v(raw, "LapDeltaToOptimalLap_OK");
  const deltaToOptimal = v(raw, "LapDeltaToOptimalLap");

  const sessionFlags = v(raw, "SessionFlags");
  const sessionStateNum = v(raw, "SessionState");

  const windMs = v(raw, "WindVel");

  return {
    session: {
      state: SESSION_STATES[sessionStateNum] ?? null,
      flag: flagFromBitmask(sessionFlags),
      timeRemain: v(raw, "SessionTimeRemain"),
      lap,
      lapsCompleted: v(raw, "LapCompleted"),
      position: v(raw, "PlayerCarPosition"),
      incidents: v(raw, "PlayerCarMyIncidentCount"),
      onTrack: v(raw, "IsOnTrack"),
    },
    delta: {
      toBest: deltaOk ? deltaToBest : null,
      toOptimal: deltaOptOk ? deltaToOptimal : null,
    },
    laps: {
      current: v(raw, "LapCurrentLapTime"),
      last: v(raw, "LapLastLapTime"),
      best: v(raw, "LapBestLapTime"),
    },
    fuel: {
      level: fuelLevel,
      pct: v(raw, "FuelLevelPct"),
      lastLap: fuelTracker.lastLapUsage(),
      avgPerLap: fuelTracker.averageUsage(),
      lapsRemaining: fuelTracker.lapsRemaining(fuelLevel),
    },
    tires: {
      lf: {
        tempI: v(raw, "LFtempCL"),
        tempM: v(raw, "LFtempCM"),
        tempO: v(raw, "LFtempCR"),
        pressure: v(raw, "LFpress") ?? v(raw, "LFpressure"),
        wearI: clamp01(v(raw, "LFwearL")),
        wearM: clamp01(v(raw, "LFwearM")),
        wearO: clamp01(v(raw, "LFwearR")),
      },
      rf: {
        tempI: v(raw, "RFtempCL"),
        tempM: v(raw, "RFtempCM"),
        tempO: v(raw, "RFtempCR"),
        pressure: v(raw, "RFpress") ?? v(raw, "RFpressure"),
        wearI: clamp01(v(raw, "RFwearL")),
        wearM: clamp01(v(raw, "RFwearM")),
        wearO: clamp01(v(raw, "RFwearR")),
      },
      lr: {
        tempI: v(raw, "LRtempCL"),
        tempM: v(raw, "LRtempCM"),
        tempO: v(raw, "LRtempCR"),
        pressure: v(raw, "LRpress") ?? v(raw, "LRpressure"),
        wearI: clamp01(v(raw, "LRwearL")),
        wearM: clamp01(v(raw, "LRwearM")),
        wearO: clamp01(v(raw, "LRwearR")),
      },
      rr: {
        tempI: v(raw, "RRtempCL"),
        tempM: v(raw, "RRtempCM"),
        tempO: v(raw, "RRtempCR"),
        pressure: v(raw, "RRpress") ?? v(raw, "RRpressure"),
        wearI: clamp01(v(raw, "RRwearL")),
        wearM: clamp01(v(raw, "RRwearM")),
        wearO: clamp01(v(raw, "RRwearR")),
      },
    },
    weather: {
      airTemp: v(raw, "AirTemp"),
      trackTemp: v(raw, "TrackTempCrew") ?? v(raw, "TrackTemp"),
      humidity: v(raw, "RelativeHumidity"),
      windKph: windMs != null ? windMs * 3.6 : null,
      windDir: v(raw, "WindDir"),
      skies: SKIES[v(raw, "Skies")] ?? null,
      precipPct: v(raw, "Precipitation"),
      wetness: v(raw, "TrackWetness"),
    },
  };
}

export { v };
