// Muse bridge: lets Hamza's Muse forward a simple task to this app over
// the tailnet and get the final result back. Token required, binds the
// Tailscale address when present (never a public interface), one task at a
// time, and approvals still happen on this screen — the bridge cannot
// approve anything.
const http = require("node:http");
const os = require("node:os");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const PORT = 9877;

function tailscaleAddress(interfaces = os.networkInterfaces()) {
  for (const list of Object.values(interfaces))
    for (const entry of list || [])
      if (entry.family === "IPv4" && entry.address.startsWith("100."))
        return entry.address;
  return "127.0.0.1";
}

function loadToken(directory) {
  const file = path.join(directory, "bridge-token.txt");
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing.length >= 32) return existing;
  } catch {}
  const token = crypto.randomBytes(24).toString("hex");
  fs.writeFileSync(file, token + "\n", { mode: 0o600 });
  return token;
}

function createBridge({ token, runTask, log = console.log }) {
  let pending = null;
  const server = http.createServer((req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.headers["x-bridge-token"] !== token)
      return send(401, { ok: false, error: "bad token" });
    if (req.method === "GET" && req.url === "/health")
      return send(200, { ok: true, busy: !!pending });
    if (req.method !== "POST" || req.url !== "/task")
      return send(404, { ok: false, error: "not found" });
    if (pending) return send(409, { ok: false, error: "busy" });
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 8192) req.destroy();
    });
    req.on("end", () => {
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return send(400, { ok: false, error: "bad json" });
      }
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text || text.length > 2000)
        return send(400, { ok: false, error: "bad text" });
      const timeout = Math.min(
        Math.max(Number(body.timeout) || 120000, 5000),
        600000,
      );
      pending = { resolve: null };
      const done = new Promise((resolve) => (pending.resolve = resolve));
      const timer = setTimeout(
        () => finish({ kind: "timeout", text: "No result in time." }),
        timeout,
      );
      function finish(result) {
        if (!pending) return;
        pending = null;
        clearTimeout(timer);
        send(200, { ok: result.kind !== "timeout", ...result });
      }
      pending.finish = finish;
      log("[bridge] task:", text);
      try {
        runTask(text);
      } catch (error) {
        finish({ kind: "error", text: String(error?.message || error) });
      }
      void done;
    });
  });
  return {
    server,
    // Called from end(): the first final result settles the forwarded task.
    settle(kind, text) {
      if (!pending?.finish) return;
      if (["reply", "done", "note", "paused", "notice"].includes(kind))
        pending.finish({ kind, text: typeof text === "string" ? text : "" });
    },
    listen() {
      const host = tailscaleAddress();
      server.listen(PORT, host, () =>
        log(`[bridge] listening on ${host}:${PORT}`),
      );
      server.on("error", (error) => log("[bridge] error:", error.message));
      return host;
    },
  };
}

module.exports = { createBridge, loadToken, tailscaleAddress, PORT };
