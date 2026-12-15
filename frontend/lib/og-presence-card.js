// @ts-check
/**
 * Module:   og-presence-card
 * Purpose:  The link-preview image of a shared presence-check result
 *           (1200×630): the score in big digits in its band's colour, «מתוך
 *           100», one line on what the check asks, and who offers it. What
 *           WhatsApp shows when an owner shares /join/check/s/<score>.
 * Does NOT: fetch, score or encode — app/og/presence/[file]/route.js renders
 *           it, lib/presence-check.js owns the bands. Holds no copy: every
 *           string comes in from the route (he.json presence_check.result.og).
 * Related:  lib/og-producer-card.js (OG_SIZE, brandPill, the cream card).
 * History:  MEH-4407 v2 (creation, Sapir 13/12).
 */
import { rtlLine } from "./og-rtl";
import { COLOR } from "./color-tokens";
import { brandPill } from "./og-producer-card";

const BAND_COLOR = { strong: COLOR.primary, partial: COLOR["warning-700"], weak: COLOR["danger-700"] };

/**
 * @param {{ score: number, band: string, outOf: string, line: string, cta: string, mark: string }} p
 */
export function presenceCard({ score, band, outOf, line, cta, mark }) {
  const color = BAND_COLOR[band] || COLOR.primary;
  return {
    type: "div",
    props: {
      style: { width: "100%", height: "100%", display: "flex", position: "relative", background: COLOR.background },
      children: [
        { type: "div", props: { style: { position: "absolute", top: 0, bottom: 0, right: 0, width: 28, background: COLOR.primary } } }, // rtl-ok — Satori has no logical properties
        brandPill("light", mark),
        {
          type: "div",
          props: {
            style: { position: "absolute", left: 96, right: 120, bottom: 80, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 12 }, // rtl-ok
            children: [
              {
                type: "div",
                props: {
                  style: { display: "flex", flexDirection: "row-reverse", alignItems: "baseline", gap: 22 },
                  children: [
                    { type: "span", props: { style: { fontFamily: "Frank", fontSize: 200, lineHeight: 1, color }, children: String(score) } },
                    rtlLine(outOf, { fontFamily: "Heebo", fontSize: 44, color: COLOR.text }),
                  ],
                },
              },
              rtlLine(line, { fontFamily: "Frank", fontSize: 52, color: COLOR.primary, lineHeight: 1.15 }),
              rtlLine(cta, { fontFamily: "Heebo", fontSize: 36, color: COLOR.text }),
            ],
          },
        },
      ],
    },
  };
}
