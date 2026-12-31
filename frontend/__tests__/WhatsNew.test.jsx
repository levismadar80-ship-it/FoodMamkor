/**
 * MEH-3200: «מה חדש» for business owners + the one-time welcome card.
 *
 * Cells covered (CLAUDE.md 5-state rule, state × count):
 *   releases 0 / 1 / many  ×  seen / unseen   (pure helpers, synthetic lists)
 *   card: unseen → open; × → closed and remembered; seen → absent
 *   row: dot while unseen, no dot once seen, gone with 0 releases
 *   card: «לכל העדכונים» also marks seen; storage that throws never breaks it
 *   archive page: 0 (empty line) / 1 / many × months closed / open; every line
 *   once, word for word; card cut at three lines
 *   welcome: new business → shown; dismissed / old / no date → not shown
 * Plus the data contract: every release line exists in he AND en, nothing extra.
 * Rendered with the real message files so copy is read, not keys.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));

// `list` overrides what visibleReleases() returns: [] = zero, two entries = many.
const releasesMock = vi.hoisted(() => ({ list: null }));
vi.mock("@/lib/whats-new", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    visibleReleases: (...a) => releasesMock.list ?? real.visibleReleases(...a),
  };
});

import {
  TOP_UPDATES,
  UPDATE_LINKS,
  labelKey,
  WHATS_NEW_AREAS,
  WHATS_NEW_RELEASES,
  WHATS_NEW_SEEN_KEY,
  compareVersions,
  groupByMonth,
  latestRelease,
  unseenRelease,
  updatesOf,
  visibleReleases,
} from "@/lib/whats-new";
import { WELCOME_DISMISSED_KEY, isNewBusiness, useOwnerWelcome } from "@/hooks/useWhatsNew";
import WhatsNewCard from "@/components/producer/WhatsNewCard";
import WhatsNewRow from "@/components/producer/WhatsNewRow";
import OwnerWelcomeCard from "@/components/producer/OwnerWelcomeCard";
import WhatsNewPage from "@/app/[locale]/producer/dashboard/whats-new/page";
import { shown, shownText } from "./helpers/shown-text";

const wrap = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);
// The newest release WITH lines: a patch with items: 0 (1.5.2) is never shown.
const newest = visibleReleases()[0];
const news = he.dashboard.producer.whats_new;
// The matchers read a page's no-break space (before «₪») as a plain one.
const plain = (text) => text.replace(/\u00A0/g, " ");
const lines = (key) => Object.values(news.releases[key]).map(plain);
const at = (bag, id) => id.split(".").reduce((o, k) => o?.[k], bag);

const R = (version, items) => ({ version, key: `v${version.replaceAll(".", "_")}`, date: "2026-11-15", items });

beforeEach(() => {
  window.localStorage.clear();
  releasesMock.list = null;
  vi.restoreAllMocks();
});

describe("lib/whats-new — pure helpers", () => {
  it("compareVersions orders numerically, not as text", () => {
    expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.5.1", "1.5.1")).toBe(0);
    expect(compareVersions("1.5.0", "1.5.1")).toBeLessThan(0);
  });

  it("0 releases: nothing latest, nothing unseen", () => {
    expect(latestRelease([])).toBeNull();
    expect(unseenRelease(null, [])).toBeNull();
  });

  it("a release with items: 0 is never shown", () => {
    expect(visibleReleases([R("1.6.0", 0)])).toEqual([]);
    expect(unseenRelease(null, [R("1.6.0", 0), R("1.5.1", 2)])?.version).toBe("1.5.1");
  });

  it("1 release: unseen until that version is marked, then seen", () => {
    const list = [R("1.5.1", 3)];
    expect(unseenRelease(null, list)?.version).toBe("1.5.1");
    expect(unseenRelease("1.5.1", list)).toBeNull();
  });

  it("many releases: an older seen version still shows the newest", () => {
    const list = [R("1.7.0", 2), R("1.6.0", 1), R("1.5.1", 3)];
    expect(unseenRelease("1.5.1", list)?.version).toBe("1.7.0");
    expect(unseenRelease("1.7.0", list)).toBeNull();
  });
});

describe("release data contract", () => {
  it("versions are unique and newest first", () => {
    const v = WHATS_NEW_RELEASES.map((r) => r.version);
    expect(new Set(v).size).toBe(v.length);
    for (let i = 1; i < v.length; i += 1) expect(compareVersions(v[i - 1], v[i])).toBeGreaterThan(0);
  });

  it("every line exists, non-empty, in he and en — and no line is left over", () => {
    for (const msgs of [he, en]) {
      const bag = msgs.dashboard.producer.whats_new.releases;
      expect(Object.keys(bag).sort()).toEqual(WHATS_NEW_RELEASES.filter((r) => r.items > 0).map((r) => r.key).sort());
      for (const r of WHATS_NEW_RELEASES.filter((x) => x.items > 0)) {
        const want = Array.from({ length: r.items }, (_, i) => `i${i}`);
        expect(Object.keys(bag[r.key])).toEqual(want);
        for (const k of want) expect(bag[r.key][k].trim().length).toBeGreaterThan(0);
      }
    }
  });
});

describe("areas, links and titles contract", () => {
  it("every line has a known area, every link a target and a label in he and en", () => {
    for (const rel of visibleReleases()) {
      expect(rel.areas, rel.version).toHaveLength(rel.items);
      for (const a of rel.areas) expect(Object.keys(WHATS_NEW_AREAS)).toContain(a);
      for (const i of Object.keys(rel.links ?? {})) expect(Number(i)).toBeLessThan(rel.items);
    }
    for (const u of updatesOf(visibleReleases())) for (const l of u.links) expect(UPDATE_LINKS[l], `${u.id} → ${l}`).toBeTruthy();
    for (const msgs of [he, en]) {
      const p = msgs.dashboard.producer;
      for (const [kind, ids] of /** @type {const} */ ([["links", Object.keys(UPDATE_LINKS)], ["areas", Object.keys(WHATS_NEW_AREAS)]])) {
        for (const id of ids) expect(at(p, labelKey(kind, id)), `${kind}.${id}`).toEqual(expect.any(String));
        // A label nothing shows is a leftover: every own key has its id.
        for (const id of Object.keys(p.whats_new[kind])) expect(labelKey(kind, id)).toBe(`whats_new.${kind}.${id}`);
        expect(ids).toEqual(expect.arrayContaining(Object.keys(p.whats_new[kind])));
      }
    }
  });

  it("the lines that stand open have a title in he and en, and no title is left without its line", () => {
    const ids = updatesOf(visibleReleases()).map((u) => u.id);
    for (const msgs of [he, en]) {
      const { titles } = msgs.dashboard.producer.whats_new;
      for (const id of ids.slice(0, TOP_UPDATES)) {
        expect(at(titles, id), `title for ${id}`).toBeTruthy();
      }
      for (const [k, bag] of Object.entries(titles)) for (const i of Object.keys(bag)) expect(ids).toContain(`${k}.${i}`);
    }
  });

  it("groupByMonth: months in order, areas in the fixed order, nothing lost; [] → []", () => {
    expect(groupByMonth([])).toEqual([]);
    const got = groupByMonth(updatesOf([
      { ...R("1.7.0", 2), date: "2026-12-02", areas: ["page", "orders"] },
      { ...R("1.6.0", 1), date: "2026-12-01", areas: ["orders"] },
      { ...R("1.5.1", 1), date: "2026-11-15", areas: ["reviews"] },
    ]));
    expect(got.map((m) => [m.month, m.count, m.areas.map((a) => [a.area, a.updates.map((u) => u.id)])])).toEqual([
      ["2026-12", 3, [["orders", ["v1_7_0.i1", "v1_6_0.i0"]], ["page", ["v1_7_0.i0"]]]],
      ["2026-11", 1, [["reviews", ["v1_5_1.i0"]]]],
    ]);
  });
});

describe("WhatsNewCard (placement א׳)", () => {
  it("many: three titled updates across releases, though the newest release has one line", () => {
    wrap(<WhatsNewCard />);
    const card = screen.getByTestId("whats-new-card");
    expect(within(card).getByRole("heading", { level: 2 })).toHaveTextContent("חדש במהמקור");
    const items = within(card).getAllByRole("listitem");
    const top = updatesOf(visibleReleases()).slice(0, TOP_UPDATES);
    expect(items).toHaveLength(3);
    items.forEach((li, i) => {
      expect(li).toHaveTextContent(at(news.titles, top[i].id));
      expect(li).toHaveTextContent(shown(plain(at(news.releases, top[i].id))));
    });
    expect(within(card).getByRole("link", { name: "לכל העדכונים" })).toHaveAttribute("href", "/producer/dashboard/whats-new");
  });

  it("1: a single update in all shows one", () => {
    releasesMock.list = [{ ...newest, items: 1 }];
    wrap(<WhatsNewCard />);
    expect(within(screen.getByTestId("whats-new-card")).getAllByRole("listitem")).toHaveLength(1);
  });

  it("× closes it and remembers the version", () => {
    wrap(<WhatsNewCard />);
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(screen.queryByTestId("whats-new-card")).toBeNull();
    expect(window.localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe(newest.version);
  });

  it("«לכל העדכונים» marks the release seen too", () => {
    wrap(<WhatsNewCard />);
    fireEvent.click(screen.getByRole("link", { name: "לכל העדכונים" }));
    expect(window.localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe(newest.version);
  });

  it("storage that throws: the card still renders and closes without an error", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    wrap(<WhatsNewCard />);
    expect(screen.getByTestId("whats-new-card")).toBeInTheDocument();
    expect(() => fireEvent.click(screen.getByRole("button", { name: "סגירה" }))).not.toThrow();
  });

  it("seen: renders nothing", () => {
    window.localStorage.setItem(WHATS_NEW_SEEN_KEY, newest.version);
    const { container } = wrap(<WhatsNewCard />);
    expect(container.innerHTML).toBe("");
  });
});

describe("WhatsNewRow (placement ג׳)", () => {
  it("unseen: dot with its screen-reader text; the link goes to the archive", () => {
    wrap(<WhatsNewRow />);
    const row = screen.getByTestId("whats-new-row");
    expect(row).toHaveTextContent("מה חדש במהמקור");
    expect(within(row).getByTestId("whats-new-dot")).toHaveTextContent("יש עדכון חדש");
    expect(within(row).getByRole("link", { name: "לקריאה" })).toHaveAttribute("href", "/producer/dashboard/whats-new");
  });

  it("0 releases: no row at all", () => {
    releasesMock.list = [];
    const { container } = wrap(<WhatsNewRow />);
    expect(container.innerHTML).toBe("");
  });

  it("closing the card clears the row's dot on the same page", () => {
    wrap(
      <>
        <WhatsNewCard />
        <WhatsNewRow />
      </>,
    );
    expect(screen.getByTestId("whats-new-dot")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(screen.queryByTestId("whats-new-dot")).toBeNull();
    expect(screen.getByTestId("whats-new-row")).toBeInTheDocument();
  });
});

describe("links", () => {
  const r = (over) => ({ ...newest, key: "v1_5_24", items: 1, date: "2026-11-30", areas: ["deals"], links: undefined, ...over });

  it("the two that open a section carry its anchor", () => {
    expect(UPDATE_LINKS.staff).toBe("/producer/dashboard/tools#staff");
    expect(UPDATE_LINKS.payment).toBe("/producer/dashboard/edit#payment-info");
  });

  // The rescue page is a 404 while the flag is off (production today).
  it.each([["true", ["rescue", "group_buys"]], ["", ["group_buys"]]])("rescue flag %j: deals link to %j", (flag, expected) => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", flag);
    expect(updatesOf([r()])[0].links).toEqual(expected);
    vi.unstubAllEnvs();
  });

  it("a month's area shows its own tools first, then what single lines add, each once", () => {
    const [month] = groupByMonth(updatesOf([
      r({ items: 3, areas: ["orders", "orders", "orders"], links: { 0: ["staff"], 2: ["staff"] } }),
    ]));
    expect(month.areas[0].links).toEqual(["orders", "staff"]);
  });
});

describe("archive page", () => {
  const all = updatesOf(visibleReleases());

  it("many: three titled updates, the newest marked «חדש», and marks it seen", () => {
    wrap(<WhatsNewPage />);
    const items = screen.getAllByTestId("whats-new-update");
    expect(items).toHaveLength(TOP_UPDATES);
    items.forEach((li, i) => {
      expect(within(li).getByRole("heading", { level: 2 })).toHaveTextContent(at(news.titles, all[i].id));
      expect(li).toHaveTextContent(shown(plain(at(news.releases, all[i].id))));
      expect(within(li).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(all[i].links.map((l) => UPDATE_LINKS[l]));
    });
    expect(screen.getAllByTestId("whats-new-latest")).toHaveLength(1);
    expect(within(items[0]).getByTestId("whats-new-latest")).toHaveTextContent("חדש");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("מה חדש במהמקור");
    expect(window.localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe(newest.version);
  });

  it("many: every line is on the page exactly once, word for word", () => {
    wrap(<WhatsNewPage />);
    const all = Object.values(news.releases).flatMap((r) => Object.values(r));
    expect(all.length).toBeGreaterThan(TOP_UPDATES);
    for (const line of all) expect(screen.getAllByText(shownText(line)), line).toHaveLength(1);
    const listed = screen.getAllByTestId("whats-new-month").flatMap((m) => within(m).getAllByRole("listitem", { hidden: true }));
    expect(listed).toHaveLength(all.length - TOP_UPDATES);
  });

  it("many: months start closed with a count, and open on a click", () => {
    releasesMock.list = [
      { ...newest, links: undefined, key: "v1_5_49", items: 6, date: "2026-12-22", areas: ["page", "orders", "page", "orders", "products", "insights"] },
      { ...newest, links: undefined, key: "v1_5_24", items: 1, date: "2026-11-30", areas: ["products"] },
    ];
    wrap(<WhatsNewPage />);
    const [dec, nov] = screen.getAllByTestId("whats-new-month");
    expect(dec.open).toBe(false);
    expect(within(dec).getByText("דצמבר 2026")).toBeInTheDocument();
    expect(within(dec).getByText("3 עדכונים: הזמנות, מוצרים ותפריט ועוד")).toBeInTheDocument();
    expect(within(nov).getByText("עדכון אחד: מוצרים ותפריט")).toBeInTheDocument();
    fireEvent.click(within(dec).getByText("דצמבר 2026"));
    expect(dec.open).toBe(true);
    expect(within(within(dec).getByTestId("whats-new-area-orders")).getByRole("link")).toHaveAttribute("href", "/producer/dashboard/orders");
  });

  it("one line in a closed month: opened, it carries its own link, not only the area's", () => {
    releasesMock.list = [
      { ...newest, key: "v1_5_49", items: 3, date: "2026-12-22", areas: ["page", "orders", "page"] },
      { ...newest, key: "v1_5_15", items: 1, date: "2026-11-25", areas: ["orders"], links: { 0: ["staff"] } },
    ];
    wrap(<WhatsNewPage />);
    const month = screen.getByTestId("whats-new-month");
    fireEvent.click(within(month).getByText("עדכון אחד: הזמנות"));
    expect(month.open).toBe(true);
    expect(within(month).getAllByRole("listitem")).toHaveLength(1);
    expect(within(month).getByRole("link", { name: "להוספת עובדים" })).toHaveAttribute("href", "/producer/dashboard/tools#staff");
  });

  it("1: one update and no «עוד עדכונים»", () => {
    releasesMock.list = [{ ...newest, items: 1 }];
    wrap(<WhatsNewPage />);
    expect(screen.getAllByTestId("whats-new-update")).toHaveLength(1);
    expect(screen.queryByTestId("whats-new-earlier")).toBeNull();
  });

  it("0: shows the empty line instead of a list", () => {
    releasesMock.list = [];
    wrap(<WhatsNewPage />);
    expect(screen.getByTestId("whats-new-empty")).toHaveTextContent("עוד אין עדכונים. כשמשהו ישתנה, הוא יופיע כאן.");
    expect(screen.queryByTestId("whats-new-update")).toBeNull();
  });
});

describe("welcome card", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2026, 10, 15, 12);

  it("isNewBusiness: day 0, 29 and 30 yes; day 31, missing or bad date no", () => {
    expect(isNewBusiness(new Date(now).toISOString(), now)).toBe(true);
    expect(isNewBusiness(new Date(now - 29 * DAY).toISOString(), now)).toBe(true);
    expect(isNewBusiness(new Date(now - 30 * DAY).toISOString(), now)).toBe(true);
    expect(isNewBusiness(new Date(now - 31 * DAY).toISOString(), now)).toBe(false);
    expect(isNewBusiness(null, now)).toBe(false);
    expect(isNewBusiness("not a date", now)).toBe(false);
  });

  it("useOwnerWelcome with storage that throws: shown, and dismiss hides it without an error", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    const created = new Date().toISOString();
    const h = renderHook(({ c }) => useOwnerWelcome(c), { initialProps: { c: created } });
    expect(h.result.current.show).toBe(true);
    act(() => h.result.current.dismiss());
    expect(h.result.current.show).toBe(false);
    // A later re-read (new created_at value) must not bring it back this visit.
    h.rerender({ c: new Date(Date.parse(created) - 1000).toISOString() });
    expect(h.result.current.show).toBe(false);
  });

  it("useOwnerWelcome.ready: false until worked out for the current created_at", () => {
    const h = renderHook(({ c }) => useOwnerWelcome(c), { initialProps: { c: undefined } });
    expect(h.result.current.ready).toBe(true);
    // The profile lands: the very render that carries the new date is not ready.
    const seen = [];
    const probe = renderHook(({ c }) => { const r = useOwnerWelcome(c); seen.push([c, r.ready]); return r; }, { initialProps: { c: undefined } });
    const created = new Date().toISOString();
    probe.rerender({ c: created });
    expect(seen).toContainEqual([created, false]);
    expect(probe.result.current.ready).toBe(true);
    expect(probe.result.current.show).toBe(true);
  });

  it("useOwnerWelcome: shown for a new business until dismissed, then never again", () => {
    const created = new Date().toISOString();
    const first = renderHook(() => useOwnerWelcome(created));
    expect(first.result.current.show).toBe(true);
    act(() => first.result.current.dismiss());
    expect(first.result.current.show).toBe(false);
    expect(window.localStorage.getItem(WELCOME_DISMISSED_KEY)).toBe("1");
    const again = renderHook(() => useOwnerWelcome(created));
    expect(again.result.current.show).toBe(false);
  });

  it("renders the approved copy; «סגירה» calls onClose; no stage → no bar, no stage buttons", () => {
    const onClose = vi.fn();
    const onSupport = vi.fn();
    wrap(<OwnerWelcomeCard onClose={onClose} onSupport={onSupport} />);
    const card = screen.getByTestId("owner-welcome");
    expect(within(card).getByRole("heading")).toHaveTextContent("ברוכים הבאים למהמקור");
    expect(card).toHaveTextContent("אנחנו צוות מהמקור. כל חנות עוברת אצלנו אישור אישי, ואנחנו כאן לכל שאלה.");
    expect(within(card).queryByTestId("owner-welcome-stages")).toBeNull();
    expect(within(card).queryByRole("link")).toBeNull();
    // MEH-3720: one contact sheet with every channel, not WhatsApp only.
    fireEvent.click(within(card).getByRole("button", { name: "שאלה? כתבו לנו" }));
    expect(onSupport).toHaveBeenCalledOnce();
    fireEvent.click(within(card).getByRole("button", { name: "סגירה" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  // MEH-4467: the three stages, the current one marked, its next step and buttons.
  it.each([
    ["draft", 0, "כשכל הצעדים מסומנים, שולחים את החנות שלכם לבדיקה. הבדיקה מסתיימת בדרך כלל תוך 3 ימי עסקים.", []],
    ["pending", 1, "החנות שלכם אצלנו בבדיקה, בדרך כלל תוך 3 ימי עסקים. נעדכן אתכם כשהיא עולה לאוויר. בינתיים אפשר להמשיך לערוך אותה.", [["תצוגה מקדימה של החנות שלכם", "/producer/dashboard/preview"]]],
  ])("stage %s: step %i is current, its next line and its links", (stage, current, next, links) => {
    wrap(<OwnerWelcomeCard onClose={() => {}} stage={stage} />);
    const steps = within(screen.getByRole("list", { name: "השלבים של החנות שלכם" })).getAllByRole("listitem");
    expect(steps.map((s) => s.textContent)).toEqual(["מכינים את החנות שלכם", "בבדיקה אצלנו", "באוויר"]);
    expect(steps.map((s) => s.getAttribute("aria-current"))).toEqual(
      [0, 1, 2].map((i) => (i === current ? "step" : null)),
    );
    expect(screen.getByTestId("owner-welcome-next")).toHaveTextContent(next);
    const got = screen.queryAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")]);
    expect(got).toEqual(links);
  });

  // MEH-4467 (23/12): a live page needs one thing said, so the card is that line.
  it("stage live: one line, «שיתוף החנות שלכם», «סגירה» and the checklist; no stages, no greeting, no question link", () => {
    const onClose = vi.fn();
    wrap(<OwnerWelcomeCard onClose={onClose} onSupport={() => {}} stage="live"><div data-testid="kid" /></OwnerWelcomeCard>);
    const card = screen.getByRole("region", { name: "ברוכים הבאים למהמקור" });
    expect(within(card).getByTestId("owner-welcome-next")).toHaveTextContent("החנות שלכם באוויר. עכשיו כדאי לשתף אותה עם הלקוחות שלכם.");
    expect(within(card).getByTestId("kid")).toBeInTheDocument();
    expect(within(card).queryByTestId("owner-welcome-stages")).toBeNull();
    expect(within(card).queryByTestId("owner-welcome-support")).toBeNull();
    expect(within(card).getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([["שיתוף החנות שלכם", "/producer/dashboard/share"]]);
    fireEvent.click(within(card).getByRole("button", { name: "סגירה" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("children (the checklist) render inside the card, between the stages and the next line", () => {
    wrap(
      <OwnerWelcomeCard onClose={() => {}} stage="draft">
        <div data-testid="kid" />
      </OwnerWelcomeCard>,
    );
    const card = screen.getByTestId("owner-welcome");
    const order = [...card.querySelectorAll("[data-testid]")].map((e) => e.getAttribute("data-testid"));
    expect(order.indexOf("owner-welcome-stages")).toBeLessThan(order.indexOf("kid"));
    expect(order.indexOf("kid")).toBeLessThan(order.indexOf("owner-welcome-next"));
  });
});
