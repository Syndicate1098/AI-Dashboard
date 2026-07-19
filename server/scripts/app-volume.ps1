# Gets/sets the per-application volume (Windows Volume Mixer) for a process,
# via the Core Audio API (no per-app volume is exposed by any PowerShell
# cmdlet out of the box, so this talks to IAudioSessionManager2 /
# ISimpleAudioVolume directly through COM interop).
#
# Usage:
#   app-volume.ps1 -ProcessName ts3client_win64 -Get
#   app-volume.ps1 -ProcessName ts3client_win64 -SetVolume 0.5
#   app-volume.ps1 -ProcessName ts3client_win64 -SetMuted 1
#
# Always prints a single-line JSON object: {"Volume":0.5,"Muted":false}
# or {"error":"..."} on failure (also sets a non-zero exit code).

param(
  [Parameter(Mandatory = $true)][string]$ProcessName,
  [switch]$Get,
  [string]$SetVolume = "",
  [string]$SetMuted = ""
)

$ErrorActionPreference = "Stop"

Add-Type @"
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject { }

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    int NotImpl1();
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    int Activate(ref Guid id, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
}

[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2 {
    int NotImpl1();
    int NotImpl2();
    int GetSessionEnumerator(out IAudioSessionEnumerator sessionEnum);
}

[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator {
    int GetCount(out int count);
    int GetSession(int index, out IAudioSessionControl2 session);
}

[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2 {
    int GetState(out int state);
    int NotImpl2();
    int NotImpl3();
    int NotImpl4();
    int NotImpl5();
    int NotImpl6();
    int NotImpl7();
    int NotImpl8();
    int NotImpl9();
    int NotImpl10();
    int NotImpl11();
    int GetProcessId(out int pid);
}

[ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISimpleAudioVolume {
    int SetMasterVolume(float level, ref Guid eventContext);
    int GetMasterVolume(out float level);
    int SetMute(bool mute, ref Guid eventContext);
    int GetMute(out bool mute);
}

public class AppVolume {
    public static ISimpleAudioVolume FindSession(string processNameFragment) {
        var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDevice device;
        enumerator.GetDefaultAudioEndpoint(0, 1, out device); // eRender, eMultimedia

        var iidSessionManager = typeof(IAudioSessionManager2).GUID;
        object sessionManagerObj;
        device.Activate(ref iidSessionManager, 23, IntPtr.Zero, out sessionManagerObj); // CLSCTX_ALL
        var sessionManager = (IAudioSessionManager2)sessionManagerObj;

        IAudioSessionEnumerator sessionEnumerator;
        sessionManager.GetSessionEnumerator(out sessionEnumerator);

        int count;
        sessionEnumerator.GetCount(out count);

        for (int i = 0; i < count; i++) {
            IAudioSessionControl2 session;
            sessionEnumerator.GetSession(i, out session);
            if (session == null) continue;
            int pid;
            session.GetProcessId(out pid);
            if (pid == 0) continue;
            System.Diagnostics.Process proc;
            try { proc = System.Diagnostics.Process.GetProcessById(pid); }
            catch { continue; }
            if (proc.ProcessName.IndexOf(processNameFragment, StringComparison.OrdinalIgnoreCase) >= 0) {
                return (ISimpleAudioVolume)session;
            }
        }
        return null;
    }
}
"@

function Fail($msg) {
  (@{ error = $msg } | ConvertTo-Json -Compress) | Write-Output
  exit 1
}

try {
  $session = [AppVolume]::FindSession($ProcessName)
} catch {
  Fail "Core Audio interop failed: $($_.Exception.Message)"
}

if ($null -eq $session) {
  Fail "no audio session found for process '$ProcessName' - is it running with audio active?"
}

$eventContext = [Guid]::Empty

try {
  if ($SetVolume -ne "") {
    $level = [float]$SetVolume
    if ($level -lt 0) { $level = 0 }
    if ($level -gt 1) { $level = 1 }
    $session.SetMasterVolume($level, [ref]$eventContext) | Out-Null
  }

  if ($SetMuted -ne "") {
    $mute = $SetMuted -eq "1"
    $session.SetMute($mute, [ref]$eventContext) | Out-Null
  }

  $currentLevel = 0.0
  $currentMuted = $false
  $session.GetMasterVolume([ref]$currentLevel) | Out-Null
  $session.GetMute([ref]$currentMuted) | Out-Null

  (@{ Volume = $currentLevel; Muted = [bool]$currentMuted } | ConvertTo-Json -Compress) | Write-Output
} catch {
  Fail "volume operation failed: $($_.Exception.Message)"
}
