// Simulated telemetry so the dashboard can be developed/tested without
// Windows + iRacing running. Shapes match the real SDK's flat variable names
// closely enough that telemetry-map.js doesn't need to know the difference.
import type { RawTelemetry } from "./telemetry-map";

const LAP_TIME = 92; // seconds
const START_FUEL = 65;
const FUEL_PER_LAP = 1.9;

export class MockReader {
  private t0 = Date.now();
  private lap = 1;
  private lapStartTime = this.t0;
  private bestLap: number | null = null;
  private lastLap: number | null = null;
  private fuel = START_FUEL;

  isRunning(): boolean {
    return true;
  }

  getTelemetry(): RawTelemetry {
    const now = Date.now();
    const elapsedInLap = (now - this.lapStartTime) / 1000;

    if (elapsedInLap >= LAP_TIME) {
      const finished = LAP_TIME + (Math.random() * 2 - 1);
      this.lastLap = finished;
      if (this.bestLap == null || finished < this.bestLap) this.bestLap = finished;
      this.lap += 1;
      this.lapStartTime = now;
      this.fuel = Math.max(1.5, this.fuel - FUEL_PER_LAP + (Math.random() * 0.3 - 0.15));
    }

    const lapProgress = Math.min(1, elapsedInLap / LAP_TIME);
    const heatRamp = Math.min(1, (now - this.t0) / 1000 / 60); // ramps up over first minute
    const wobble = (n: number) => n + Math.sin(now / 4000 + n) * 1.5;

    const baseTemp = 62 + heatRamp * 28;
    const wearFraction = Math.max(0, 1 - ((now - this.t0) / 1000 / 1800)); // ~30min to zero

    const delta = this.bestLap != null ? (lapProgress - 0.5) * 1.4 * Math.sin(now / 3000) : null;

    return {
      Lap: this.lap,
      LapCompleted: this.lap - 1,
      LapCurrentLapTime: elapsedInLap,
      LapLastLapTime: this.lastLap,
      LapBestLapTime: this.bestLap,
      LapDeltaToBestLap_OK: this.bestLap != null,
      LapDeltaToBestLap: delta,
      LapDeltaToOptimalLap_OK: false,
      LapDeltaToOptimalLap: null,

      SessionState: 4,
      IsOnTrack: true,
      SessionFlags: 0x00000004, // green
      SessionTimeRemain: Math.max(0, 3600 - (now - this.t0) / 1000),
      PlayerCarPosition: 5,
      PlayerCarMyIncidentCount: 2,

      FuelLevel: this.fuel,
      FuelLevelPct: this.fuel / START_FUEL,

      LFtempCL: wobble(baseTemp + 2),
      LFtempCM: wobble(baseTemp + 4),
      LFtempCR: wobble(baseTemp + 6),
      LFpress: 172 + Math.sin(now / 5000) * 4,
      LFwearL: wearFraction - 0.02,
      LFwearM: wearFraction,
      LFwearR: wearFraction - 0.01,

      RFtempCL: wobble(baseTemp + 6),
      RFtempCM: wobble(baseTemp + 4),
      RFtempCR: wobble(baseTemp + 2),
      RFpress: 174 + Math.sin(now / 5200) * 4,
      RFwearL: wearFraction - 0.01,
      RFwearM: wearFraction,
      RFwearR: wearFraction - 0.02,

      LRtempCL: wobble(baseTemp - 4),
      LRtempCM: wobble(baseTemp - 2),
      LRtempCR: wobble(baseTemp),
      LRpress: 168 + Math.sin(now / 4800) * 3,
      LRwearL: wearFraction - 0.03,
      LRwearM: wearFraction - 0.01,
      LRwearR: wearFraction,

      RRtempCL: wobble(baseTemp),
      RRtempCM: wobble(baseTemp - 2),
      RRtempCR: wobble(baseTemp - 4),
      RRpress: 170 + Math.sin(now / 4600) * 3,
      RRwearL: wearFraction,
      RRwearM: wearFraction - 0.01,
      RRwearR: wearFraction - 0.03,

      AirTemp: 24 + Math.sin(now / 60000) * 1.5,
      TrackTempCrew: 34 + Math.sin(now / 60000) * 3,
      RelativeHumidity: 0.45,
      WindVel: 3.1,
      WindDir: 1.2,
      Skies: 1,
      Precipitation: 0,
      TrackWetness: 0,
    };
  }
}
