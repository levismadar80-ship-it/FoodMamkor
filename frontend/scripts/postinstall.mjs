/**
 * Module:   scripts/postinstall.mjs
 * Purpose:  Make the files this app builds from but does not keep in git:
 *           lib/copy-screens.json (scripts/build-copy-screens.mjs),
 *           public/third-party-licenses.txt (scripts/third-party-licenses.mjs)
 *           and lib/generated/ (orval, from ../backend/openapi.json, MEH-4440).
 * Touches:  writes those three only.
 *           On a local install only (no CI / VERCEL_ENV) it also runs
 *           ../scripts/check-skill-links.mjs, which only reads and warns.
 * Does NOT: regenerate backend/openapi.json (that needs the backend venv:
 *           bash ../scripts/checks/openapi-codegen-drift-guard.sh --write).
 * Related:  orval.config.js, vercel.json installCommand and every CI install
 *           step ("npm ci --ignore-scripts && npm run postinstall"), which is
 *           why no workflow had to change when lib/generated/ left git.
 * History:  MEH-4440 (Sapir 08/12): generated code is made at install, not
 *           committed, so two PRs can no longer conflict on it.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const run = (args) => execFileSync(process.execPath, args, { cwd: root, stdio: "inherit" });

if (existsSync(join(root, "scripts/build-copy-screens.mjs"))) {
  run(["scripts/build-copy-screens.mjs"]);
}

// The licence page follows the installed libraries by itself: nobody edits it or
// has to remember it (Sapir 26/12, MEH-4467).
if (existsSync(join(root, "scripts/third-party-licenses.mjs"))) {
  run(["scripts/third-party-licenses.mjs"]);
}

const spec = join(root, "../backend/openapi.json");
const orval = join(root, "node_modules/orval/dist/bin/orval.mjs");
// On Vercel (VERCEL_ENV is set in every Vercel build) or CI a missing input is an error, not a warning: the build would
// fail later on a confusing «module not found» for @/lib/generated/api.zod.
const strict = Boolean(process.env.CI || process.env.VERCEL_ENV);
const skip = (why) => {
  const msg = `postinstall: ${why}, so lib/generated/ was not made (MEH-4440)`;
  if (strict) {
    console.error(msg);
    process.exit(1);
  }
  console.warn(msg);
};
if (!existsSync(spec)) {
  // e.g. the docker-compose image, whose build context is frontend/ alone.
  skip("../backend/openapi.json is not in this checkout");
} else if (!existsSync(orval)) {
  skip("orval is not installed");
} else {
  run([orval, "--config", "orval.config.js"]);
  // orval logs a failed hook and still exits 0; an unsplit file builds, but every
  // page then downloads every schema (scripts/split-generated.mjs, MEH-4467).
  if (!readFileSync(join(root, "lib/generated/api.zod.js"), "utf8").includes('from "./operations/')) {
    console.error("postinstall: scripts/split-generated.mjs did not split lib/generated/api.zod.js");
    process.exit(1);
  }
}

// 11/12/2026: on a Windows PC without Developer Mode, git writes every symlink
// as a text file, and local Claude Code silently loads none of the project
// skills. Warn here, since npm install / dev / build is what runs on that PC.
// Never fails the install. CI and Vercel are Linux, where links always work.
const linkCheck = join(root, "../scripts/check-skill-links.mjs");
if (!strict && existsSync(linkCheck)) {
  try {
    run([linkCheck, join(root, "..")]);
  } catch {
    /* the checker already printed the fix */
  }
}
