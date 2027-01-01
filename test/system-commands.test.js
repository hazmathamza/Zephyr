const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseSystemCommand,
  runSystemCommand,
} = require("../app/system-commands");

test("system commands parse only exact whole phrases", () => {
  assert.deepEqual(parseSystemCommand("Turn Bluetooth off"), {
    kind: "toggle",
    target: "bluetooth",
    value: false,
    label: "Bluetooth",
  });
  assert.equal(parseSystemCommand("turn on wi-fi").target, "wifi");
  assert.equal(parseSystemCommand("Hey Nimbus, set volume to 40").value, 40);
  assert.equal(parseSystemCommand("brightness 70%").value, 70);
  assert.equal(parseSystemCommand("set brightness to 101"), null);
  assert.equal(parseSystemCommand("don't turn bluetooth off"), null);
  assert.equal(parseSystemCommand("turn bluetooth off and open chrome"), null);
  assert.equal(parseSystemCommand("what is the volume"), null);
  assert.equal(parseSystemCommand("set volume to loud"), null);
  assert.equal(parseSystemCommand(""), null);
});

test("brightness-style levels verify by read-back", async () => {
  let level = 30;
  const driver = {
    get: () => level,
    set: (_target, value) => {
      level = value;
    },
  };
  const result = await runSystemCommand(
    parseSystemCommand("set brightness to 70"),
    { platform: "win32", driver },
  );
  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  assert.equal(result.before, 30);
  assert.equal(result.after, 70);
});

test("a read-back mismatch is reported, never faked", async () => {
  const driver = { get: () => 30, set: () => {} };
  const result = await runSystemCommand(
    parseSystemCommand("set brightness to 70"),
    { platform: "win32", driver },
  );
  assert.equal(result.ok, false);
  assert.match(result.detail, /read back as 30%/);
});

test("toggles without a safe Windows path are stubbed with a reason", async () => {
  for (const phrase of [
    "turn bluetooth off",
    "turn wifi on",
    "turn hotspot on",
    "turn airplane mode on",
    "turn night light on",
    "turn focus off",
    "set volume to 40",
  ]) {
    const result = await runSystemCommand(parseSystemCommand(phrase), {
      platform: "win32",
    });
    assert.equal(result.ok, false, phrase);
    assert.equal(result.unsupported, true, phrase);
    assert.ok(result.detail.length > 20, phrase);
  }
});

test("non-Windows is unsupported, not faked", async () => {
  const result = await runSystemCommand(
    parseSystemCommand("set brightness to 70"),
    { platform: "linux" },
  );
  assert.equal(result.ok, false);
  assert.equal(result.unsupported, true);
});
