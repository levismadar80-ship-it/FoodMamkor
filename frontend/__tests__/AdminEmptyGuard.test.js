/** The «nothing here» box of an admin list has one owner, AdminEmpty (MEH-4467). */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const BOX = ["border", "p-8", "text-center", "text-fg-muted"];
const handWritten = (src) =>
  [...src.matchAll(/className="([^"]*)"/g)].filter(([, c]) => BOX.every((b) => c.split(/\s+/).includes(b))).length;

describe("the empty box of an admin list", () => {
  it("self-test: the old copy is caught, whatever its corner", () => {
    expect(handWritten('<div className="bg-surface border border-border rounded-md p-8 text-center text-fg-muted">')).toBe(1);
    expect(handWritten('<div className="py-10 text-center text-fg-muted">')).toBe(0);
  });

  it("is written in AdminEmpty only", () => {
    const files = ["app/[locale]/admin", "components/admin"].flatMap((d) =>
      fs.readdirSync(path.join(ROOT, d), { recursive: true }).map((f) => path.join(d, String(f))),
    ).filter((f) => /\.jsx?$/.test(f));
    expect(files.length, "corpus control").toBeGreaterThan(60);
    const hits = files.filter((f) => handWritten(fs.readFileSync(path.join(ROOT, f), "utf8")));
    expect(hits).toEqual(["components/admin/AdminEmpty.jsx"]);
  });
});
