// Pure state for Hamza's redesign: the assistant's name and the one-step
// ticker. Loaded by the bar as a plain script and required by tests/main.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Redesign = api;
})(typeof self !== "undefined" ? self : this, function () {
  const NAMES = ["Zephyr"];
  const normalizeName = () => "Zephyr";
  const wakePhrase = (value) => "Hey " + normalizeName(value);
  const askPlaceholder = (value) => "Ask " + normalizeName(value) + "…";
  const showInLabel = (value) => "Show " + normalizeName(value) + " in";

  // One step on screen at a time. A new real step first completes the old
  // one (the bar animates it up/out with a check), then takes its place.
  // Terminal states replace the current step the same way. Duplicate labels
  // in a row are one step, so a chatty status source cannot flicker it.
  function tickerReduce(state, event) {
    const current = state || { current: null, completed: null, done: false };
    if (!event || event.type === "reset")
      return { current: null, completed: null, done: false };
    if (event.type === "step") {
      const label = String(event.label || "").trim();
      if (!label || current.current?.label === label) return current;
      return {
        current: { label, kind: event.kind || "working" },
        completed: current.current
          ? { ...current.current, kind: "done" }
          : current.completed,
        done: false,
      };
    }
    if (["done", "error", "paused"].includes(event.type)) {
      const label = String(event.label || "").trim();
      return {
        current: label ? { label, kind: event.type } : current.current,
        completed:
          current.current && current.current.label !== label
            ? { ...current.current, kind: "done" }
            : current.completed,
        done: true,
      };
    }
    return current;
  }

  const appearanceDefaults = {
    theme: "dark",
    accent: "red",
    reduceTransparency: false,
    highContrast: false,
    reduceMotion: false,
    sound: false,
  };
  function normalizeAppearance(value = {}) {
    return {
      theme: ["dark", "light", "system"].includes(value.theme)
        ? value.theme
        : appearanceDefaults.theme,
      accent: [
        "red",
        "orange",
        "yellow",
        "green",
        "blue",
        "indigo",
        "violet",
        "sky",
        "amber",
      ].includes(value.accent)
        ? value.accent
        : appearanceDefaults.accent,
      reduceTransparency: !!value.reduceTransparency,
      highContrast: !!value.highContrast,
      reduceMotion: !!value.reduceMotion,
      sound: !!value.sound,
    };
  }

  return {
    NAMES,
    normalizeName,
    wakePhrase,
    askPlaceholder,
    showInLabel,
    tickerReduce,
    appearanceDefaults,
    normalizeAppearance,
  };
});
