/**
 * /share answers a 308 to /recommend on this site only (MEH-4900). Runs the
 * real route handler: it gets no layout, so it checks the language itself.
 */
import { describe, it, expect } from "vitest";
import { GET } from "@/app/[locale]/share/route";

const ask = (locale) =>
  GET(new Request("https://site.example/x/share"), { params: Promise.resolve({ locale }) });

describe("/share redirect", () => {
  // Which prefix a language gets is next-intl's (setup.js stands in for it).
  it.each(["he", "en"])("%s stays on this site", async (locale) => {
    const res = await ask(locale);
    expect(res.status).toBe(308);
    const target = new URL(res.headers.get("location"));
    expect(target.origin).toBe("https://site.example");
    expect(target.pathname + target.hash).toBe("/recommend#share");
  });

  it.each(["fr", "\\other.example", "/other.example"])("%s is not a language: 404", async (locale) => {
    const res = await ask(locale);
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
  });
});
