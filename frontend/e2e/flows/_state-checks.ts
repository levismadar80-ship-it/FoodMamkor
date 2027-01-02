/**
 * Module:   _state-checks
 * Purpose:  Page-side layout checks that run in the STATES a flow reaches
 *           (a dialog just opened, a scroll that has come to rest), not only
 *           on the first frame. Sapir 15/12, MEH-3080.
 * Why:      Two bugs reached her phone because every check read a page once,
 *           at load, scrolled to the top, with every overlay closed:
 *           (1) the «סינון» sheet on /events showed a second city combobox
 *           while the top bar already had a city button (only with the sheet
 *           open); (2) on /search?q=דבש at 390px, after scrolling, the sticky
 *           rail `producers-sticky-controls` (top 61) sat at 36–124 under the
 *           0–61 sticky header, because its container had ended.
 * Pattern:  Slack runs axe inside a Playwright fixture right after clicks and
 *           navigations (slack.engineering/automated-accessibility-testing-at-slack),
 *           so every existing test checks the states it reaches. The fixture
 *           is `stateChecks` in _cloudinary-stub.ts.
 *           (3) 25/12, MEH-4467: a window whose buttons leave the phone once
 *           the text is at 200%; spec 96 opens what one or two presses open,
 *           and only a flow reaches a window that waits for a filled cart.
 * Contract: each function is SELF-CONTAINED (no imports, no outer references):
 *           it is serialized with .toString() into an init script and also run
 *           through page.evaluate in the self-test. Each returns problem
 *           strings; [] means clean.
 */
import { textScaleReader } from "./_text-scale";

/** Two sticky/fixed bars whose rects overlap by more than 4px both ways. */
export function pinnedOverlap(): string[] {
  const problems: string[] = [];
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  // Keyed on the two elements only, never on pixels: one overlap seen at many
  // scroll positions is one problem, not one per scroll rest.
  const label = (el: Element): string => {
    const id = el.id ? `#${el.id}` : "";
    const tid = el.getAttribute("data-testid");
    const t = tid ? `[data-testid=${tid}]` : "";
    return `${el.tagName.toLowerCase()}${id}${t}`;
  };
  const bars: { el: Element; r: DOMRect }[] = [];
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    const cs = getComputedStyle(el);
    if (cs.position !== "sticky" && cs.position !== "fixed") continue;
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    if (cs.pointerEvents === "none" || Number(cs.opacity) === 0) continue;
    if (el.closest("[aria-modal='true']")) continue;
    if (el.closest("[class*='leaflet-']")) continue;
    const r = el.getBoundingClientRect();
    if (r.height < 20 || r.width < 100) continue;
    // A scrim behind a modal (e.g. FilterSheet's sibling `fixed inset-0`
    // backdrop) covers the viewport by design; it is not a bar.
    if (r.width >= vw * 0.9 && r.height >= vh * 0.9) continue;
    if (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) continue;
    bars.push({ el, r });
  }
  for (let i = 0; i < bars.length; i++) {
    for (let j = i + 1; j < bars.length; j++) {
      const a = bars[i];
      const b = bars[j];
      // A bar inside another bar overlaps it by construction, not by bug.
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const ov = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      const oh = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      if (ov > 4 && oh > 4) {
        problems.push(
          `pinned-overlap ${location.pathname} ${label(a.el)} x ${label(b.el)}`,
        );
      }
    }
  }
  return problems;
}

/**
 * An open menu or list with something of the page drawn over it. 31/12 (Sapir):
 * the home search lay over the open account menu on a tablet and hid a row.
 * The whole box is read, not each row's middle: only a strip was covered.
 */
export function openMenuCovered(): string[] {
  const problems = new Set<string>();
  const name = (el: Element): string => el.closest("[data-testid]")?.getAttribute("data-testid") ?? el.tagName.toLowerCase();
  for (const menu of Array.from(document.querySelectorAll("[role=menu], [role=listbox]"))) {
    const r = menu.getBoundingClientRect();
    if (r.width < 40 || r.height < 40 || getComputedStyle(menu).visibility === "hidden") continue;
    // The box it floats in: a heading or a clipped scroll inside it is no cover.
    let box: Element = menu;
    while (box.parentElement && !["absolute", "fixed"].includes(getComputedStyle(box).position)) box = box.parentElement;
    if (!["absolute", "fixed"].includes(getComputedStyle(box).position)) continue;
    for (let x = Math.max(r.left, 0) + 12; x < Math.min(r.right, document.documentElement.clientWidth) - 12; x += 16)
      for (let y = Math.max(r.top, 0) + 8; y < Math.min(r.bottom, window.innerHeight) - 8; y += 8) {
        const hit = document.elementFromPoint(x, y);
        if (!hit || box.contains(hit) || hit.contains(box)) continue;
        // A window, a message or the cookie notice stands above everything on purpose.
        if (hit.closest("[aria-modal='true'], [role=dialog], [role=status], [role=alert], [data-testid*=cookie]")) continue;
        problems.add(`menu-covered ${location.pathname} ${name(menu)} under ${name(hit)}`);
      }
  }
  return Array.from(problems);
}

/** A control inside an open dialog whose job a visible control outside already does. */
export function dialogDuplicates(): string[] {
  const problems: string[] = [];
  // Whole words only, with the Hebrew one-letter prefixes (בעיר, העיר, לעיר):
  // a bare /עיר/ also matched «צעירים» and «עירוני».
  const CITY = /(^|[^\u05D0-\u05EA])[ובלהמש]?(עיר|מיקום)([^\u05D0-\u05EA]|$)|\bcity\b/i;
  const SEARCH = /(^|[^\u05D0-\u05EA])[ובלהמש]?(חיפוש|חפשו)|\bsearch\b/i;
  const visible = (el: Element): boolean => {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const nameOf = (el: Element): string => {
    const parts: string[] = [];
    const aria = el.getAttribute("aria-label");
    if (aria) parts.push(aria);
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      for (const id of by.split(/\s+/)) parts.push(document.getElementById(id)?.textContent || "");
    }
    const ph = el.getAttribute("placeholder");
    if (ph) parts.push(ph);
    const id = el.getAttribute("id");
    if (id) {
      for (const l of Array.from(document.querySelectorAll("label"))) {
        if (l.getAttribute("for") === id) parts.push(l.textContent || "");
      }
    }
    const wrap = el.closest("label");
    if (wrap) parts.push(wrap.textContent || "");
    const tag = el.tagName.toLowerCase();
    // A control's own short text is its name; a whole card link is not a control name.
    const text = (el.textContent || "").replace(/\s+/g, " ").trim();
    if (tag !== "input" && tag !== "textarea" && tag !== "select" && text.length <= 40) parts.push(text);
    return parts.join(" ").replace(/\s+/g, " ").trim();
  };
  const purposes = (name: string): ("city" | "search")[] => {
    const out: ("city" | "search")[] = [];
    if (CITY.test(name)) out.push("city");
    if (SEARCH.test(name)) out.push("search");
    return out;
  };
  const INNER =
    "[role=combobox], [role=searchbox], input[type=search], input[type=text], input:not([type]), select";
  // City may be a button (the top bar has one); search is only ever a field.
  const OUTER_CITY = `${INNER}, button, [role=button], a`;

  for (const dlg of Array.from(document.querySelectorAll("[role=dialog]"))) {
    if (!visible(dlg)) continue;
    // A sheet kept mounted but translated off-screen is closed.
    const dr = dlg.getBoundingClientRect();
    if (dr.bottom <= 0 || dr.top >= window.innerHeight || dr.right <= 0 || dr.left >= document.documentElement.clientWidth) continue;
    // The city dialog the page's own city button opens: its fields ARE the city control.
    if (
      dlg.id === "location-modal-title" ||
      dlg.getAttribute("aria-labelledby") === "location-modal-title" ||
      dlg.querySelector("#location-modal-title")
    ) {
      continue;
    }
    // The header search sheet (components/HeaderSearchSheet.jsx): it is the search.
    if (dlg.getAttribute("data-testid") === "header-search-sheet") continue;

    const inner = Array.from(dlg.querySelectorAll(INNER)).filter(visible);
    for (const ctl of inner) {
      const name = nameOf(ctl);
      for (const purpose of purposes(name)) {
        const sel = purpose === "city" ? OUTER_CITY : INNER;
        const twin = Array.from(document.querySelectorAll(sel)).find(
          (o) => !dlg.contains(o) && visible(o) && purposes(nameOf(o)).includes(purpose),
        );
        if (twin) {
          problems.push(
            `dialog-duplicate ${location.pathname} «${name.slice(0, 40)}» in dialog repeats the ${purpose} control «${nameOf(twin).slice(0, 40)}» outside it`,
          );
        }
      }
    }
  }
  return problems;
}

type Reading = Record<"offscreen" | "unreachable" | "squeezed" | "cut" | "overlapping", string[]>;

/**
 * What of an open window does not fit once the text is at 200% (WCAG 1.4.4).
 * The size is set, read and put back in one task, so nothing is painted and
 * the flow never sees it. A window still moving is left for a later call.
 */
function windowAtBigText(read: (scope: Element) => Reading): string[] {
  const root = document.documentElement;
  const problems: string[] = [];
  const windows = Array.from(document.querySelectorAll("[role=dialog], dialog[open]")).filter((d) => {
    // A sheet kept mounted but moved off the screen is closed.
    const r = d.getBoundingClientRect();
    return d.checkVisibility() && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < document.documentElement.clientWidth;
  });
  const before = root.style.fontSize;
  const [x, y] = [window.scrollX, window.scrollY];
  const still = document.createElement("style");
  still.textContent = "*,*::before,*::after{transition:none!important}";
  document.head.append(still);
  // An explanation bubble on the page behind moves itself back onto the screen
  // when the text grows (lib/use-inside-screen.js), one frame after this read:
  // it made the page 510px wide, and the window was measured against that.
  // Out of the page's width for the read; a bubble inside a window stays in it.
  const behind = Array.from(document.querySelectorAll<HTMLElement>("[role=tooltip]")).filter((b) => !windows.some((d) => d.contains(b)));
  const positions = behind.map((b) => b.style.position);
  for (const b of behind) b.style.position = "fixed";
  root.style.fontSize = "200%";
  try {
    for (const d of windows) {
      const r = read(d);
      const id = d.getAttribute("data-testid") ?? d.getAttribute("aria-labelledby") ?? d.querySelector("[data-testid]")?.getAttribute("data-testid") ?? "no name";
      const window_ = id.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "#").replace(/_r_\w+_|:r\w+:/g, "#");
      // Without pixels and lengths, so one fault seen in many flows is one line.
      const plain = (found: string) => found.replace(/ ?\[-?\d+, -?\d+\] of \d+| ?\(\d+ letters\)/g, "");
      for (const kind of ["offscreen", "unreachable", "squeezed", "cut", "overlapping"] as const)
        for (const found of r[kind]) problems.push(`window-big-text ${window.innerWidth}px «${window_}» ${kind}: ${plain(found)}`);
      // The problem's line has no sizes, so one that comes and goes could not be
      // traced from a log. The sizes go out beside it, and never count as a problem.
      if (r.overlapping.length) {
        const sizes = Array.from(d.querySelectorAll("button")).slice(0, 60).map((b) => {
          const words = document.createRange();
          words.selectNodeContents(b);
          const [box, text] = [b.getBoundingClientRect(), words.getBoundingClientRect()];
          return `${b.textContent?.trim().slice(0, 12)}:${[box.x, box.y, box.width, box.height, text.width, text.height].map(Math.round).join(",")},${getComputedStyle(b).fontSize}`;
        });
        const detail = `«${window_}» ${r.overlapping.slice(0, 3).join(" ; ")} | fonts ${document.fonts.status}, ${getComputedStyle(d).fontFamily} | calendars ${d.querySelectorAll(".rdp-root").length} | ${sizes.join(" ")}`;
        void (window as unknown as { __stateDetail?: (s: string) => unknown }).__stateDetail?.(detail);
      }
    }
  } finally {
    root.style.fontSize = before;
    behind.forEach((b, i) => { b.style.position = positions[i] ?? ""; });
    still.remove();
    if (window.scrollX !== x || window.scrollY !== y) window.scrollTo({ left: x, top: y, behavior: "instant" });
  }
  return problems;
}

/**
 * Installed in every page by addInitScript. On each newly visible dialog
 * (300 ms after it appears) and each scroll that has been still for 300 ms it
 * runs the checks and reports every new problem string once, to the
 * `__stateReport` binding (survives navigations) and to window.__stateProblems.
 */
function installStateChecks(pinned: () => string[], dupes: () => string[], bigText: () => string[], menus: () => string[]): void {
  if (window.top !== window) return;
  const w = window as unknown as {
    __stateProblems?: string[];
    __stateReport?: (p: string) => unknown;
  };
  const seenProblems = new Set<string>();
  // Binding calls are async; kept so the teardown run can wait for them.
  let inFlight: unknown[] = [];
  w.__stateProblems = [];
  const report = (list: string[]): void => {
    for (const p of list) {
      if (seenProblems.has(p)) continue;
      seenProblems.add(p);
      w.__stateProblems!.push(p);
      try {
        inFlight.push(w.__stateReport?.(p));
      } catch {
        /* binding gone while the page closes */
      }
    }
  };
  const run = (fns: (() => string[])[]): void => {
    for (const fn of fns) {
      try {
        report(fn());
      } catch {
        /* a broken probe must never break the page under test */
      }
    }
  };

  // A dialog counts as open only when it has size AND sits inside the viewport:
  // a sheet kept mounted off-screen (translated away) is closed. The seen mark
  // is per OPEN: when a dialog closes it is forgotten, so its next opening is
  // checked again.
  const isOpen = (d: Element): boolean => {
    const r = d.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    if (r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= document.documentElement.clientWidth) return false;
    return getComputedStyle(d).visibility !== "hidden";
  };
  const openDialogs = new Set<Element>();
  let dialogTimer: number | undefined;
  const checkDialogs = (): void => {
    dialogTimer = undefined;
    const now = Array.from(document.querySelectorAll("[role=dialog]")).filter(isOpen);
    for (const d of Array.from(openDialogs)) if (!now.includes(d)) openDialogs.delete(d);
    const fresh = now.filter((d) => !openDialogs.has(d));
    if (!fresh.length) return;
    fresh.forEach((d) => openDialogs.add(d));
    run([dupes, pinned]);
    whenStill();
  };
  // A sheet that is still sliding in is past the edge for a moment.
  const moving = (): boolean => document.getAnimations().some((a) => a.timeline === document.timeline && a.playState === "running" && a.effect?.getTiming().iterations !== Infinity);
  const whenStill = (): void => {
    if (moving()) window.setTimeout(whenStill, 100);
    else run([bigText]);
  };
  // A menu is read once it has stood for 300 ms, and again after each change.
  let menuTimer: number | undefined;
  const checkMenus = (): void => {
    menuTimer = undefined;
    if (moving()) menuTimer = window.setTimeout(checkMenus, 100);
    else run([menus]);
  };
  const onMutation = (): void => {
    if (menuTimer === undefined && document.querySelector("[role=menu], [role=listbox]")) menuTimer = window.setTimeout(checkMenus, 300);
    if (dialogTimer !== undefined) return;
    if (!document.querySelector("[role=dialog]") && !openDialogs.size) return;
    dialogTimer = window.setTimeout(checkDialogs, 300);
  };
  new MutationObserver(onMutation).observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["role", "open", "aria-modal", "class", "style", "hidden"],
  });

  let scrollTimer: number | undefined;
  const onScroll = (): void => {
    if (scrollTimer !== undefined) window.clearTimeout(scrollTimer);
    scrollTimer = window.setTimeout(() => run([pinned]), 300);
  };
  window.addEventListener("scroll", onScroll, { capture: true, passive: true });

  // The fixture calls this at teardown, so the state a test ENDS in is checked
  // too (a test that scrolls or opens a dialog and ends within 300 ms).
  (w as { __stateChecksRunNow?: () => Promise<unknown> }).__stateChecksRunNow = () => {
    if (dialogTimer !== undefined) window.clearTimeout(dialogTimer);
    if (scrollTimer !== undefined) window.clearTimeout(scrollTimer);
    if (menuTimer !== undefined) window.clearTimeout(menuTimer);
    dialogTimer = undefined;
    scrollTimer = undefined;
    menuTimer = undefined;
    const now = Array.from(document.querySelectorAll("[role=dialog]")).filter(isOpen);
    openDialogs.clear();
    now.forEach((d) => openDialogs.add(d));
    run(document.querySelector("[role=dialog]") ? [dupes, pinned, ...(moving() ? [] : [bigText])] : [pinned]);
    if (!moving()) run([menus]);
    const wait = Promise.allSettled(inFlight);
    inFlight = [];
    return wait;
  };
}

/** The init-script source: the functions above, wired together. */
export function stateChecksInitScript(): string {
  return `(${installStateChecks.toString()})(${pinnedOverlap.toString()}, ${dialogDuplicates.toString()}, () => (${windowAtBigText.toString()})(${textScaleReader.toString()}), ${openMenuCovered.toString()});`;
}
