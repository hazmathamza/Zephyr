<p align="center">
  <img src="assets/zephyr.svg" width="120" alt="Zephyr">
</p>

<h1 align="center">Zephyr</h1>

<p align="center"><strong>Your computer, by voice. Ask anything.</strong></p>

<p align="center">
  A free, open-source AI desktop agent for Windows. Press <kbd>Ctrl</kbd>+<kbd>Space</kbd> or say
  <strong>“Hey Zephyr”</strong> — it opens apps, clicks, types, answers, and gets things done.
</p>

<p align="center">
  <a href="https://github.com/hazmathamza/Zephyr/releases"><img alt="Download" src="https://img.shields.io/github/v/release/hazmathamza/Zephyr?color=e11d48&label=download"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-e11d48"></a>
</p>

<p align="center">
  <img src="docs/screenshots/bar.png" width="420" alt="Zephyr bar">
</p>
<p align="center">
  <img src="docs/screenshots/weather.png" width="300" alt="Weather card">
  <img src="docs/screenshots/settings.png" width="520" alt="Settings">
</p>
<p align="center">
  <img src="docs/screenshots/setup.png" width="640" alt="First-run setup">
</p>

## What it does

- **Voice + text bar** — Ctrl+Space or “Hey Zephyr”, with wake-word training if it mishears you
- **Instant answers, no browser** — weather, calendar, email, time anywhere, conversions, definitions, headlines, stocks, prayer times, and more, as styled cards
- **System control** — Bluetooth, Wi-Fi, volume, brightness, night light, focus, hotspot, airplane mode, with animated switches and read-back verification
- **Office generation** — “Make a presentation about lemons” builds a designed deck with photos; spreadsheets and documents too, editable by voice
- **Calculator, notes, clipboard history, reminders, screenshots, window snapping, media controls**
- **Memory** — short notes it can use next time, editable as a markdown file in Settings
- **Your AI, your keys** — Gemini, ChatGPT, OpenRouter, or local models. Keys stay on your computer
- **ROYGBIV accents** over a near-black grain theme, full settings window, first-run setup

## Download

Grab the latest `Zephyr-*-Setup.exe` from [Releases](https://github.com/hazmathamza/Zephyr/releases).
Unsigned for now, so Windows SmartScreen will warn: **More info → Run anyway**.

## Get a free Gemini API key

Zephyr uses your own AI key. Gemini's free tier works well:

1. Go to [Google AI Studio](https://aistudio.google.com/apikey) and sign in with Google.
2. Click **Create API key** (create a new project if asked).
3. Copy the key.
4. Open Zephyr, choose **Gemini** in setup, and paste the key there.

Keep the key private — never share it or commit it to GitHub. Free-tier limits apply; Zephyr's local commands (weather, calculator, toggles) don't use the key at all.

## Build from source

```powershell
git clone https://github.com/hazmathamza/Zephyr.git
cd Zephyr
npm ci --ignore-scripts
npm start
```

Node ≥ 22.13. Package with `npx electron-builder --win nsis` (needs `vendor/whisper` + `vendor/llama`).

## Privacy

No telemetry. Wake-word listening is local (Whisper on your machine) and keeps nothing.
Your API keys, Google tokens, and memory notes stay in your user folder.

## Credit

Zephyr is a fork of [Opensky](https://github.com/saadkamal/opensky) by Saad Kamal and contributors, MIT licensed. See [LICENSE](LICENSE).
