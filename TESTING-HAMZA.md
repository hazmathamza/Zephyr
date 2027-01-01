# Testing Hamza's Opensky fork on Windows

This is a local fork of Opensky 0.9.22 (MIT, upstream `saadkamal/opensky`).
Nothing here was pushed or published. Automatic updates are disabled in this
build so a stock Opensky release cannot overwrite it.

## Run it from a copied folder

Prerequisites:

- Windows 10/11
- Node.js 24 (check with `node --version`; the repo requires >= 22.13, and
  the maintainers use Node 24)
- Your existing Opensky install can stay installed; quit it first so the
  shortcut/tray do not fight this copy (right-click tray icon → Quit).

Steps (PowerShell, inside the copied `opensky-fork` folder):

```powershell
node scripts/check-lockfile.js
npm ci --ignore-scripts
npm start
```

Notes:

- `--ignore-scripts` is deliberate: no install hooks run.
- First launch may ask for microphone/screen access and your AI key again,
  because a source run uses its own app data folder. Your Gemini key from
  stock Opensky is **not** copied automatically. Do not paste keys into chat.
- If `npm start` fails, copy the exact terminal error back — do not delete
  `node_modules` and retry blindly.

## Test checklist (mapped to features)

Bar and ticker:

- [ ] Bar is a deep command palette, no footer, hamburger (3 lines) opens
      Settings, there is no send button, Enter sends a typed request.
- [ ] Context chip shows the app you came from (e.g. Chrome, Notepad).
- [ ] Listening shows a sky-blue orb + waveform + "Listening…" (no purple).
- [ ] While working, only one step shows at a time; a finished step gets a
      checkmark and slides up/out, the next slides in. Stop is visible and
      works mid-task.
- [ ] Done / paused / error use the same slide language.

Answer and approval:

- [ ] An answer card has copy and pin buttons plus a follow-up field.
      Copy actually copies; a pinned answer stays until you close/unpin it.
- [ ] Approval is a rectangle pill with two small separate Approve/Decline
      pills, in its own window (not inside the bar). Decline and Stop both
      prevent the action. Voice "Allow <number>" still works if it did before.

Settings, name, appearance:

- [ ] Settings sections collapse/expand. Parity rows still read correctly:
      Your AI (Google, Gemini 4 Live), Voice (Heard by Google), Ask before,
      Access, Shortcut (Ctrl Space), Show ___ in (Tray/Taskbar/Both),
      Open at login, More / Version 0.9.22.
- [ ] Name picker has exactly Opensky (default), Nimbus, Zephyr, Halo.
      Pick Nimbus: bar placeholder, "Show Nimbus in", wake phrase text,
      cursor tag and tray/menu should rename. Say "Hey Nimbus" if wake is on.
- [ ] Appearance: Dark/Light/System and Sky/Amber accent apply immediately.
      Sound tick is off by default; turn it on and finish a step.
- [ ] Accessibility: reduce transparency / high contrast / reduce motion
      each visibly apply.

Cursor, numbers, pointing:

- [ ] The agent cursor is a smaller deep+sky name tag; clicks pulse, typing
      shows a keyboard glyph, thinking dims it.
- [ ] "Bring up numbers" (and "Hey <name>, bring up numbers") shows deep
      chips with sky numbers; "click 6" still goes through approval rules.
- [ ] Pointing draws a sky outline around the target.

System commands (inline, no panel):

- [ ] "Set brightness to 70" shows an animated slider in the bar, then a
      checkmark, and the display actually changes (read-back verified).
      Laptop/internal displays usually work; some external monitors refuse
      dxva2 brightness — that should produce an honest error, not fake success.
- [ ] "Set volume to 40", "turn bluetooth off", wifi/hotspot/airplane/
      night light/focus: these are **stubbed on purpose** with an exact
      reason in the bar (no safe verifiable JS API yet). Nothing changes and
      nothing claims success. This is expected, not a bug.

Memory and known sites:

- [ ] Settings → Memory: add a note, see it listed, delete it. The notes
      file path is shown; open it and confirm it is readable JSON.
- [ ] Type "remember that I use metric units" → "Learned" toast, note saved.
- [ ] "Open google" navigates straight to google.com (never types bare
      "google" into the address bar). "Search google for cats" is **not**
      treated as a known-site command.
- [ ] Memory notes are never learned from screen/model text automatically;
      only your corrections, verified mismatches, or Settings entries.

Gemini batching:

- [ ] A multi-step typed task (e.g. open Notepad, type a line) should take
      fewer round trips than stock. Approval/guard behavior must be
      unchanged: risky clicks still ask/truncate exactly as before.

Fork safety:

- [ ] Settings → More → Updates says automatic updates are off in this fork.
      There is no "Check now" that downloads stock Opensky.

## Known untested / Windows-only risks

- This build was **not** run on Windows during development. Your PC test is
  ground truth; nothing here is "Windows-verified" until you confirm it.
- Brightness uses dxva2 `Get/SetMonitorBrightness` via koffi. It is a plain
  C API with handle cleanup and read-back, but external monitors, docks and
  some laptop panels may refuse or report odd ranges.
- Volume exact-set and the radio/focus/night-light toggles are stubbed
  (see above) rather than half-working.
- Wake-word renaming relies on Whisper hearing the new name; "Hey Nimbus"
  may need a couple of tries. "Hey Opensky" no longer wakes it after rename.
- Light theme is a token swap, not a separately art-directed design; check
  contrast on your monitor, especially supporting text. The bar, Settings,
  tray menu, approval window and overlay follow theme/accent; the first-run
  setup window still uses stock Opensky naming/appearance.
- The context chip reads the foreground app name only (no window title).

## Verification done before handoff

- Prettier check passed on the final tree.
- The Electron smoke suite passed under Xvfb on Linux
  (`ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a npm run smoke`; the sandbox flag
  was only needed because the development VM runs as root).
- The Node test suite was run excluding `test/proxy.test.js` and
  `test/setup.test.js`, which hang/fail in this Linux VM on untouched code
  (proxy promise never settles; on-device model download disk-space check).
  See the handoff summary for exact counts.
- None of that is Windows verification. Brightness, wake-word renaming,
  cursor tip geometry, context chip and tray behavior still need your PC.

## Revert to stock

1. Quit this fork (tray → Quit, or close the bar and end the Electron
   process from the terminal with Ctrl+C).
2. Delete the copied `opensky-fork` folder if you want it gone. Its app data
   (settings/memory) lives in the source-run user-data folder, separate from
   your installed Opensky.
3. Relaunch your installed stock Opensky 0.9.22. Nothing in this fork
   modified it, and its auto-update was never triggered by this build.
