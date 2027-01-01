// Clipboard history, summarize, now playing, pomodoro, cross-app transfer.
const { execFile } = require("node:child_process");

function parseFeature(input) {
  if (typeof input !== "string") return null;
  const text = input.trim().replace(/[.!?]+$/, "");
  const lower = text.toLowerCase();
  let m;
  if (/^(clipboard history|what did i copy|show clipboard)$/.test(lower))
    return { type: "clipboard-history" };
  if ((m = /^paste clipboard (\d+)$/.exec(lower)))
    return { type: "clipboard-paste", index: Number(m[1]) };
  if (/^summarize (this|that|selection|the selection|it)$/.test(lower))
    return { type: "summarize" };
  if (/^(now playing|what'?s playing|what song is this)$/.test(lower))
    return { type: "now-playing" };
  if (
    (m = /^(?:pomodoro|focus timer)(?: (\d+)(?: minutes?| min)?)?$/.exec(lower))
  )
    return { type: "pomodoro", minutes: Number(m[1] || 25) };
  if (/^(stop|cancel) (pomodoro|focus timer)$/.test(lower))
    return { type: "pomodoro-stop" };
  if (
    /^(make|turn this into) (slides|a presentation) from (this|that|it)$/.test(
      lower,
    ) ||
    /^slides from (this|that)$/.test(lower)
  )
    return { type: "to-slides" };
  if (/^(put|turn) (this|that) (in|into) (excel|a spreadsheet)$/.test(lower))
    return { type: "to-excel" };
  if (/^(put|turn) (this|that) (in|into) (word|a document)$/.test(lower))
    return { type: "to-word" };
  return null;
}

function ps(script) {
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: 15000 },
      (error, stdout) => resolve(error ? "" : String(stdout).trim()),
    );
  });
}

async function nowPlaying() {
  const script = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
$manager = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync().GetAwaiter().GetResult()
$session = $manager.GetCurrentSession()
if (-not $session) { Write-Output "NONE"; exit }
$props = $session.TryGetMediaPropertiesAsync().GetAwaiter().GetResult()
$info = $session.GetPlaybackInfo()
Write-Output "$($props.Title)|$($props.Artist)|$($props.AlbumTitle)|$($info.PlaybackStatus)"`;
  const out = await ps(script);
  if (!out || out === "NONE")
    return {
      kind: "now-playing",
      title: "Now playing",
      big: "Nothing playing",
      subtitle: "No media session found",
      rows: [],
      source: "",
    };
  const [title, artist, album, status] = out.split("|");
  return {
    kind: "now-playing",
    title: "Now playing",
    big: title || "Unknown",
    subtitle: [artist, album].filter(Boolean).join(" — "),
    rows: [
      {
        label: "Status",
        value: status === "Playing" ? "Playing" : status || "",
      },
    ],
    source: "",
  };
}

module.exports = { parseFeature, nowPlaying };
