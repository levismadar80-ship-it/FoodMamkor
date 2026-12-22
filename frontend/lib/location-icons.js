// @ts-check
/**
 * Module:   location-icons
 * Purpose:  The one glyph for «use my location» (קרוב אליי / center on me),
 *           on every surface: the city sheet's near-me row, the delivery
 *           checker, the phone map pill and the desktop map button.
 * Why (review 15/12): the desktop map used a navigation arrow while every
 *           other «my location» control used a crosshair, so one action had
 *           two icons. The crosshair is Material's `my_location` glyph and the
 *           Google Maps SDK's My Location button.
 */
import { createElement } from "react";
import { Crosshair } from "@phosphor-icons/react";

/** @param {Record<string, unknown>} props */
export function LocateMeIcon(props) {
  return createElement(Crosshair, props);
}

// Components, not aliases: the glyph is read at render, so a test that mocks
// @phosphor-icons/react without this glyph still imports every module that
// uses it (vitest throws on a missing mock export only when it is read).
