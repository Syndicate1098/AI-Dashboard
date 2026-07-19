const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

const SCRIPT_PATH = path.join(__dirname, "scripts", "app-volume.ps1");
const isWindows = os.platform() === "win32";

class AppVolumeError extends Error {}

function runScript(args) {
  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT_PATH, ...args],
      { windowsHide: true, timeout: 8000 },
      (err, stdout, stderr) => {
        const text = (stdout || stderr || "").trim();
        let data = null;
        try {
          data = JSON.parse(text);
        } catch {
          // fall through - not JSON, treat as a raw failure below
        }
        if (data && data.error) return reject(new AppVolumeError(data.error));
        if (err) return reject(new AppVolumeError(stderr?.trim() || err.message));
        if (!data) return reject(new AppVolumeError("unexpected output from app-volume.ps1"));
        resolve(data);
      }
    );
  });
}

async function getAppVolume(processName) {
  if (!isWindows) throw new AppVolumeError("app volume control is only available on Windows");
  const data = await runScript(["-ProcessName", processName, "-Get"]);
  return { volumePercent: Math.round(data.Volume * 100), muted: Boolean(data.Muted) };
}

async function setAppVolume(processName, percent) {
  if (!isWindows) throw new AppVolumeError("app volume control is only available on Windows");
  const level = Math.min(100, Math.max(0, Number(percent))) / 100;
  const data = await runScript(["-ProcessName", processName, "-SetVolume", String(level)]);
  return { volumePercent: Math.round(data.Volume * 100), muted: Boolean(data.Muted) };
}

async function setAppMuted(processName, muted) {
  if (!isWindows) throw new AppVolumeError("app volume control is only available on Windows");
  const data = await runScript(["-ProcessName", processName, "-SetMuted", muted ? "1" : "0"]);
  return { volumePercent: Math.round(data.Volume * 100), muted: Boolean(data.Muted) };
}

module.exports = { isWindows, getAppVolume, setAppVolume, setAppMuted, AppVolumeError };
