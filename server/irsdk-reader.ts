// Thin wrapper around irsdk-node so index.js can treat the real SDK and the
// mock reader identically. Only works on Windows, with iRacing running.
//
// irsdk-node's waitForData() is a blocking call bounded by its timeout
// argument, so we keep that timeout aligned with index.js's own tick rate.
//
// Important: a single empty read is normal (e.g. right after startSDK() while
// the native module maps iRacing's shared memory, or between frames) and must
// NOT be treated as "iRacing quit" - only tear down and reconnect after many
// consecutive empty reads.
import type { IRacingSDK } from "irsdk-node";
import type { RawTelemetry } from "./telemetry-map";

const MAX_CONSECUTIVE_MISSES = 50; // ~5s at a 100ms tick

export class IracingReader {
  private IRacingSDK: typeof IRacingSDK;
  private sdk: InstanceType<typeof IRacingSDK> | null = null;
  private connected = false;
  private missCount = 0;

  constructor(IRacingSDKCtor: typeof IRacingSDK) {
    this.IRacingSDK = IRacingSDKCtor;
  }

  async ensureStarted(): Promise<boolean> {
    if (this.sdk) return this.connected;
    const running = await this.IRacingSDK.IsSimRunning();
    if (!running) return false;
    console.log("[irsdk] iRacing detected, starting telemetry session...");
    this.sdk = new this.IRacingSDK({ autoEnableTelemetry: true });
    this.sdk.startSDK();
    this.missCount = 0;
    return true;
  }

  isRunning(): boolean {
    return this.connected;
  }

  // Called on every tick from index.js. Returns the raw telemetry object,
  // or null if there's nothing new yet.
  getTelemetry(): RawTelemetry | null {
    if (!this.sdk) return null;

    const gotData = this.sdk.waitForData(100);
    if (!gotData) {
      this.missCount += 1;
      if (this.missCount > MAX_CONSECUTIVE_MISSES) {
        console.warn("[irsdk] no telemetry for a while, assuming iRacing closed - will retry.");
        this.sdk = null;
        this.connected = false;
        this.missCount = 0;
      }
      return null;
    }

    this.missCount = 0;
    if (!this.connected) console.log("[irsdk] receiving live telemetry.");
    this.connected = true;
    return this.sdk.getTelemetry() as RawTelemetry;
  }
}

export function tryLoadIracingReader(): IracingReader | null {
  if (process.platform !== "win32") return null;
  try {
    // eslint-disable-next-line global-require
    const { IRacingSDK: IRacingSDKCtor } = require("irsdk-node") as typeof import("irsdk-node");
    return new IracingReader(IRacingSDKCtor);
  } catch (err) {
    console.warn("[irsdk] irsdk-node not available, falling back to mock data:", (err as Error).message);
    return null;
  }
}
