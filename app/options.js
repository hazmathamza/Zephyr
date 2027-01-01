const { languageCode } = require("./languages");
const { pointerMode } = require("./input-guard");
const { NAMES } = require("./redesign");

// Settings apply one at a time, as soon as someone changes them. Each has its
// own check, so a window can't store anything else.
const flag = (value) => typeof value === "boolean";
const options = {
  voice: flag,
  autoListen: flag,
  wake: flag,
  localVoice: flag,
  slow: flag,
  shareControls: flag,
  oneWindow: flag,
  automaticUpdates: flag,
  reviewMode: (value) => ["matters", "all", "never"].includes(value),
  speed: (value) => ["", "priority", "ultrafast"].includes(value),
  pointerMode: (value) => value === pointerMode(value),
  language: (value) =>
    typeof value === "string" && languageCode(value) === value,
  preferences: (value) => typeof value === "string" && value.length <= 3000,
  show: (value) => ["bar", "dock", "both"].includes(value),
  setupStep: (value) =>
    typeof value === "string" && /^[a-z]{1,20}$/.test(value),
  assistantName: (value) => NAMES.includes(value),
  theme: (value) => ["dark", "light", "system"].includes(value),
  accent: (value) =>
    ["red", "orange", "yellow", "green", "blue", "indigo", "violet"].includes(
      value,
    ),
  locationCity: (value) => typeof value === "string" && value.length <= 80,
  wakeVariants: (value) => typeof value === "string" && value.length <= 200,
  reduceTransparency: flag,
  highContrast: flag,
  reduceMotion: flag,
  sound: flag,
  memoryEnabled: flag,
};
function setOption(config, name, value) {
  if (!Object.hasOwn(options, name) || !options[name](value))
    throw Error("That setting couldn’t be changed.");
  const next = { ...config, [name]: value };
  // This is their own choice now, so an update leaves it alone.
  if (name === "reviewMode") next.asksLess = true;
  return next;
}
module.exports = { setOption };
