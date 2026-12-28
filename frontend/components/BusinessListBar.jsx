// @ts-check
"use client";
/**
 * Module:   BusinessListBar
 * Purpose:  The line above a list of businesses: how many there are and, on a
 *           phone, how to look at them: two in a row, one large card, or the
 *           map. The same line on home, /producers, a category or an area page
 *           and the map's sheet. While the list is on screen «מפה» in the phone's
 *           bottom bar opens this list's map too (BottomNav.jsx).
 * Does NOT: change the wide screens: from md up the switch is not drawn and the
 *           floating map button is the one that was there.
 * Related:  lib/card-view.js (the choice), components/BusinessCardGrid.jsx (the
 *           lists that follow it), components/DiscoveryMapLink.jsx (the button).
 * History:  MEH-4467 (Sapir 28/12/2026).
 */
import { useEffect } from "react";
import { MapTrifold, Rows, SquaresFour } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import DiscoveryMapLink from "@/components/DiscoveryMapLink";
import Pressable from "@/components/ui/Pressable";
import { trackEvent } from "@/lib/analytics";
import { LARGE, TWO, listIsOneBack, noteLeftListForMap, noteMapOpened, offerListMap, setCardView, useCardView } from "@/lib/card-view";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";

const OPTIONS = /** @type {const} */ ([
  { view: TWO, Icon: SquaresFour, label: "list_view.two" },
  { view: LARGE, Icon: Rows, label: "list_view.large" },
]);
const OPTION_LOOK = "relative grid size-touch shrink-0 place-items-center rounded-full text-fg-muted focus-ring";
const MAP_LOOK = "inline-flex min-h-touch shrink-0 items-center gap-1.5 rounded-full ps-3 text-sm font-semibold text-primary focus-ring";

/** Outline and filled together; app/globals.css shows the chosen one filled from
 *  the first paint, before React knows the choice.
 *  @param {{ Icon: import("@phosphor-icons/react").Icon }} props */
const OptionGlyph = ({ Icon }) => (
  <>
    <Icon size={20} aria-hidden="true" data-view-outline="" />
    <Icon size={20} weight="fill" aria-hidden="true" data-view-fill="" className="text-primary" />
  </>
);

/** @param {{ mapHref?: string, listHref?: string }} props `listHref` on the map, `mapHref` on a list. */
function ListViewSwitch({ mapHref, listHref }) {
  const t = useTranslations();
  const view = useCardView();
  const router = useRouter();
  const intent = useIntentPrefetch();
  const onMap = listHref !== undefined;
  useEffect(() => {
    if (onMap) noteMapOpened();
  }, [onMap]);

  /** @param {import("@/lib/card-view").CardView} next */
  const choose = (next) => {
    setCardView(next);
    trackEvent("list_view_chosen", { view: next, from: onMap ? "map" : "list" });
  };

  return (
    <div role="group" aria-label={t("list_view.group")} data-testid="list-view-switch" data-on-map={onMap ? "" : undefined}
      className="flex shrink-0 items-center md:hidden">
      {OPTIONS.map(({ view: option, Icon, label }) =>
        onMap ? (
          <Link key={option} href={listHref} prefetch={false} aria-label={t(label)} data-view-option={option}
            className={OPTION_LOOK}
            onClick={(event) => {
              choose(option);
              // Opened from a list and still with its filters: the way back is
              // Back, to the same place in that list.
              if (!listIsOneBack()) return;
              event.preventDefault();
              router.back();
            }}>
            <OptionGlyph Icon={Icon} />
          </Link>
        ) : (
          <Pressable key={option} type="button" aria-label={t(label)} aria-pressed={view === option} data-view-option={option}
            data-replay-tap="" className={OPTION_LOOK} onClick={() => choose(option)}>
            <OptionGlyph Icon={Icon} />
          </Pressable>
        ),
      )}
      <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border" />
      {onMap ? (
        <span aria-current="page" className={MAP_LOOK}>
          <MapTrifold size={20} weight="fill" aria-hidden="true" />
          {t("nav.map")}
        </span>
      ) : (
        <Link href={mapHref ?? "/map"} prefetch={false} {...intent(mapHref ?? "/map")} onClick={noteLeftListForMap}
          data-testid="list-view-map" className={MAP_LOOK}>
          <MapTrifold size={20} aria-hidden="true" />
          {t("nav.map")}
        </Link>
      )}
    </div>
  );
}

/**
 * @param {{
 *   children?: import("react").ReactNode, className?: string, "data-testid"?: string,
 *   mapHref?: string, mapLabel?: string, mapTestId?: string,
 *   listHref?: string, noFloatingMap?: boolean, attrs?: Record<string, string>,
 * }} props `children` is the count. On the map pass `listHref`; on a list the
 *   `map*` props. `noFloatingMap`: this list had no floating map button from md up.
 */
export default function BusinessListBar({ children, className = "", mapHref, mapLabel, mapTestId, listHref, noFloatingMap = false, attrs = {}, "data-testid": testId }) {
  const ownMap = listHref === undefined ? mapHref ?? "/map" : null;
  useEffect(() => (ownMap ? offerListMap(ownMap) : undefined), [ownMap]);
  return (
    <>
      <div data-testid={testId} {...attrs} className={`flex items-center gap-x-3 ${className}`}>
        <div className="min-w-0 flex-1">{children}</div>
        <ListViewSwitch mapHref={mapHref} listHref={listHref} />
      </div>
      {ownMap && !noFloatingMap && <DiscoveryMapLink href={ownMap} label={mapLabel} testId={mapTestId} floating />}
    </>
  );
}
