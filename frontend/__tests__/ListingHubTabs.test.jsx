/**
 * MEH-2859 — the shared hub tab row. MEH-3125 — split into two groups: the
 * row shows the active tab's group, and (MEH-4821) what the other one has.
 *
 * What a green here is supposed to mean: the row shows «אירועים» ·
 * «חוויות» · «קבוצות רכישה» · «סלי הפתעה» in that order, the last two appear
 * ONLY when their own supply gate says so, each goes to its own route, and the
 * page that owns two of the tabs still switches them without a navigation.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, cleanup, act } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k) => (ns ? `${ns}.${k}` : k),
}));

// Every tab is an anchor now, so a destination is asserted as an href rather
// than as a router call — the mechanism is not the contract, the destination is.
const nav = vi.hoisted(() => ({ prefetch: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => nav,
  Link: ({ children, href, prefetch, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

const gates = { events: false, experiences: false, groupBuys: false, rescue: false };
vi.mock("@/lib/use-events-nav-gate", () => ({ useEventsNavGate: () => gates.events }));
vi.mock("@/lib/use-experiences-nav-gate", () => ({ useExperiencesNavGate: () => gates.experiences }));
vi.mock("@/lib/use-hub-nav-gate", () => ({ useHubNavGate: (hub) => gates[hub], useHubNavGateState: (hub) => ({ visible: !!(gates[hub]), settled: true }) }));

import { NavSupplyProvider } from "@/lib/nav-supply-context";
import { navigationSettled, navigationStarted } from "@/lib/nav-progress";
import ListingHubTabs, { HUB_TABS } from "@/components/ListingHubTabs";

// The phone layout that puts the toolbar on the tabs' own line.
const labels = () => screen.getAllByRole("tab").map((el) => el.textContent);
const values = () => screen.getAllByRole("tab").map((el) => el.getAttribute("data-tab-value"));

const hrefOf = (value) =>
  screen.getByTestId("listing-hub-tabs").querySelector(`[data-tab-value="${value}"]`).getAttribute("href");

beforeEach(() => {
  cleanup();
  nav.prefetch.mockClear();
  for (const key of Object.keys(gates)) gates[key] = false;
});

// MEH-4467: «קניות קבוצתיות» and «הזדמנויות» are pages of their own, so the mark
// waited for them to load. It moves at the tap; the open tab is still announced.
it("marks the tab of the page on its way, and gives the mark back if it never comes", () => {
  gates.groupBuys = gates.rescue = true;
  render(<ListingHubTabs active="groupBuys" />);
  const marked = () => screen.getAllByRole("tab").filter((el) => el.className.split(" ").includes("border-primary")).map((el) => el.getAttribute("data-tab-value"));
  expect(marked()).toEqual(["groupBuys"]);
  act(() => navigationStarted("/en/rescue", "push"));
  expect(marked()).toEqual(["rescue"]);
  expect(screen.getByRole("tab", { selected: true })).toHaveAttribute("data-tab-value", "groupBuys");
  act(() => navigationSettled());
  expect(marked()).toEqual(["groupBuys"]);
});

describe("ListingHubTabs — which tabs exist (MEH-3125: two groups)", () => {
  // MEH-4821: one tab in the phone's bottom bar serves both groups when both
  // have supply, so this row is the way between them. 1 and 2 of the others.
  it.each([
    ["events", ["rescue"], ["events", "experiences", "rescue"]],
    ["events", ["groupBuys", "rescue"], ["events", "experiences", "groupBuys", "rescue"]],
    ["rescue", ["events", "rescue"], ["events", "rescue"]],
    ["groupBuys", ["experiences", "groupBuys"], ["experiences", "groupBuys"]],
  ])("on %s, with supply in %j: the row is %j", (active, open, expected) => {
    for (const hub of open) gates[hub] = true;
    render(<ListingHubTabs active={active} />);
    expect(values()).toEqual(expected);
    expect(screen.getAllByRole("tab", { selected: true }).map((el) => el.getAttribute("data-tab-value"))).toEqual([active]);
  });

  it("events group, nothing in the other group: «אירועים · חוויות» only", () => {
    render(<ListingHubTabs active="events" />);
    expect(values()).toEqual(["events", "experiences"]);
    expect(labels()).toEqual([
      "events.list.tab_events",
      // «חוויות», the short form — the tab row's only. The route keeps
      // `tab_experiences` / `h1_experiences` for its own heading.
      "events.list.tab_experiences_short",
    ]);
    expect(screen.queryByText("events.list.tab_group_buys")).toBeNull();
    expect(screen.queryByText("events.list.tab_rescue")).toBeNull();
  });

  it("opportunities group, both in supply: «קבוצות רכישה · סלי הפתעה», in that order", () => {
    gates.groupBuys = true;
    gates.rescue = true;
    render(<ListingHubTabs active="groupBuys" />);
    expect(values()).toEqual(["groupBuys", "rescue"]);
    expect(labels()).toEqual(["events.list.tab_group_buys", "events.list.tab_rescue"]);
  });

  // 0 / 1 / many: a group with ONE tab still draws the row, holding the page's
  // own tab — so a sibling gate that opens after paint adds a tab inside an
  // existing row instead of mounting the row and shifting the page (CLS).
  for (const [active, other] of [
    ["groupBuys", "rescue"],
    ["rescue", "groupBuys"],
  ]) {
    it(`/${active} with no ${other} supply: the row holds only its own tab, selected`, () => {
      expect(gates[other], "control: the sibling's gate is off").toBe(false);
      render(<ListingHubTabs active={active} action={<a href="/x">פעולה</a>} />);
      expect(screen.getByRole("tablist")).toBeTruthy();
      expect(values()).toEqual([active]);
      expect(screen.getByRole("tab").getAttribute("aria-selected")).toBe("true");
      expect(screen.getAllByText("פעולה")).toHaveLength(1);
    });

    it(`/${active} with ${other} supply: both tabs, own one selected`, () => {
      gates[other] = true;
      render(<ListingHubTabs active={active} />);
      expect(values()).toEqual(["groupBuys", "rescue"]);
      expect(
        screen
          .getAllByRole("tab")
          .filter((el) => el.getAttribute("aria-selected") === "true")
          .map((el) => el.getAttribute("data-tab-value")),
      ).toEqual([active]);
    });
    // MEH-3076 (Sapir 21/11, «להחליט בשרת»): with the sibling's supply read
    // on the server, the row is decided before paint.
    it(`/${active}, server read ${other} = 0 and no events: no row at all (a lone tab is not drawn)`, () => {
      render(
        <NavSupplyProvider supply={{ events: false, experiences: false, groupBuys: true, rescue: true }}>
          <ListingHubTabs active={active} serverSupply={{ [other]: 0 }} />
        </NavSupplyProvider>,
      );
      expect(screen.queryByTestId("listing-hub-tabs")).toBeNull();
      expect(screen.queryByRole("tablist")).toBeNull();
    });

    // MEH-4821: an events tab may still land after paint, and must not bring the row with it.
    it(`/${active}, server read ${other} = 0 but events unknown: the row stays`, () => {
      render(<ListingHubTabs active={active} serverSupply={{ [other]: 0 }} />);
      expect(values()).toEqual([active]);
    });

    it(`/${active}, server read ${other} = 2: both tabs on the first render, before the client gate`, () => {
      expect(gates[other], "control: the client gate is still off").toBe(false);
      render(<ListingHubTabs active={active} serverSupply={{ [other]: 2 }} />);
      expect(values()).toEqual(["groupBuys", "rescue"]);
    });

    it(`/${active}, server read unknown (null): the row stays, as before`, () => {
      render(<ListingHubTabs active={active} serverSupply={{ [other]: null }} />);
      expect(values()).toEqual([active]);
    });
  }

  // The E2E load guard measured 0.136 on /events on a phone (MEH-4821): the
  // toolbar left the tabs' line when «סלי הפתעה» landed after paint.
  // Since 26/12 it always stands under the tabs, in no box of its own: a box here
  // would end above the list, and the row of kinds could not stick.
  const noBox = () => {
    const outer = screen.getByTestId("listing-hub-tabs");
    return outer.className === "contents" && outer.firstElementChild.classList.contains("contents");
  };
  it("a tab of the other group landing after paint does not move the toolbar", () => {
    const { rerender } = render(<ListingHubTabs active="events" toolbar={<i>view</i>} />);
    expect(noBox()).toBe(true);
    gates.rescue = true;
    rerender(<ListingHubTabs active="events" toolbar={<i>view</i>} />);
    expect(values()).toEqual(["events", "experiences", "rescue"]);
    expect(noBox()).toBe(true);
  });

  it("two tabs only: the toolbar has the same place", () => {
    render(
      <NavSupplyProvider supply={{ events: true, experiences: true, groupBuys: false, rescue: false }}>
        <ListingHubTabs active="events" toolbar={<i>view</i>} />
      </NavSupplyProvider>,
    );
    expect(noBox()).toBe(true);
  });

  // Group buys (no toolbar) lost the line of its open tab under the sticky chips, 2/1/2027.
  it("on a phone the row stands above the sticky row under it, with a toolbar or without", () => {
    gates.experiences = true;
    const { rerender } = render(<ListingHubTabs active="events" />);
    expect(screen.getByRole("tablist").className).toMatch(/max-md:relative max-md:z-40/);
    rerender(<ListingHubTabs active="events" toolbar={<i>view</i>} />);
    expect(screen.getByRole("tablist").className).toMatch(/max-md:relative max-md:z-40/);
  });

  it("a page action keeps the row even when the server says the sibling is empty", () => {
    render(<ListingHubTabs active="groupBuys" serverSupply={{ rescue: 0 }} action={<a href="/x">פעולה</a>} />);
    expect(screen.getByRole("tablist")).toBeTruthy();
  });

  it("a gated tab is ABSENT, never rendered-and-disabled", () => {
    gates.rescue = true;
    render(<ListingHubTabs active="groupBuys" />);
    expect(screen.getAllByRole("tab").filter((el) => el.hasAttribute("disabled"))).toHaveLength(0);
    cleanup();
    gates.rescue = false;
    render(<ListingHubTabs active="groupBuys" />);
    expect(screen.queryByText("events.list.tab_rescue")).toBeNull();
    expect(document.querySelector("[disabled]")).toBeNull();
  });
});

describe("ListingHubTabs — what a tab does", () => {
  it("exactly one tab stop, on the selected tab, when everything is in supply", () => {
    gates.groupBuys = true;
    gates.rescue = true;
    render(<ListingHubTabs active="groupBuys" />);
    const indexes = screen.getAllByRole("tab").map((el) => el.getAttribute("tabindex"));
    expect(indexes).toEqual(["0", "-1"]);
    expect(screen.getAllByRole("tab").filter((el) => el.getAttribute("aria-selected") === "true")).toHaveLength(1);
  });

  /**
   * The page you are STANDING ON always has its tab, selected, even when its
   * own supply gate is false (cold load: the gate starts false; empty supply
   * for a reader who arrived by link; any error, since the gate fails closed).
   * MEH-3125: with the sibling's supply on, the row is drawn and the active
   * tab must be in it, selected, and the one tab stop.
   */
  for (const [active, other] of [
    ["groupBuys", "rescue"],
    ["rescue", "groupBuys"],
  ]) {
    it(`/${active}: its own tab is present and selected even with its gate false`, () => {
      gates[other] = true;
      expect(gates[active], "control: this is the gate-off case").toBe(false);
      render(<ListingHubTabs active={active} />);
      const tabs = screen.getAllByRole("tab");
      expect(tabs.map((el) => el.getAttribute("data-tab-value"))).toContain(active);
      expect(
        tabs.filter((el) => el.getAttribute("aria-selected") === "true").map((el) => el.getAttribute("data-tab-value")),
        "exactly one tab claims the page being shown",
      ).toEqual([active]);
      expect(
        tabs.filter((el) => el.getAttribute("tabindex") === "0"),
        "a tablist with no tab stop is unreachable by keyboard",
      ).toHaveLength(1);
    });
  }

  it("every tab is a real link to its own route — middle-click, ⌘-click, crawlable", () => {
    gates.groupBuys = true;
    gates.rescue = true;
    render(<ListingHubTabs active="events" />);
    expect(hrefOf("events")).toBe("/events");
    expect(hrefOf("experiences")).toBe("/experiences");
    cleanup();
    render(<ListingHubTabs active="rescue" />);
    expect(hrefOf("groupBuys")).toBe("/group-buys");
    expect(hrefOf("rescue")).toBe("/rescue");
    // The AC says the two new tabs LINK to their routes; a button would have
    // no href at all, which is what this would have caught.
    expect(screen.getAllByRole("tab").every((el) => el.tagName === "A")).toBe(true);
  });

  it("the owning page's own two tabs switch in place, without following the link", () => {
    const onSelect = vi.fn();
    render(<ListingHubTabs active="events" onSelect={onSelect} />);
    const tab = screen.getByText("events.list.tab_experiences_short");
    const handled = fireEvent.click(tab);
    expect(onSelect).toHaveBeenCalledWith("experiences");
    // fireEvent returns false once preventDefault ran — the page switches
    // state first (MEH-2245's same-tick switch) and routes itself.
    expect(handled, "a local switch must not also follow the href").toBe(false);
    // It still carries the href, so it is a link for everything except a
    // plain left-click.
    expect(tab.getAttribute("href")).toBe("/experiences");
  });

  it("onSelect does NOT swallow a route tab — that one follows its link", () => {
    gates.rescue = true;
    const onSelect = vi.fn();
    render(<ListingHubTabs active="groupBuys" onSelect={onSelect} />);
    const handled = fireEvent.click(screen.getByText("events.list.tab_rescue"));
    expect(onSelect).not.toHaveBeenCalled();
    expect(handled, "nothing intercepted it, so the anchor navigates").toBe(true);
  });

  it("clicking the tab already showing does nothing at all", () => {
    const onSelect = vi.fn();
    render(<ListingHubTabs active="events" onSelect={onSelect} />);
    const handled = fireEvent.click(screen.getByText("events.list.tab_events"));
    expect(onSelect).not.toHaveBeenCalled();
    expect(handled, "no reload of the page you are already on").toBe(false);
  });

  it("arrows MOVE focus across the row without navigating away from it", () => {
    gates.groupBuys = true;
    gates.rescue = true;
    const onSelect = vi.fn();
    render(<ListingHubTabs active="groupBuys" onSelect={onSelect} />);
    const tabs = screen.getAllByRole("tab");
    tabs[0].focus();
    // ArrowRight = previous in Hebrew reading order (hooks/useTabsKeyboard.js),
    // so from the first tab it wraps to «סלי הפתעה».
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(tabs[1]).toHaveFocus();
    // ...and that is ALL it does. A route-changing tab does not activate on
    // focus, or a keyboard user could not read the row without being taken
    // off the page. Enter on the focused anchor is what navigates.
    expect(onSelect).not.toHaveBeenCalled();
    expect(tabs[1].getAttribute("aria-selected")).toBe("false");
  });

  it("but the page's OWN two tabs still activate on focus (the MEH-2199 contract)", () => {
    const onSelect = vi.fn();
    render(<ListingHubTabs active="events" onSelect={onSelect} />);
    const tabs = screen.getAllByRole("tab");
    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowLeft" });
    expect(tabs[1]).toHaveFocus();
    expect(onSelect, "switching in place is cheap, so focus selects").toHaveBeenCalledWith("experiences");
  });
});

describe("ListingHubTabs — the trailing action is ONE element", () => {
  it("renders the action once, outside the tablist", () => {
    render(<ListingHubTabs active="events" action={<a href="/x">הוסיפו אירוע</a>} />);
    expect(screen.getAllByText("הוסיפו אירוע")).toHaveLength(1);
    const tablist = screen.getByRole("tablist");
    expect(
      within(tablist).queryByText("הוסיפו אירוע"),
      "a tablist may only own role=tab children (axe aria-required-children)",
    ).toBeNull();
  });

  it("no action prop, no wrapper element for it", () => {
    const { container } = render(<ListingHubTabs active="events" />);
    const row = container.querySelector('[role="tablist"]').parentElement;
    // The tablist is the row's only child when nothing was passed — an empty
    // wrapper would still occupy a flex slot and shift the border.
    expect(row.children).toHaveLength(1);
  });

  // The MEH-2776 "one control, one element" claim is asserted behaviourally by
  // "renders the action once" above — a `hidden md:block` + `md:hidden` pair
  // would put TWO matching nodes in the DOM. The source-text regexes that used
  // to sit here asserted that the prescribed change was applied rather than
  // what it does, which ADR-032 §2.6 rules out.
});

describe("ListingHubTabs — every tab the registry declares has a real route", () => {
  it("four tabs, four distinct hrefs, matching the pages that render them", () => {
    expect(HUB_TABS.map((tab) => tab.href)).toEqual([
      "/events",
      "/experiences",
      "/group-buys",
      "/rescue",
    ]);
    expect(new Set(HUB_TABS.map((tab) => tab.value)).size).toBe(4);
  });

  // The CI page-weight gate measured it: with four tabs, a tab that loads its
  // page on sight put 51 KB more script into every /events load (MEH-4821).
  it("loads another tab's page when a finger touches it, not on sight", () => {
    gates.groupBuys = true;
    gates.rescue = true;
    render(<ListingHubTabs active="events" />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(4);
    for (const tab of tabs) expect(tab.getAttribute("data-prefetch"), tab.textContent).toBe("false");
    expect(nav.prefetch).not.toHaveBeenCalled();
    fireEvent.touchStart(tabs[2]);
    fireEvent.touchStart(tabs[0]);
    expect(nav.prefetch.mock.calls, "the open page is not asked for again").toEqual([["/group-buys"]]);
  });

  // A WIRING check, named as one: it reads source text, so it proves the call
  // sites exist and nothing more. What they RENDER is evidenced in a real
  // browser instead — qa-artifacts/MEH-2859/tabs-{375,1440}-{events,experiences,
  // group-buys,rescue}.webp, each measured with its own tab reported selected.
  // MEH-3013: the routes now mount the row THROUGH components/HubShell.jsx
  // (hero + row, one owner); HubShellGuard.test.js asserts nobody else
  // imports ListingHubTabs. This keeps the per-route `active` wiring.
  it("wiring: the three other routes mount the row with their own tab", () => {
    const read = (f) => fs.readFileSync(path.resolve(__dirname, "..", f), "utf8");
    expect(read("components/HubShell.jsx")).toMatch(/<ListingHubTabs active=\{active\}/);
    expect(read("app/[locale]/group-buys/GroupBuysClient.jsx")).toMatch(/<HubShell\s+active="groupBuys"/);
    expect(read("app/[locale]/rescue/page.jsx")).toMatch(/<HubShell\s+active="rescue"/);
    const events = read("app/[locale]/events/EventsClient.jsx");
    expect(events).toMatch(/<HubShell/);
    expect(events, "the events hub picks its tab from the route it was mounted on").toMatch(
      /active=\{isExp \? "experiences" : "events"\}/,
    );
    // Control: the inline two-tab row it replaced is gone, so this cannot pass
    // against a page that still renders its own.
    expect(events).not.toMatch(/data-tab-value="experiences"/);
  });
});
