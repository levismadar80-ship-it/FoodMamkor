import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, fireEvent, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";
import JoinFeatures from "@/components/join/JoinFeatures";
import { BUSINESS_FEATURE_GROUPS, countVisibleBusinessFeatures, visibleBusinessFeatures } from "@/lib/business-features";
import { heFmt } from "./helpers/he-format";

/**
 * MEH-2799 — the /join features section. Real he.json, so a copy edit moves
 * the expectations with it; the registry is the source of every count.
 *
 * Browser APIs jsdom lacks are driven by hand: an IntersectionObserver whose
 * entries the test fires, a matchMedia that answers per query, and play/pause
 * spies on HTMLMediaElement (jsdom does not implement playback).
 */

const BF = he.business_features;
const JF = he.join.features;

let observers = [];
class FakeIO {
  constructor(callback, options) {
    this.callback = callback;
    this.options = options;
    this.targets = [];
    observers.push(this);
  }
  observe(el) {
    this.targets.push(el);
  }
  disconnect() {
    this.targets = [];
  }
}
function setRatio(el, ratio) {
  act(() => {
    for (const io of observers) {
      if (io.targets.includes(el)) io.callback([{ target: el, intersectionRatio: ratio, isIntersecting: ratio > 0 }]);
    }
  });
}

let mediaAnswers = {};
function mockMatchMedia(answers) {
  mediaAnswers = answers;
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: Boolean(mediaAnswers[query]),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}
const DESKTOP = "(min-width: 700px)";
const REDUCED = "(prefers-reduced-motion: reduce)";

let playSpy;
let pauseSpy;
beforeEach(() => {
  observers = [];
  vi.stubGlobal("IntersectionObserver", FakeIO);
  mockMatchMedia({});
  vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
  playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function renderFeatures() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <JoinFeatures />
    </NextIntlClientProvider>,
  );
}
const cards = () => screen.getAllByTestId("join-group-card");
const cardButton = (group) =>
  within(cards().find((c) => c.dataset.group === group)).getAllByRole("button")[0];
const panel = () => screen.getByTestId("join-panel");

describe("count line", () => {
  it("shows the derived count once, under the heading — never per panel", () => {
    renderFeatures();
    const count = countVisibleBusinessFeatures();
    const line = heFmt(BF.total_line, { count: String(count) });
    expect(screen.getByTestId("join-features-count").textContent).toBe(line);
    expect(screen.getAllByText(line)).toHaveLength(1);
    expect(within(panel()).queryByText(line)).toBeNull();
  });

  it("follows the rescue flag (one fewer tool when it is off)", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    renderFeatures();
    const off = countVisibleBusinessFeatures();
    expect(screen.getByTestId("join-features-count").textContent).toBe(
      heFmt(BF.total_line, { count: String(off) }),
    );
  });
});

describe("cards", () => {
  it("six cards in registry order, the first selected", () => {
    renderFeatures();
    expect(cards().map((c) => c.dataset.group)).toEqual(BUSINESS_FEATURE_GROUPS);
    expect(cardButton("page").getAttribute("aria-pressed")).toBe("true");
    for (const g of BUSINESS_FEATURE_GROUPS.slice(1)) {
      expect(cardButton(g).getAttribute("aria-pressed")).toBe("false");
    }
    expect(screen.getByRole("group", { name: JF.shelf_aria })).toBeTruthy();
  });

  it("the selected card says the tools are below; the others count their tools", () => {
    renderFeatures();
    const visible = visibleBusinessFeatures();
    expect(within(cards()[0]).getByText(JF.panel_hint)).toBeTruthy();
    const contact = cards().find((c) => c.dataset.group === "contact");
    const n = visible.filter((f) => f.group === "contact").length;
    expect(within(contact).getByText(heFmt(JF.more, { n: String(n) }))).toBeTruthy();
  });

  it("the «שיחזרו לקנות» line drops the surprise bags when the flag is off", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    renderFeatures();
    const ret = cards().find((c) => c.dataset.group === "return");
    expect(within(ret).getByText(BF.groups.return.card_line_no_rescue)).toBeTruthy();
    expect(within(ret).queryByText(BF.groups.return.card_line)).toBeNull();
  });

  it("flag on: the full line", () => {
    renderFeatures();
    const ret = cards().find((c) => c.dataset.group === "return");
    expect(within(ret).getByText(BF.groups.return.card_line)).toBeTruthy();
  });
});

describe("panel", () => {
  it.each(BUSINESS_FEATURE_GROUPS)("%s: 4 tiles with an icon each, then the rest as a ✓ list", (group) => {
    renderFeatures();
    fireEvent.click(cardButton(group));
    expect(panel().dataset.group).toBe(group);
    const visible = visibleBusinessFeatures().filter((f) => f.group === group);
    const tiles = within(panel()).getAllByTestId("join-tile");
    expect(tiles.map((t) => t.dataset.feature)).toEqual(visible.filter((f) => f.tile).map((f) => f.id));
    expect(tiles).toHaveLength(4);
    for (const tile of tiles) {
      expect(tile.querySelector("svg"), `${tile.dataset.feature} icon`).not.toBeNull();
      expect(tile.textContent).toContain(BF.items[tile.dataset.feature].tile_title);
      expect(tile.textContent).toContain(BF.items[tile.dataset.feature].tile_line);
    }
    const items = within(panel()).queryAllByTestId("join-check-item").map((li) => li.dataset.feature);
    expect(items).toEqual(visible.filter((f) => !f.tile).map((f) => f.id));
    expect(within(panel()).getByRole("heading", { level: 3 }).textContent).toBe(BF.groups[group].label);
  });

  // Sapir 23/12, from the mockup: the ✓ list opens with a tap, and its row says how many.
  it.each(BUSINESS_FEATURE_GROUPS)("%s: the ✓ list is one closed row that counts its tools", (group) => {
    renderFeatures();
    fireEvent.click(cardButton(group));
    const count = visibleBusinessFeatures().filter((f) => f.group === group && !f.tile).length;
    expect(count).toBeGreaterThan(0); // control: every group has tools beyond its tiles
    const more = within(panel()).getByTestId("join-more-tools");
    expect(more).not.toHaveAttribute("open");
    expect(within(more).getAllByTestId("join-check-item")).toHaveLength(count);
    expect(within(more).getByText(/^עוד/).textContent).toContain(count > 2 ? `עוד ${count} כלים` : "עוד");
    expect(within(more).queryByTestId("join-tile")).toBeNull();
  });

  it("a list opened in one group is closed in the next one", () => {
    renderFeatures();
    fireEvent.click(cardButton("contact"));
    within(panel()).getByTestId("join-more-tools").setAttribute("open", "");
    fireEvent.click(cardButton("return"));
    expect(within(panel()).getByTestId("join-more-tools")).not.toHaveAttribute("open");
  });

  // MEH-3981: a ✓ item with its own explainer page links to it, and only that item.
  it("the orders item links to /join/orders; no other item has a guide link", () => {
    renderFeatures();
    fireEvent.click(cardButton("contact"));
    const links = within(panel()).getAllByTestId("join-feature-guide");
    expect(links).toHaveLength(1);
    expect(links[0].closest("li")?.dataset.feature).toBe("product_orders");
    expect(links[0].getAttribute("href")).toContain("/join/orders");
    expect(links[0].textContent).toBe(he.join.guide_link);
  });

  // MEH-4316: the bags and group-buys tiles link to their own explainer page;
  // no other tile in «return» does.
  it("the surprise-bags and group-buys tiles link to their /join page; no other tile does", () => {
    renderFeatures();
    fireEvent.click(cardButton("return"));
    const links = within(panel()).getAllByTestId("join-feature-guide");
    const byFeature = Object.fromEntries(
      links.map((a) => [a.closest("[data-feature]")?.dataset.feature, a.getAttribute("href")]),
    );
    expect(Object.keys(byFeature).sort()).toEqual(["group_buys", "rescue_bags"]);
    expect(byFeature.rescue_bags).toContain("/join/rescue");
    expect(byFeature.group_buys).toContain("/join/group-buys");
    // Each names its own tool, never the orders label (the 5a review caught it).
    const label = Object.fromEntries(links.map((a) => [a.closest("[data-feature]")?.dataset.feature, a.textContent]));
    expect(label.rescue_bags).toBe(he.join.guide_links.rescue_bags);
    expect(label.group_buys).toBe(he.join.guide_links.group_buys);
    expect(Object.values(label)).not.toContain(he.join.guide_link);
  });

  it("flag off: 3 tiles in «return», no surprise-bags tile or item", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    renderFeatures();
    fireEvent.click(cardButton("return"));
    const tiles = within(panel()).getAllByTestId("join-tile").map((t) => t.dataset.feature);
    expect(tiles).toEqual(["group_buys", "events", "recipes"]);
    expect(within(panel()).queryAllByTestId("join-check-item").map((li) => li.dataset.feature)).not.toContain(
      "rescue_bags",
    );
  });

  // Sapir, 07/11: "the move between sections isn't smooth, it looks like it
  // reloads every time". Measured on staging code: every row dropped to
  // opacity 0 for ~215ms, then a 30ms-per-row stagger brought them back.
  // Industry guidance: no stagger on a tab-content swap; one short ease-out.
  it("a swap animates the PANEL once — no row carries a transition, delay or transform", () => {
    renderFeatures();
    fireEvent.click(cardButton("found"));
    const rows = [
      ...within(panel()).getAllByTestId("join-tile"),
      ...within(panel()).queryAllByTestId("join-check-item"),
    ];
    expect(rows.length).toBeGreaterThan(4); // control: the walk found rows
    for (const row of rows) {
      expect(row.className, row.dataset.feature).not.toMatch(/transition|translate|duration/);
      expect(row.style.transitionDelay, row.dataset.feature).toBe("");
    }
  });

  it("the panel never goes fully transparent on a swap (dims, does not blank)", () => {
    renderFeatures();
    fireEvent.click(cardButton("found"));
    const box = screen.getByTestId("join-panel-fade");
    expect(box.className).not.toMatch(/(^|\s)opacity-0(\s|$)/);
    expect(box.className).toMatch(/transition-opacity/);
    expect(box.className).toContain("motion-reduce:transition-none");
    expect(box.className).toContain("motion-reduce:opacity-100");
  });

  it("a row at rest carries no transform class (else an open tip is painted under the next row)", () => {
    renderFeatures();
    const rows = [
      ...within(panel()).getAllByTestId("join-tile"),
      ...within(panel()).getAllByTestId("join-check-item"),
    ];
    expect(rows.length).toBeGreaterThan(4); // control: the walk found rows
    for (const row of rows) {
      const classes = row.className.split(/\s+/).filter((c) => !c.includes(":"));
      expect(classes.filter((c) => /translate/.test(c)), row.dataset.feature).toEqual([]);
    }
  });
});

describe("phone shelf scroll", () => {
  it("a tap centres the tapped card in the shelf, then brings the panel into view", () => {
    // jsdom lays nothing out: give the shelf a box and the cards a box off-centre.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function box() {
      if (this.dataset?.testid === "join-shelf") return { left: 0, width: 390, top: 0, height: 400 };
      if (this.dataset?.testid === "join-group-card") return { left: -320, width: 300, top: 0, height: 400 };
      return { left: 0, width: 0, top: 0, height: 0 };
    });
    renderFeatures();
    const shelf = screen.getByTestId("join-shelf");
    shelf.scrollBy = vi.fn();
    const panelScroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    // setup.js installs scrollIntoView as ONE shared vi.fn(); spyOn returns that
    // same mock, so calls from earlier tests in this file are still on it.
    panelScroll.mockClear();
    fireEvent.click(cardButton("found"));
    // card centre (-320 + 150) − shelf centre (195) = −365
    expect(shelf.scrollBy).toHaveBeenCalledWith({ left: -365, behavior: "smooth" });
    expect(panelScroll).toHaveBeenCalledWith({ block: "nearest", behavior: "smooth" });
  });

  it("reduced motion: both scrolls are instant", () => {
    mockMatchMedia({ [REDUCED]: true });
    renderFeatures();
    const shelf = screen.getByTestId("join-shelf");
    shelf.scrollBy = vi.fn();
    fireEvent.click(cardButton("found"));
    expect(shelf.scrollBy).toHaveBeenCalledWith(expect.objectContaining({ behavior: "auto" }));
  });

  it("desktop: selecting never scrolls the shelf (it is a column there)", () => {
    mockMatchMedia({ [DESKTOP]: true });
    renderFeatures();
    const shelf = screen.getByTestId("join-shelf");
    shelf.scrollBy = vi.fn();
    fireEvent.click(cardButton("found"));
    expect(cardButton("found").getAttribute("aria-pressed")).toBe("true"); // control: the tap landed
    expect(shelf.scrollBy).not.toHaveBeenCalled();
  });
});

describe("review round 1 (adversarial, #4123)", () => {
  it("an AbortError from play() (pause() interrupting a pending load) does NOT freeze the clip", async () => {
    playSpy.mockImplementation(() => Promise.reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    renderFeatures();
    const video = screen.getByTestId("join-clip");
    setRatio(video, 1);
    await act(async () => {});
    expect(screen.getByTestId("join-clip-toggle").getAttribute("aria-pressed")).toBe("false");
  });

  it("a refused autoplay (NotAllowedError) does show as paused", async () => {
    playSpy.mockImplementation(() => Promise.reject(Object.assign(new Error("no"), { name: "NotAllowedError" })));
    renderFeatures();
    setRatio(screen.getByTestId("join-clip"), 1);
    await act(async () => {});
    expect(screen.getByTestId("join-clip-toggle").getAttribute("aria-pressed")).toBe("true");
  });

  it("one pause choice covers every group: pausing A, then selecting B, keeps B paused", () => {
    renderFeatures();
    setRatio(screen.getByTestId("join-clip"), 1);
    fireEvent.click(screen.getByTestId("join-clip-toggle"));
    fireEvent.click(cardButton("trust"));
    const video = screen.getByTestId("join-clip");
    expect(video.dataset.group).toBe("trust");
    playSpy.mockClear();
    setRatio(video, 1);
    expect(playSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId("join-clip-toggle").getAttribute("aria-pressed")).toBe("true");
  });

  it("the clip reads the LAST observer entry (a queued [in, out] pair means out)", () => {
    renderFeatures();
    const video = screen.getByTestId("join-clip");
    act(() => {
      for (const io of observers) {
        if (io.targets.includes(video)) {
          io.callback([
            { target: video, intersectionRatio: 0.9, isIntersecting: true },
            { target: video, intersectionRatio: 0, isIntersecting: false },
          ]);
        }
      }
    });
    expect(playSpy).not.toHaveBeenCalled();
  });

  it("no sideways slide in either direction (the swap is a fade only)", () => {
    renderFeatures();
    fireEvent.click(cardButton("found"));
    expect(screen.getByTestId("join-panel-fade").className).not.toMatch(/translate/);
  });

  it("the panel wrapper reserves the sticky header's height when scrolled into view", () => {
    renderFeatures();
    // The scroll target (panelRef) carries it; a fade wrapper may sit between.
    expect(panel().closest(".scroll-mt-24"), "no ancestor reserves the header height").not.toBeNull();
  });
});

/**
 * Sapir, 07/11 on her phone: swiping the shelf moved the cards but nothing
 * followed (#4142 fixed that). Then: the switch felt like a reload — measured,
 * the selection flipped while the shelf was still moving (at 154 of 252px).
 * The selection is now committed when the shelf COMES TO REST: on `scrollend`,
 * or after a short quiet period with no scroll event (Safari's fallback — it
 * has no scroll-snap events). Scroll events alone never select.
 */
describe("swipe follows, on settle (phone shelf)", () => {
  // jsdom lays nothing out: put the named card in the middle of the shelf.
  // `offset` = how far (px) the card's centre sits from the shelf's centre.
  function centre(group, offset = 0) {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function box() {
      if (this.dataset?.testid === "join-shelf") return { left: 0, width: 390, top: 0, height: 400, right: 390 };
      if (this.dataset?.testid === "join-group-card") {
        const left = this.dataset.group === group ? 45 + offset : 2000;
        return { left, width: 300, top: 0, height: 400, right: left + 300 };
      }
      return { left: 0, width: 0, top: 0, height: 0, right: 0 };
    });
  }
  const shelf = () => screen.getByTestId("join-shelf");

  it("scroll events while the shelf is still moving never change the selection", () => {
    vi.useFakeTimers();
    try {
      renderFeatures();
      centre("contact");
      for (let i = 0; i < 5; i += 1) {
        fireEvent.scroll(shelf());
        act(() => {
          vi.advanceTimersByTime(30);
        });
      }
      expect(cardButton("page").getAttribute("aria-pressed")).toBe("true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("once scrolling stops (quiet period), the centred card is the selection — dots, clip, panel follow", () => {
    vi.useFakeTimers();
    try {
      renderFeatures();
      centre("contact");
      fireEvent.scroll(shelf());
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(cardButton("contact").getAttribute("aria-pressed")).toBe("true");
      expect(panel().dataset.group).toBe("contact");
      expect(screen.getByTestId("join-clip").dataset.group).toBe("contact");
      expect(screen.getAllByTestId("join-shelf-dot").map((d) => d.dataset.active)).toEqual(
        BUSINESS_FEATURE_GROUPS.map((g) => (g === "contact" ? "true" : "false")),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  // Sapir, 07/11: "smooth, but a bit slow". Measured (Safari-like, 4G): the
  // card turned green 167ms after the shelf stopped, the clip played ~360ms
  // after. The light cues now follow the finger; only the panel waits.
  it("while the shelf moves, the card nearest the centre lights up at once (header + dot) — the panel waits", () => {
    renderFeatures();
    centre("contact");
    fireEvent.scroll(shelf());
    const card = cards().find((c) => c.dataset.group === "contact");
    expect(within(card).getAllByRole("button")[0].className, "the header did not follow the finger").toContain(
      "bg-state-selected",
    );
    expect(screen.getAllByTestId("join-shelf-dot").map((d) => d.dataset.active)).toEqual(
      BUSINESS_FEATURE_GROUPS.map((g) => (g === "contact" ? "true" : "false")),
    );
    // Committed state is unchanged until the shelf rests.
    expect(panel().dataset.group).toBe("page");
    expect(cardButton("page").getAttribute("aria-pressed")).toBe("true");
  });

  it("the clip of the card coming to rest starts loading before the shelf stops", () => {
    renderFeatures();
    centre("contact", 20); // nearly centred, still moving
    fireEvent.scroll(shelf());
    expect(screen.getByTestId("join-clip").dataset.group).toBe("contact");
    expect(panel().dataset.group).toBe("page");
  });

  it("a card flying past far from the centre does not start a clip download", () => {
    renderFeatures();
    centre("contact", 140); // nearest, but ~half a card off-centre: a flick in progress
    fireEvent.scroll(shelf());
    expect(screen.getByTestId("join-clip").dataset.group).toBe("page");
  });

  it("Safari path: the panel follows within ~100ms of the last scroll event (was 150)", () => {
    vi.useFakeTimers();
    try {
      renderFeatures();
      centre("trust");
      fireEvent.scroll(shelf());
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(panel().dataset.group).toBe("trust");
    } finally {
      vi.useRealTimers();
    }
  });

  it("`scrollend` commits at once, without waiting for the quiet period", () => {
    renderFeatures();
    centre("trust");
    fireEvent(shelf(), new Event("scrollend"));
    expect(cardButton("trust").getAttribute("aria-pressed")).toBe("true");
  });

  it("a swipe never scrolls the page or re-scrolls the shelf (only a tap does)", () => {
    renderFeatures();
    centre("found");
    shelf().scrollBy = vi.fn();
    const pageScroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    pageScroll.mockClear();
    fireEvent(shelf(), new Event("scrollend"));
    expect(cardButton("found").getAttribute("aria-pressed")).toBe("true");
    expect(shelf().scrollBy).not.toHaveBeenCalled();
    expect(pageScroll).not.toHaveBeenCalled();
  });

  it("desktop: the list is a column, so its scroll events select nothing", () => {
    mockMatchMedia({ [DESKTOP]: true });
    renderFeatures();
    centre("contact");
    fireEvent(shelf(), new Event("scrollend"));
    expect(cardButton("page").getAttribute("aria-pressed")).toBe("true");
  });
});

/**
 * Stable media: every card shows its poster from the SAME file the <video>
 * uses as its poster, and the clip sits ON TOP, invisible until it is really
 * playing. Measured before: selecting swapped an optimised /_next/image poster
 * for a <video> whose poster was a different URL — a second download and a
 * blank flash; and blocked autoplay (iOS Low Power Mode) left a bare player.
 */
describe("stable media", () => {
  it("the live slot keeps its poster image under the clip, from the same file", () => {
    renderFeatures();
    const video = screen.getByTestId("join-clip");
    const slot = video.closest('[data-testid="join-media"]');
    const img = slot.querySelector("img");
    expect(img, "the poster disappeared when the clip mounted").not.toBeNull();
    expect(img.getAttribute("src")).toBe("/images/join/clip-page-poster.webp");
    expect(video.getAttribute("poster")).toBe(img.getAttribute("src"));
  });

  it("every card poster is the raw file (no /_next/image variant to download twice)", () => {
    renderFeatures();
    const posters = screen.getAllByTestId("join-media").map((s) => s.querySelector("img").getAttribute("src"));
    expect(posters.length).toBeGreaterThanOrEqual(BUSINESS_FEATURE_GROUPS.length);
    for (const src of posters) expect(src).toMatch(/^\/images\/join\/clip-[a-z]+-poster\.webp$/);
  });

  it("the clip is invisible until it is actually playing, then fades in", () => {
    renderFeatures();
    const video = screen.getByTestId("join-clip");
    expect(video.className).toContain("opacity-0");
    fireEvent(video, new Event("playing"));
    expect(video.className).toContain("opacity-100");
    expect(video.className).not.toMatch(/(^|\s)opacity-0(\s|$)/);
  });
});

describe("toggletip", () => {
  const openTip = () => {
    renderFeatures(); // "page" has map_precision, a tipped item
    const item = within(panel())
      .getAllByTestId("join-check-item")
      .find((li) => li.dataset.feature === "map_precision");
    const button = within(item).getByRole("button", { name: he.whats_this.trigger });
    const tip = within(item).getByTestId("join-feature-tip");
    return { item, button, tip };
  };

  it("opens on tap with aria-expanded, and the text is the registry tip", () => {
    const { button, tip } = openTip();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(tip.hidden).toBe(true);
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toBe(BF.items.map_precision.tip);
    expect(tip.className).toContain("absolute"); // overlays; never pushes the list
  });

  it("closes on a second tap, on Esc, and on a tap outside", () => {
    const { button, tip } = openTip();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(tip.hidden).toBe(true);

    fireEvent.click(button);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(tip.hidden).toBe(true);

    fireEvent.click(button);
    fireEvent.pointerDown(screen.getByTestId("join-features-count"));
    expect(tip.hidden).toBe(true);
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("the live region stays in the a11y tree while closed; only its text changes", () => {
    const { item, button } = openTip();
    const region = within(item).getByTestId("join-feature-tip-region");
    expect(region.getAttribute("role")).toBe("status");
    expect(region.hidden).toBe(false);
    expect(region.textContent).toBe("");
    expect(button.getAttribute("aria-controls")).toBe(region.id);
    fireEvent.click(button);
    expect(region.textContent).toBe(BF.items.map_precision.tip);
  });

  it("keyboard focus moving elsewhere closes it (no two tips open at once)", () => {
    const { button, tip } = openTip();
    fireEvent.click(button);
    expect(tip.hidden).toBe(false);
    fireEvent.focusIn(screen.getByTestId("join-features-count"));
    expect(tip.hidden).toBe(true);
  });

  it("each «?» is described by the item it explains", () => {
    const { item, button } = openTip();
    const id = button.getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    expect(item.querySelector(`#${id}`).textContent).toBe(BF.items.map_precision.label);
  });

  it("a tap inside the tip does not close it", () => {
    const { button, tip } = openTip();
    fireEvent.click(button);
    fireEvent.pointerDown(tip);
    expect(tip.hidden).toBe(false);
  });
});

describe("clips", () => {
  it("phone: exactly one <video>, in the selected card, muted loop inline preload=none", () => {
    renderFeatures();
    const videos = screen.getAllByTestId("join-clip");
    expect(videos).toHaveLength(1);
    const [video] = videos;
    expect(video.dataset.group).toBe("page");
    expect(cards()[0].contains(video)).toBe(true);
    expect(video.muted).toBe(true);
    expect(video.loop).toBe(true);
    expect(video.hasAttribute("playsinline")).toBe(true);
    expect(video.getAttribute("preload")).toBe("none");
    expect(video.getAttribute("aria-label")).toBe(JF.media_alt.page);
  });

  it("selecting another group moves the one video there", () => {
    renderFeatures();
    fireEvent.click(cardButton("trust"));
    const videos = screen.getAllByTestId("join-clip");
    expect(videos).toHaveLength(1);
    expect(videos[0].dataset.group).toBe("trust");
    expect(cards().find((c) => c.dataset.group === "trust").contains(videos[0])).toBe(true);
  });

  it("desktop: the one video is in the stage, every card shows a poster", () => {
    mockMatchMedia({ [DESKTOP]: true });
    renderFeatures();
    const videos = screen.getAllByTestId("join-clip");
    expect(videos).toHaveLength(1);
    for (const card of cards()) expect(card.contains(videos[0])).toBe(false);
  });

  it("plays only while on screen, pauses when scrolled away", () => {
    renderFeatures();
    const video = screen.getByTestId("join-clip");
    expect(playSpy).not.toHaveBeenCalled(); // nothing before the section is seen
    setRatio(video, 0.6);
    expect(playSpy).toHaveBeenCalledTimes(1);
    setRatio(video, 0);
    expect(pauseSpy).toHaveBeenCalled();
  });

  it("the pause control: name + aria-pressed flip, and it really pauses", () => {
    renderFeatures();
    const video = screen.getByTestId("join-clip");
    setRatio(video, 1);
    const toggle = screen.getByTestId("join-clip-toggle");
    expect(toggle.getAttribute("aria-label")).toBe(JF.pause);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    pauseSpy.mockClear();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-label")).toBe(JF.play);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(pauseSpy).toHaveBeenCalled();
    // The toggle inside the card must not re-select or bubble into the card.
    expect(cardButton("page").getAttribute("aria-pressed")).toBe("true");
  });

  it("reduced motion: the clip starts paused, even in view", () => {
    mockMatchMedia({ [REDUCED]: true });
    renderFeatures();
    const video = screen.getByTestId("join-clip");
    setRatio(video, 1);
    expect(playSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId("join-clip-toggle").getAttribute("aria-label")).toBe(JF.play);
  });

  it("«עסק לדוגמה» sits on every media slot (6 cards + the stage), as HTML", () => {
    renderFeatures();
    const labels = screen.getAllByTestId("join-sample-label");
    expect(labels).toHaveLength(BUSINESS_FEATURE_GROUPS.length + 1);
    for (const label of labels) expect(label.textContent).toBe(JF.sample_label);
  });
});

// MEH-4619 22/12: /join/tools puts its free-tools cards in `lead`, under the
// title (a cold read found cards above the title read as an ad) and above the
// count line, whose «לחצו על כרטיס» means the group cards right under it.
describe("MEH-4619 · JoinFeatures lead slot", () => {
  it("renders the lead after the heading, before the count line and the shelf", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <JoinFeatures headingAs="h1" lead={<div data-testid="lead-probe" />} />
      </NextIntlClientProvider>,
    );
    const lead = screen.getByTestId("lead-probe");
    const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(screen.getByRole("heading", { level: 1 }), lead)).toBe(true);
    expect(follows(lead, screen.getByTestId("join-features-count"))).toBe(true);
    expect(follows(lead, screen.getByTestId("join-shelf"))).toBe(true);
    // MEH-4467: under the h1 the open group is an h2, no skipped level.
    expect(within(screen.getByTestId("join-panel")).getByRole("heading", { level: 2 })).toBeTruthy();
  });
});
