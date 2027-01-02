/**
 * Refs MEH-4821 (Sapir 01/01/2027): a link that opens a new window says so to a
 * screen reader, once. ui/Link and ui/ExternalLink say it by themselves; a
 * link from i18n/navigation or a plain <a> points at the words.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import Link from "@/components/ui/Link";
import ExternalLink from "@/components/ui/ExternalLink";
import NewWindowHint from "@/components/ui/NewWindowHint";

const ROOT = path.resolve(__dirname, "..");
const SAYS = he.a11y.new_window;
const wrap = (ui) => render(<NextIntlClientProvider locale="he" messages={he}><p id="own">שלנו</p>{ui}<NewWindowHint /></NextIntlClientProvider>);
const link = () => screen.getByRole("link");

describe("the shared links", () => {
  it.each([
    ["ui/Link", <Link key="l" href="/terms" target="_blank">תנאים</Link>],
    ["ui/ExternalLink", <ExternalLink key="e" href="https://a.b" newTab>תנאים</ExternalLink>],
    ["ui/ExternalLink by target", <ExternalLink key="t" href="https://a.b" target="_blank">תנאים</ExternalLink>],
  ])("%s says a new window, and its name stays", (_n, ui) => {
    wrap(ui);
    expect(link()).toHaveAccessibleName("תנאים");
    expect(link()).toHaveAccessibleDescription(SAYS);
  });

  it.each([
    ["ui/Link", <Link key="l" href="/terms" target="_blank" aria-describedby="own">תנאים</Link>],
    ["ui/ExternalLink", <ExternalLink key="e" href="https://a.b" newTab aria-describedby="own">תנאים</ExternalLink>],
  ])("%s keeps a description of its own", (_n, ui) => {
    wrap(ui);
    expect(link()).toHaveAccessibleDescription(`שלנו ${SAYS}`);
  });

  it.each([
    ["the same window", <Link key="s" href="/terms">תנאים</Link>],
    ["the same window, outside", <ExternalLink key="o" href="mailto:a@b.c">תנאים</ExternalLink>],
    ["words that already say it", <ExternalLink key="h" href="https://a.b" newTab hint={false}>תנאים</ExternalLink>],
  ])("adds nothing for %s", (_n, ui) => {
    wrap(ui);
    expect(link()).not.toHaveAttribute("aria-describedby");
  });

  it("the words are on every page", () => {
    expect(fs.readFileSync(path.join(ROOT, "app/[locale]/layout.js"), "utf8")).toContain("<NewWindowHint />");
  });
});

/** Files whose link already says it in its own words, and where. */
const OWN_WORDS = {
  "components/BusinessChatAfterAnswer.jsx": "chat.business.ask_business_aria",
  "components/Footer.jsx": "nav.footer.*_aria",
  "components/GuideArticle.jsx": "its hidden words",
  "components/GuideHelpLine.jsx": "its hidden words",
  "components/VideoChip.jsx": "gallery.video_external_aria",
  "components/mcp/InstallLinks.jsx": "its Label, with a comma",
};

/**
 * The links of a file that open a new window and do not say so.
 * @param {string} code
 */
function silent(code) {
  const names = new Set(["a"]);
  for (const m of code.matchAll(/import \{([^}]*)\} from "@\/i18n\/navigation"/g))
    for (const part of m[1].split(",")) {
      const [name, as, alias, more] = part.trim().split(" "); // «Link» or «Link as X»
      if (name !== "Link" || more !== undefined) continue;
      if (as === undefined) names.add("Link");
      else if (as === "as" && /^\w+$/.test(alias ?? "")) names.add(alias);
    }
  for (const m of code.matchAll(/import (\w+) from "next\/link"/g)) names.add(m[1]);
  const found = [];
  for (const tag of names)
    for (const m of code.matchAll(new RegExp(`<${tag}(?=[\\s])`, "g"))) {
      const end = code.indexOf(`</${tag}>`, m.index);
      const link = code.slice(m.index, end < 0 ? m.index + 600 : end);
      if (link.includes("_blank") && !/NEW_WINDOW_ID|new_window|withNewWindow/.test(link)) found.push(link.slice(0, 80));
    }
  return found;
}

const files = ["app", "components"].flatMap((dir) =>
  fs.readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.jsx?$/.test(e.name))
    .map((e) => path.relative(ROOT, path.join(e.parentPath, e.name)).split(path.sep).join("/")),
).filter((f) => !f.includes("/admin/") && f !== "components/ui/ExternalLink.jsx");
const read = (/** @type {string} */ f) => fs.readFileSync(path.join(ROOT, f), "utf8");

describe("every link outside admin", () => {
  it("self-test: finds a silent link, under any name, and passes one that speaks", () => {
    const nav = 'import { Link as LocaleLink } from "@/i18n/navigation";\n';
    expect(silent(`${nav}<LocaleLink href="/terms" target="_blank">x</LocaleLink>`)).toHaveLength(1);
    expect(silent('<a href="x" target={n ? "_blank" : undefined}>x</a>')).toHaveLength(1);
    expect(silent(`${nav}<LocaleLink href="/terms" target="_blank">x</LocaleLink>`.replace(" target", " aria-describedby={NEW_WINDOW_ID} target"))).toEqual([]);
    expect(silent('import Link from "@/components/ui/Link";\n<Link href="x" target="_blank">x</Link>')).toEqual([]);
  });

  it("says when it opens a new window", () => {
    expect(files.length).toBeGreaterThan(500);
    expect(Object.fromEntries(files.map((f) => [f, silent(read(f))]).filter(([, l]) => l.length))).toEqual({});
  });

  it("turns the words off only where its own words say it", () => {
    const off = files.filter((f) => /hint=\{false\}|hint: false/.test(read(f)) && !f.startsWith("components/ui/"));
    expect(off.sort()).toEqual(Object.keys(OWN_WORDS).sort());
  });
});
