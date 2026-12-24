/**
 * Module:   uptime-probe worker (Cloudflare cron + the public status page)
 * Purpose:  Probe production every 30 minutes from Cloudflare, so the probe
 *           never waits in GitHub's runner queue, and keep one GitHub issue
 *           open while two ticks in a row fail. The same results are shown to
 *           the public at status.mehamakor.co.il (Refs MEH-4467), served from
 *           here so it still answers when the site does not.
 * Touches:  KV binding env.STATUS, one key, one write a tick (free plan:
 *           1,000 writes a day, this makes 48);
 *           GitHub REST issues of env.GITHUB_REPO (label `uptime`), with the
 *           secret env.GITHUB_TOKEN (fine-grained, Issues read+write on that
 *           repo only). GET only on mehamakor.co.il and one of our map tiles.
 * Does NOT: run the user-journey check (scripts/checks/smoke_production.py),
 *           which stays in .github/workflows/uptime.yml and keeps its own
 *           issue title there. Each source owns its issue, so a green tick of
 *           one can never close the other's outage.
 * History:  MEH-2202 (uptime probe); 15/12/2026 moved here after 8 GitHub
 *           ticks were cancelled while they waited behind the night's CI;
 *           23/12/2026 the public status page; 24/12/2026 our own map tile
 *           in place of an OSM one (MEH-953). One file on purpose: it is
 *           pasted into the dashboard editor (README «Deploy»).
 */
export const TITLE = "uptime: mehamakor.co.il core probes failing";
export const LABEL = "uptime";
export const PENDING = "first-failure-pending";
const SITE = "https://mehamakor.co.il";
const UA = "mehamakor-uptime-probe/1.0 (+https://mehamakor.co.il)";

// [name, url, kind]. Google Places is left out on purpose: its health route
// makes one billable Google call per hit, and uptime.yml already spends 48 a
// day on it (MEH-2482). A dead key is not an outage that needs a 30-minute
// answer, so the workflow's ticks are enough for it. "ok" = 200 and a JSON body with "status":"ok" (a 200
// {"status":"disabled"} means the key is missing on the server, MEH-2482).
export const CHECKS = [
  ["home", `${SITE}/`, "200"],
  ["readiness", `${SITE}/api/health/readiness`, "200"],
  ["ai", `${SITE}/api/health/ai`, "ok"],
  ["whatsapp", `${SITE}/api/health/whatsapp`, "ok"],
  ["email", `${SITE}/api/health/email`, "ok"],
  // Our own map background (MEH-953, infra/cloudflare/image-cache). When it is
  // down the site falls back to OpenStreetMap, whose tile uptime.yml checks.
  ["map tiles", "https://img.mehamakor.co.il/tiles/v1/he/7/76/52.webp", "tile"],
];

const TRIES = 3; // the workflow's curl --retry 2
const TIMEOUT_MS = 20000;
const RETRY_DELAY_MS = 5000;

async function once(fetchFn, url, kind) {
  const headers = { "User-Agent": UA };
  if (kind === "tile") headers.Referer = `${SITE}/`;
  const res = await fetchFn(url, { headers, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
  // Every path reads or cancels the body: an unread body holds one of the
  // Worker's 6 connections, and the checks run in parallel.
  if (kind === "ok" && res.status === 200) {
    const body = await res.text();
    return /"status"\s*:\s*"ok"/.test(body) ? null : `not ok: ${body.slice(0, 200)}`;
  }
  await res.body?.cancel();
  if (res.status !== 200) return `HTTP ${res.status}`;
  if (kind === "tile" && res.headers.get("x-blocked")) return `blocked (x-blocked: ${res.headers.get("x-blocked")})`;
  return null;
}

/** One check with retries. Returns null when healthy, else why it failed. */
export async function probe(fetchFn, sleep, url, kind) {
  let why = null;
  for (let i = 0; i < TRIES; i += 1) {
    if (i) await sleep(RETRY_DELAY_MS);
    try {
      why = await once(fetchFn, url, kind);
    } catch (e) {
      why = `error: ${e && e.name === "TimeoutError" ? "timeout" : String(e && e.message ? e.message : e)}`;
    }
    if (!why) return null;
  }
  return why;
}

export async function runChecks(fetchFn, sleep) {
  const results = await Promise.all(CHECKS.map(async ([name, url, kind]) => [name, url, await probe(fetchFn, sleep, url, kind)]));
  const bad = results.filter(([, , why]) => why);
  return { down: bad.map(([name]) => name), failures: bad.map(([name, url, why]) => `${name} (${url}): ${why}`) };
}

function gh(fetchFn, env) {
  return async (method, path, body) => {
    const res = await fetchFn(`https://api.github.com/repos/${env.GITHUB_REPO}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": UA,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    // A failed read must stop the tick: read as "no issue" it would open a
    // duplicate on top of a live outage (same rule as uptime.yml).
    if (!res.ok) throw new Error(`GitHub ${method} ${path} -> ${res.status}`);
    return res.status === 204 ? null : res.json();
  };
}

// Newest issue of ours in a state. The list API, not search: search lags.
async function newest(api, state) {
  const list = await api("GET", `/issues?labels=${LABEL}&state=${state}&sort=created&direction=desc&per_page=50`);
  return list.find((i) => i.title === TITLE && !i.pull_request) || null;
}

/** The two-ticks rule of uptime.yml, kept byte for byte in its states. */
export async function updateIssue(fetchFn, env, failures, now) {
  const api = gh(fetchFn, env);
  const open = await newest(api, "open");
  const closed = open ? null : await newest(api, "closed");
  const pending = closed && (closed.body || "").split("\n")[0] === PENDING;
  const detail = failures.map((f) => `- ${f}`).join("\n");
  if (failures.length) {
    if (open) {
      await api("POST", `/issues/${open.number}/comments`, { body: `still failing at ${now}\n${detail}` });
      return "still-failing";
    }
    if (pending) {
      await api("PATCH", `/issues/${closed.number}`, {
        body: `OUTAGE OPENED ${now} (two consecutive probe failures, Cloudflare Worker uptime-probe)\n${detail}`,
        state: "open",
      });
      return "opened";
    }
    const created = await api("POST", "/issues", { title: TITLE, labels: [LABEL], body: PENDING });
    await api("POST", `/issues/${created.number}/comments`, {
      body: `first failure at ${now}, waiting for the next tick before alerting\n${detail}`,
    });
    await api("PATCH", `/issues/${created.number}`, { state: "closed" });
    return "first-failure";
  }
  if (open) {
    await api("POST", `/issues/${open.number}/comments`, { body: `recovered at ${now}` });
    await api("PATCH", `/issues/${open.number}`, { state: "closed" });
    return "recovered";
  }
  if (pending) {
    await api("PATCH", `/issues/${closed.number}`, { body: `single failure, recovered by the next tick at ${now}` });
    return "single-failure";
  }
  return "ok";
}

// ---------------------------------------------------------------- status page

const KEY = "status";
const HISTORY_DAYS = 90;
const HISTORY_MAX = 50;
// Two ticks and a bit: past this the last result says nothing about now.
const STALE_MS = 75 * 60 * 1000;

/**
 * The next stored state. `first` is where the unbroken watch began: after a gap
 * (cron off, KV writes failing) it starts again, so the page never claims a quiet
 * time nobody watched, and a problem from before the gap ends at its last sighting
 * instead of running through it. `parts[name] = {since, ticks}` while a part fails;
 * an incident enters the history when it ends, and only if two ticks saw it
 * (the same rule the GitHub issue follows), so one lost packet is not a fault.
 */
export function nextStatus(prev, down, now) {
  const at = now.toISOString();
  const before = prev?.parts || {};
  const gap = Boolean(prev) && now.getTime() - Date.parse(prev.at) > STALE_MS;
  const parts = {};
  for (const name of down) {
    const was = gap ? null : before[name];
    parts[name] = { since: was?.since || at, ticks: (was?.ticks || 0) + 1 };
  }
  const ended = Object.entries(before)
    .filter(([name, was]) => (gap || !parts[name]) && was.ticks >= 2)
    .map(([name, was]) => ({ name, start: was.since, end: gap ? prev.at : at }));
  const oldest = now.getTime() - HISTORY_DAYS * 24 * 60 * 60 * 1000;
  const history = [...ended, ...(prev?.history || [])]
    .filter((h) => Date.parse(h.end) >= oldest)
    .slice(0, HISTORY_MAX);
  return { at, first: (!gap && prev?.first) || at, parts, history };
}

// A failed read must not write: it would replace 90 days of history with none.
async function saveStatus(env, down, now) {
  if (!env.STATUS) return "no-kv";
  try {
    const prev = await env.STATUS.get(KEY, "json");
    await env.STATUS.put(KEY, JSON.stringify(nextStatus(prev, down, now)));
    return "saved";
  } catch (e) {
    return `not saved: ${String(e?.message || e)}`;
  }
}

export const TEXT = {
  he: {
    dir: "rtl",
    locale: "he-IL",
    title: "מצב האתר | מהמקור",
    brand: "מהמקור",
    heading: "מצב האתר",
    ok: "כל מה שבדקנו עובד",
    maybe: "ייתכן שיש תקלה. בודקים שוב.",
    down: "יש תקלה",
    unknown: "אין כרגע מידע עדכני",
    checked: "נבדק לאחרונה:",
    every: "אנחנו בודקים כל חצי שעה.",
    parts: {
      home: "האתר",
      readiness: "השרת של האתר",
      "map tiles": "המפה",
      whatsapp: "הודעות וואטסאפ מהאתר",
      email: "מיילים מהאתר",
      ai: "עוזרת ה-AI",
    },
    part_ok: "בסדר",
    part_maybe: "בודקים שוב",
    part_down: "תקלה",
    part_unknown: "לא ידוע",
    since: "מאז",
    history: "תקלות קודמות",
    none: "לא היו תקלות קודמות מאז",
    span: (day, from, to) => `${day}, מ-${from} עד ${to}`,
    until: "עד",
    contact: "משהו לא עובד ולא מופיע כאן? כתבו לנו:",
    other: "English",
    other_href: "/en",
  },
  en: {
    dir: "ltr",
    locale: "en-GB",
    title: "Site status | Mehamakor",
    brand: "Mehamakor",
    heading: "Site status",
    ok: "Everything we checked works",
    maybe: "There may be a problem. Checking again.",
    down: "There is a problem",
    unknown: "No recent information right now",
    checked: "Last checked:",
    every: "We check every half hour.",
    parts: {
      home: "The site",
      readiness: "The site's server",
      "map tiles": "The map",
      whatsapp: "WhatsApp messages from the site",
      email: "Emails from the site",
      ai: "The AI assistant",
    },
    part_ok: "OK",
    part_maybe: "Checking again",
    part_down: "Problem",
    part_unknown: "Unknown",
    since: "since",
    history: "Past problems",
    none: "No earlier problems since",
    span: (day, from, to) => `${day}, ${from} to ${to}`,
    until: "to",
    contact: "Something is not working and is not listed here? Write to us:",
    other: "עברית",
    other_href: "/",
  },
};

/** "ok" | "maybe" (one failing tick) | "down" (two or more) | "unknown". */
export function partState(status, name, nowMs) {
  if (!status || nowMs - Date.parse(status.at) > STALE_MS) return "unknown";
  const p = status.parts?.[name];
  if (!p) return "ok";
  return p.ticks >= 2 ? "down" : "maybe";
}

const CSS = `:root{color-scheme:light dark;--bg:#F5F0E8;--card:#FBF8F2;--ink:#1C1A17;--soft:#5C584F;--line:#E0D8C9;--ok:#2E6853;--maybe:#896714;--down:#A3341C}
@media (prefers-color-scheme:dark){:root{--bg:#1A1815;--card:#25221E;--ink:#F5F0E8;--soft:#C4BCAE;--line:#3B372F;--ok:#8CC4A5;--maybe:#E7C88A;--down:#FCA5A5}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 Rubik,system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
main{max-width:640px;margin:0 auto;padding:32px 16px 48px}header{display:flex;justify-content:space-between;align-items:center;gap:16px}
a{color:var(--ok)}header a,footer a{display:inline-flex;align-items:center;min-height:44px;min-width:44px}.brand{font-weight:700;font-size:20px;text-decoration:none}
h1{font-size:28px;line-height:1.3;margin:24px 0 16px}h2{font-size:20px;margin:40px 0 12px}p{margin:0}
.now{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px 16px}.now strong{display:block;font-size:22px;line-height:1.4}
.soft{color:var(--soft);font-size:14px}ul{list-style:none;margin:16px 0 0;padding:0}li{padding:12px 0;border-bottom:1px solid var(--line)}
.row{display:flex;justify-content:space-between;gap:16px}.row span:last-child{font-weight:600;text-align:end}
.s-ok{color:var(--ok)}.s-maybe{color:var(--maybe)}.s-down{color:var(--down)}.s-unknown{color:var(--soft)}footer{margin-top:40px}`;

const ORDER = ["home", "readiness", "map tiles", "whatsapp", "email", "ai"];

export function statusHtml(status, lang, now) {
  const t = TEXT[lang];
  // One formatter per page: building one is the costly part (free plan: 10 ms CPU).
  const clock = new Intl.DateTimeFormat(t.locale, { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const when = (iso) => clock.format(new Date(iso));
  const time = (iso) => `<time datetime="${iso}">${when(iso)}</time>`;
  // One date when it began and ended on the same day, both when it did not.
  const span = ({ start, end }) => {
    const [a, b] = [when(start).split(", "), when(end).split(", ")];
    return a[0] === b[0] ? t.span(...a, b[1]) : `${when(start)} ${t.until} ${when(end)}`;
  };
  const states = Object.fromEntries(ORDER.map((n) => [n, partState(status, n, now.getTime())]));
  const all = Object.values(states);
  const overall = ["unknown", "down", "maybe"].find((s) => all.includes(s)) || "ok";
  const rows = ORDER.map((n) => {
    const s = states[n];
    const since = s === "down" ? ` ${t.since} ${time(status.parts[n].since)}` : "";
    return `<li class="row"><span>${t.parts[n]}</span><span class="s-${s}">${t[`part_${s}`]}${since}</span></li>`;
  }).join("");
  const history = (status?.history || [])
    .map((h) => `<li><strong>${t.parts[h.name] || ""}</strong><p class="soft">${span(h)}</p></li>`)
    .join("");
  // Nothing stored yet: "there were none" would be a claim with no data behind it.
  const from = status ? new Date(Math.max(Date.parse(status.first || status.at), now.getTime() - HISTORY_DAYS * 24 * 60 * 60 * 1000)) : now;
  const day = new Intl.DateTimeFormat(t.locale, { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric", year: "numeric" }).format(from);
  // No news now: the list still holds, "none since" would cover hours nobody checked.
  const past = history || (status && overall !== "unknown") ? `<h2>${t.history}</h2>${history ? `<ul>${history}</ul>` : `<p>${t.none} ${day}.</p>`}` : "";
  return `<!DOCTYPE html><html lang="${lang}" dir="${t.dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${t.title}</title><style>${CSS}</style></head><body><main>
<header><a class="brand" href="${SITE}${lang === "en" ? "/en" : "/"}">${t.brand}</a><a href="${t.other_href}" lang="${lang === "en" ? "he" : "en"}">${t.other}</a></header>
<h1>${t.heading}</h1>
<div class="now"><strong class="s-${overall}">${t[overall]}</strong><p class="soft">${status ? `${t.checked} ${time(status.at)}. ` : ""}${t.every}</p></div>
<ul>${rows}</ul>
${past}
<footer><p>${t.contact} <a href="mailto:contact@mehamakor.co.il" dir="ltr">contact@mehamakor.co.il</a></p></footer>
</main></body></html>`;
}

export async function handle(request, env, now = new Date()) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("", { status: 405, headers: { Allow: "GET, HEAD" } });
  const path = new URL(request.url).pathname.replace(/\/+$/, "") || "/";
  if (path !== "/" && path !== "/en") return new Response("", { status: 404 });
  let status = null;
  try {
    status = (await env.STATUS?.get(KEY, "json")) || null;
  } catch (e) {
    console.log(JSON.stringify({ status_read: String(e?.message || e) }));
  }
  return new Response(request.method === "HEAD" ? null : statusHtml(status, path === "/en" ? "en" : "he", now), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=60",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Strict-Transport-Security": "max-age=31536000",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function tick(env, fetchFn = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = new Date()) {
  const { down, failures } = await runChecks(fetchFn, sleep);
  // Before GitHub: a dead token throws below, and the public page must still
  // tell the truth then.
  const page = await saveStatus(env, down, now);
  const stamp = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  const outcome = await updateIssue(fetchFn, env, failures, stamp);
  console.log(JSON.stringify({ outcome, failures, page }));
  return { outcome, failures };
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(tick(env));
  },
  async fetch(request, env) {
    return handle(request, env);
  },
};
