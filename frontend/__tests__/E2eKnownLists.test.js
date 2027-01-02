import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { KNOWN_CLS, CONSOLE_ALLOW } from "../e2e/flows/_load-guard";
import { ALLOWED_BETWEEN } from "../e2e/flows/manual/_home-shared";
import { fixedPages, SCANNED } from "../e2e/axe-routes";

// MEH-4821: a line of these browser-check lists fails here once what it names is
// gone from the site. Nobody but a browser can say that a page stopped shifting,
// or that a browser stopped printing its own message: that half is not seen.

const ROOT = path.resolve(__dirname, "../..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

function sourceOf(...dirs) {
  return dirs.flatMap((dir) =>
    fs.readdirSync(path.join(ROOT, dir), { recursive: true })
      .filter((file) => /\.jsx?$/.test(file))
      .map((file) => read(path.join(dir, file))),
  ).join("\n");
}

describe("lists of the browser checks hold no stale line", () => {
  it("KNOWN_CLS: each page still exists", () => {
    const seeded = ["seed_demo_producers.py", "example_links.py"].flatMap((file) =>
      [...read(`backend/scripts/${file}`).matchAll(/(?:"slug": |^MAIN = )"([a-z-]+)"/gm)].map((m) => `/${m[1]}`));
    const pages = [...Object.keys(SCANNED).flatMap(fixedPages), ...seeded, "/producer/some-id"];
    expect(pages).toContain("/ruach-hasadeh");
    const stale = KNOWN_CLS.filter((row) => !pages.some((page) => row.path.test(page))).map((row) => String(row.path));
    expect(stale, "stale: no such page any more, delete the row").toEqual([]);
  });

  it("CONSOLE_ALLOW: a line for a test's own fake address still has that test", () => {
    const rows = CONSOLE_ALLOW.filter((row) => row.pattern.source.includes("bread"));
    const used = read("frontend/e2e/flows/manual/admin-producers-queue.spec.ts").includes("bread.jpg");
    expect(used ? [] : rows.map((row) => String(row.pattern)), "stale: no test uses this address any more").toEqual([]);
  });

  it("first-frame KNOWN: each row's proof still exists and names the list", () => {
    const spec = read("frontend/e2e/flows/57-first-frame-controls.spec.ts");
    const proofs = [...spec.matchAll(/provenBy: "([^"]+)"/g)].map((m) => m[1]);
    expect(proofs).toContain("heldScripts");
    const files = proofs.filter((proof) => proof !== "heldScripts");
    const missing = files.filter((file) =>
      !fs.existsSync(path.join(ROOT, "frontend", file)) || !read(`frontend/${file}`).includes("KNOWN row of e2e/flows/57-first-frame-controls"));
    expect(missing, "no such proof any more: delete the row, or prove it again").toEqual([]);
  });

  it("CONSOLE_ALLOW: a line for another company's script still has that script in the app", () => {
    const source = sourceOf("frontend/app", "frontend/components", "frontend/lib");
    const scripts = { GSI_LOGGER: "accounts.google.com/gsi/client", "gsi": "accounts.google.com/gsi/client", "speed-insights": "@vercel/speed-insights" };
    const named = Object.entries(scripts).map(([mark, script]) => [CONSOLE_ALLOW.filter((row) => row.pattern.source.includes(mark)), script]);
    expect(named.every(([rows]) => rows.length > 0), "a mark here matches no line: delete it").toBe(true);
    const stale = named.filter(([, script]) => !source.includes(script)).flatMap(([rows]) => rows.map((row) => String(row.pattern)));
    expect(stale, "stale: the app no longer loads this script").toEqual([]);
  });

  it("ALLOWED_BETWEEN: each block is still drawn somewhere", () => {
    const source = sourceOf("frontend/app", "frontend/components");
    const stale = ALLOWED_BETWEEN.filter((id) => !new RegExp(`["'\`]${id}["'\`]`).test(source));
    expect(stale, "stale: no component has this data-testid any more").toEqual([]);
  });
});
