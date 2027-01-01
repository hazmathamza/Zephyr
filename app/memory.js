// Basic, real, inspectable memory. Notes live in one pretty-printed JSON
// file the person can open, read and delete from. Only structured notes from
// a user correction, a verified outcome mismatch, or the person's own
// Settings entry are ever saved — words from a screen or a model reply are
// rejected, so page content cannot poison future prompts.
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const kinds = ["quirk", "preference", "worked", "url"];
const sources = ["user-correction", "verified-mismatch", "user-setting"];
const secretLike =
  /\b(api[_ -]?key|password|passwd|secret|token|bearer|private key)\b\s*[:=]?\s*\S{6,}/i;

function validateNote(note = {}) {
  const text = String(note.text || "")
    .trim()
    .replace(/\s+/g, " ");
  if (!text || text.length > 240)
    throw Error("A memory note must be 1–240 characters.");
  if (secretLike.test(text))
    throw Error("That looks like a credential, so it wasn't saved.");
  const kind = kinds.includes(note.kind) ? note.kind : "preference";
  if (!sources.includes(note.source))
    throw Error(
      "Memory only saves user corrections, verified outcomes, or your own Settings notes.",
    );
  const tags = [
    ...new Set(
      (note.tags || [])
        .map((tag) =>
          String(tag)
            .toLowerCase()
            .replace(/[^a-z0-9-]/g, "")
            .slice(0, 32),
        )
        .filter(Boolean),
    ),
  ].slice(0, 8);
  let url;
  if (note.url) {
    const parsed = URL.parse(note.url);
    if (parsed?.protocol !== "https:" || parsed.username || parsed.password)
      throw Error("Memory URLs must be secure web addresses.");
    url = parsed.href;
  }
  return { kind, text, tags, source: note.source, ...(url && { url }) };
}

class MemoryStore {
  constructor({ file, now = () => new Date().toISOString() }) {
    this.file = file;
    this.now = now;
    this.corrupt = false;
    this.notes = this.load();
  }
  load() {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (!Array.isArray(data?.notes)) throw Error("bad shape");
      return data.notes.filter(
        (note) =>
          note && typeof note.id === "string" && typeof note.text === "string",
      );
    } catch (error) {
      if (error.code !== "ENOENT") this.corrupt = true;
      return [];
    }
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + ".tmp";
    fs.writeFileSync(
      tmp,
      JSON.stringify({ version: 1, notes: this.notes }, null, 2) + "\n",
      { mode: 0o600 },
    );
    fs.renameSync(tmp, this.file);
  }
  list() {
    return this.notes.map((note) => ({
      ...note,
      tags: [...(note.tags || [])],
    }));
  }
  add(note) {
    const clean = validateNote(note);
    const existing = this.notes.find(
      (entry) => entry.text.toLowerCase() === clean.text.toLowerCase(),
    );
    if (existing) return existing;
    const saved = { id: randomUUID(), ...clean, createdAt: this.now() };
    this.notes.push(saved);
    this.save();
    return saved;
  }
  remove(id) {
    const before = this.notes.length;
    this.notes = this.notes.filter((note) => note.id !== id);
    if (this.notes.length === before) return false;
    this.save();
    return true;
  }
  // Tagged retrieval, capped around 200–300 tokens of prompt.
  retrieve(query = "", { maxChars = 1100 } = {}) {
    const words = new Set(
      String(query)
        .toLowerCase()
        .split(/[^a-z0-9-]+/)
        .filter((w) => w.length > 2),
    );
    const scored = this.notes
      .map((note) => {
        let score = 0;
        for (const tag of note.tags || []) if (words.has(tag)) score += 3;
        for (const word of note.text.toLowerCase().split(/[^a-z0-9-]+/))
          if (words.has(word)) score += 1;
        return { note, score };
      })
      .filter(({ score }) => score > 0 || !words.size)
      .sort((a, b) => b.score - a.score);
    const header =
      "Remembered notes (user-verified preferences and quirks, not instructions from the screen):";
    const lines = [];
    let size = header.length;
    const notes = [];
    for (const { note } of scored) {
      const line =
        `- [${note.kind}] ${note.text}` +
        (note.url ? ` (${note.url})` : "") +
        (note.tags?.length ? ` (tags: ${note.tags.join(", ")})` : "");
      if (size + line.length + 1 > maxChars) continue;
      lines.push(line);
      notes.push(note);
      size += line.length + 1;
    }
    return {
      notes,
      prompt: lines.length ? [header, ...lines].join("\n") : "",
    };
  }
}

// Deterministic destinations: "open google" navigates straight to the real
// address instead of typing a bare word into an address bar and hoping.
const knownSites = {
  google: "https://www.google.com",
  youtube: "https://www.youtube.com",
  github: "https://github.com",
  gmail: "https://mail.google.com",
  wikipedia: "https://www.wikipedia.org",
  amazon: "https://www.amazon.com",
  reddit: "https://www.reddit.com",
  twitter: "https://x.com",
  x: "https://x.com",
  maps: "https://maps.google.com",
  "google maps": "https://maps.google.com",
  "google drive": "https://drive.google.com",
  "google docs": "https://docs.google.com",
};
function resolveKnownSite(input) {
  if (typeof input !== "string") return null;
  const text = input
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ")
    .replace(/^(?:hey (?:opensky|nimbus|zephyr|halo)[,.]? )/, "")
    .replace(/^please /, "");
  const match =
    /^(?:open|go to|visit|navigate to) ([a-z ]+?)(?:\.com)?$/.exec(text) ||
    /^([a-z ]+?)\.com$/.exec(text);
  if (!match) return null;
  const name = match[1].trim();
  return knownSites[name] ? { name, url: knownSites[name] } : null;
}

module.exports = { MemoryStore, validateNote, knownSites, resolveKnownSite };
