// Google Calendar + Gmail, read-only, OAuth loopback with PKCE.
// Client ID/secret come from Settings (user's own Google Cloud project);
// tokens live in userData/google-tokens.json, never logged.
const fs = require("node:fs");
const http = require("node:http");
const crypto = require("node:crypto");
const path = require("node:path");

const SCOPES = [
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/gmail.readonly",
].join(" ");

function tokenFile(userData) {
  return path.join(userData, "google-tokens.json");
}
function loadTokens(userData) {
  try {
    return JSON.parse(fs.readFileSync(tokenFile(userData), "utf8"));
  } catch {
    return null;
  }
}
function saveTokens(userData, tokens) {
  fs.writeFileSync(tokenFile(userData), JSON.stringify(tokens), {
    mode: 0o600,
  });
}

async function connectGoogle({
  userData,
  clientId,
  clientSecret,
  openExternal,
}) {
  if (!clientId || !clientSecret)
    throw Error("Add your Google client ID and secret in Settings first.");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto
    .createHash("sha256")
    .update(verifier)
    .digest("base64url");
  let redirectUri;
  const code = await new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const authCode = url.searchParams.get("code");
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<h2>Zephyr connected. You can close this tab.</h2>");
      server.close();
      authCode
        ? resolve(authCode)
        : reject(Error("Google sign-in was cancelled."));
    });
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      redirectUri = `http://127.0.0.1:${port}`;
      const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      auth.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: SCOPES,
        code_challenge: challenge,
        code_challenge_method: "S256",
        access_type: "offline",
        prompt: "consent",
      }).toString();
      openExternal(auth.toString());
    });
    setTimeout(() => {
      server.close();
      reject(Error("Google sign-in timed out."));
    }, 180000);
  });
  const tokens = await exchange({
    code,
    verifier,
    clientId,
    clientSecret,
    redirectUri,
  });
  saveTokens(userData, tokens);
  return tokens;
}

async function exchange({
  code,
  verifier,
  clientId,
  clientSecret,
  redirectUri,
}) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
  });
  const data = await res.json();
  if (!res.ok)
    throw Error(data.error_description || "Google token exchange failed.");
  return { ...data, expires_at: Date.now() + data.expires_in * 1000 };
}

async function accessToken({ userData, clientId, clientSecret }) {
  let tokens = loadTokens(userData);
  if (!tokens)
    throw Error("Google isn't connected yet. Connect it in Settings.");
  if (tokens.expires_at > Date.now() + 60000) return tokens.access_token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: tokens.refresh_token,
      grant_type: "refresh_token",
    }),
  });
  const data = await res.json();
  if (!res.ok) throw Error("Google session expired. Reconnect in Settings.");
  tokens = {
    ...tokens,
    ...data,
    expires_at: Date.now() + data.expires_in * 1000,
  };
  saveTokens(userData, tokens);
  return tokens.access_token;
}

async function googleGet(url, auth) {
  const token = await accessToken(auth);
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error?.message || "Google request failed.");
  return data;
}

async function calendarCard(auth, text) {
  const now = new Date();
  const lower = (text || "").toLowerCase();
  const months = {
    jan: 0,
    feb: 1,
    mar: 2,
    apr: 3,
    may: 4,
    jun: 5,
    jul: 6,
    aug: 7,
    sep: 8,
    oct: 9,
    nov: 10,
    dec: 11,
  };
  const dateMatch =
    /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?/.exec(
      lower,
    ) || /(\d{1,2})\/(\d{1,2})/.exec(lower);
  let start;
  if (dateMatch && months[dateMatch[1]] != null) {
    start = new Date(
      now.getFullYear(),
      months[dateMatch[1]],
      Number(dateMatch[2]),
    );
    if (start < new Date(now.getFullYear(), now.getMonth(), now.getDate()))
      start.setFullYear(now.getFullYear() + 1);
  } else if (dateMatch) {
    start = new Date(
      now.getFullYear(),
      Number(dateMatch[1]) - 1,
      Number(dateMatch[2]),
    );
  } else {
    const offset = /tomorrow/.test(lower) ? 1 : 0;
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  }
  const dayOffset = Math.round(
    (start - new Date(now.getFullYear(), now.getMonth(), now.getDate())) /
      86400000,
  );
  const end = new Date(start.getTime() + 86400000);
  const params = new URLSearchParams({
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "20",
  });
  const data = await googleGet(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`,
    auth,
  );
  const events = data.items || [];
  const fmt = (e) =>
    e.start.dateTime
      ? new Date(e.start.dateTime).toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
        })
      : "All day";
  const hourMatch = /at (\d{1,2})(?::(\d{2}))?\s*(am|pm)?/.exec(lower);
  let big = events.length ? `${events.length} events` : "Nothing scheduled";
  let subtitle =
    dayOffset === 0
      ? "Today"
      : dayOffset === 1
        ? "Tomorrow"
        : start.toLocaleDateString([], {
            weekday: "long",
            month: "long",
            day: "numeric",
          });
  if (hourMatch) {
    let hour = Number(hourMatch[1]);
    if (hourMatch[3] === "pm" && hour < 12) hour += 12;
    const at = new Date(start);
    at.setHours(hour, Number(hourMatch[2] || 0));
    const hit = events.find(
      (e) =>
        e.start.dateTime &&
        new Date(e.start.dateTime) <= at &&
        new Date(e.end.dateTime) > at,
    );
    big = hit ? hit.summary : "Free";
    subtitle =
      `${subtitle} at ${hourMatch[1]}${hourMatch[3] || ""}`.toUpperCase();
  }
  return {
    kind: "calendar",
    title: "Calendar",
    big,
    subtitle,
    rows: events.map((e) => ({
      label: fmt(e),
      value: e.summary || "(no title)",
    })),
    source: "Google Calendar",
  };
}

async function emailCard(auth) {
  const list = await googleGet(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=5&labelIds=UNREAD",
    auth,
  );
  const messages = list.messages || [];
  const rows = [];
  for (const { id } of messages.slice(0, 5)) {
    const msg = await googleGet(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
      auth,
    );
    const headers = Object.fromEntries(
      (msg.payload?.headers || []).map((h) => [h.name, h.value]),
    );
    rows.push({
      label: (headers.From || "").replace(/<.*>/, "").trim(),
      value: headers.Subject || "(no subject)",
    });
  }
  return {
    kind: "email",
    title: "Unread email",
    big: String(list.resultSizeEstimate ?? messages.length),
    subtitle: messages.length ? "Latest unread" : "Inbox zero",
    rows,
    source: "Gmail",
  };
}

module.exports = { connectGoogle, calendarCard, emailCard, loadTokens };
