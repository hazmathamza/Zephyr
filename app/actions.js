// Deterministic action adapters: fixed scripts, verified where possible.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");

function ps(script, timeout = 20000) {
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
                  .filter(Boolean)[0] || "Failed",
              ),
            )
          : resolve(String(stdout).trim()),
    ),
  );
}
const esc = (s) => s.replace(/'/g, "''");

function parseAction(input) {
  if (typeof input !== "string") return null;
  const text = input.trim().replace(/[.!?]+$/, "");
  const lower = text.toLowerCase();
  let m;
  if (
    (m = /^(?:write|note)(?: down)? (.+?) in (?:a )?(?:notepad|note)$/i.exec(
      text,
    )) ||
    (m = /^make a note(?: saying| that says)? (.+)$/i.exec(text))
  )
    return { type: "notepad", text: m[1] };
  if ((m = /^copy (.+?) to (?:the )?clipboard$/i.exec(text)))
    return { type: "clipboard-set", text: m[1] };
  if (/^what'?s (?:in|on) (?:my |the )?clipboard$/.test(lower))
    return { type: "clipboard-get" };
  if (/^(?:take a )?screenshot$/.test(lower)) return { type: "screenshot" };
  if ((m = /^(minimize|maximize|close) (?:this |the )?window$/.exec(lower)))
    return { type: "window", op: m[1] };
  if ((m = /^snap (?:this |the )?window (left|right)$/.exec(lower)))
    return { type: "window", op: `snap-${m[1]}` };
  if (/^(play|pause|resume)(?: music| spotify)?$/.test(lower))
    return { type: "media", op: "playpause" };
  if (/^(next|skip)(?: song| track)?$/.test(lower))
    return { type: "media", op: "next" };
  if (/^(previous|last)(?: song| track)?$/.test(lower))
    return { type: "media", op: "prev" };
  if (/^lock (?:my |the )?(?:pc|computer)$/.test(lower))
    return { type: "lock" };
  if (/^empty (?:the )?recycle bin$/.test(lower)) return { type: "recycle" };
  if (
    (m = /^(?:find|search for) (?:my |the )?(.+?) file$/i.exec(text)) ||
    (m = /^where is (?:my |the )?(.+)$/i.exec(text))
  )
    return { type: "find-file", query: m[1] };
  if (
    (m =
      /^remind me (?:in (\d+) (minutes?|hours?|seconds?) )?(?:to )?(.+)$/i.exec(
        text,
      )) &&
    m[1]
  )
    return { type: "reminder", amount: Number(m[1]), unit: m[2], text: m[3] };
  if ((m = /^(?:set a )?(\d+) (minute|second|hour) timer$/i.exec(text)))
    return { type: "timer", amount: Number(m[1]), unit: m[2] };
  if (/^(?:open )?(?:my )?(?:latest|last) download$/.test(lower))
    return { type: "latest-download" };
  if ((m = /^zip (?:the )?(.+?) folder$/i.exec(text)))
    return { type: "zip", name: m[1] };
  if ((m = /^print (?:my |the )?(.+)$/i.exec(text)))
    return { type: "print", query: m[1] };
  return null;
}

const timers = [];
async function runAction(action, { notify } = {}) {
  switch (action.type) {
    case "notepad": {
      const dir = path.join(os.homedir(), "Documents", "Zephyr");
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `note-${Date.now()}.txt`);
      fs.writeFileSync(file, action.text);
      await ps(`Start-Process notepad.exe '${esc(file)}'`);
      return `Noted and opened in Notepad. Saved to ${file}`;
    }
    case "clipboard-set":
      await ps(`Set-Clipboard -Value '${esc(action.text)}'`);
      return "Copied to clipboard.";
    case "clipboard-get": {
      const out = await ps("Get-Clipboard -Raw");
      return out ? `Clipboard: ${out.slice(0, 500)}` : "Clipboard is empty.";
    }
    case "screenshot": {
      const dir = path.join(os.homedir(), "Pictures", "Zephyr");
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `screenshot-${Date.now()}.png`);
      await ps(`
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$bmp.Save('${esc(file)}')
$g.Dispose(); $bmp.Dispose()`);
      if (!fs.existsSync(file)) throw Error("Screenshot didn't save.");
      return `Screenshot saved to ${file}`;
    }
    case "window": {
      const ops = {
        minimize: "[ZephyrWin]::ShowWindow($h, 6)",
        maximize: "[ZephyrWin]::ShowWindow($h, 3)",
        close: "[ZephyrWin]::PostMessage($h, 0x0010, 0, 0)",
        "snap-left": "[ZephyrWin]::MoveWindow($h, 0, 0, $w/2, $ht, $true)",
        "snap-right": "[ZephyrWin]::MoveWindow($h, $w/2, 0, $w/2, $ht, $true)",
      };
      await ps(`
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class ZephyrWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int ht, bool repaint);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
}
'@
$h = [ZephyrWin]::GetForegroundWindow()
$w = [ZephyrWin]::GetSystemMetrics(0); $ht = [ZephyrWin]::GetSystemMetrics(1)
${ops[action.op]}`);
      return `Window ${action.op.replace("snap-", "snapped ")}.`;
    }
    case "media": {
      const keys = { playpause: 0xb3, next: 0xb0, prev: 0xb1 };
      await ps(`
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class ZephyrKey {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
'@
[ZephyrKey]::keybd_event(${keys[action.op]}, 0, 1, [UIntPtr]::Zero)
[ZephyrKey]::keybd_event(${keys[action.op]}, 0, 3, [UIntPtr]::Zero)`);
      return {
        playpause: "Play/pause sent.",
        next: "Next track.",
        prev: "Previous track.",
      }[action.op];
    }
    case "lock":
      await ps("rundll32.exe user32.dll,LockWorkStation");
      return "Locked.";
    case "recycle":
      await ps("Clear-RecycleBin -Force -ErrorAction SilentlyContinue");
      return "Recycle bin emptied.";
    case "find-file": {
      const roots = ["Documents", "Downloads", "Desktop"]
        .map((d) => path.join(os.homedir(), d))
        .filter((d) => fs.existsSync(d));
      const hits = [];
      const walk = (dir, depth) => {
        if (depth > 3 || hits.length >= 8) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (hits.length >= 8) return;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full, depth + 1);
          else if (
            entry.name.toLowerCase().includes(action.query.toLowerCase())
          )
            hits.push(full);
        }
      };
      roots.forEach((r) => walk(r, 0));
      if (!hits.length)
        return `No file matching "${action.query}" in Documents, Downloads, or Desktop.`;
      return `Found:\n${hits.join("\n")}`;
    }
    case "reminder":
    case "timer": {
      const mult = {
        second: 1000,
        seconds: 1000,
        minute: 60000,
        minutes: 60000,
        hour: 3600000,
        hours: 3600000,
      };
      const ms = action.amount * mult[action.unit.toLowerCase()];
      const label =
        action.type === "timer" ? "Timer done" : `Reminder: ${action.text}`;
      timers.push(setTimeout(() => notify?.(label), ms));
      return `${action.type === "timer" ? "Timer" : "Reminder"} set for ${action.amount} ${action.unit}.`;
    }
    case "latest-download": {
      const dir = path.join(os.homedir(), "Downloads");
      const files = fs
        .readdirSync(dir)
        .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
        .sort((a, b) => b.t - a.t);
      if (!files.length) return "Downloads is empty.";
      await ps(`Start-Process '${esc(path.join(dir, files[0].f))}'`);
      return `Opened ${files[0].f}.`;
    }
    case "zip": {
      const candidates = ["Documents", "Downloads", "Desktop", ""]
        .map((d) => path.join(os.homedir(), d, action.name))
        .filter((d) => fs.existsSync(d) && fs.statSync(d).isDirectory());
      if (!candidates.length)
        throw Error(`Couldn't find a folder named ${action.name}.`);
      const dest = `${candidates[0]}.zip`;
      await ps(
        `Compress-Archive -Path '${esc(candidates[0])}' -DestinationPath '${esc(dest)}' -Force`,
        120000,
      );
      return `Zipped to ${dest}.`;
    }
    case "print": {
      const found = await runAction({ type: "find-file", query: action.query });
      const file = found.split("\n").find((l) => l.includes("\\"));
      if (!file) return found;
      await ps(`Start-Process -FilePath '${esc(file.trim())}' -Verb Print`);
      return `Sent ${path.basename(file.trim())} to the printer.`;
    }
    default:
      throw Error("Unknown action.");
  }
}

module.exports = { parseAction, runAction };
