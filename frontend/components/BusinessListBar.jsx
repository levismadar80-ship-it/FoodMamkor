// @ts-check
"use client";
/**
 * Module:   BusinessListBar
 * Purpose:  The line above a list of businesses: how many there are and, on a
 *           phone, one button that turns two in a row into one large card
 *           and back. The same line on home, /producers, a category or an area
 *           page; in the map's sheet it leads back to the list. The way to this
 *           list's map is «מפה» in the phone's bottom bar (BottomNav.jsx), and
 *           only there (Sapir 31/12).
 * Does NOT: change the wide screens: from md up the switch is not drawn and the
 *           floating map button is the one that was there.
 * Related:  lib/card-view.js (the choice), components/BusinessCardGrid.jsx (the
 *           lists that follow it), components/DiscoveryMapLink.jsx (the button).
 * History:  MEH-4467 (Sapir 28/12/2026).
 */
import { useEffect } from "react";
import { Rows, SquaresFour } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import DiscoveryMapLink from "@/components/DiscoveryMapLink";
import Pressable from "@/components/ui/Pressable";
import { trackEvent } from "@/lib/analytics";
import { LARGE, TWO, offerListMap, setCardView, useCardView } from "@/lib/card-view";

const OPTIONS = /** @type {const} */ ([
  { view: TWO, Icon: SquaresFour },
  { view: LARGE, Icon: Rows },
]);
const OPTION_LOOK = "relative grid size-touch shrink-0 place-items-center rounded-full text-fg-muted focus-ring";
const LIST_LOOK = "inline-flex min-h-touch shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-primary focus-ring";

/** Both pictures; app/globals.css shows the chosen one from the first paint,
 *  before React knows the choice. */
const ViewGlyphs = () => OPTIONS.map(({ view, Icon }) => (
  <Icon key={view} size={20} weight="fill" aria-hidden="true" data-view-glyph={view} className="text-primary" />
));

/** @param {{ listHref?: string }} props `listHref` on the map. */
function ListViewSwitch({ listHref }) {
  const t = useTranslations();
  const view = useCardView();
  const onMap = listHref !== undefined;

  /** @param {import("@/lib/card-view").CardView} next */
  const choose = (next) => {
    setCardView(next);
    trackEvent("list_view_chosen", { view: next, from: onMap ? "map" : "list" });
  };

  return (
    <div role="group" aria-label={t("list_view.group")} data-testid="list-view-switch" data-on-map={onMap ? "" : undefined}
      className="flex shrink-0 items-center md:hidden">
      {/* One button: the picture of the view on now; a tap goes to the other
          (Sapir 31/12). Its name says what the tap does. */}
      {onMap ? (
        <Link href={listHref} prefetch={false} data-testid="list-view-toggle" className={LIST_LOOK}>
          <ViewGlyphs />
          {/* Enlarged text: the picture stays, the word is for screen readers,
              and the count keeps its room. */}
          <span className="[@container_list-bar_(max-width:16rem)]:sr-only">{t("map.applied.list_view")}</span>
        </Link>
      ) : (
        <Pressable type="button" aria-label={t(view === LARGE ? "list_view.two" : "list_view.large")} data-testid="list-view-toggle"
          data-replay-tap="" className={OPTION_LOOK} onClick={() => choose(view === LARGE ? TWO : LARGE)}>
          <ViewGlyphs />
        </Pressable>
      )}
    </div>
  );
}

/**
 * @param {{
 *   children?: import("react").ReactNode, sort?: import("react").ReactNode, className?: string, "data-testid"?: string,
 *   mapHref?: string, mapLabel?: string, mapTestId?: string,
 *   listHref?: string, noFloatingMap?: boolean, attrs?: Record<string, string>,
 * }} props `children` is the count. On the map pass `listHref`; on a list the
 *   `map*` props. `noFloatingMap`: this list had no floating map button from md up.
 */
export default function BusinessListBar({ children, sort, className = "", mapHref, mapLabel, mapTestId, listHref, noFloatingMap = false, attrs = {}, "data-testid": testId }) {
  const ownMap = listHref === undefined ? mapHref ?? "/map" : null;
  useEffect(() => (ownMap ? offerListMap(ownMap) : undefined), [ownMap]);
  return (
    <>
      {/* The controls stay at the top when large text makes the count several
          lines: the map's closed sheet shows only the top of this line. */}
      <div data-testid={testId} {...attrs} className={`flex items-start gap-x-3 [container:list-bar/inline-size] ${className}`}>
        <div className="min-w-0 flex-1 self-center">{children}</div>
        {/* On a phone the order and the view are one white pill. A border,
            as on the category chips, and no shadow: that is for what floats
            over the list (Sapir 31/12). */}
        <div className={`flex shrink-0 items-center justify-center max-md:h-10 max-md:rounded-full max-md:border max-md:border-border max-md:bg-surface ${sort ? "max-md:ps-4" : ownMap ? "max-md:w-10" : ""}`}>
          {sort}
          {sort && <span aria-hidden="true" className="ms-3 h-5 w-px bg-border md:hidden" />}
          <ListViewSwitch listHref={listHref} />
        </div>
      </div>
      {ownMap && !noFloatingMap && <DiscoveryMapLink href={ownMap} label={mapLabel} testId={mapTestId} floating />}
    </>
  );
}
