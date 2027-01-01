/**
 * Module:   release/deployed_revision
 * Purpose:  Which commit is a site really running? The release pictures are
 *           proof only when the page in them is the version they claim to show:
 *           the live side = main, the next side = the release PR's head.
 *           Frontend: every page names its Vercel deployment (`data-dpl-id`),
 *           and Vercel links that same id on the commit it built. Backend: the
 *           commit in /api/health.
 *           An older commit still counts when nothing that ships changed since:
 *           a push of docs alone is not built (scripts/vercel-ignore-build.sh).
 * Fails safe: what can't be established is «not confirmed», never «fine».
 * Does NOT: change anything. GitHub is read through `ask`, so tests need none.
 * Related:  home_pictures.mjs (the caller), scripts/checks/wait_for_deploy.py
 *           (after a push: has the site moved; here: what is it now).
 * History:  MEH-2441, from the review of PR 8426 (29/12/2026).
 */
const COMMITS_BACK = 40;
/** GitHub's compare answers with 300 files at most; a full page may be cut. */
const FILES_CAP = 300;
const short = (sha) => (sha ? sha.slice(0, 9) : "לא ידוע");

const SHIPS = {
  frontend: (f) => f.startsWith("frontend/") && !/^frontend\/(e2e|__tests__)\//.test(f),
  backend: (f) => f.startsWith("backend/") || f === "Dockerfile",
};

/** @returns {(path: string) => Promise<any>} */
export function githubReader(repo, token) {
  return async (path) => {
    const res = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
      headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });
    if (!res.ok) throw new Error(`GitHub ${path.split("?")[0]}: HTTP ${res.status}`);
    return res.json();
  };
}

/**
 * The Vercel deployment a page names, from the HTML the server sent. Never from
 * the open page: Next takes the mark off `<html>` as it starts
 * (next/dist/shared/lib/deployment-id.js), so there it is always missing.
 */
export const deploymentIn = (html) => /<html[^>]*\sdata-dpl-id="([^"]+)"/.exec(html)?.[1] ?? null;

const vercelStatus = async (ask, sha) =>
  (await ask(`commits/${sha}/status?per_page=100`)).statuses.find((s) => s.context === "Vercel");

/** The commit, from `head` back, whose Vercel deployment the page carries. */
export async function commitOfDeployment(ask, deployment, head) {
  const id = (deployment || "").replace(/^dpl_/, "");
  if (!id) return null;
  for (const { sha } of await ask(`commits?sha=${head}&per_page=${COMMITS_BACK}`)) {
    if ((await vercelStatus(ask, sha))?.target_url?.split("/").pop() === id) return sha;
  }
  return null;
}

/** Does `sha` run the same `part` (frontend or backend) as `head`? */
export async function sameCode(ask, sha, head, part) {
  if (!sha) return false;
  if (sha === head) return true;
  const { status, files } = await ask(`compare/${sha}...${head}`);
  // «behind» or «diverged»: the site has commits that `head` does not.
  if (status !== "ahead" || !files || files.length >= FILES_CAP) return false;
  return !files.some((f) => SHIPS[part](f.filename) || (f.previous_filename && SHIPS[part](f.previous_filename)));
}

/**
 * @param {(path: string) => Promise<any>} ask
 * @param {{ title: string, head: string, deployments: (string|null)[], backends: (string|null)[] }} side
 *   deployments: one from each captured page. backends: before and after the captures.
 * @returns {Promise<{ ok: boolean, line: string }>}
 */
export async function verifySide(ask, { title, head, deployments, backends }) {
  try {
    const one = (list) => (new Set(list).size === 1 ? list[0] : null);
    const moved = new Set(deployments).size > 1 || new Set(backends).size > 1;
    const web = await commitOfDeployment(ask, one(deployments), head);
    const api = one(backends);
    const ok = !moved && (await sameCode(ask, web, head, "frontend")) && (await sameCode(ask, api, head, "backend"));
    const why = ok ? "" : moved ? " · **השתנה בזמן הצילום**" : " · **זו לא הגרסה הזאת, או שאי אפשר לוודא**";
    return { ok, line: `${title}: אתר ${short(web)}, שרת ${short(api)}, צפוי ${short(head)}${why}` };
  } catch (e) {
    return { ok: false, line: `${title}: צפוי ${short(head)} · **אי אפשר לוודא** (${e.message})` };
  }
}

/** Until Vercel has finished with `head` (built it, or skipped it). False = it did not in time. */
export async function waitForBuild(ask, head, { minutes = 12, pause = 30_000 } = {}) {
  for (let left = Math.ceil((minutes * 60_000) / pause); left >= 0; left--) {
    const state = await vercelStatus(ask, head).then((s) => s?.state, () => undefined);
    if (state === "success") return true;
    if (state === "failure" || state === "error") return false;
    if (left) await new Promise((r) => setTimeout(r, pause));
  }
  return false;
}
