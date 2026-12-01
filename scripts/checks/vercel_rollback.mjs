#!/usr/bin/env node
/**
 * Module:   vercel_rollback
 * Purpose:  Two jobs for post-deploy-checks.yml on a production release:
 *           --wait-live  wait until mehamakor.co.il serves the Vercel
 *                        deployment built from GITHUB_SHA, so render_smoke.mjs
 *                        measures the new build and not the old one;
 *           --rollback   point production back at the previous READY
 *                        production deployment (Vercel instant rollback).
 * Does NOT: decide whether to roll back (render_smoke.mjs exit 1 does), touch
 *           Railway or the database, or undo a rollback. After a rollback
 *           Vercel stops auto-assigning new production deployments until one
 *           is promoted, so the next release must be promoted by hand
 *           (docs/release/ROLLBACK.md).
 * Why:      MEH-4134, after MEH-4129 (v1.5.28 left «אודות» invisible for ~20
 *           minutes until Sapir saw it on her phone).
 * Env:      VERCEL_TOKEN (secret), VERCEL_PROJECT_ID, VERCEL_TEAM_ID,
 *           GITHUB_SHA, BASE_URL (default https://mehamakor.co.il).
 * Exit:     0 done · 1 failed (the job must go red) · 2 --wait-live gave up:
 *           the new build is not live, so a render check would measure the
 *           old one.
 * Target:   the deployment the site served before this release (wait-live
 *           writes it to $RUNNER_TEMP/vercel-prev-live; review of #5637), so
 *           a hand-promoted release after an earlier rollback goes back to
 *           the good build and not to the bad one in between. Without that
 *           file: the newest earlier READY build from another commit.
 * API:      GET /v6/deployments, POST /v1/projects/{id}/rollback/{deploymentId}
 *           (https://vercel.com/docs/rest-api/projects/point-production-traffic-to-a-previous-production-deployment-by-id).
 * Usage:    node scripts/checks/vercel_rollback.mjs --wait-live | --rollback | --self-test
 */

import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const API = "https://api.vercel.com";
const PREV_LIVE_FILE = path.join(process.env.RUNNER_TEMP || os.tmpdir(), "vercel-prev-live");
const { VERCEL_TOKEN = "", VERCEL_PROJECT_ID = "", VERCEL_TEAM_ID = "", GITHUB_SHA = "" } = process.env;
const BASE_URL = (process.env.BASE_URL || "https://mehamakor.co.il").replace(/\/$/, "");

/**
 * Pure: from production deployments (any order), which one is this release
 * and which one to go back to. The target is the deployment that was live
 * before the release (prevLive) when it is READY, earlier and from another
 * commit; otherwise the newest READY production deployment created before the
 * release that is from a different commit.
 * @param {{uid:string, created:number, state?:string, readyState?:string, meta?:{githubCommitSha?:string}}[]} list
 * @param {string} sha
 * @param {string} [prevLive]
 */
export function planRollback(list, sha, prevLive = "") {
  const ready = list
    .filter((d) => (d.state || d.readyState) === "READY")
    .sort((a, b) => b.created - a.created);
  const release = ready.find((d) => d.meta?.githubCommitSha === sha);
  if (!release) return { error: `no READY production deployment for ${sha.slice(0, 9)}` };
  const earlier = ready.filter((d) => d.created < release.created && d.meta?.githubCommitSha !== sha);
  const target = earlier.find((d) => d.uid === prevLive) || earlier[0];
  if (!target) return { error: `no earlier READY production deployment to go back to` };
  return { release, target };
}

async function api(pathname, init = {}) {
  const sep = pathname.includes("?") ? "&" : "?";
  const res = await fetch(`${API}${pathname}${sep}teamId=${VERCEL_TEAM_ID}`, {
    ...init,
    headers: { authorization: `Bearer ${VERCEL_TOKEN}`, "content-type": "application/json" },
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`${init.method || "GET"} ${pathname} → ${res.status} ${body.slice(0, 200)}`);
  return body ? JSON.parse(body) : {};
}

const productionDeployments = async () =>
  (await api(`/v6/deployments?projectId=${VERCEL_PROJECT_ID}&target=production&limit=10`)).deployments || [];

/** The id the live HTML carries (Next writes the deployment id into the page). */
async function liveDeploymentId() {
  const html = await (await fetch(`${BASE_URL}/`, { headers: { "cache-control": "no-cache" } })).text();
  return (html.match(/dpl_[A-Za-z0-9]+/) || [])[0] || "";
}

async function waitLive() {
  const deadline = Date.now() + 15 * 60_000;
  let prevSaved = false;
  while (Date.now() < deadline) {
    // One failed API call or fetch must not end the wait (review of #5637).
    try {
      const plan = planRollback(await productionDeployments(), GITHUB_SHA);
      const live = await liveDeploymentId();
      if (plan.release && live === plan.release.uid) {
        console.log(`live: ${live} is this release (${GITHUB_SHA.slice(0, 9)})`);
        return 0;
      }
      // The first id seen that is not this release is what the site served
      // before it: the rollback target.
      if (!prevSaved && live && (!plan.release || live !== plan.release.uid)) {
        writeFileSync(PREV_LIVE_FILE, live);
        prevSaved = true;
        console.log(`before this release the site served ${live}`);
      }
      console.log(plan.release ? `release ${plan.release.uid} is READY, the site still serves ${live || "an unknown deployment"}` : plan.error);
    } catch (e) {
      console.log(`wait-live: ${e.message}; trying again`);
    }
    await new Promise((r) => setTimeout(r, 30_000));
  }
  console.log(
    "::warning title=Release not live::after 15 min mehamakor.co.il does not serve this release. " +
      "If production was rolled back earlier, Vercel does not auto-assign new deployments: promote it by hand.",
  );
  return 2;
}

function readPrevLive() {
  try {
    return readFileSync(PREV_LIVE_FILE, "utf8").trim();
  } catch {
    return "";
  }
}

async function rollback() {
  const plan = planRollback(await productionDeployments(), GITHUB_SHA, readPrevLive());
  if (plan.error) {
    console.log(`::error title=Rollback not possible::${plan.error}`);
    return 1;
  }
  // Re-check right before the POST: if someone promoted or rolled back by hand
  // since the render check, production is theirs and is not overridden.
  const liveNow = await liveDeploymentId();
  if (liveNow !== plan.release.uid) {
    console.log(
      `::error title=Not rolled back::production now serves ${liveNow || "an unknown deployment"}, not this release ` +
        `${plan.release.uid}. Someone changed it by hand; check it yourself.`,
    );
    return 1;
  }
  const why = `render check failed on ${GITHUB_SHA.slice(0, 9)} (MEH-4134)`;
  await api(
    `/v1/projects/${VERCEL_PROJECT_ID}/rollback/${plan.target.uid}?description=${encodeURIComponent(why)}`,
    { method: "POST" },
  );
  // Confirm, don't assume: the live HTML must now carry the target's id.
  for (let i = 0; i < 12; i += 1) {
    await new Promise((r) => setTimeout(r, 10_000));
    if ((await liveDeploymentId()) === plan.target.uid) {
      console.log(
        `::error title=Production rolled back::${plan.release.uid} (${GITHUB_SHA.slice(0, 9)}) → ` +
          `${plan.target.uid} (${(plan.target.meta?.githubCommitSha || "").slice(0, 9)}). ` +
          "Fix forward, then promote the next release by hand.",
      );
      return 0;
    }
  }
  console.log(`::error title=Rollback sent, not confirmed::the site does not serve ${plan.target.uid} after 2 min`);
  return 1;
}

function selfTest() {
  const d = (uid, created, sha, state = "READY") => ({ uid, created, state, meta: { githubCommitSha: sha } });
  const cases = [
    {
      name: "goes back to the newest earlier READY build",
      list: [d("new", 30, "s3"), d("prev", 20, "s2"), d("older", 10, "s1")],
      want: "prev",
    },
    { name: "skips an earlier build that is not READY", list: [d("new", 30, "s3"), d("err", 20, "s2", "ERROR"), d("ok", 10, "s1")], want: "ok" },
    { name: "skips a redeploy of the same commit", list: [d("new", 30, "s3"), d("same", 20, "s3"), d("ok", 10, "s1")], want: "ok" },
    { name: "never goes to a newer build", list: [d("newer", 40, "s4"), d("new", 30, "s3"), d("ok", 10, "s1")], want: "ok" },
    { name: "refuses when this release has no READY build", list: [d("prev", 20, "s2")], want: null },
    { name: "refuses when there is nothing earlier", list: [d("new", 30, "s3")], want: null },
    {
      name: "goes back to the build that was live before, not a bad one in between",
      list: [d("new", 30, "s3"), d("bad", 20, "s2"), d("good", 10, "s1")],
      prev: "good",
      want: "good",
    },
    {
      name: "ignores a previously-live id that is not an earlier READY build",
      list: [d("new", 30, "s3"), d("prev", 20, "s2"), d("err", 10, "s1", "ERROR")],
      prev: "err",
      want: "prev",
    },
  ];
  let bad = 0;
  for (const c of cases) {
    const p = planRollback(c.list, "s3", c.prev);
    const got = p.target ? p.target.uid : null;
    const ok = got === c.want;
    if (!ok) bad += 1;
    console.log(`${ok ? "  ok  " : "  BAD "} ${c.name}: wanted ${c.want}, got ${got}${p.error ? ` (${p.error})` : ""}`);
  }
  console.log(bad ? `vercel_rollback self-test: ${bad} wrong` : `vercel_rollback self-test: ${cases.length}/${cases.length} right`);
  return bad ? 1 : 0;
}

async function main() {
  if (process.argv.includes("--self-test")) return selfTest();
  if (!VERCEL_TOKEN || !VERCEL_PROJECT_ID || !VERCEL_TEAM_ID || !GITHUB_SHA) {
    console.log("::error title=Vercel rollback not configured::VERCEL_TOKEN, VERCEL_PROJECT_ID, VERCEL_TEAM_ID and GITHUB_SHA are required");
    return process.argv.includes("--wait-live") ? 2 : 1;
  }
  if (process.argv.includes("--wait-live")) return waitLive();
  if (process.argv.includes("--rollback")) return rollback();
  console.log("usage: --wait-live | --rollback | --self-test");
  return 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().then((c) => process.exit(c), (e) => {
    console.log(`::error::${e.message}`);
    process.exit(process.argv.includes("--wait-live") ? 2 : 1);
  });
}
