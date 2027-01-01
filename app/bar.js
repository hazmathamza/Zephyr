const $ = (id) => document.getElementById(id);
const input = $("prompt");
const panel = $("bar");
const closeReply = $("close-reply");
let practice = "";
const lastBarButton = () => ($("go").hidden ? $("gear") : $("go"));
const wave = new Wave($("wave"));
closeReply.append(draw("close"));
$("go").append(draw("mic"));
$("stop").append(draw("stop"));
// Redesign helpers. The test harness loads this file alone, so fall back to
// the same defaults when redesign.js was not loaded first.
const assistantName = () =>
  globalThis.Redesign?.normalizeName(prefs?.assistantName) || "Zephyr";
let tickerState = { current: null, completed: null, done: false };
let tickerExit = "";
let tickerTimer;
let pinnedReply = false;
let toastTimer;
function applyAppearance() {
  const root = document.documentElement;
  if (!root?.dataset || !prefs) return;
  const theme =
    prefs.theme === "system"
      ? globalThis.matchMedia?.("(prefers-color-scheme: light)").matches
        ? "light"
        : "dark"
      : prefs.theme || "dark";
  root.dataset.theme = theme;
  root.dataset.accent = prefs.accent || "red";
  root.dataset.transparency = prefs.reduceTransparency ? "reduced" : "";
  root.dataset.contrast = prefs.highContrast ? "more" : "";
  root.dataset.motion = prefs.reduceMotion ? "reduced" : "";
  document.title = assistantName();
}
function tickSound(kind) {
  if (!prefs?.sound || typeof AudioContext === "undefined") return;
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = kind === "done" ? 880 : 620;
    gain.gain.value = 0.03;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.07);
    osc.onended = () => ctx.close();
  } catch {}
}
function showToast(text) {
  const toast = $("toast");
  toast.textContent = text;
  toast.hidden = false;
  toast.classList.remove("toast-in");
  void toast.offsetWidth;
  toast.classList.add("toast-in");
  announce(text);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.add("toast-out");
    setTimeout(() => {
      toast.hidden = true;
      toast.classList.remove("toast-out");
      fit();
    }, 350);
  }, 2000);
  fit();
}

let prefs,
  lesson,
  // What the bar is doing. Only the main process changes it, except for a
  // voice session that is starting here.
  mode = "idle",
  said = "",
  hint = "",
  over = false,
  voice = false,
  audioReady = false,
  busy = false,
  stream,
  context,
  audioTimer,
  doneTimer,
  recordTimer,
  recorder,
  display,
  opening,
  displayVersion = 0,
  version = 0,
  // Whether a page of Settings is open. It takes the bar's place.
  paged = false;
const video = document.createElement("video");
video.muted = true;

// The window is transparent, so it must never be larger than what is drawn.
// Grow it before the bar grows and shrink it after, or the edges are cut off.
let size = { width: 320, height: 42 },
  shrink;
const measure = document.createElement("canvas").getContext("2d");
function wantedWidth() {
  if (!$("sheet").hidden || !$("settings").hidden) return 352;
  // Pointing at the bar shows Settings in the field's room. Growing from the
  // center would move the microphone out from under the pointer.
  if (mode === "idle" && (!hint || input.value)) return 320;
  if (mode === "listening" && !said) return 300;
  const style = getComputedStyle(input);
  measure.font = style.font || style.fontSize + " sans-serif";
  const extra = { listening: 180, paused: 88 + $("carry").offsetWidth };
  return Math.min(
    400,
    Math.max(
      220,
      Math.ceil(measure.measureText(said || hint).width) + (extra[mode] || 118),
    ),
  );
}
function resize(width, height) {
  if (width === size.width && height === size.height) return;
  size = { width, height };
  sky.send("resize", width, height);
}
function fit() {
  setRoom();
  const width = wantedWidth();
  panel.style.width = width + "px";
  const height = panel.offsetHeight;
  if (!height) return;
  resize(Math.max(width, size.width), Math.max(height, size.height));
  clearTimeout(shrink);
  shrink = setTimeout(() => resize(width, panel.offsetHeight || height), 430);
}
new ResizeObserver(fit).observe(panel);
// Moving to a shorter display can leave the panel itself unchanged. Fit
// open pages on a screen change and read the work area when opening one.
function setRoom() {
  const room = Math.max(160, (screen.availHeight || 800) - 24);
  panel.style.setProperty("--room", room + "px");
}
setRoom();
screen.addEventListener?.("change", fit);

function announce(text) {
  if ($("live").textContent !== text) $("live").textContent = text;
}
// Stop and the wave stay in sight while the microphone is on.
function setPaged(open) {
  paged = open;
  panel.classList.toggle("paged", paged && !voice);
}
function refresh() {
  const typed = !!input.value.trim();
  const idle = mode === "idle";
  const running =
    voice || busy || ["listening", "working", "waiting"].includes(mode);
  const recording = mode === "recording";
  panel.classList.toggle(
    "wide",
    idle && (over || typed || !$("settings").hidden),
  );
  panel.classList.toggle("listening", mode === "listening");
  panel.classList.toggle("heard", mode === "listening" && !!said);
  // An input method such as Korean only works in a field that has the
  // keyboard. While typing is possible the field is there, only unseen.
  const unseen = !idle && typable();
  const back = input.hidden;
  panel.classList.toggle("unseen", unseen);
  input.hidden = !idle && !unseen;
  const hasReply = !$("sheet").hidden && $("sheet").dataset.kind === "reply";
  input.placeholder = lesson
    ? lesson.editor
      ? tr("Edit workflow…")
      : tr("Learning · {count}/8", { count: lesson.count })
    : hasReply
      ? tr("Ask a follow-up…")
      : hint ||
        (prefs?.oneWindow
          ? tr("One window only")
          : tr("Ask {name}…", { name: assistantName() }));
  closeReply.hidden = !!lesson || !hasReply || !idle || running;
  closeReply.title = tr("Close");
  closeReply.setAttribute("aria-label", closeReply.title);
  const ticking = ["working", "done", "paused", "waiting"].includes(mode);
  $("words").hidden = idle || ticking;
  $("words").textContent =
    mode === "listening" && !said ? tr("Listening…") : said;
  // Status gets its own row under the prompt, never the prompt's space.
  $("ticker").hidden = !ticking;
  $("ticker-text").textContent = tickerExit || said;
  $("ticker-mark").className =
    "st " + (tickerExit || mode === "done" ? "ok" : "go");
  $("ticker").classList.toggle("ticker-out", !!tickerExit);
  $("ticker").classList.toggle("ticker-in", !tickerExit && ticking);
  $("orb").hidden = mode !== "listening";
  const contextLabel = prefs?.contextLabel || "";
  // The chip yields its room to the status ticker while work runs.
  $("context").hidden = !contextLabel || mode !== "idle";
  $("context").textContent = contextLabel;
  input.setAttribute("aria-label", tr("Ask {name}", { name: assistantName() }));
  applyAppearance();
  $("rec").hidden = !recording;
  $("wave").hidden = mode !== "listening";
  const open = !$("settings").hidden;
  // While somebody speaks, a hint can take its place next to Stop.
  $("gear").hidden = !idle || !!prefs?.wayland || (open && voice);
  setPaged(paged);
  $("gear").replaceChildren(draw(open ? "close" : "menu"));
  $("gear").title = tr(open ? "Close" : "Settings");
  $("gear").setAttribute("aria-label", $("gear").title);
  $("carry").hidden = mode !== "paused";
  $("mark").hidden = true;
  $("mark").className = "st " + (mode === "done" ? "ok" : "go");
  $("stop").hidden = !(running || recording || lesson);
  // Typing works without a microphone. The button then sends what's written.
  const voiceOff =
    !!lesson || prefs?.oneWindow || prefs?.wayland || prefs?.voice === false;
  // No send button: Enter sends. The round button only starts listening,
  // and the hamburger beside it opens Settings.
  $("go").hidden =
    running || recording || ["paused", "done"].includes(mode) || typed
      ? true
      : voiceOff;
  $("go").classList.toggle("mic", true);
  $("go").classList.toggle("stop", false);
  $("go").replaceChildren(draw("mic"));
  $("go").title = tr("Start listening");
  $("go").setAttribute("aria-label", $("go").title);
  if (mode === "listening") wave.start();
  else wave.stop();
  wait();
  // The button that had the keyboard may just have gone.
  const at = document.activeElement;
  if (
    (unseen || (idle && back && !open)) &&
    (!at || at === document.body || at.closest("[hidden]"))
  )
    input.focus();
  fit();
}
function show(next, text = "") {
  clearTimeout(doneTimer);
  const previousMode = mode;
  const previousText = said;
  clearTimeout(tickerTimer);
  tickerExit = "";
  const reduced =
    prefs?.reduceMotion ||
    globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (
    !reduced &&
    previousMode === "working" &&
    ["working", "done", "paused"].includes(next) &&
    previousText &&
    text &&
    previousText !== text
  ) {
    tickerExit = previousText;
    tickerTimer = setTimeout(() => {
      tickerExit = "";
      refresh();
    }, 170);
  }
  clearInterval(recordTimer);
  const reduce = globalThis.Redesign?.tickerReduce;
  if (reduce) {
    if (next === "working" || next === "waiting")
      tickerState = reduce(tickerState, { type: "step", label: text });
    else if (next === "done")
      tickerState = reduce(tickerState, { type: "done", label: text });
    else if (next === "paused")
      tickerState = reduce(tickerState, { type: "paused", label: text });
    else if (next === "idle" || next === "listening")
      tickerState = reduce(tickerState, { type: "reset" });
    if (tickerState.completed && next === "working") tickSound("step");
    if (next === "done") tickSound("done");
  }
  mode = next;
  said = text;
  hint = "";
  if (!["idle", "listening"].includes(next)) closeSheet();
  // A message that is still open has just been read out.
  if (next !== "listening") announce(text);
  else if ($("sheet").dataset.kind !== "notice") announce(tr("Listening"));
  refresh();
}
let updateRequest,
  // The button of a pause that Enter in the empty bar presses.
  carryOn,
  // The buttons of the open message, in order.
  buttons = [],
  // Whether somebody just said the name of one.
  named = false;
function answerUpdate(action = "dismiss") {
  if (updateRequest === undefined) return;
  sky.send("next", action, updateRequest);
  updateRequest = undefined;
}
function closeSheet(force = false) {
  if (!force && pinnedReply && $("sheet").dataset.kind === "reply") return;
  pinnedReply = false;
  answerUpdate();
  carryOn = undefined;
  buttons = [];
  $("sheet").hidden = true;
  $("sheet").dataset.kind = "";
  $("sheet").replaceChildren();
}
function openSheet(kind, ...nodes) {
  // A replacement can arrive without first closing the old sheet.
  answerUpdate();
  carryOn = undefined;
  if (!$("settings").hidden) closeSettings();
  $("sheet").replaceChildren(...nodes.filter(Boolean));
  $("sheet").dataset.kind = kind;
  $("sheet").hidden = false;
  $("sheet").scrollTop = 0;
  refresh();
}

// A closing parenthesis can belong to the address or the sentence around it.
function linkParts(part) {
  if (!part.startsWith("https://")) return part;
  let depth = 0;
  let end = 0;
  for (let i = 0; i < part.length; i++) {
    const c = part[i];
    if (c === "(") depth++;
    if (c === ")") {
      if (!depth) break;
      depth--;
    }
    if (!".,;:!?".includes(c)) end = i + 1;
  }
  return [part.slice(0, end), part.slice(end)];
}
// Replies are data. Only bold, lists and web addresses get any formatting.
function inline(text) {
  return text
    .split(/(\*\*[^*\n]+\*\*|https:\/\/[^\s<>"”\]]+)/)
    .flatMap(linkParts)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("**") && part.endsWith("**") && part.length > 4
        ? h("b", null, part.slice(2, -2))
        : part.startsWith("https://")
          ? h(
              "a",
              {
                role: "link",
                tabindex: "0",
                onclick: () => sky.invoke("openLink", part).catch(fail),
                onkeydown: (e) => e.key === "Enter" && e.currentTarget.click(),
              },
              part,
            )
          : part,
    );
}
// The same marks would only be noise to a screen reader.
const withoutMarks = (text) =>
  text
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/^[^\S\n]*#{1,6}[^\S\n]+/gm, "");
function reply(text) {
  const node = h(".reply", {
    role: "region",
    "aria-label": tr("Answer"),
    tabindex: "0",
    dir: "auto",
    lang: input.lang,
  });
  let list;
  for (const line of text.split("\n")) {
    // Numbers have room for two digits. A year at the start of a line is text.
    const item = /^\s*(?:([-*•])|(\d{1,2})[.)])\s+(.+)/.exec(line);
    if (item) {
      const [, bullet, number, content] = item;
      const kind = bullet ? "ul" : "ol";
      // A blank line or a bullet between two steps starts another list. Count
      // on from the number in the reply, or every step would be number 1.
      if (list?.localName !== kind)
        node.append((list = h(kind, { start: number })));
      list.append(h("li", null, ...inline(content)));
      continue;
    }
    list = null;
    const heading = /^#{1,6}\s+(.+)/.exec(line.trim());
    if (heading) {
      node.append(h("h4", null, ...inline(heading[1])));
      continue;
    }
    const plain = line.trim();
    if (!plain) continue;
    // "Closes: 6 PM" reads as a labelled fact, not a sentence.
    const fact = /^([^:.]{2,32}):\s+(.+)$/.exec(plain);
    if (fact && !plain.includes("**"))
      node.append(h("p.fact", null, h("b", null, fact[1]), ...inline(fact[2])));
    else node.append(h("p", null, ...inline(plain)));
  }
  return node;
}
// Keep the scroll container and unchanged paragraphs while the answer grows.
// Replacing the sheet on each update drops keyboard focus and text selection.
let answerText = "";
function answerTools() {
  const copy = h(
    "button.btn.sec.sm.pill",
    {
      "aria-label": tr("Copy answer"),
      title: tr("Copy answer"),
      onclick: async () => {
        try {
          await navigator.clipboard?.writeText(answerText);
          showToast(tr("Answer copied"));
        } catch {
          showToast(tr("Couldn’t copy the answer"));
        }
      },
    },
    draw("copy"),
  );
  const pin = h(
    "button.btn.sec.sm.pill",
    {
      "aria-label": tr("Pin answer"),
      title: tr("Pin answer"),
      "aria-pressed": String(pinnedReply),
      onclick: (event) => {
        pinnedReply = !pinnedReply;
        event.currentTarget.setAttribute("aria-pressed", String(pinnedReply));
        showToast(tr(pinnedReply ? "Answer pinned" : "Answer unpinned"));
      },
    },
    draw("pin"),
  );
  const follow = h("input.find.followup", {
    placeholder: tr("Ask a follow-up…"),
    "aria-label": tr("Ask a follow-up"),
    autocomplete: "off",
    spellcheck: "false",
    onkeydown: (event) => {
      if (event.key !== "Enter" || !event.currentTarget.value.trim()) return;
      const text = event.currentTarget.value;
      event.currentTarget.value = "";
      closeSheet(true);
      sky.send("command", text);
    },
  });
  // Speaking? The follow-up is spoken too; a text box would just sit there.
  return h("div", null, h(".answer-tools", null, copy, pin));
}
function showReply(text) {
  answerText = text;
  const next = reply(text);
  const current = document.querySelector("#sheet .reply");
  if (!current) return openSheet("reply", next, answerTools());
  const top = current.scrollTop;
  const focused = current.contains(document.activeElement);
  current.lang = next.lang;
  let index = 0;
  for (const child of [...next.children]) {
    const old = current.children[index++];
    if (!old) current.append(child);
    else if (!old.isEqualNode(child)) old.replaceWith(child);
  }
  while (current.children.length > index) current.lastChild.remove();
  if (focused && !current.contains(document.activeElement))
    current.focus({ preventScroll: true });
  current.scrollTop = top;
  refresh();
}
// A problem or a decision. The main process sends the words and names the
// action behind each button. Nothing here can approve anything.
// Office generation gets a checklist card: every step, live state.
// Quick-info custom card: big value, subtitle, fact rows, source.
function clockFace({ h: hour, m: minute, s: second }) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 120 120");
  svg.setAttribute("width", "120");
  svg.setAttribute("height", "120");
  const add = (tag, attrs) => {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.append(node);
    return node;
  };
  add("circle", {
    cx: 60,
    cy: 60,
    r: 56,
    fill: "none",
    stroke: "currentColor",
    "stroke-opacity": 0.15,
    "stroke-width": 1.5,
  });
  for (let i = 0; i < 12; i++) {
    const rad = ((i * 30 - 90) * Math.PI) / 180;
    const inner = i % 3 === 0 ? 44 : 48;
    add("line", {
      x1: 60 + inner * Math.cos(rad),
      y1: 60 + inner * Math.sin(rad),
      x2: 60 + 52 * Math.cos(rad),
      y2: 60 + 52 * Math.sin(rad),
      stroke: "currentColor",
      "stroke-opacity": i % 3 === 0 ? 0.8 : 0.35,
      "stroke-width": i % 3 === 0 ? 2.5 : 1.5,
      "stroke-linecap": "round",
    });
  }
  const hand = (angle, length, width, color) => {
    const rad = ((angle - 90) * Math.PI) / 180;
    add("line", {
      x1: 60,
      y1: 60,
      x2: 60 + length * Math.cos(rad),
      y2: 60 + length * Math.sin(rad),
      stroke: color,
      "stroke-width": width,
      "stroke-linecap": "round",
    });
  };
  hand(((hour % 12) + minute / 60) * 30, 30, 4, "currentColor");
  hand((minute + second / 60) * 6, 44, 2.5, "currentColor");
  hand(second * 6, 48, 1.5, "var(--color-ice)");
  add("circle", { cx: 60, cy: 60, r: 3.5, fill: "var(--color-ice)" });
  const node = h(".clock-face");
  node.append(svg);
  return node;
}
function weatherIcon(kind) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 64 64");
  svg.setAttribute("width", "56");
  svg.setAttribute("height", "56");
  const add = (tag, attrs) => {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.append(node);
  };
  const sun = (cx, cy, r) => {
    add("circle", { cx, cy, r, fill: "#fbbf24" });
    for (let i = 0; i < 8; i++) {
      const rad = (i * Math.PI) / 4;
      add("line", {
        x1: cx + (r + 3) * Math.cos(rad),
        y1: cy + (r + 3) * Math.sin(rad),
        x2: cx + (r + 8) * Math.cos(rad),
        y2: cy + (r + 8) * Math.sin(rad),
        stroke: "#fbbf24",
        "stroke-width": 3,
        "stroke-linecap": "round",
      });
    }
  };
  const cloud = (cx, cy, scale, color) => {
    add("path", {
      d: `M ${cx - 18 * scale} ${cy + 8 * scale} a ${10 * scale} ${10 * scale} 0 0 1 ${2 * scale} ${-19 * scale} a ${13 * scale} ${13 * scale} 0 0 1 ${24 * scale} ${-4 * scale} a ${9 * scale} ${9 * scale} 0 0 1 ${4 * scale} ${17 * scale} z`,
      fill: color,
    });
  };
  if (kind === "sun") sun(32, 32, 12);
  else if (kind === "partly") {
    sun(22, 22, 9);
    cloud(36, 40, 1, "#94a3b8");
  } else if (kind === "cloud") cloud(32, 34, 1.2, "#94a3b8");
  else if (kind === "rain") {
    cloud(32, 26, 1.1, "#94a3b8");
    for (const x of [20, 32, 44])
      add("line", {
        x1: x,
        y1: 44,
        x2: x - 4,
        y2: 54,
        stroke: "currentColor",
        "stroke-width": 3,
        "stroke-linecap": "round",
      });
  } else if (kind === "snow") {
    cloud(32, 26, 1.1, "#cbd5e1");
    for (const x of [20, 32, 44])
      add("circle", { cx: x, cy: 50, r: 3, fill: "#e2e8f0" });
  } else if (kind === "storm") {
    cloud(32, 24, 1.1, "#64748b");
    add("path", {
      d: "M 34 38 L 26 52 L 32 52 L 28 62 L 40 46 L 34 46 L 38 38 Z",
      fill: "#facc15",
    });
  }
  const node = h(".weather-icon");
  node.append(svg);
  return node;
}
function pomodoroRing(fraction) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 120 120");
  svg.setAttribute("width", "110");
  svg.setAttribute("height", "110");
  const add = (tag, attrs) => {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.append(node);
  };
  add("circle", {
    cx: 60,
    cy: 60,
    r: 52,
    fill: "none",
    stroke: "currentColor",
    "stroke-opacity": 0.12,
    "stroke-width": 6,
  });
  const circumference = 2 * Math.PI * 52;
  add("circle", {
    cx: 60,
    cy: 60,
    r: 52,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 6,
    "stroke-linecap": "round",
    "stroke-dasharray": circumference,
    "stroke-dashoffset":
      circumference * (1 - Math.min(1, Math.max(0, fraction))),
    transform: "rotate(-90 60 60)",
  });
  const node = h(".clock-face");
  node.append(svg);
  return node;
}
function showInfo(data) {
  const rows = (data.rows || []).map((row) =>
    h(
      ".info-row",
      null,
      h("span.info-label", null, row.label),
      h("span", null, row.value),
    ),
  );
  openSheet(
    "info",
    h(
      ".info-card." + (data.kind || ""),
      null,
      h(
        ".info-head",
        null,
        h("span.info-title", null, data.title),
        data.source ? h("span.info-source", null, data.source) : null,
      ),
      data.clock ? clockFace(data.clock) : null,
      data.icon ? weatherIcon(data.icon) : null,
      data.ring != null ? pomodoroRing(data.ring) : null,
      data.big ? h(".info-big", null, data.big) : null,
      data.subtitle ? h(".info-sub", null, data.subtitle) : null,
      ...rows,
    ),
  );
}
function showOffice(data) {
  const rows = data.steps.map((step) =>
    h(
      ".office-step." + step.state,
      null,
      h(
        "span.mark",
        null,
        step.state === "done"
          ? "✓"
          : step.state === "failed"
            ? "✕"
            : step.state === "active"
              ? h("span.spin")
              : "·",
      ),
      h("span", null, step.label),
    ),
  );
  openSheet(
    "office",
    h(".office-card", null, h(".office-title", null, data.title), ...rows),
  );
}
function showSystem(data) {
  const toast = $("toast");
  const control =
    data.kind === "level"
      ? h(
          ".sys-control",
          null,
          h("span", null, data.label),
          h(
            "span.track",
            null,
            h("i", {
              style: `width:${Math.max(0, Math.min(100, data.value))}%`,
            }),
          ),
          h("b", null, data.value + "%"),
        )
      : h(
          ".sys-control",
          null,
          h("span", null, data.label),
          h("span.sw", { "aria-hidden": "true" }),
          h("b", null, data.done ? "✓" : data.value ? tr("On") : tr("Off")),
        );
  if (data.kind !== "level" && data.value)
    control.setAttribute?.("aria-checked", "true");
  toast.replaceChildren(control);
  toast.hidden = false;
  clearTimeout(toastTimer);
  if (data.done)
    toastTimer = setTimeout(() => {
      toast.hidden = true;
      fit();
    }, 2600);
  fit();
}
function notice({
  title,
  text,
  left,
  right,
  progress,
  updateRequest: request,
}) {
  const reduce = globalThis.Redesign?.tickerReduce;
  if (reduce)
    tickerState = reduce(tickerState, { type: "error", label: title });
  // The microphone can still be on, for example to name one of the buttons.
  mode = voice ? "listening" : "idle";
  said = "";
  const button = (kind, b) =>
    btn(kind, b.label, () => {
      if (request !== undefined) {
        if (request !== updateRequest) return;
        answerUpdate(b.act);
      }
      closeSheet();
      refresh();
      if (request !== undefined) return;
      if (b.act === "settings") openSettings(b.page, named);
      else if (b.act === "mic") sky.invoke("permissions", "mic").catch(fail);
      else sky.send("next", b.act);
    });
  const both = [left && button("sec", left), right && button("pri", right)];
  openSheet(
    "notice",
    h("b.sh", null, title),
    h("p.sp2", { dir: "auto" }, text),
    progress !== undefined &&
      h(".prog", null, h("i", { style: `width:${progress}%` })),
    (left || right) && two(...both.filter(Boolean)),
  );
  updateRequest = request;
  buttons = both.filter(Boolean);
  if (right?.act === "carry") carryOn = both[1];
  announce(title + ". " + text);
}
// Something to say when the bar has nothing else to show. It never covers a
// reply, a problem or Settings, and never interrupts listening.
let offered,
  closing,
  settled = false;
function offer(data = offered) {
  offered = data;
  if (!data || !settled) return;
  if (lesson || voice || busy || starting !== undefined || mode !== "idle")
    return;
  if (!$("settings").hidden || !$("sheet").hidden || input.value.trim()) return;
  offered = undefined;
  notice(data);
  $("sheet").dataset.kind = "offer";
  closing = data.close;
  if (data.seen) sky.send("next", data.seen);
}
function fail(e) {
  notice({
    title: tr("That didn’t work"),
    text: tr(reason(e)),
    right: { label: tr("OK"), act: "dismiss" },
  });
}
function finish({ kind, text, notice: problem }) {
  clearTimeout(startErrorTimer);
  if (kind === "notice") return notice(problem);
  if (kind === "paused") return show("paused", text);
  if (kind === "missed" && !text) return show(voice ? "listening" : "idle");
  if (kind === "missed" || kind === "note") {
    show("idle");
    hint = text;
    announce(text);
    doneTimer = setTimeout(() => {
      show(voice ? "listening" : "idle");
    }, 5000);
    return refresh();
  }
  if (kind === "reply") {
    show(voice ? "listening" : "idle");
    // Custom cards (info, office checklist) stay; the reply is their summary.
    if (!["info", "office"].includes($("sheet").dataset.kind)) showReply(text);
    return announce(withoutMarks(text));
  }
  show("done", text);
  doneTimer = setTimeout(() => {
    if (mode === "done") show(voice ? "listening" : "idle");
  }, 2000);
}

panel.onmouseenter = () => {
  over = true;
  refresh();
};
panel.onmouseleave = () => {
  over = false;
  refresh();
};
input.oninput = () => {
  typing();
  refresh();
  if (!lesson && !prefs?.wayland && input.value.length === 1) sky.send("warm");
};
$("gear").onfocus = () => {
  over = true;
  refresh();
};
$("gear").onblur = () => {
  over = panel.matches(":hover");
  refresh();
};
function releaseDisplay() {
  displayVersion++;
  lastSample = null;
  pendingFrame?.finish();
  if (recorder?.state === "recording") recorder.stop();
  const current = display;
  display = null;
  opening = null;
  video.srcObject = null;
  frameCanvas.width = 0;
  current?.getTracks().forEach((t) => t.stop());
}
function reset() {
  version++;
  releaseDisplay();
  clearTimeout(audioTimer);
  context?.close();
  context = null;
  handover?.context.close();
  handover = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  earless = false;
  voice = audioReady = busy = waiting = false;
  if (!["idle", "done", "paused"].includes(mode)) show("idle");
  refresh();
}
// Opening Settings ends listening and screen sharing, also when voice is
// still connecting.
function stopListening() {
  if (!voice && starting !== version) return;
  reset();
  sky.send("stop");
}
const microphone = () =>
  navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });
// Reads a microphone in blocks of 20 ms, for as long as it's still wanted.
async function readBlocks(context, source, { receive, failed, wanted }) {
  await context.audioWorklet.addModule("audio.js");
  if (!wanted()) return;
  const processor = new AudioWorkletNode(context, "pcm");
  processor.onprocessorerror = failed;
  processor.port.onmessage = ({ data }) => receive(data);
  context
    .createMediaStreamSource(source)
    .connect(processor)
    .connect(context.destination);
  await context.resume();
}
// The microphone that waits for “Hey Zephyr”, if somebody turned that on. It's
// open only while the bar neither listens nor works. Without a microphone it
// tries again when one is connected.
let ear = null,
  handover = null,
  earless = false;
function wait() {
  if (starting === version) return;
  if (!prefs?.waits) earless = false;
  if (prefs?.waits && !voice && !busy && !lesson && !earless) {
    if (!ear) openEar();
  } else closeEar();
}
function closeEar(mine = ear) {
  if (ear === mine) ear = null;
  mine?.context?.close();
  mine?.stream?.getTracks().forEach((t) => t.stop());
}
async function openEar() {
  const mine = (ear = {});
  const wanted = () => ear === mine || handover === mine;
  function failed() {
    if (ear !== mine) return;
    earless = true;
    closeEar();
  }
  try {
    mine.stream = await microphone();
    if (!wanted()) return closeEar(mine);
    mine.stream.getAudioTracks()[0].onended = failed;
    mine.context = new AudioContext({ sampleRate: 16000 });
    const receive = (data) => wanted() && sky.send("wake", data);
    await readBlocks(mine.context, mine.stream, { receive, failed, wanted });
  } catch {
    failed();
  }
}
// Listening takes the waiting microphone over as it is, or the first words
// after “Hey Zephyr” would be lost while another one opens. Until the first
// sound arrives the new way, it goes on the old one.
function takeOver() {
  if (!ear?.context) return closeEar();
  handover = ear;
  ear = null;
  return handover.stream;
}
navigator.mediaDevices?.addEventListener?.("devicechange", () => {
  // Another one can be the default now.
  earless = false;
  closeEar();
  wait();
});
let silent = false;
async function startVoice(automatic, trialId) {
  const v = version;
  const session = await sky.invoke("voice", automatic, trialId);
  if (v !== version || !session) return;
  voice = true;
  const kept = takeOver();
  show("listening");
  const mic = kept ?? (await microphone().catch(() => null));
  if (v !== version) {
    mic?.getTracks().forEach((t) => t.stop());
    return;
  }
  // No microphone is connected, or the system or another app keeps it. Opening
  // the bar says so once. Later only somebody who asks to speak hears about it.
  if (!mic) {
    const known = automatic && (silent || automatic === "again");
    silent = true;
    sky.send("stop", ...(known ? [] : ["microphone"]));
    return reset();
  }
  silent = false;
  stream = mic;
  function audioFailed() {
    if (v !== version) return;
    sky.send("stop", "microphone");
    // Drop queued audio and release capture before the main process replies.
    reset();
  }
  const track = mic.getAudioTracks()[0];
  if (!track || track.readyState === "ended") return audioFailed();
  track.onended = audioFailed;
  // Even complete silence produces a block every 20 ms. Start the deadline
  // after permission is granted, and avoid scheduling a timer per block.
  let lastBlock = performance.now();
  function checkAudio() {
    if (v !== version) return;
    const remaining = 5000 - (performance.now() - lastBlock);
    if (remaining <= 0) return audioFailed();
    audioTimer = setTimeout(checkAudio, remaining);
  }
  checkAudio();
  const rate = session.rate || 24000;
  context = new AudioContext({ sampleRate: rate });
  function receive(data) {
    if (!voice || v !== version) return;
    if (data?.byteLength !== rate / 25) return audioFailed();
    lastBlock = performance.now();
    handover?.context.close();
    handover = null;
    if (!audioReady) {
      audioReady = true;
      refresh();
    }
    wave.set(loudness(data));
    sky.send("audio", data);
  }
  await readBlocks(context, stream, {
    receive,
    failed: audioFailed,
    wanted: () => v === version,
  });
  if (v === version && session.capture) {
    try {
      await capture();
    } catch (error) {
      // Cancelling one screen request leaves the microphone running. So does a
      // refusal by Windows. A request that needs the screen asks again, and
      // then says what's wrong or gets a single picture.
      if (error !== screenCancelled && error.message !== refused) throw error;
    }
  }
}
$("command").onsubmit = async (e) => {
  e.preventDefault();
  if (input.value.trim()) {
    clearTimeout(startErrorTimer);
    closeSheet(true);
    // Keep a rejected edit in place. Only the main process can end review.
    if (lesson?.editor) sky.send("command", input.value, lesson.editor);
    else {
      sky.send("command", input.value);
      input.value = "";
    }
    refresh();
  } else if (carryOn) carryOn.onclick();
  else if (lesson || prefs?.wayland || prefs?.voice === false) return;
  else if (voice) sky.send("stop");
  else await beginVoice();
};
// A second press while voice is still connecting would open another
// microphone that Stop never releases.
let starting;
// Stop clears the bar before a startup error shows. Only a new message or
// request may replace that error.
let startErrorTimer;
async function beginVoice(automatic = false, trialId) {
  if (lesson || starting === version) return;
  clearTimeout(startErrorTimer);
  if ($("sheet").dataset.kind === "offer") closeSheet();
  const requested = (starting = version);
  try {
    await startVoice(automatic, trialId);
  } catch (e) {
    // Stop can close the AudioContext while addModule is still loading.
    // A cancelled start must never shut down the next recording.
    if (requested !== version) return;
    sky.send("stop");
    // The message on the screen matters more.
    if (automatic !== "again") startErrorTimer = setTimeout(() => fail(e), 60);
  } finally {
    if (starting === requested) starting = undefined;
  }
}
// The bar was just opened. Listen, unless there's something to read first or
// the microphone isn't allowed yet. Opening the bar never asks for that.
let opened = false,
  // From opening until the first words. Typing is still possible then.
  waiting = false;
async function listenOnOpen() {
  if (!opened || !settled) return;
  opened = false;
  if (
    lesson ||
    prefs.oneWindow ||
    !prefs.onboarded ||
    !prefs.configured ||
    !prefs.autoListen
  )
    return;
  if (!["ready", "test"].includes(prefs.permissions.mic)) return;
  if (voice || busy || mode !== "idle" || input.value) return;
  if (!$("settings").hidden || !$("sheet").hidden) return;
  waiting = true;
  await beginVoice(true);
}
// Typing instead of speaking goes into the bar and stops listening. Words that
// were heard are already a request.
const ended = () => ["paused", "done"].includes(mode);
function typable() {
  return (
    $("settings").hidden &&
    (waiting || ended() || (mode === "listening" && !said))
  );
}
function typing() {
  if (!typable()) return;
  const quiet = ended() && !voice;
  if (ended()) show("idle");
  // After a pause the microphone can still be on.
  if (!quiet) {
    reset();
    sky.send("stop");
  }
}
// A key pressed anywhere else in the bar, such as on Stop.
function typeInstead(e) {
  if (e.target === input || !typable()) return;
  if (e.metaKey || e.ctrlKey || e.altKey || [...e.key].length !== 1) return;
  if (e.key === " " && e.target.closest?.("button")) return;
  e.preventDefault();
  typing();
  input.value += e.key;
  refresh();
  input.focus();
}
// A click on the words or the wave leaves the keyboard with the field.
$("command").onmousedown = (e) => {
  if (!panel.classList.contains("unseen") || e.target.closest("button")) return;
  e.preventDefault();
  input.focus();
};
closeReply.onclick = () => {
  if (closeReply.hidden || $("sheet").dataset.kind !== "reply") return;
  closeSheet(true);
  refresh();
  sky.send("hide");
};
$("stop").onclick = () => sky.send("stop");
$("carry").onclick = () => sky.send("next", "carry");
document.onkeydown = (e) => {
  if (e.isComposing) return;
  // Sending clears the prompt and turns Send into the microphone button.
  // A held Enter on either control must not toggle voice.
  if (
    e.key === "Enter" &&
    e.repeat &&
    (e.target === input || e.target === $("go"))
  )
    return e.preventDefault();
  // There is nothing to send while the field can't be seen.
  if (e.key === "Enter" && e.target === input && mode !== "idle") {
    e.preventDefault();
    if (mode === "paused") $("carry").onclick();
    else carryOn?.onclick();
    return;
  }
  // The practice buttons are in a separate window. Cross over only at
  // the ends of the idle bar, leaving the usual Tab order intact inside it.
  if (
    practice &&
    e.key === "Tab" &&
    !e.ctrlKey &&
    !e.altKey &&
    !e.metaKey &&
    mode === "idle" &&
    !voice &&
    !busy &&
    $("settings").hidden &&
    $("sheet").hidden &&
    e.target === (e.shiftKey ? input : lastBarButton())
  ) {
    e.preventDefault();
    return sky.send("next", e.shiftKey ? "practice:last" : "practice");
  }
  if (e.key !== "Escape") return typeInstead(e);
  if (!busy && !voice) return sky.send("hide");
  if (!$("settings").hidden) settingsBack();
  else if (lesson) sky.send("stop");
  else if (!$("sheet").hidden) {
    const { kind } = $("sheet").dataset;
    if (kind === "notice" && updateRequest === undefined)
      sky.send("next", "dismiss");
    if (kind === "offer" && closing) sky.send("next", closing);
    closeSheet(true);
    refresh();
  } else sky.send("hide");
};
const screenCancelled = Error("Cancelled");
const refused =
  "Zephyr couldn’t see the screen. Check screen capture in Windows Settings.";
function capture() {
  if (opening) return opening;
  if (display) return Promise.resolve();
  const v = displayVersion;
  opening = (async () => {
    // Chromium keeps to a frame rate by dropping frames, even the last one
    // before the screen goes still. Then every picture is an old one.
    const s = await navigator.mediaDevices
      .getDisplayMedia({ video: true, audio: false })
      .catch((cause) => {
        // The source can fail even when Windows already allows sharing.
        throw Error(
          prefs?.platform === "win32" && cause?.name === "NotReadableError"
            ? refused
            : "Zephyr couldn’t see the screen.",
          { cause },
        );
      });
    if (v !== displayVersion) {
      s.getTracks().forEach((t) => t.stop());
      throw screenCancelled;
    }
    display = s;
    s.getVideoTracks()[0].onended = () => {
      if (s === display) sky.send("stop");
    };
    video.srcObject = s;
    await video.play();
    if (v !== displayVersion) throw screenCancelled;
    opening = null;
  })().catch((error) => {
    if (v !== displayVersion) throw screenCancelled;
    releaseDisplay();
    throw error;
  });
  return opening;
}
const frameCanvas = document.createElement("canvas");
let lastSample,
  pendingFrame,
  captureEpoch = 0;

// Live samples about once a second. A burst of video frames is a hint
// that the monitor may still be presenting a scroll when the user asks.
function noteSample(track, previous) {
  try {
    if (
      track.getSettings().displaySurface !== "monitor" ||
      track.readyState !== "live" ||
      track.muted
    )
      return;
    const count = video.getVideoPlaybackQuality().totalVideoFrames;
    if (!Number.isSafeInteger(count) || count < 1) return;
    const at = performance.now();
    const elapsed = previous && at - previous.at;
    const moving =
      previous?.track === track &&
      elapsed >= 800 &&
      elapsed <= 1500 &&
      count - previous.count >= 8;
    lastSample = { track, at, count, moving };
  } catch {
    // Missing playback metadata leaves ordinary sampling unchanged.
  }
}

// The first callback can still present the old page. A still desktop
// might never produce another frame, so bound the wait before drawing.
function waitForMonitor(track) {
  const { promise, resolve } = Promise.withResolvers();
  const wait = { track, promise, finish };
  pendingFrame = wait;
  let callback,
    remaining = 2;
  const timer = setTimeout(finish, 120);
  function finish() {
    if (pendingFrame !== wait) return;
    pendingFrame = null;
    clearTimeout(timer);
    try {
      if (callback != null) video.cancelVideoFrameCallback(callback);
    } catch {
      // A track can disappear before the timer fires. Ignore late callbacks.
    }
    resolve();
  }
  function next() {
    if (pendingFrame !== wait) return;
    try {
      callback = video.requestVideoFrameCallback(() =>
        --remaining ? next() : finish(),
      );
    } catch {
      finish();
    }
  }
  next();
  return wait;
}
async function media(kind, arg, fresh = false, windowOnly = false) {
  if (fresh) {
    // Bind every GNOME recording to a new verified source. Leave the voice
    // session and any newer recording alone on failure or cancellation.
    releaseDisplay();
    const current = displayVersion;
    try {
      return await media(kind, arg);
    } finally {
      if (current === displayVersion) releaseDisplay();
    }
  }
  const current = displayVersion,
    epoch = captureEpoch;
  await capture();
  if (current !== displayVersion) throw screenCancelled;
  if (
    windowOnly &&
    display.getVideoTracks()[0]?.getSettings?.().displaySurface !== "window"
  ) {
    releaseDisplay();
    throw Error(
      "Focus the window, open the bar with your shortcut and type “use this window”.",
    );
  }
  const previous = lastSample;
  lastSample = null;
  if (!windowOnly && kind === "frame" && arg === "listening")
    noteSample(display.getVideoTracks()[0], previous);
  if (!windowOnly && kind === "frame" && arg === "request") {
    if (epoch !== captureEpoch) throw screenCancelled;
    let wait = pendingFrame;
    if (
      !wait &&
      previous?.moving &&
      performance.now() - previous.at <= 1500 &&
      previous.track === display.getVideoTracks()[0] &&
      typeof video.requestVideoFrameCallback === "function" &&
      typeof video.cancelVideoFrameCallback === "function"
    )
      wait = waitForMonitor(previous.track);
    if (wait) {
      await wait.promise;
      if (
        current !== displayVersion ||
        epoch !== captureEpoch ||
        display?.getVideoTracks()[0] !== wait.track ||
        wait.track.readyState !== "live" ||
        wait.track.muted
      )
        throw screenCancelled;
    }
  }
  if (kind === "record") {
    const parts = [];
    const blob = await new Promise((resolve, reject) => {
      recorder = new MediaRecorder(display, { mimeType: "video/webm" });
      const current = recorder;
      current.ondataavailable = (e) => parts.push(e.data);
      current.onerror = () => reject(Error("Recording failed"));
      current.onstop = () => resolve(new Blob(parts));
      current.start();
      setTimeout(() => {
        if (current.state === "recording") current.stop();
      }, arg * 1000);
    });
    return blob.arrayBuffer();
  }
  const { videoWidth: w, videoHeight: h } = video;
  if (kind === "zoom") return detailSample(frameCanvas, video, arg);
  if (kind !== "crop")
    return drawScreen(frameCanvas, video, { x: 0, y: 0, width: w, height: h });
  const c = document.createElement("canvas");
  const r = arg;
  c.width = Math.max(1, Math.round((w * r.w) / 1000));
  c.height = Math.max(1, Math.round((h * r.h) / 1000));
  c.getContext("2d").drawImage(
    video,
    (w * r.x) / 1000,
    (h * r.y) / 1000,
    (w * r.w) / 1000,
    (h * r.h) / 1000,
    0,
    0,
    c.width,
    c.height,
  );
  return c.toDataURL();
}
function record(seconds) {
  const started = performance.now();
  const clock = (s) =>
    Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  const tick = () => {
    said = tr("Recording, {now} of {total}", {
      now: clock(
        Math.min(seconds, Math.floor((performance.now() - started) / 1000)),
      ),
      total: clock(seconds),
    });
    refresh();
  };
  show("recording");
  tick();
  announce(said);
  recordTimer = setInterval(tick, 500);
}
sky.on("ui", async (name, data) => {
  if (name === "opened" || name === "focus") playOpen();
  switch (name) {
    case "prefs":
      applyPrefs(data);
      break;
    case "open":
      openSettings(data);
      break;
    case "practice":
      if (!data) {
        if ($("live").textContent === practice) announce("");
        input.removeAttribute("aria-description");
        practice = "";
        break;
      }
      practice = [
        data.title,
        data.text,
        tr("Press Shift+Tab for {button}.", { button: data.button }),
      ].join(" ");
      input.setAttribute("aria-description", practice);
      announce(practice);
      break;
    case "focus":
      if ($("settings").hidden)
        (practice && data === "last" ? lastBarButton() : input).focus();
      break;
    case "opened":
      // Opening the bar again starts something new.
      if (mode === "paused") show("idle");
      opened = true;
      listenOnOpen();
      break;
    case "draft":
      input.value = data;
      refresh();
      break;
    case "lesson":
      if (!data) {
        if (lesson?.editor) input.value = "";
        if ($("sheet").dataset.kind === "reply") closeSheet();
      }
      lesson = data;
      if (lesson?.editor) {
        input.value = lesson.draft;
        input.focus();
      }
      refresh();
      break;
    case "listen":
      if (!voice) beginVoice(false, data);
      // Carry on can arrive before the first transcript, with the mic still on.
      else if (mode === "paused") show("listening");
      break;
    case "again":
      // A problem ended listening. Somebody who types has no need for it.
      if (!voice && !input.value && $("settings").hidden) beginVoice("again");
      break;
    case "press":
      // Somebody said the name of a button.
      if (mode === "paused") $("carry").onclick();
      else {
        named = true;
        buttons[data]?.onclick();
        named = false;
      }
      break;
    case "pages":
      closeSheet();
      openSettings(data, true);
      break;
    case "say":
      say(data);
      break;
    case "review":
      // The question has its own window, right on top of the bar.
      if (data) show("waiting", tr("Waiting for you"));
      else if (mode === "waiting") show(voice ? "listening" : "working");
      break;
    case "toast":
    case "learned":
      showToast(data);
      break;
    case "context":
      prefs = { ...(prefs || {}), contextLabel: data || "" };
      refresh();
      break;
    case "system":
      showSystem(data);
      break;
    case "office":
      showOffice(data);
      break;
    case "info":
      showInfo(data);
      break;
    case "status":
      clearTimeout(startErrorTimer);
      if (mode === "waiting" || mode === "recording") break;
      if (voice) waiting = false;
      show("working", data);
      break;
    case "listening":
      if (voice) show("listening");
      break;
    case "answering": {
      clearTimeout(startErrorTimer);
      // A reply that is still being written.
      mode = "working";
      said = tr("Answering");
      showReply(data);
      break;
    }
    case "partial":
      if (mode === "listening") {
        waiting = false;
        said = data;
        refresh();
      }
      break;
    case "record":
      record(data);
      break;
    case "end":
      finish(data);
      break;
    case "busy":
      busy = data;
      if (!busy && ["working", "recording", "waiting"].includes(mode))
        show(voice ? "listening" : "idle");
      refresh();
      break;
    case "offer":
      // Nothing to offer any more, for example after a rejected update.
      if (!data && $("sheet").dataset.kind === "offer") closeSheet();
      offer(data ?? null);
      break;
    case "update":
      // Progress stays where it is. Closing it doesn't stop the download.
      if ($("sheet").dataset.kind === "update")
        $("sheet").querySelector(".prog i").style.width = data.percent + "%";
      else if (!data.percent) {
        notice({ ...data, progress: 0 });
        $("sheet").dataset.kind = "update";
      }
      break;
    case "reset":
      reset();
      break;
    case "release":
      // A previous task can finish while the microphone is opening.
      releaseDisplay();
      break;
    case "cancel":
      captureEpoch++;
      pendingFrame?.finish();
      // Keep a ready stream for this voice session. A pending open belongs
      // to the cancelled command and must not hold up its replacement.
      if (opening) releaseDisplay();
      else if (recorder?.state === "recording") recorder.stop();
      break;
    case "media":
      try {
        sky.send(
          "result",
          data.id,
          await media(data.kind, data.arg, data.fresh, data.windowOnly),
        );
      } catch (e) {
        sky.send("result", data.id, null, e.message);
      }
  }
});

// Launch splash once per start.
setTimeout(() => {
  try {
    const sheet = $("sheet");
    if (!sheet || !sheet.hidden) return;
    sheet.dataset.kind = "splash";
    sheet.replaceChildren(
      h(
        ".splash",
        null,
        h(
          ".splash-stage",
          null,
          h(
            ".splash-mark",
            null,
            h("i.splash-beam.top"),
            h("i.splash-beam.bot"),
          ),
          h(
            ".splash-word",
            null,
            ..."EPHYR".split("").map((c) => h("span", null, c)),
          ),
        ),
        h(".splash-sub", null, "Ask anything"),
      ),
    );
    sheet.hidden = false;
    refresh();
    setTimeout(() => {
      if (sheet.dataset.kind === "splash") {
        sheet.hidden = true;
        refresh();
      }
    }, 2800);
  } catch {}
}, 400);


const playOpen = () => {
  const bar = $("bar");
  bar.classList.remove("opening");
  void bar.offsetWidth;
  bar.classList.add("opening");
  setTimeout(() => bar.classList.remove("opening"), 1250);
};
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) playOpen();
});
