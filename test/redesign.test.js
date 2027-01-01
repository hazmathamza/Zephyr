const test = require("node:test");
const assert = require("node:assert/strict");
const {
  NAMES,
  normalizeName,
  wakePhrase,
  askPlaceholder,
  showInLabel,
  tickerReduce,
  normalizeAppearance,
} = require("../app/redesign");
const { setOption } = require("../app/options");

test("the name picker is exactly Opensky plus three alternatives", () => {
  assert.deepEqual(NAMES, ["Opensky", "Nimbus", "Zephyr", "Halo"]);
  assert.equal(normalizeName("Nimbus"), "Nimbus");
  assert.equal(normalizeName("Alex"), "Opensky");
  assert.equal(normalizeName(undefined), "Opensky");
  assert.equal(wakePhrase("Zephyr"), "Hey Zephyr");
  assert.equal(askPlaceholder("Halo"), "Ask Halo…");
  assert.equal(showInLabel("Nimbus"), "Show Nimbus in");
});

test("settings validators accept only the redesign choices", () => {
  assert.equal(setOption({}, "assistantName", "Halo").assistantName, "Halo");
  assert.throws(() => setOption({}, "assistantName", "Bob"));
  assert.equal(setOption({}, "theme", "light").theme, "light");
  assert.throws(() => setOption({}, "theme", "purple"));
  assert.equal(setOption({}, "accent", "amber").accent, "amber");
  assert.throws(() => setOption({}, "accent", "violet"));
  for (const flag of [
    "reduceTransparency",
    "highContrast",
    "reduceMotion",
    "sound",
    "memoryEnabled",
  ]) {
    assert.equal(setOption({}, flag, true)[flag], true);
    assert.throws(() => setOption({}, flag, "yes"));
  }
});

test("appearance defaults are dark, sky, quiet and still", () => {
  assert.deepEqual(normalizeAppearance(), {
    theme: "dark",
    accent: "sky",
    reduceTransparency: false,
    highContrast: false,
    reduceMotion: false,
    sound: false,
  });
  assert.equal(normalizeAppearance({ theme: "neon" }).theme, "dark");
  assert.equal(normalizeAppearance({ accent: "amber" }).accent, "amber");
});

test("ticker shows one step and completes the previous one", () => {
  let state = tickerReduce(null, { type: "step", label: "Opening Chrome" });
  assert.equal(state.current.label, "Opening Chrome");
  assert.equal(state.completed, null);
  state = tickerReduce(state, { type: "step", label: "Opening Chrome" });
  assert.equal(state.completed, null, "duplicates do not flicker");
  state = tickerReduce(state, { type: "step", label: "Typing" });
  assert.equal(state.current.label, "Typing");
  assert.deepEqual(state.completed, { label: "Opening Chrome", kind: "done" });
  state = tickerReduce(state, { type: "done", label: "Done" });
  assert.deepEqual(state.current, { label: "Done", kind: "done" });
  assert.equal(state.completed.label, "Typing");
  assert.equal(state.done, true);
  state = tickerReduce(state, { type: "reset" });
  assert.equal(state.current, null);
});

test("ticker terminal states keep their kind", () => {
  for (const kind of ["error", "paused"]) {
    const state = tickerReduce(
      tickerReduce(null, { type: "step", label: "Clicking" }),
      { type: kind, label: "Paused. You took over." },
    );
    assert.equal(state.current.kind, kind);
    assert.equal(state.completed.kind, "done");
  }
});
