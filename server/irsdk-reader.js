// Thin wrapper around irsdk-node so index.js can treat the real SDK and the
// mock reader identically. Only works on Windows, with iRacing running.
//
// irsdk-node's waitForData() is a blocking call bounded by its timeout
// argument, so we keep that timeout short and drive the read loop from
// index.js's own interval rather than the library's recursive example.
class IracingReader {
  constructor(IRacingSDK) {
    this.IRacingSDK = IRacingSDK;
    this.sdk = null;
    this.connected = false;
  }

  async ensureStarted() {
    if (this.sdk) return this.connected;
    const running = await this.IRacingSDK.IsSimRunning();
    if (!running) {
      this.connected = false;
      return false;
    }
    this.sdk = new this.IRacingSDK({ autoEnableTelemetry: true });
    this.sdk.startSDK();
    this.connected = true;
    return true;
  }

  isRunning() {
    return this.connected;
  }

  // Called on every tick from index.js. Returns the raw telemetry object,
  // or null if there's nothing new / iRacing isn't running.
  getTelemetry() {
    if (!this.sdk) return null;
    const gotData = this.sdk.waitForData(16);
    if (!gotData) {
      this.connected = false;
      this.sdk = null;
      return null;
    }
    this.connected = true;
    return this.sdk.getTelemetry();
  }
}

function tryLoadIracingReader() {
  if (process.platform !== "win32") return null;
  try {
    // eslint-disable-next-line global-require
    const { IRacingSDK } = require("irsdk-node");
    return new IracingReader(IRacingSDK);
  } catch (err) {
    console.warn("[irsdk] irsdk-node not available, falling back to mock data:", err.message);
    return null;
  }
}

module.exports = { IracingReader, tryLoadIracingReader };
