// @ts-check
"use client";
/**
 * Module:   NavigateButton
 * Purpose:  «ניווט», the site's one way to a place: one word wherever an address
 *           or a map shows, and the choice between Waze and Google Maps in a
 *           short window. Every page uses this one, so the two apps are never
 *           laid out a second way.
 * Does NOT: build the addresses (lib/nav-links.js), or decide if a place may be
 *           navigated to (an approximate point has no links).
 * Related:  components/NavAppGlyphs.jsx (the two logos) · components/WindowButton.jsx
 *           · scripts/checks/one-owner-per-job.json «navigate» (the guard)
 * History:  MEH-1233 / MEH-2588 / MEH-4452 (two buttons, in five looks) ·
 *           MEH-4821 (Sapir 1/1/2027: one button, one component).
 */
import { NavigationArrow } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { TicketAction } from "@/components/business/EntityTicket";
import { GoogleMapsGlyph, WazeGlyph } from "@/components/NavAppGlyphs";
import Button from "@/components/ui/Button";
import ExternalLink from "@/components/ui/ExternalLink";
import { ACTION_TILE, ACTION_TILE_FACE, ACTION_TILE_LABEL } from "@/components/ui/overlay-icon-button";
import Pressable from "@/components/ui/Pressable";
import WindowButton from "@/components/WindowButton";

const APP =
  "flex-1 inline-flex items-center justify-center gap-2 min-h-touch rounded-full bg-green-50 text-sm font-semibold text-primary-dark hover:bg-green-100 transition focus-ring";

/** How the button is drawn: a button, a small action of the ticket card, or a round tile on the map's card. */
const LOOKS = {
  button: ({ label, className, ...rest }) => (
    <Button variant="outlined" leadingIcon={<NavigationArrow size={18} aria-hidden="true" />} className={className} {...rest}>{label}</Button>
  ),
  action: ({ label, className: _, "data-testid": testId, ...rest }) => (
    <TicketAction icon={NavigationArrow} label={label} testId={testId} {...rest} />
  ),
  tile: ({ label, className: _, ...rest }) => (
    <Pressable className={ACTION_TILE} {...rest}>
      <span className={ACTION_TILE_FACE}><NavigationArrow size={24} aria-hidden="true" /></span>
      <span className={ACTION_TILE_LABEL}>{label}</span>
    </Pressable>
  ),
};

/**
 * @param {{
 *   links: { waze: string, google: string } | null | undefined,
 *   testId: string,
 *   look?: "button" | "action" | "tile",
 *   place?: string,
 *   className?: string,
 * }} props
 *   place  the place's name, where a page has more than one of these
 */
export default function NavigateButton({ links, testId, look = "button", place, className = "" }) {
  const t = useTranslations("map.mini");
  if (!links) return null;
  const label = t("navigate");
  const name = place ? t("navigate_to", { place }) : undefined;
  return (
    <WindowButton
      title={name ?? label}
      testId={testId}
      trigger={(press) => LOOKS[look]({ label, className, "aria-label": name, ...press })}
    >
      {/* Waze keeps its aria-label («פתיחה ב-Waze» holds the visible "Waze");
          Google has none: its visible words are its name (MEH-2308). */}
      <div className="flex gap-2" data-testid={`${testId}-links`}>
        <ExternalLink href={links.waze} newTab aria-label={t("open_in_waze_aria")} className={APP}>
          <WazeGlyph />
          {t("open_in_waze")}
        </ExternalLink>
        <ExternalLink href={links.google} newTab className={APP}>
          <GoogleMapsGlyph />
          {t("open_in_google")}
        </ExternalLink>
      </div>
    </WindowButton>
  );
}
