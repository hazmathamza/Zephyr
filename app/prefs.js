const pages = ["General", "Appearance", "AI and voice", "Memory", "System"];
let prefs = {};
let page = "General";
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
};
async function set(name, value) {
  prefs = (await sky.invoke("set", name, value)) || prefs;
  render();
}
function row(title, sub, control) {
  const r = el("div", "row");
  const left = el("div");
  left.append(el("b", null, title));
  if (sub) left.append(el("p", null, sub));
  r.append(left, control);
  return r;
}
function seg(options, value, fn) {
  const s = el("div", "seg");
  for (const [v, label] of options) {
    const b = el("button", v === value ? "on" : "", label);
    b.onclick = () => fn(v);
    s.append(b);
  }
  return s;
}
function toggle(value, fn) {
  const b = el("button", "sw");
  b.setAttribute("aria-checked", String(!!value));
  b.onclick = () => fn(!value);
  return b;
}
function render() {
  $("title").textContent = page;
  const nav = $("nav");
  nav.replaceChildren();
  for (const p of pages) {
    const b = el("button", p === page ? "on" : "", p);
    b.onclick = () => {
      page = p;
      render();
    };
    nav.append(b);
  }
  const main = $("page");
  main.replaceChildren();
  if (page === "General") {
    main.append(
      row(
        "Show Zephyr in",
        "Tray, taskbar, or both",
        seg(
          [
            ["tray", "Tray"],
            ["taskbar", "Taskbar"],
            ["both", "Both"],
          ],
          prefs.show || "both",
          (v) => set("show", v),
        ),
      ),
      row(
        "Open at login",
        "Start Zephyr with Windows",
        toggle(prefs.startAtLogin, async (v) => {
          prefs = (await sky.invoke("startAtLogin", v)) || prefs;
          render();
        }),
      ),
      row(
        "Voice",
        "Speak and listen",
        toggle(prefs.voice !== false, (v) => set("voice", v)),
      ),
      row(
        "Wake word",
        "Say “Hey Zephyr” to begin",
        toggle(prefs.wake, (v) => {
          if (v && prefs.voice === false) {
            const rows = main.querySelectorAll(".row");
            rows.forEach((r) => {
              if (r.textContent.startsWith("Voice")) {
                r.classList.remove("shake");
                void r.offsetWidth;
                r.classList.add("shake");
              }
            });
            return;
          }
          set("wake", v);
        }),
      ),
    );
  } else if (page === "Appearance") {
    const city = el("input");
    city.type = "text";
    city.placeholder = "City for weather…";
    city.value = prefs.locationCity || "";
    city.onchange = () => set("locationCity", city.value.trim());
    main.append(
      row(
        "Theme",
        "",
        seg(
          [
            ["dark", "Dark"],
            ["light", "Light"],
            ["system", "System"],
          ],
          prefs.theme || "dark",
          (v) => set("theme", v),
        ),
      ),
      row(
        "Accent",
        "ROYGBIV, same grain",
        seg(
          [
            ["red", "Red"],
            ["orange", "Orange"],
            ["yellow", "Yellow"],
            ["green", "Green"],
            ["blue", "Blue"],
            ["indigo", "Indigo"],
            ["violet", "Violet"],
          ],
          prefs.accent || "red",
          (v) => set("accent", v),
        ),
      ),
      row("Location", "Weather and sunrise", city),
      row(
        "Tick and whoosh sounds",
        "A soft tick as steps finish",
        toggle(prefs.sound, (v) => set("sound", v)),
      ),
      row(
        "Reduce motion",
        "",
        toggle(prefs.reduceMotion, (v) => set("reduceMotion", v)),
      ),
      row(
        "High contrast",
        "",
        toggle(prefs.highContrast, (v) => set("highContrast", v)),
      ),
    );
  } else if (page === "AI and voice") {
    const change = el("button", "seg", "");
    const changeBtn = el("button", "on", "Change AI…");
    changeBtn.onclick = () => sky.invoke("openSetup", "ai");
    change.append(changeBtn);
    main.append(
      row(
        "Current AI",
        `${prefs.provider || "Google"} · ${prefs.model || ""}`,
        change,
      ),
      row(
        "Speed",
        "Fast uses more of your plan",
        seg(
          [
            ["", "Normal"],
            ["priority", "Fast"],
          ],
          prefs.speed || "",
          (v) => set("speed", v),
        ),
      ),
      row(
        "Wake word",
        "Say “Hey Zephyr”",
        toggle(prefs.wake, (v) => set("wake", v)),
      ),
      row(
        "Voice",
        "Speak and listen",
        toggle(prefs.voice !== false, (v) => set("voice", v)),
      ),
      (() => {
        const wrap = el("div", "seg");
        const btn = el("button", "on", "Train");
        btn.onclick = async () => {
          btn.textContent = "Say “Hey Zephyr” 5 times…";
          await sky.invoke("trainWake");
          setTimeout(() => { btn.textContent = "Train"; }, 30000);
        };
        wrap.append(btn);
        return row(
          "Wake word training",
          prefs.wakeVariants
            ? "Learned: " + prefs.wakeVariants
            : "Captures what Whisper hears when you say it",
          wrap,
        );
      })(),
    );
  } else if (page === "Memory") {
    const md = el("textarea", "md-editor");
    md.spellcheck = false;
    md.value =
      "# Memory\n\n" +
      (prefs.memoryNotes || []).map((n) => "- " + n.text).join("\n") +
      ((prefs.memoryNotes || []).length ? "\n" : "- \n");
    const saveWrap = el("div", "seg");
    const saveBtn = el("button", "on", "Save memory");
    saveBtn.onclick = async () => {
      const lines = md.value
        .split("\n")
        .map((l) => l.replace(/^\s*[-*]\s+/, "").trim())
        .filter((l) => l && !l.startsWith("#"));
      for (const note of prefs.memoryNotes || [])
        prefs = (await sky.invoke("memoryDelete", note.id)) || prefs;
      for (const line of lines)
        prefs = (await sky.invoke("memoryAdd", line)) || prefs;
      render();
    };
    saveWrap.append(saveBtn);
    main.append(
      row(
        "Memory",
        "Short notes Zephyr can use next time",
        toggle(prefs.memoryEnabled !== false, (v) => set("memoryEnabled", v)),
      ),
      md,
      row("", "Edit like a markdown file — one bullet per note", saveWrap),
    );
  } else {
    main.append(
      el(
        "p",
        "note",
        "Zephyr 0.1.0 · Fork of Opensky (MIT). Your keys and notes stay on this computer.",
      ),
    );
  }
}
$("close").onclick = () => window.close();
(async () => {
  prefs = (await sky.invoke("settings")) || {};
  render();
})();
