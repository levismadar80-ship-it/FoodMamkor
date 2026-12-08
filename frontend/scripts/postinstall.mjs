/**
 * Module:   scripts/postinstall.mjs
 * Purpose:  Make the files this app builds from but does not keep in git:
 *           lib/copy-screens.json (scripts/build-copy-screens.mjs) and
 *           lib/generated/ (orval, from ../backend/openapi.json, MEH-4440).
 * Touches:  writes lib/copy-screens.json and lib/generated/ only.
 * Does NOT: regenerate backend/openapi.json (that needs the backend venv:
 *           bash ../scripts/checks/openapi-codegen-drift-guard.sh --write).
 * Related:  orval.config.js, vercel.json installCommand and every CI install
 *           step ("npm ci --ignore-scripts && npm run postinstall"), which is
 *           why no workflow had to change when lib/generated/ left git.
 * History:  MEH-4440 (Sapir 08/12): generated code is made at install, not
 *           committed, so two PRs can no longer conflict on it.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const run = (args) => execFileSync(process.execPath, args, { cwd: root, stdio: "inherit" });

if (existsSync(join(root, "scripts/build-copy-screens.mjs"))) {
  run(["scripts/build-copy-screens.mjs"]);
}

const spec = join(root, "../backend/openapi.json");
const orval = join(root, "node_modules/orval/dist/bin/orval.mjs");
if (!existsSync(spec)) {
  // A build context without the backend folder (the old docker-compose image)
  // cannot make lib/generated/, and the build will say which import is missing.
  console.warn("postinstall: ../backend/openapi.json not found, lib/generated/ not made");
} else if (!existsSync(orval)) {
  console.warn("postinstall: orval is not installed, lib/generated/ not made");
} else {
  run([orval, "--config", "orval.config.js"]);
}
