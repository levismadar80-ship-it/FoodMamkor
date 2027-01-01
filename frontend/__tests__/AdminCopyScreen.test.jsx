/**
 * MEH-3672 — /admin/copy («טקסטים באתר»).
 *
 * Cells (5-state rule, count × open/closed):
 *   0 matches               → the empty state, no group
 *   1 group                 → that group, open
 *   many groups, no search  → every group, closed
 *   more than 20 groups     → 20 a page
 *   a search or a screen    → the matching strings, flat, 20 a page
 * Plus the screen filter, «בכל המסכים» for a group every screen reads, and
 * «לא נמצא מסך» for a group no screen reads. Real he.json for the labels, so a
 * missing key shows.
 */
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import CopyScreenClient from "@/app/[locale]/admin/copy/CopyScreenClient";
import { filterCopy } from "@/app/[locale]/admin/copy/copy-filter";

const messages = {
  map: { title: "מפת בתי העסק", cta: "לכל העסקים" },
  nav: { home: "דף הבית" },
  orphan: { x: "טקסט בלי מסך" },
};
const index = {
  screens: ["/", "/map"],
  groups: { map: ["/map"], nav: ["/", "/map"], orphan: [] },
};

const renderScreen = (msgs = messages) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <CopyScreenClient messages={msgs} index={index} />
    </NextIntlClientProvider>,
  );

const groups = () => screen.queryAllByTestId("copy-group");
const rows = () => screen.queryAllByTestId("copy-row");
const status = () => screen.getByTestId("copy-count").textContent;
const search = (value) =>
  fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
const toggle = (at) => {
  groups()[at].open = !groups()[at].open;
  fireEvent(groups()[at], new Event("toggle"));
};
const many = (count) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`k${i}`, `ערך ${i}`]));

describe("AdminCopyScreen", () => {
  it("many groups, no search: every group, closed, with where it is shown", () => {
    renderScreen();
    expect(groups()).toHaveLength(3);
    expect(groups().every((g) => !g.open)).toBe(true);
    // closed: no row is drawn until the block is opened
    expect(screen.queryByText("מפת בתי העסק")).toBeNull();
    toggle(0);
    expect(screen.getByText("מפת בתי העסק")).toBeTruthy();
    expect(screen.getByText(/מופיע ב:/)).toBeTruthy();
    toggle(1);
    expect(within(groups()[1]).getByText(/בכל המסכים/)).toBeTruthy();
    toggle(2);
    expect(
      within(groups()[2]).getByText("לא נמצא מסך שמשתמש בקבוצה הזו"),
    ).toBeTruthy();
  });

  // A group added later showed its code key («billing_kind») among the Hebrew names (MEH-4467).
  it("every group of texts has a name, in both languages, and no name is left of a group that is gone", () => {
    for (const words of [he, en]) expect(Object.keys(words.admin.copy.names).sort()).toEqual(Object.keys(words).sort());
  });

  it("a search lists only the matching strings, with no group", () => {
    renderScreen();
    search("לכל");
    expect(groups()).toHaveLength(0);
    expect(rows()).toHaveLength(1);
    expect(screen.getByText("לכל העסקים")).toBeTruthy();
    expect(screen.getByText("map.cta")).toBeTruthy();
  });

  it("a search by key matches too", () => {
    renderScreen();
    search("nav.home");
    expect(rows()).toHaveLength(1);
    expect(screen.getByText("דף הבית")).toBeTruthy();
  });

  it("0 matches: the empty state and no group", () => {
    renderScreen();
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "zzz-אין" },
    });
    expect(groups()).toHaveLength(0);
    expect(screen.getByText("לא נמצא טקסט שמתאים לחיפוש")).toBeTruthy();
  });

  it("1 group: shown open", () => {
    renderScreen({ map: messages.map });
    expect(groups()).toHaveLength(1);
    expect(groups()[0].open).toBe(true);
  });

  it("the screen filter lists that screen's strings; clearing it brings the groups back", () => {
    renderScreen();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "/map" } });
    expect(rows()).toHaveLength(3);
    expect(status()).toBe("3 טקסטים");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "/" } });
    expect(rows()).toHaveLength(1);
    expect(screen.getByText("דף הבית")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "" } });
    expect(groups()).toHaveLength(3);
  });

  it("many groups: 20 a page, and a new search starts at page 1", () => {
    renderScreen(
      Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`g${i}`, { x: `ערך ${i}` }])),
    );
    expect(groups()).toHaveLength(20);
    expect(status()).toBe("1–20 מתוך 45 קבוצות · 45 טקסטים");
    fireEvent.click(screen.getByRole("button", { name: "עמוד 3" }));
    expect(groups()).toHaveLength(5);
    search("ערך");
    expect(rows()).toHaveLength(20);
    expect(status()).toBe("1–20 מתוך 45 טקסטים");
  });

  it("a big group pages its own strings", () => {
    renderScreen({ map: many(25) });
    expect(rows()).toHaveLength(20);
    fireEvent.click(screen.getByRole("button", { name: "עמוד 2" }));
    expect(rows()).toHaveLength(5);
  });
});

describe("filterCopy", () => {
  it("counts every matching string and keeps them all", () => {
    const found = filterCopy({ g: many(305) }, { groups: { g: [] } }, { query: "ערך" });
    expect(found.total).toBe(305);
    expect(found.groups[0].rows).toHaveLength(305);
  });
});
