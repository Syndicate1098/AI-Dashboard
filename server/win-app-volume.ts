import os from "os";
import path from "path";
import { execFile } from "child_process";

const SCRIPT_PATH = path.join(__dirname, "scripts", "app-volume.ps1");
export const isWindows = os.platform() === "win32";

export class AppVolumeError extends Error {}

interface AppVolumeScriptResult {
  Volume: number;
  Muted: boolean;
  error?: string;
}

export interface AppVolumeStatus {
  volumePercent: number;
  muted: boolean;
}

function runScript(args: string[]): Promise<AppVolumeScriptResult> {
  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT_PATH, ...args],
      { windowsHide: true, timeout: 8000 },
      (err, stdout, stderr) => {
        const text = (stdout || stderr || "").trim();
        let data: AppVolumeScriptResult | null = null;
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

export async function getAppVolume(processName: string): Promise<AppVolumeStatus> {
  if (!isWindows) throw new AppVolumeError("app volume control is only available on Windows");
  const data = await runScript(["-ProcessName", processName, "-Get"]);
  return { volumePercent: Math.round(data.Volume * 100), muted: Boolean(data.Muted) };
}

export async function setAppVolume(processName: string, percent: number): Promise<AppVolumeStatus> {
  if (!isWindows) throw new AppVolumeError("app volume control is only available on Windows");
  const level = Math.min(100, Math.max(0, Number(percent))) / 100;
  const data = await runScript(["-ProcessName", processName, "-SetVolume", String(level)]);
  return { volumePercent: Math.round(data.Volume * 100), muted: Boolean(data.Muted) };
}

export async function setAppMuted(processName: string, muted: boolean): Promise<AppVolumeStatus> {
  if (!isWindows) throw new AppVolumeError("app volume control is only available on Windows");
  const data = await runScript(["-ProcessName", processName, "-SetMuted", muted ? "1" : "0"]);
  return { volumePercent: Math.round(data.Volume * 100), muted: Boolean(data.Muted) };
}
