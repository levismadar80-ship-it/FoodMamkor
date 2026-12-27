// @ts-check
"use client";

/**
 * Module:   ListingHubTabs
 * Purpose:  MEH-2859 — the one tab row for everything date-bound at the
 *           businesses: «אירועים» · «חוויות» · «קבוצות רכישה» · «סלי הפתעה».
 *           Four routes render it, so a reader meets the same row wherever she
 *           lands and can reach the other three from any of them.
 * Touches:  nothing directly — the two gated tabs ask their own supply through
 *           lib/use-hub-nav-gate.js, which owns those fetches and their cache.
 * Does NOT: own selection state. `/events` and `/experiences` are two tabs of
 *           ONE client (EventsClient, MEH-2245), so that page flips its own
 *           state on the same tick and this component only says which tab was
 *           meant; every other tab is a plain route change.
 * Related:  hooks/useTabsKeyboard.js (the W3C APG arrow layer, shared),
 *           lib/use-hub-nav-gate.js (the group-buys / rescue supply gates,
 *           MEH-2858), app/[locale]/events/EventsClient.jsx (the one caller
 *           that passes `onSelect` and an `action`).
 * History:  MEH-2859 (creation — lifted out of EventsClient, which held this
 *           row inline for two tabs). MEH-3125 (two groups: the row shows the
 *           active tab's group). MEH-4821 (and what the other group has now).
 */

import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";
import { useTranslations } from "next-intl";

import useTabsKeyboard from "@/hooks/useTabsKeyboard";
import { HUB_GROUPS, hubGroupOf } from "@/lib/hub-landing";
import { useEventsNavGate } from "@/lib/use-events-nav-gate";
import { useExperiencesNavGate } from "@/lib/use-experiences-nav-gate";
import { useServerNavSupply } from "@/lib/nav-supply-context";
import { useHubNavGate } from "@/lib/use-hub-nav-gate";

/**
 * Declaration order IS render order (the AC pins it).
 *
 * `local: true` marks the two tabs that belong to the same client, so
 * EventsClient can flip `aria-selected` on the keystroke's own tick before the
 * route catches up. `gate` names the hub whose supply decides whether the tab
 * exists at all — absent, never disabled, the house pattern for every other
 * data-gated nav affordance (Header's experiences link, the Footer's links).
 */
export const HUB_TABS = Object.freeze([
  // MEH-3125: `group` = the nav entry the tab sits under (lib/hub-landing.js).
  { value: "events", href: "/events", labelKey: "tab_events", local: true, group: HUB_GROUPS.whatsOn },
  // «חוויות», not «חוויות וסדנאות» — the short form is the TAB ROW's only;
  // the route's own H1 and metadata keep the full name.
  { value: "experiences", href: "/experiences", labelKey: "tab_experiences_short", local: true, group: HUB_GROUPS.whatsOn },
  { value: "groupBuys", href: "/group-buys", labelKey: "tab_group_buys", gate: "groupBuys", group: HUB_GROUPS.opportunities },
  { value: "rescue", href: "/rescue", labelKey: "tab_rescue", gate: "rescue", group: HUB_GROUPS.opportunities },
]);

/**
 * @param {object}   props
 * @param {string}   props.active    one of HUB_TABS[].value — the route showing
 * @param {function} [props.onSelect] called instead of navigating, for a tab
 *   whose route is the SAME client as the current one (`local`)
 * @param {{ groupBuys?: number | null, rescue?: number | null }} [props.serverSupply]
 *   MEH-3076: the gated hubs' item counts as the page's server read them. A
 *   number decides that tab before the first paint (null / absent = unknown,
 *   the client gate decides after paint as before).
 * @param {React.ReactNode} [props.toolbar] Optional responsive local toolbar; it stays outside the tablist.
 * @param {React.ReactNode} [props.help] the hub's help line (HubShell), drawn under the tabs and above the toolbar, as on the tabs whose toolbar is outside this row
 * @param {React.ReactNode} [props.action] the page's own trailing affordance
 *   (no page passes one since the design pass of 09/12 moved «הוסיפו
 *   אירוע» to the end of the /events list). One element: it sits beside the tabs from md and
 *   wraps below them when the row runs out of width, rather than being a
 *   second copy per breakpoint (frontend.md § One control, one element).
 */
export default function ListingHubTabs({ active, onSelect = null, action = null, toolbar = null, help = null, serverSupply = null }) {
  const t = useTranslations("events.list");
  const intent = useIntentPrefetch();
  // Each gate owns one endpoint, starts from the server's answer (MEH-4060)
  // and fails closed without one, so an unreachable backend hides the tab
  // rather than offering an empty shelf.
  const gates = {
    events: useEventsNavGate(),
    experiences: useExperiencesNavGate(),
    groupBuys: useHubNavGate("groupBuys"),
    rescue: useHubNavGate("rescue"),
  };

  // `|| tab.value === active` is load-bearing: the page being SHOWN always has
  // its own tab, whatever its supply says. A gate with no server answer starts false and
  // only flips once its fetch lands, supply can legitimately be empty while the route
  // still renders for someone who arrived by link, and any error fails closed
  // — so without this the row would render on /group-buys and /rescue with
  // NOTHING selected and no tab stop at all, which takes the whole tablist out
  // of the keyboard order (the failure hooks/useTabsKeyboard.js warns about).
  //
  // MEH-3125: the ACTIVE tab's group — «אירועים · חוויות», or «קבוצות רכישה ·
  // סלי הפתעה». MEH-4821: and any tab of the other group that has something to
  // show. When both groups have supply the phone's bottom bar has one tab for
  // the two of them, so this row is the way between them.
  const group = hubGroupOf(active);
  const serverNav = {
    events: useServerNavSupply("events"),
    experiences: useServerNavSupply("experiences"),
    groupBuys: useServerNavSupply("groupBuys"),
    rescue: useServerNavSupply("rescue"),
  };
  const serverHas = (gate) => typeof serverSupply?.[gate] === "number" && serverSupply[gate] > 0;
  const tabs = HUB_TABS.filter(
    (tab) =>
      tab.group === group
        ? !tab.gate || gates[tab.gate] || serverHas(tab.gate) || tab.value === active
        : gates[tab.value],
  );
  // With an unknown supply the row is drawn even with a single tab. Hiding it
  // then was tried and reverted in review (MEH-3125): the client gates start
  // false on the server and in the first render, so a hidden row would mount
  // AFTER paint on every visit with supply and push the list down (CLS).
  // MEH-3076 (Sapir 21/11, «להחליט בשרת»): when the page's server read every
  // other gated tab of this group, the row is decided before the first paint,
  // so a lone tab is not drawn at all. The tab marks nothing a reader can
  // switch to; the page's own H1 already says where she is.
  // MEH-4821: a tab of the other group counts too. Unknown there, it could
  // land after paint and bring the whole row with it.
  const otherGroupDecided = HUB_TABS.every((tab) => tab.group === group || serverNav[tab.value] !== null);
  const serverDecided = otherGroupDecided && HUB_TABS.every((tab) =>
    tab.group !== group || !tab.gate || tab.value === active || typeof serverSupply?.[tab.gate] === "number",
  );
  // On a phone the toolbar sits beside two tabs, and under more than two. A tab
  // that can still land after paint gets the second layout from the start, or
  // the toolbar drops a line and pushes the list 52px down (MEH-4821).
  const toolbarBeside = Boolean(toolbar) && tabs.length <= 2 && otherGroupDecided;
  const loneTabDecided = tabs.length === 1 && serverDecided && !action && !toolbar;

  // One 44px line, as HubShell draws it on the tabs without a toolbar here.
  const helpLine = help ? (
    <div className={`flex w-full min-h-11 items-center pt-1 text-sm${toolbarBeside ? " max-md:col-span-2" : ""}`} data-testid="hub-help">{help}</div>
  ) : null;

  const isLocal = (tab) => Boolean(onSelect) && tab.local;

  /**
   * Arrow / Home / End move focus across the row; `useTabsKeyboard` then calls
   * this with the tab it landed on (automatic activation).
   *
   * Only a tab that switches IN PLACE activates on focus — that is the
   * MEH-2199 contract for the events/experiences pair and it is unchanged. A
   * tab that changes route does NOT: its hook's own docstring says a tablist
   * whose panel is expensive to build should not reuse automatic activation
   * without revisiting it, and a route change is as expensive as it gets. So
   * arrowing across the row no longer walks the reader off the page; those
   * tabs wait for Enter, which the anchor handles natively.
   */
  const onKeyDown = useTabsKeyboard((value) => {
    const tab = HUB_TABS.find((candidate) => candidate.value === value);
    if (tab && isLocal(tab)) onSelect(value);
  });

  if (loneTabDecided) return null; // after every hook (rules-of-hooks)

  return (
    <div className="[container:hub-tabs/inline-size] max-w-5xl mx-auto px-4 pt-4" data-testid="listing-hub-tabs">
      {/* MEH-916: the trailing link is NOT a tab — a tablist may only own
          role="tab" children (axe aria-required-children), so it stays a
          sibling of the tablist rather than a child.
          MEH-2859: measured at 375, four tabs (283.6px) plus «הוסיפו אירוע»
          (82.4px) need 366px of the 343px available, so the row wraps and the
          action lands on its own line below the tabs. The border moves with
          it: below md the TABLIST carries the rule, so the active tab's
          `-mb-px` underline still meets a line directly beneath it; from md
          the container carries it, exactly as it did before this change. */}
      <div className={`flex flex-wrap items-end gap-x-3 gap-y-2 md:gap-x-4 ${toolbarBeside ? "max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] [@container_hub-tabs_(max-width:14rem)]:!flex" : ""} ${toolbar ? "" : "md:border-b md:border-border"}`}>
        {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- APG tabs: the tablist only routes arrow keys; each tab is its own (roving) tab stop */}
        <div
          role="tablist"
          // gap-3 below md, measured not guessed: at 375 the four EN labels
          // («Events · Experiences · Group buys · Surprise bags») are 299px
          // wide, and with gap-4's 48px of gutter the row needed 347px of the
          // 343px available — a 4px overflow that Hebrew (284px) never shows.
          // gap-3 brings EN to 335px and leaves he at 272px. From md the
          // original gutter returns.
          //
          // flex-wrap (MEH-2963): at 375 with 200% text (WCAG 1.4.4) three
          // Hebrew tabs need 383px of the 311px available — measured — and a
          // row that cannot wrap widened the whole page by 40px, pushing
          // every control on /group-buys off-screen. At 100% the row still
          // fits on one line in both locales, so nothing moves there.
          className={`flex min-w-0 flex-wrap items-end gap-x-3 gap-y-1 md:gap-x-4 w-full border-b border-border ${toolbar ? "" : "md:w-auto md:border-0"}`}
          onKeyDown={onKeyDown}
        >
          {tabs.map((tab) => {
            const selected = tab.value === active;
            return (
              // A real anchor, not a button: every tab IS a destination, so it
              // middle-clicks, ⌘-clicks and copies like a link, and the hub
              // links to all four routes for a crawler. `role="tab"` on an
              // anchor is valid ARIA. The two tabs that belong to the calling
              // page still switch in place — the click is intercepted and the
              // page moves its own state first (MEH-2245's same-tick switch),
              // then routes.
              <Link
                key={tab.value}
                href={tab.href}
                // On touch, not on sight: four tabs on sight put 51 KB of other
                // pages' script into every /events load (MEH-4821).
                prefetch={false}
                {...(selected ? {} : intent(tab.href))}
                role="tab"
                data-tab-value={tab.value}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={(event) => {
                  if (selected) {
                    event.preventDefault();
                    return;
                  }
                  if (isLocal(tab)) {
                    event.preventDefault();
                    onSelect(tab.value);
                  }
                }}
                className={`pb-3 pt-2 min-h-touch min-w-touch justify-center inline-flex items-center gap-1.5 whitespace-nowrap text-sm md:text-base font-semibold border-b-2 -mb-px transition ${
                  selected
                    ? "border-primary text-primary"
                    : "border-transparent text-fg-muted hover:text-primary"
                }`}
              >
                {/* MEH-4467 (Sapir 27/12): no tab has an icon, so the four read as one row. */}
                {t(tab.labelKey)}
              </Link>
            );
          })}
        </div>
        {/* Beside two tabs the toolbar shares their line, so help comes after it. */}
        {toolbarBeside ? null : helpLine}
        {toolbar}
        {toolbarBeside ? helpLine : null}
        {action ? <div className="ms-auto self-center md:self-end md:pb-2">{action}</div> : null}
      </div>
    </div>
  );
}
