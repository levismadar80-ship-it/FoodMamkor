// @ts-check
/**
 * Module:   CheckMark
 * Purpose:  The face of a tick box or of one choice out of a few, drawn beside
 *           its words: an empty frame, or the brand green with a tick.
 * Does NOT: be pressed or say anything: the button or the row around it does,
 *           with aria-pressed or aria-checked. A plain form box is ui/field.
 * Related:  components/FilterOption.jsx · components/public/RecipeDetail.jsx
 * History:  MEH-4821 (creation: four parts drew one, each with its own grey).
 */
import { Check } from "@phosphor-icons/react";
import { surfaceLook } from "./surface-look";

/** @param {{ on: boolean, round?: boolean, size?: "md" | "lg", className?: string }} props round: one out of a few, or a stamp */
export default function CheckMark({ on, round = false, size = "md", className = "" }) {
  const box = size === "lg" ? "h-6 w-6" : "h-5 w-5";
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center ${box} ${surfaceLook(on ? "solid" : "line", round ? "round" : "field", on ? "strong" : "control")} ${className}`.trim()}>
      {on && <Check size={14} weight="bold" />}
    </span>
  );
}
