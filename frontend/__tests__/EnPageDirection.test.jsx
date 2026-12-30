/**
 * /en is laid out left to right all the way down. The root was fixed in
 * MEH-1892; public components that pinned right-to-left on themselves were
 * not, so the map's filter row ran backwards there. The lint rule holds the
 * attribute; the row's own behaviour (wheel, arrow keys, fade side) is here.
 * What only a real engine computes is in e2e/flows/39-en-locale-direction.spec.ts.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ESLint, Linter } from "eslint";
import { NextIntlClientProvider } from "next-intl";
import plugin from "../eslint-rules/page-direction.mjs";
import en from "@/messages/en.json";
import ChipScrollRow from "@/components/ChipScrollRow";
import DateCalendar from "@/components/ui/DateCalendar";
import DateField from "@/components/ui/DateField";
import WhereSection from "@/components/offer-detail/WhereSection";
import ProductFacts from "@/components/public/ProductFacts";
import ProducerPosts from "@/app/[locale]/producer/[id]/components/ProducerPosts";
import MapPickupPointPanel from "@/app/[locale]/map/components/MapPickupPointPanel";

const CHIPS = [
  { key: "all", label: "All" },
  { key: "bread", label: "Bakery" },
  { key: "meat", label: "Meat & fish" },
];

function mountRow() {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Jerusalem">
      <ChipScrollRow variant="category" activeKey="all" chips={CHIPS} onChipClick={() => {}} />
    </NextIntlClientProvider>,
  );
  const row = screen.getByRole("toolbar");
  row.scrollBy = vi.fn();
  return row;
}

function setScroll(row, scrollLeft) {
  for (const [k, value] of Object.entries({ scrollWidth: 1000, clientWidth: 500, scrollLeft })) {
    Object.defineProperty(row, k, { value, configurable: true });
  }
  fireEvent.scroll(row);
}

const fade = (row, side) => row.style.getPropertyValue(`--chip-fade-${side}`);

describe.each([
  // dir, wheel down scrolls by, key that moves to the next chip, which mask stop fades at the row's end
  ["ltr", 50, "ArrowRight", "start"],
  ["rtl", -50, "ArrowLeft", "end"],
])("filter row on a dir=%s page", (dir, wheelLeft, nextKey, endStop) => {
  const original = window.matchMedia;
  beforeEach(() => {
    document.documentElement.setAttribute("dir", dir);
    window.matchMedia = (query) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} });
  });
  afterEach(() => {
    document.documentElement.removeAttribute("dir");
    window.matchMedia = original;
  });

  it("sets no direction of its own", () => {
    mountRow();
    // The whole tree of the row: nothing in it, or around it, says a direction.
    expect(document.body.innerHTML).not.toMatch(/\bdir=|direction:/);
  });

  it("the wheel moves toward the row's end", () => {
    const row = mountRow();
    setScroll(row, dir === "ltr" ? 100 : -100);
    fireEvent.wheel(row, { deltaY: 50, deltaMode: 0 });
    expect(row.scrollBy).toHaveBeenCalledWith({ left: wheelLeft });
  });

  it("the arrow key moves focus to the chip on that side", () => {
    mountRow();
    const [first, second] = screen.getAllByRole("button").filter((b) => b.hasAttribute("data-roving-chip"));
    first.focus();
    fireEvent.keyDown(first, { key: nextKey });
    expect(second).toHaveFocus();
  });

  it("at its start, the row fades only on the side that hides chips", () => {
    const row = mountRow();
    setScroll(row, 0);
    expect(fade(row, endStop)).toBe("48px");
    expect(fade(row, endStop === "end" ? "start" : "end")).toBe("0px");
  });
});

describe("the date field on /en", () => {
  it.each([["en", /Thu, Dec 24, 2026/], ["he", /24\.12\.2026/]])("%s: the chosen day is written, and read out, in the page's language", (locale, day) => {
    render(
      <NextIntlClientProvider locale={locale} messages={{ common: { date_field: { choose: "x" } } }} timeZone="Asia/Jerusalem">
        <DateField aria-label="Pickup" value="2026-12-24" onChange={() => {}} />
      </NextIntlClientProvider>,
    );
    const field = screen.getByRole("button", { name: day });
    expect(field.textContent).toMatch(day);
  });
});

describe("the calendar on /en", () => {
  const month = new Date(2026, 11, 24);
  it.each([["en", "ltr", "December"], ["he", "rtl", "דצמבר"]])("%s: %s, month named in the page's language", (locale, dir, name) => {
    const { container } = render(
      <NextIntlClientProvider locale={locale} messages={{}} timeZone="Asia/Jerusalem">
        <DateCalendar selected={month} onSelect={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(container.innerHTML).toContain(`dir="${dir}"`);
    expect(container.innerHTML).not.toContain(`dir="${dir === "ltr" ? "rtl" : "ltr"}"`);
    expect(container).toHaveTextContent(name);
  });

  // WCAG 2.5.3: the number on the day is a whole word of its spoken name.
  it.each(["en", "he"])("%s: every day's name says the number it shows", (locale) => {
    render(
      <NextIntlClientProvider locale={locale} messages={{}} timeZone="Asia/Jerusalem">
        <DateCalendar selected={month} onSelect={() => {}} />
      </NextIntlClientProvider>,
    );
    const names = screen.getAllByRole("button", { name: /2026/ }).map((b) => [b.textContent, b.getAttribute("aria-label")]);
    expect(names).toHaveLength(31);
    expect(names.filter(([day, name]) => !name?.split(/[\s,]+/).includes(day || ""))).toEqual([]);
  });
});

// globals.css gives a Hebrew sentence on /en its own direction by this mark; without
// it «…הקבוצה, 08:00-13:00.» ends with the full stop on the wrong side.
describe("a sentence the business wrote is marked Hebrew on /en", () => {
  const NOTE = "איסוף מהמאפייה, 08:00-13:00.";
  it.each([
    ["pickup row of an offer", () => <WhereSection title="Pickup" headingId="w" rows={[{ key: "pickup", Icon: () => null, label: "Pickup:", text: NOTE }]} />],
    ["storage of a product", () => <ProductFacts product={{ id: "1", name: "x", storage_info: NOTE }} />],
    ["an update of a business", () => <ProducerPosts posts={[{ id: "1", body: NOTE, image_url: null, created_at: "2026-12-11T10:00:00", expires_at: "2027-01-10T10:00:00" }]} />],
    ["the note of a pickup point", () => <MapPickupPointPanel producer={{ id: "1" }} location={{ kind: "pickup", pickup_note: NOTE }} />],
  ])("%s", (_where, part) => {
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Jerusalem">
        {part()}
      </NextIntlClientProvider>,
    );
    expect(screen.getByText(NOTE)).toHaveAttribute("lang", "he");
  });
});

const lintIds = (code, rule) =>
  new Linter()
    .verify(code, [{ files: ["**/*.jsx"], languageOptions: { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } }, plugins: { p: plugin }, rules: { [`p/${rule}`]: "error" } }], "components/X.jsx")
    .map((m) => m.messageId || `fatal: ${m.message}`);

describe("page-direction/arrow-follows-page", () => {
  it.each(["<CaretLeft size={14} />;", '<ArrowRight className="shrink-0" />;'])("reports %s", (code) => {
    expect(lintIds(code, "arrow-follows-page")).toEqual(["fixed"]);
  });
  it.each(['<CaretLeft className="ltr:rotate-180" />;', '<ArrowRight className="rtl:rotate-180" />;', "<CaretLeft className={side} />;", "<CaretDown />;"])("leaves alone %s", (code) => {
    expect(lintIds(code, "arrow-follows-page")).toEqual([]);
  });
});

describe("page-direction/no-pinned-rtl", () => {
  const ids = (code) => lintIds(code, "no-pinned-rtl");

  it.each(['<div dir="rtl" />;', "<div dir={'rtl'} />;", "<div dir={`rtl`} />;", '<div style={{ direction: "rtl" }} />;', 'const s = { "direction": "rtl" };'])("reports %s", (code) => {
    expect(ids(code)).toEqual(["pinned"]);
  });
  it.each(['<div dir="ltr" />;', '<div dir="auto" />;', '<div dir={isEn ? "ltr" : "rtl"} />;', 'const x = { align: "rtl" };', '// dir="rtl"'])("leaves alone %s", (code) => {
    expect(ids(code)).toEqual([]);
  });

  // The first read of the config pulls in every plugin from disk (over 5 s on a
  // machine that just started), so it runs before the test's own clock.
  const eslint = new ESLint();
  beforeAll(() => eslint.calculateConfigForFile("components/ChipScrollRow.jsx"), 60_000);

  it("is on for public components and off for Hebrew-only files", async () => {
    const on = async (file) => !!(await eslint.calculateConfigForFile(file)).rules["page-direction/no-pinned-rtl"]?.[0];
    expect(await on("components/ChipScrollRow.jsx")).toBe(true);
    expect(await on("app/[locale]/map/components/FilterChipsBar.jsx")).toBe(true);
    expect(await on("app/[locale]/admin/copy/page.js")).toBe(false);
    expect(await on("app/[locale]/producer/dashboard/page.js")).toBe(false);
    expect(await on("components/brand/LogoLockup.jsx")).toBe(false);
  });
});
