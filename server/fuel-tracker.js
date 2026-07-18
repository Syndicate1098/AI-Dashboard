// Tracks fuel usage per lap so we can show a rolling average and laps-remaining
// estimate. iRacing only gives us the current fuel level, so we derive
// per-lap consumption by watching for lap-number changes ourselves.
const HISTORY_SIZE = 5;

class FuelTracker {
  constructor() {
    this.lastLap = null;
    this.lastLevelAtLapStart = null;
    this.history = [];
  }

  reset() {
    this.lastLap = null;
    this.lastLevelAtLapStart = null;
    this.history = [];
  }

  // lap: current lap number, level: current fuel level in liters
  update(lap, level) {
    if (lap == null || level == null) return;

    if (this.lastLap === null) {
      this.lastLap = lap;
      this.lastLevelAtLapStart = level;
      return;
    }

    if (lap !== this.lastLap) {
      const used = this.lastLevelAtLapStart - level;
      // Ignore refuels (pit stops) and sensor noise/negative values.
      if (used > 0 && used < 30) {
        this.history.push(used);
        if (this.history.length > HISTORY_SIZE) this.history.shift();
      }
      this.lastLap = lap;
      this.lastLevelAtLapStart = level;
    }
  }

  lastLapUsage() {
    return this.history.length ? this.history[this.history.length - 1] : null;
  }

  averageUsage() {
    if (!this.history.length) return null;
    const sum = this.history.reduce((a, b) => a + b, 0);
    return sum / this.history.length;
  }

  lapsRemaining(currentLevel) {
    const avg = this.averageUsage();
    if (!avg || currentLevel == null) return null;
    return currentLevel / avg;
  }
}

module.exports = { FuelTracker };
