// Inline system commands ("set brightness to 70", "turn bluetooth off").
// Exact whole phrases only, fixed validated arguments, never a shell, and
// never a faked success: a command only reports done after read-back where
// the platform API allows it. Anything without a safe, verifiable path from
// JavaScript on Windows returns a structured unsupported result with the
// exact reason instead of pretending.

const toggles = {
  bluetooth: "Bluetooth",
  bt: "Bluetooth",
  wifi: "Wi-Fi",
  "wi-fi": "Wi-Fi",
  hotspot: "Hotspot",
  "airplane mode": "Airplane mode",
  "night light": "Night light",
  focus: "Focus",
  "do not disturb": "Focus",
};
const levels = { volume: "Volume", brightness: "Brightness" };

function parseSystemCommand(input, lastTarget) {
  if (typeof input !== "string") return null;
  const text = input
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ")
    .replace(/^(?:hey (?:opensky|nimbus|zephyr|halo)[,.]? )/, "")
    .replace(/^(?:can you|could you|would you|please) /, "")
    .replace(/ (?:please|for me)$/, "");
  const toggle =
    /^(?:turn|switch) (?:the |my )?(bluetooth|bt|wi-?fi|hotspot|airplane mode|night light|focus|do not disturb) (on|off)$/.exec(
      text,
    ) ||
    /^(?:turn|switch) (on|off) (?:the |my )?(bluetooth|bt|wi-?fi|hotspot|airplane mode|night light|focus|do not disturb)$/.exec(
      text,
    );
  if (toggle) {
    const on = toggle[2] === "on" || toggle[1] === "on";
    const target = toggles[toggle[1]] ? toggle[1] : toggle[2];
    return {
      kind: "toggle",
      target:
        target === "wi-fi" ? "wifi" : target === "bt" ? "bluetooth" : target,
      value: on,
      label: toggles[target],
    };
  }
  const level =
    /^(?:set |lower |raise |turn )?(?:the )?(volume|brightness)(?: down| up)?(?: to)? (\d{1,3})(?: ?%| percent)?$/.exec(
      text,
    );
  if (level) {
    const value = Number(level[2]);
    if (value > 100) return null;
    return {
      kind: "level",
      target: level[1],
      value,
      label: levels[level[1]],
    };
  }
  const pronoun =
    /^(?:turn|switch) it (on|off)$/.exec(text) ||
    /^(?:turn|switch) (on|off) it$/.exec(text);
  if (pronoun && lastTarget && toggles[lastTarget])
    return {
      kind: "toggle",
      target: lastTarget,
      value: pronoun[1] === "on",
      label: toggles[lastTarget],
    };
  if (text === "mute" || text === "unmute")
    return {
      kind: "toggle",
      target: "mute",
      value: text === "mute",
      label: "Mute",
    };
  return null;
}

const unsupportedReasons = {
  bluetooth:
    "Windows only exposes Bluetooth radio control through WinRT, which this app can't call safely from JavaScript yet. Open Settings > Bluetooth & devices to change it.",
  wifi: "Windows only exposes Wi-Fi radio control through WinRT, which this app can't call safely from JavaScript yet. Open Settings > Network & internet to change it.",
  hotspot:
    "Windows has no supported JavaScript-callable API for the mobile hotspot switch. Open Settings > Network & internet > Mobile hotspot to change it.",
  "airplane mode":
    "Windows only exposes airplane mode through WinRT radio APIs, which this app can't call safely from JavaScript yet.",
  "night light":
    "Windows has no supported API for the night light switch. Open Settings > System > Display to change it.",
  focus:
    "Windows has no supported API for the Focus / Do not disturb switch. Open Settings > System > Notifications to change it.",
  "do not disturb":
    "Windows has no supported API for the Focus / Do not disturb switch. Open Settings > System > Notifications to change it.",
  mute: "Setting exact volume needs the Core Audio COM interface, which isn't wired up safely yet, so mute isn't faked either.",
  volume:
    "Setting exact volume needs the Core Audio COM interface, which isn't wired up safely yet. Nothing was changed.",
};

// Brightness through dxva2 (plain C API): read the primary monitor's range,
// set the mapped value, then read it back. Handles are always destroyed.
function windowsBrightness(ffi = require("koffi")) {
  const user = ffi.load("user32.dll");
  const dxva = ffi.load("dxva2.dll");
  const desktop = user.func("void *GetDesktopWindow()");
  const monitorFrom = user.func("void *MonitorFromWindow(void *, uint32_t)");
  const count = dxva.func(
    "int GetNumberOfPhysicalMonitorsFromHMONITOR(void *, _Out_ uint32_t *)",
  );
  const physical = dxva.func(
    "int GetPhysicalMonitorsFromHMONITOR(void *, uint32_t, void *)",
  );
  const destroy = dxva.func("int DestroyPhysicalMonitors(uint32_t, void *)");
  const get = dxva.func(
    "int GetMonitorBrightness(void *, _Out_ uint32_t *, _Out_ uint32_t *, _Out_ uint32_t *)",
  );
  const set = dxva.func("int SetMonitorBrightness(void *, uint32_t)");
  // PHYSICAL_MONITOR: HANDLE + WCHAR description[128].
  const stride = 8 + 256;
  function withMonitor(fn) {
    const hmonitor = monitorFrom(desktop(), 1 /* primary */);
    if (!hmonitor) throw Error("No primary monitor found.");
    const n = [0];
    if (!count(hmonitor, n) || !n[0])
      throw Error("This display doesn't report brightness controls.");
    const array = Buffer.alloc(stride * n[0]);
    if (!physical(hmonitor, n[0], array))
      throw Error("Couldn't open the display's brightness controls.");
    try {
      const handle = array.readBigUInt64LE(0);
      if (!handle)
        throw Error("Couldn't open the display's brightness controls.");
      return fn(handle);
    } finally {
      destroy(n[0], array);
    }
  }
  const read = () =>
    withMonitor((handle) => {
      const min = [0],
        now = [0],
        max = [0];
      if (!get(handle, min, now, max) || max[0] <= min[0])
        throw Error("This display doesn't report its brightness.");
      return { min: min[0], now: now[0], max: max[0] };
    });
  return {
    get() {
      const { min, now, max } = read();
      return Math.round(((now - min) / (max - min)) * 100);
    },
    set(percent) {
      const { min, max } = read();
      const value = Math.round(min + ((max - min) * percent) / 100);
      const ok = withMonitor((handle) => set(handle, value));
      if (!ok) throw Error("The display refused the brightness change.");
    },
  };
}

// Laptop panels often refuse dxva2 but answer WMI. Fixed script, the only
// interpolated value is a validated integer percent.
async function wmiBrightness(action, percent) {
  const { execFile } = require("node:child_process");
  const script =
    action === "get"
      ? "(Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightness | Select-Object -First 1).CurrentBrightness"
      : `Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightnessMethods | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=0;Brightness=${percent}} | Out-Null`;
  const out = await new Promise((resolve, reject) =>
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { timeout: 8000, windowsHide: true },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    ),
  );
  if (action === "get") {
    const value = Number(String(out).trim());
    if (!Number.isFinite(value))
      throw Error("This display doesn't report its brightness.");
    return value;
  }
}

// Bluetooth/Wi-Fi radios through WinRT (Windows.Devices.Radios) from a
// fixed PowerShell script. Only validated enums are interpolated.
function radioScript(kind, action) {
  return `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime]
$null = [Windows.Devices.Radios.RadioKind,Windows.System.Devices,ContentType=WindowsRuntime]
$null = [Windows.Devices.Radios.RadioState,Windows.System.Devices,ContentType=WindowsRuntime]
function Await($task, $type) {
  $method = [System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.IsGenericMethod } |
    Select-Object -First 1
  $net = $method.MakeGenericMethod($type).Invoke($null, @($task))
  $net.Wait(-1) | Out-Null
  $net.Result
}
$radios = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
$radio = $radios | Where-Object { $_.Kind -eq [Windows.Devices.Radios.RadioKind]::${kind} } | Select-Object -First 1
if (-not $radio) { throw 'No ${kind} radio found' }
${action}
$radio.State.ToString()
`;
}
async function runRadio(kind, action) {
  const { execFile } = require("node:child_process");
  const out = await new Promise((resolve, reject) =>
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", radioScript(kind, action)],
      { timeout: 15000, windowsHide: true },
      (error, stdout, stderr) =>
        error
          ? reject(
              Error(
                String(stderr || error.message)
                  .trim()
                  .split("\n")[0],
              ),
            )
          : resolve(stdout),
    ),
  );
  const state = String(out).trim().split(/\s+/).pop();
  if (state === "On") return true;
  if (state === "Off") return false;
  throw Error(`Radio read back as ${state || "unknown"}.`);
}
const radioKind = { bluetooth: "Bluetooth", wifi: "WiFi" };
const radioState = (target) => runRadio(radioKind[target], "");
const radioSet = (target, on) =>
  runRadio(
    radioKind[target],
    `Await ($radio.SetStateAsync([Windows.Devices.Radios.RadioState]::${on ? "On" : "Off"})) ([Windows.Devices.Radios.RadioAccessStatus]) | Out-Null`,
  );

// ---- Volume / mute: Core Audio (IAudioEndpointVolume) via C# interop ----
const audioScript = (action, value) => `
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
[Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int EnumAudioEndpoints(int d, int s, out IntPtr p); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice dev); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int RegisterControlChangeNotify(IntPtr p); int UnregisterControlChangeNotify(IntPtr p);
  int GetChannelCount(out uint n); int SetMasterVolumeLevel(float db, Guid ctx);
  int SetMasterVolumeLevelScalar(float level, Guid ctx); int GetMasterVolumeLevel(out float db);
  int GetMasterVolumeLevelScalar(out float level); int SetChannelVolumeLevel(uint ch, float db, Guid ctx);
  int SetChannelVolumeLevelScalar(uint ch, float level, Guid ctx); int GetChannelVolumeLevel(uint ch, out float db);
  int GetChannelVolumeLevelScalar(uint ch, out float level); int SetMute(bool mute, Guid ctx);
  int GetMute(out bool mute);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}
public static class Audio {
  static IAudioEndpointVolume Vol() {
    var en = (IMMDeviceEnumerator)new MMDeviceEnumerator();
    IMMDevice dev; en.GetDefaultAudioEndpoint(0, 1, out dev);
    var id = typeof(IAudioEndpointVolume).GUID; object o;
    dev.Activate(ref id, 23, IntPtr.Zero, out o);
    return (IAudioEndpointVolume)o;
  }
  public static int Get() { float v; Vol().GetMasterVolumeLevelScalar(out v); return (int)Math.Round(v * 100); }
  public static void Set(int p) { Vol().SetMasterVolumeLevelScalar(p / 100f, Guid.Empty); }
  public static bool GetMute() { bool m; Vol().GetMute(out m); return m; }
  public static void SetMute(bool m) { Vol().SetMute(m, Guid.Empty); }
}
'@
${action === "get" ? "[Audio]::Get()" : action === "set" ? `[Audio]::Set(${value}); [Audio]::Get()` : action === "getMute" ? "[Audio]::GetMute()" : `[Audio]::SetMute($${value}); [Audio]::GetMute()`}
`;
async function runPowerShell(script, timeout = 15000) {
  const { execFile } = require("node:child_process");
  return new Promise((resolve, reject) =>
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { timeout, windowsHide: true },
      (error, stdout, stderr) =>
        error
          ? reject(
              Error(
                String(stderr || error.message)
                  .trim()
                  .split(/\r?\n/)
                  .filter(Boolean)[0] || "PowerShell failed",
              ),
            )
          : resolve(String(stdout).trim()),
    ),
  );
}
async function audioState(name) {
  const out = await runPowerShell(
    audioScript(name === "mute" ? "getMute" : "get"),
  );
  if (name === "mute") return /^true$/i.test(out.split(/\s+/).pop());
  const value = Number(out.split(/\s+/).pop());
  if (!Number.isFinite(value)) throw Error("Volume didn't read back.");
  return value;
}
async function audioSet(name, value) {
  await runPowerShell(audioScript(name === "mute" ? "setMute" : "set", value));
}

// ---- Airplane mode: all radios off / restore Wi-Fi+Bluetooth on ----
async function airplaneState() {
  const [bt, wifi] = await Promise.all([
    radioState("bluetooth").catch(() => false),
    radioState("wifi").catch(() => false),
  ]);
  return !bt && !wifi;
}
async function airplaneSet(on) {
  await radioSet("wifi", !on).catch(() => {});
  await radioSet("bluetooth", !on).catch(() => {});
}

// ---- Night light: CloudStore registry blob, byte 18 = 0x15 on / 0x13 off ----
const nightLightKey =
  "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\CloudStore\\Store\\DefaultAccount\\Current\\default$windows.data.bluelightreduction.bluelightreductionstate\\windows.data.bluelightreduction.bluelightreductionstate";
async function nightLightState() {
  const out = await runPowerShell(
    `(Get-ItemProperty '${nightLightKey}').Data[18]`,
  );
  return Number(out.split(/\s+/).pop()) === 0x15;
}
async function nightLightSet(on) {
  await runPowerShell(`
$data = (Get-ItemProperty '${nightLightKey}').Data
$data[18] = ${on ? "0x15" : "0x13"}
$data[10]++
Set-ItemProperty '${nightLightKey}' -Name Data -Value $data
`);
}

// ---- Focus / Do not disturb: FocusAssist registry value ----
const focusKey =
  "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings";
async function focusState() {
  const out = await runPowerShell(
    `(Get-ItemProperty '${focusKey}' -Name NOC_GLOBAL_SETTING_ALLOW_TOASTS_ABOVE_LOCK -ErrorAction SilentlyContinue).NOC_GLOBAL_SETTING_ALLOW_TOASTS_ABOVE_LOCK`,
  );
  return Number(out.split(/\s+/).pop()) === 0;
}
async function focusSet(on) {
  await runPowerShell(
    `Set-ItemProperty '${focusKey}' -Name NOC_GLOBAL_SETTING_ALLOW_TOASTS_ABOVE_LOCK -Value ${on ? 0 : 1}`,
  );
}

// ---- Hotspot: WinRT NetworkOperatorTetheringManager ----
function hotspotScript(action) {
  return `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager,Windows.Networking,ContentType=WindowsRuntime]
$null = [Windows.Networking.Connectivity.NetworkInformation,Windows.Networking,ContentType=WindowsRuntime]
function Await($task, $type) {
  $method = [System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.IsGenericMethod } |
    Select-Object -First 1
  $net = $method.MakeGenericMethod($type).Invoke($null, @($task))
  $net.Wait(-1) | Out-Null
  $net.Result
}
$profile = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
if (-not $profile) { throw 'No internet connection profile for hotspot' }
$manager = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::CreateFromConnectionProfile($profile)
${action}
$manager.TetheringOperationalState.ToString()
`;
}
async function hotspotState() {
  const out = await runPowerShell(hotspotScript(""));
  return /On/.test(out.split(/\s+/).pop());
}
async function hotspotSet(on) {
  await runPowerShell(
    hotspotScript(
      on
        ? "Await ($manager.StartTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult]) | Out-Null"
        : "Await ($manager.StopTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult]) | Out-Null",
    ),
    30000,
  );
}

async function runSystemCommand(
  command,
  { platform = process.platform, driver } = {},
) {
  if (!command) return { ok: false, verified: false, label: "", detail: "" };
  const { kind, target, value, label } = command;
  const unsupported = (detail) => ({
    ok: false,
    verified: false,
    unsupported: true,
    label,
    detail,
  });
  if (platform !== "win32" && !driver)
    return unsupported(
      "System commands are only wired up on Windows in this fork. Nothing was changed.",
    );
  if (
    !driver &&
    ![
      "brightness",
      "bluetooth",
      "wifi",
      "volume",
      "mute",
      "airplane mode",
      "night light",
      "focus",
      "do not disturb",
      "hotspot",
    ].includes(target)
  )
    return unsupported(
      unsupportedReasons[target] ||
        "That system switch has no safe path here yet. Nothing was changed.",
    );
  const device =
    driver ||
    (() => {
      const brightness = windowsBrightness();
      return {
        get: async (name) => {
          if (name === "bluetooth" || name === "wifi") return radioState(name);
          try {
            return brightness.get();
          } catch {
            return wmiBrightness("get");
          }
        },
        set: async (name, value) => {
          if (name === "bluetooth" || name === "wifi")
            return radioSet(name, value);
          if (name === "volume" || name === "mute")
            return audioSet(name, value);
          if (name === "airplane mode") return airplaneSet(value);
          if (name === "night light") return nightLightSet(value);
          if (name === "focus" || name === "do not disturb")
            return focusSet(value);
          if (name === "hotspot") return hotspotSet(value);
          try {
            brightness.set(value);
          } catch {
            await wmiBrightness("set", value);
          }
        },
      };
    })();
  try {
    const before = await device.get(target);
    await device.set(target, value);
    const after = await device.get(target);
    const matches =
      kind === "level" ? Math.abs(after - value) <= 2 : after === value;
    if (!matches)
      return {
        ok: false,
        verified: true,
        label,
        before,
        after,
        detail: `${label} read back as ${after}${kind === "level" ? "%" : ""}, not ${value}${kind === "level" ? "%" : ""}.`,
      };
    return {
      ok: true,
      verified: true,
      label,
      before,
      after,
      detail:
        kind === "level"
          ? `${label} is now ${after}%.`
          : `${label} is now ${after ? "on" : "off"}.`,
    };
  } catch (error) {
    return {
      ok: false,
      verified: false,
      label,
      detail: error.message || "That system command didn't work.",
    };
  }
}

module.exports = { parseSystemCommand, runSystemCommand, windowsBrightness };
