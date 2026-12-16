#!/usr/bin/env node
/**
 * Module:   scripts/check-skill-links.mjs
 * Purpose:  Say loudly when a symlink that git keeps (mode 120000) is not a
 *           working symlink in this checkout. On Windows with
 *           core.symlinks=false, git writes each link as a small text file
 *           holding the target path, with no error. Claude Code then finds no
 *           SKILL.md under .claude/skills/<name> and loads none of those
 *           skills, also with no error.
 * Touches:  nothing; reads `git ls-files -s` and the working tree.
 * Does NOT: repair anything. The fix needs Developer Mode on Windows, which
 *           only the person at the PC can switch on.
 * Usage:    node scripts/check-skill-links.mjs [repo-root]   (exit 1 = broken)
 * Related:  frontend/scripts/postinstall.mjs (runs it on every npm install /
 *           dev / build), scripts/checks/skill-links-guard.sh (self-test),
 *           .claude/rules/skills.md (why the skills are symlinks).
 * History:  11/12/2026. Found on Sapir's PC: the 85 links under .claude/skills
 *           and AGENTS.md were text files since the links were added (March),
 *           so local Claude Code sessions never had the repo's skills. Cloud
 *           sessions (Linux) were not affected.
 */
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.argv[2] || process.cwd());

let listing;
try {
  listing = execFileSync("git", ["-C", root, "ls-files", "-s", "-z"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
} catch (err) {
  // Not a failure of the install, but never a silent pass either: git missing
  // from PATH or «dubious ownership» on Windows lands here too.
  console.warn(`check-skill-links: git could not list this checkout, links NOT checked (${err.message.split("\n")[0]})`);
  process.exit(0);
}

const links = listing
  .split("\0")
  .filter((e) => e.startsWith("120000 "))
  .map((e) => e.slice(e.indexOf("\t") + 1));

const broken = [];
for (const rel of links) {
  const p = join(root, rel);
  let st;
  try {
    st = lstatSync(p);
  } catch {
    continue; // deleted in the working tree: git status shows it, not our job
  }
  if (!st.isSymbolicLink()) broken.push(`${rel} (a plain file, not a link)`);
  else if (!existsSync(p)) broken.push(`${rel} (link to nothing)`);
}

if (broken.length === 0) {
  console.log(`check-skill-links: ${links.length} links ok`);
  process.exit(0);
}

let setting = "unset";
try {
  setting = execFileSync("git", ["-C", root, "config", "core.symlinks"], { encoding: "utf8" }).trim();
} catch {
  /* unset */
}

console.error(`
!!! ${broken.length} of ${links.length} symlinks in this checkout are broken.
!!! Claude Code does NOT load the project skills in .claude/skills here.
${broken.slice(0, 5).map((b) => `    ${b}`).join("\n")}${broken.length > 5 ? `\n    … and ${broken.length - 5} more` : ""}
git core.symlinks = ${setting}

Fix (Windows, once):
  1. Settings → System → For developers → Developer Mode: On
  2. git config --global core.symlinks true
  3. git config core.symlinks true
  4. git checkout -- .claude/skills AGENTS.md
  5. node scripts/check-skill-links.mjs   (must print "links ok")
`);
process.exit(1);
