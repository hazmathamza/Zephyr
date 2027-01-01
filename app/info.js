// Quick-info adapters: deterministic API/local answers, no browser, no model.
// Location: settings override > IP geolocation (cached) > fallback.
let homeCache = null;
let homeOverride = null;
function setHomeLocation(loc) {
  homeOverride = loc;
  homeCache = null;
}
async function home() {
  if (homeOverride) return homeOverride;
  if (homeCache) return homeCache;
  try {
    const data = await getJson("https://ipapi.co/json/");
    if (data.latitude && data.longitude) {
      homeCache = {
        name: data.city || "Your location",
        lat: data.latitude,
        lon: data.longitude,
      };
      return homeCache;
    }
  } catch {}
  homeCache = { name: "Ellicott City", lat: 39.2673, lon: -76.7983 };
  return homeCache;
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw Error(`Request failed (${res.status})`);
  return res.json();
}

const weatherCodes = {
  0: "Clear",
  1: "Mostly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  71: "Light snow",
  73: "Snow",
  75: "Heavy snow",
  80: "Showers",
  81: "Showers",
  82: "Heavy showers",
  95: "Thunderstorm",
  96: "Thunderstorm",
  99: "Thunderstorm",
};

async function geocode(place) {
  if (!place) return home();
  const data = await getJson(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1`,
  );
  const hit = data.results?.[0];
  if (!hit) throw Error(`Couldn't find ${place}.`);
  return { name: hit.name, lat: hit.latitude, lon: hit.longitude };
}

async function weather(place, when) {
  const loc = await geocode(place);
  const data = await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}` +
      `&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m` +
      `&hourly=temperature_2m,precipitation_probability,weather_code` +
      `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset` +
      `&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto&forecast_days=3`,
  );
  const cur = data.current;
  const rows = [];
  if (when?.hour != null) {
    const dayOffset = when.tomorrow ? 1 : 0;
    const target = new Date();
    target.setDate(target.getDate() + dayOffset);
    const stamp = `${target.toISOString().slice(0, 10)}T${String(when.hour).padStart(2, "0")}:00`;
    const i = data.hourly.time.findIndex((t) => t.startsWith(stamp));
    if (i >= 0)
      rows.push({
        label: `${when.tomorrow ? "Tomorrow" : "Today"} ${when.label}`,
        value: `${Math.round(data.hourly.temperature_2m[i])}°F · ${weatherCodes[data.hourly.weather_code[i]] || ""} · ${data.hourly.precipitation_probability[i] ?? 0}% precip`,
      });
  }
  rows.push(
    { label: "Feels like", value: `${Math.round(cur.apparent_temperature)}°F` },
    { label: "Wind", value: `${Math.round(cur.wind_speed_10m)} mph` },
    { label: "Humidity", value: `${cur.relative_humidity_2m}%` },
    {
      label: "Today",
      value: `${Math.round(data.daily.temperature_2m_min[0])}–${Math.round(data.daily.temperature_2m_max[0])}°F · ${data.daily.precipitation_probability_max[0] ?? 0}% precip`,
    },
    {
      label: "Tomorrow",
      value: `${Math.round(data.daily.temperature_2m_min[1])}–${Math.round(data.daily.temperature_2m_max[1])}°F · ${data.daily.precipitation_probability_max[1] ?? 0}% precip`,
    },
  );
  const askedRow = when?.hour != null ? rows[0] : null;
  return {
    kind: "weather",
    title: loc.name,
    big: askedRow
      ? askedRow.value.split(" · ")[0]
      : `${Math.round(cur.temperature_2m)}°F`,
    subtitle: askedRow
      ? `${askedRow.label} · ${askedRow.value.split(" · ").slice(1).join(" · ")}`
      : weatherCodes[cur.weather_code] || "Current conditions",
    rows,
    source: "Open-Meteo",
    icon:
      cur.weather_code === 0 || cur.weather_code === 1
        ? "sun"
        : cur.weather_code === 2
          ? "partly"
          : cur.weather_code === 3 ||
              cur.weather_code === 45 ||
              cur.weather_code === 48
            ? "cloud"
            : cur.weather_code >= 71 && cur.weather_code <= 77
              ? "snow"
              : cur.weather_code >= 95
                ? "storm"
                : "rain",
  };
}

function parseInfo(input) {
  if (typeof input !== "string") return null;
  const text = input.trim().replace(/[.!?]+$/, "");
  const lower = text.toLowerCase();
  let m;
  if (
    /^(?:what'?s the |how'?s the )?weather\b/.test(lower) ||
    /^is it (?:going to )?(rain|snow)/.test(lower)
  ) {
    const place =
      /(?:weather|rain|snow)(?: like)? in ([a-z .'-]+?)(?: at | tomorrow|$)/i.exec(
        text,
      )?.[1];
    const hourMatch = /at (\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(lower);
    let when = null;
    if (hourMatch) {
      let hour = Number(hourMatch[1]);
      if (hourMatch[3] === "pm" && hour < 12) hour += 12;
      if (hourMatch[3] === "am" && hour === 12) hour = 0;
      when = {
        hour,
        label: `${hourMatch[1]}${hourMatch[3] || ""}`.toUpperCase(),
        tomorrow: /tomorrow/.test(lower),
      };
    } else if (/tomorrow/.test(lower)) when = { tomorrow: true };
    return { type: "weather", place, when };
  }
  if ((m = /^(?:what time is it|time)(?: in ([a-z .'-]+))?$/i.exec(text)))
    return { type: "time", place: m[1] };
  if ((m = /^how many days (?:until|till) (.+)$/i.exec(text)))
    return { type: "days-until", what: m[1] };
  if (
    (m = /^convert ([\d.]+)\s*([a-z°]+) to ([a-z°]+)$/i.exec(text)) ||
    (m = /^([\d.]+)\s*([a-z°]+) in ([a-z°]+)$/i.exec(text))
  )
    return {
      type: "convert",
      value: Number(m[1]),
      from: m[2].toLowerCase(),
      to: m[3].toLowerCase(),
    };
  if (
    ((m = /^(?:define|definition of|what does) (.+?)(?: mean)?$/i.exec(text)) &&
      lower.startsWith("defin")) ||
    /^what does .+ mean$/i.test(text)
  )
    return {
      type: "define",
      word: (
        m?.[1] || text.replace(/^what does /i, "").replace(/ mean$/i, "")
      ).trim(),
    };
  if ((m = /^(?:who|what) is ([a-z0-9 .'-]+)$/i.exec(text)))
    return { type: "wiki", topic: m[1] };
  if (/sunrise|sunset/.test(lower)) return { type: "sun" };
  if (/moon phase/.test(lower)) return { type: "moon" };
  if (/^(?:top )?(?:news|headlines)/.test(lower)) return { type: "news" };
  if (
    (m = /^(?:price of|how much is) ([a-z0-9 .'-]+?)(?: stock)?$/i.exec(text))
  )
    return { type: "price", symbol: m[1] };
  if ((m = /^translate (.+?) to ([a-z]+)$/i.exec(text)))
    return { type: "translate", text: m[1], lang: m[2].toLowerCase() };
  if (/prayer times?|next prayer|maghrib|isha|fajr|dhuhr|asr/.test(lower))
    return { type: "prayer" };
  if (
    /battery|how much (?:ram|memory|storage)|disk space|system info|cpu/.test(
      lower,
    )
  )
    return { type: "system" };
  if (/unread|new email|any email|inbox/.test(lower)) return { type: "email" };
  if (/calendar|schedule|am i free|what'?s on/.test(lower))
    return { type: "calendar", text };
  if (
    (m = /^(?:score|did) (.+?)(?: win| score)?$/i.exec(text)) &&
    /score/.test(lower)
  )
    return { type: "sports", team: m[1] };
  return null;
}

const units = {
  km: ["length", 1000],
  m: ["length", 1],
  cm: ["length", 0.01],
  mm: ["length", 0.001],
  mi: ["length", 1609.344],
  miles: ["length", 1609.344],
  mile: ["length", 1609.344],
  ft: ["length", 0.3048],
  feet: ["length", 0.3048],
  foot: ["length", 0.3048],
  in: ["length", 0.0254],
  inches: ["length", 0.0254],
  inch: ["length", 0.0254],
  kg: ["mass", 1],
  g: ["mass", 0.001],
  lb: ["mass", 0.453592],
  lbs: ["mass", 0.453592],
  pounds: ["mass", 0.453592],
  oz: ["mass", 0.0283495],
  l: ["volume", 1],
  liters: ["volume", 1],
  ml: ["volume", 0.001],
  gal: ["volume", 3.78541],
  gallons: ["volume", 3.78541],
  mph: ["speed", 0.44704],
  kmh: ["speed", 0.277778],
  "km/h": ["speed", 0.277778],
  gb: ["data", 1],
  mb: ["data", 0.001],
  tb: ["data", 1000],
  kb: ["data", 0.000001],
};
const currencies = [
  "usd",
  "eur",
  "gbp",
  "jpy",
  "cad",
  "aud",
  "chf",
  "cny",
  "inr",
  "try",
  "sar",
  "aed",
  "pkr",
  "krw",
  "mxn",
  "brl",
];

async function convert({ value, from, to }) {
  if (
    from === "f" ||
    from === "°f" ||
    to === "f" ||
    to === "°f" ||
    from === "c" ||
    from === "°c" ||
    to === "c" ||
    to === "°c"
  ) {
    const f = from.includes("f") ? value : (value * 9) / 5 + 32;
    const result = to.includes("f") ? f : ((f - 32) * 5) / 9;
    return card(
      "convert",
      "Temperature",
      `${round(result)}°${to.includes("f") ? "F" : "C"}`,
      `${value}°${from.includes("f") ? "F" : "C"}`,
    );
  }
  if (currencies.includes(from) && currencies.includes(to)) {
    const data = await getJson(
      `https://api.exchangerate.host/convert?from=${from}&to=${to}&amount=${value}`,
    ).catch(() => null);
    if (data?.result != null)
      return card(
        "convert",
        "Currency",
        `${round(data.result)} ${to.toUpperCase()}`,
        `${value} ${from.toUpperCase()}`,
        [],
        "ExchangeRate.host",
      );
    const rates = await getJson(
      `https://open.er-api.com/v6/latest/${from.toUpperCase()}`,
    );
    const rate = rates.rates?.[to.toUpperCase()];
    if (!rate) throw Error("No rate for that pair.");
    return card(
      "convert",
      "Currency",
      `${round(value * rate)} ${to.toUpperCase()}`,
      `${value} ${from.toUpperCase()} · 1 ${from.toUpperCase()} = ${round(rate)} ${to.toUpperCase()}`,
      [],
      "open.er-api.com",
    );
  }
  const a = units[from],
    b = units[to];
  if (!a || !b || a[0] !== b[0]) throw Error(`Can't convert ${from} to ${to}.`);
  return card(
    "convert",
    "Conversion",
    `${round((value * a[1]) / b[1])} ${to}`,
    `${value} ${from}`,
  );
}
const round = (n) => Math.round(n * 1000) / 1000;
const card = (kind, title, big, subtitle, rows = [], source = "") => ({
  kind,
  title,
  big,
  subtitle,
  rows,
  source,
});

async function runInfo(query) {
  switch (query.type) {
    case "weather":
      return weather(query.place, query.when);
    case "time": {
      if (!query.place) {
        const now = new Date();
        return {
          ...card(
            "time",
            "Time",
            now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
            now.toLocaleDateString([], {
              weekday: "long",
              month: "long",
              day: "numeric",
            }),
          ),
          clock: {
            h: now.getHours(),
            m: now.getMinutes(),
            s: now.getSeconds(),
          },
        };
      }
      const loc = await geocode(query.place);
      const data = await getJson(
        `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&current=temperature_2m&timezone=auto`,
      );
      const there = new Date(Date.now() + data.utc_offset_seconds * 1000);
      return {
        ...card(
          "time",
          loc.name,
          there.toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
            timeZone: "UTC",
          }),
          data.timezone.replace(/_/g, " "),
        ),
        clock: {
          h: there.getUTCHours(),
          m: there.getUTCMinutes(),
          s: there.getUTCSeconds(),
        },
      };
    }
    case "convert":
      return convert(query);
    case "define": {
      const data = await getJson(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(query.word)}`,
      );
      const entry = data[0];
      const rows = entry.meanings.slice(0, 3).map((meaning) => ({
        label: meaning.partOfSpeech,
        value: meaning.definitions[0].definition,
      }));
      return card(
        "define",
        entry.word,
        entry.phonetic || "",
        rows[0]?.value || "",
        rows.slice(1),
        "dictionaryapi.dev",
      );
    }
    case "wiki": {
      const data = await getJson(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query.topic.replace(/ /g, "_"))}`,
      );
      return card(
        "wiki",
        data.title,
        "",
        data.extract?.split(". ").slice(0, 2).join(". ") + ".",
        [],
        "Wikipedia",
      );
    }
    case "sun": {
      const loc = await home();
      const data = await getJson(
        `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&daily=sunrise,sunset&timezone=auto&forecast_days=1`,
      );
      const fmt = (t) =>
        new Date(t).toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
        });
      return card(
        "sun",
        loc.name,
        fmt(data.daily.sunset[0]),
        "Sunset today",
        [{ label: "Sunrise", value: fmt(data.daily.sunrise[0]) }],
        "Open-Meteo",
      );
    }
    case "moon": {
      const synodic = 29.53058867;
      const age =
        (((Date.now() / 86400000 - 10962.5) % synodic) + synodic) % synodic;
      const names = [
        "New moon",
        "Waxing crescent",
        "First quarter",
        "Waxing gibbous",
        "Full moon",
        "Waning gibbous",
        "Last quarter",
        "Waning crescent",
      ];
      const illum = Math.round(
        ((1 - Math.cos((2 * Math.PI * age) / synodic)) / 2) * 100,
      );
      return card(
        "moon",
        "Moon",
        names[Math.floor((age / synodic) * 8) % 8],
        `${illum}% illuminated · ${age.toFixed(1)} days old`,
      );
    }
    case "news": {
      const res = await fetch("https://feeds.bbci.co.uk/news/rss.xml", {
        signal: AbortSignal.timeout(8000),
      });
      const xml = await res.text();
      const titles = [
        ...xml.matchAll(
          /<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/g,
        ),
      ]
        .slice(0, 5)
        .map((m) => m[1].trim());
      return card(
        "news",
        "Top headlines",
        "",
        titles[0] || "",
        titles.slice(1).map((t, i) => ({ label: `${i + 2}`, value: t })),
        "BBC News",
      );
    }
    case "price": {
      const symbol = query.symbol.trim().toUpperCase().replace(/\s+/g, "");
      const crypto = {
        BTC: "bitcoin",
        ETH: "ethereum",
        SOL: "solana",
        DOGE: "dogecoin",
      };
      if (
        crypto[symbol] ||
        /bitcoin|ethereum/.test(query.symbol.toLowerCase())
      ) {
        const id = crypto[symbol] || query.symbol.toLowerCase();
        const data = await getJson(
          `https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=usd&include_24hr_change=true`,
        );
        const hit = data[id];
        if (!hit) throw Error("Couldn't find that coin.");
        return card(
          "price",
          id,
          `$${hit.usd.toLocaleString()}`,
          `${hit.usd_24h_change?.toFixed(2)}% in 24h`,
          [],
          "CoinGecko",
        );
      }
      const data = await getJson(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`,
      );
      const meta = data.chart?.result?.[0]?.meta;
      if (!meta) throw Error(`Couldn't find ${symbol}.`);
      const change =
        ((meta.regularMarketPrice - meta.chartPreviousClose) /
          meta.chartPreviousClose) *
        100;
      return card(
        "price",
        meta.symbol,
        `$${meta.regularMarketPrice.toFixed(2)}`,
        `${change >= 0 ? "+" : ""}${change.toFixed(2)}% today`,
        [],
        "Yahoo Finance",
      );
    }
    case "translate": {
      const langs = {
        spanish: "es",
        french: "fr",
        german: "de",
        arabic: "ar",
        urdu: "ur",
        turkish: "tr",
        italian: "it",
        portuguese: "pt",
        chinese: "zh",
        japanese: "ja",
        korean: "ko",
        hindi: "hi",
      };
      const target = langs[query.lang] || query.lang;
      const data = await getJson(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(query.text)}&langpair=en|${target}`,
      );
      return card(
        "translate",
        query.lang,
        data.responseData.translatedText,
        query.text,
        [],
        "MyMemory",
      );
    }
    case "prayer": {
      const loc = await home();
      const today = new Date();
      const stamp = `${String(today.getDate()).padStart(2, "0")}-${String(today.getMonth() + 1).padStart(2, "0")}-${today.getFullYear()}`;
      const data = await getJson(
        `https://api.aladhan.com/v1/timings/${stamp}?latitude=${loc.lat}&longitude=${loc.lon}&method=2`,
      );
      const t = data.data.timings;
      const order = ["Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha"];
      const now = today.getHours() * 60 + today.getMinutes();
      const next =
        order.find((name) => {
          const [h, m] = t[name].split(":").map(Number);
          return h * 60 + m > now;
        }) || "Fajr";
      const fmt = (v) => {
        const [h, m] = v.split(":").map(Number);
        return new Date(2000, 0, 1, h, m).toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
        });
      };
      return card(
        "prayer",
        "Prayer times",
        `${next} ${fmt(t[next])}`,
        "Next prayer",
        order.map((name) => ({ label: name, value: fmt(t[name]) })),
        "Aladhan · ISNA",
      );
    }
    case "system": {
      const os = require("node:os");
      const freeGb = os.freemem() / 1e9,
        totalGb = os.totalmem() / 1e9;
      return card(
        "system",
        "This PC",
        `${Math.round(totalGb - freeGb)} / ${Math.round(totalGb)} GB RAM`,
        os.cpus()[0]?.model || "",
        [
          {
            label: "Uptime",
            value: `${Math.floor(os.uptime() / 3600)}h ${Math.floor((os.uptime() % 3600) / 60)}m`,
          },
          { label: "Cores", value: String(os.cpus().length) },
        ],
      );
    }
    case "calendar":
      return card(
        "calendar",
        "Calendar",
        "",
        "Calendar isn't connected to Zephyr yet — one-time Google sign-in needed. Ask Muse to set it up.",
      );
    case "sports":
      return card(
        "sports",
        "Scores",
        "",
        "Sports scores need a team picked first — tell Muse your teams.",
      );
    case "days-until": {
      const target = new Date(query.what);
      if (isNaN(target))
        throw Error(`Couldn't parse "${query.what}" as a date.`);
      const days = Math.ceil((target - Date.now()) / 86400000);
      return card(
        "time",
        query.what,
        `${days} days`,
        target.toLocaleDateString([], {
          weekday: "long",
          month: "long",
          day: "numeric",
        }),
      );
    }
    default:
      throw Error("Unknown info request.");
  }
}

module.exports = { parseInfo, runInfo, setHomeLocation };
