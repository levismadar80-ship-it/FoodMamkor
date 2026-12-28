/**
 * Module:   one-owner (local ESLint plugin)
 * Purpose:  Warn in the editor, while the file is being written, when it starts
 *           doing a UI job that another file already owns (site search,
 *           geolocation, scroll lock, map markers, …), and name that owner.
 * Rules:    `no-second-owner` — reads the same job list as the CI guard,
 *           scripts/checks/one-owner-per-job.json, and the same line matcher
 *           (`firstHitLine` in scripts/checks/lib/one_owner_per_job.mjs), so
 *           there is one list and one definition of «a copy».
 * Does NOT: block by itself ("warn"; the CI guard one-owner-per-job.sh blocks,
 *           and the `one-owner/` total is gated by scripts/checks/eslint-ratchet.mjs).
 *           Does NOT report the owner or a copy frozen in `known`.
 * Blind spot: the same as the guard's: a job is seen only through its signal
 *           (the API or endpoint it cannot avoid). A job with no such signal
 *           (an empty state, a chip) is in docs/audits/2026-12-duplicate-components.md,
 *           not here.
 * History:  MEH-4467 (Sapir 15/12/2026: «לא כדאי להוסיף גם eslint?» «בנוסף»).
 */
import { readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { appliesTo, firstHitLine, isScanned } from "../../scripts/checks/lib/one_owner_per_job.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const REGISTRY = resolve(REPO_ROOT, "scripts/checks/one-owner-per-job.json");

/** @type {{ jobs: Array<{id:string, what:string, owner?:string, signal:string, known?:Array<{file:string}>}> } | null} */
let registry = null;
let registryMtime = 0;
// re-read when the list changes, so a long-lived editor ESLint server does not
// keep showing a finding for a job that was just folded or frozen
function jobs() {
  const mtime = statSync(REGISTRY).mtimeMs;
  if (!registry || mtime !== registryMtime) {
    registry = JSON.parse(readFileSync(REGISTRY, "utf8"));
    registryMtime = mtime;
  }
  return registry.jobs;
}

/** @type {import("eslint").Rule.RuleModule} */
const noSecondOwner = {
  meta: {
    type: "problem",
    docs: { description: "A UI job has one owner file; use it instead of writing a second copy." },
    schema: [],
    messages: {
      second:
        'This file does the job "{{id}}" ({{what}}) itself. Use {{owner}} instead. ' +
        "One file owns each job: scripts/checks/one-owner-per-job.json.",
    },
  },
  create(context) {
    const rel = relative(REPO_ROOT, context.filename).split("\\").join("/");
    if (!isScanned(rel)) return {};
    return {
      "Program:exit"() {
        const text = context.sourceCode.getText();
        for (const job of jobs()) {
          if (!appliesTo(job, rel) || job.owner === rel || (job.known || []).some((k) => k.file === rel)) continue;
          const line = firstHitLine(text, job.signal);
          if (!line) continue;
          context.report({
            loc: { line, column: 0 },
            messageId: "second",
            data: { id: job.id, what: job.what, owner: job.owner || "the shared one" },
          });
        }
      },
    };
  },
};

export default { rules: { "no-second-owner": noSecondOwner } };
