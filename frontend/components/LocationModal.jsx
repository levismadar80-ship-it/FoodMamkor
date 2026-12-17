// @ts-check
"use client";
/**
 * Module:   LocationModal
 * Purpose:  The one location window («מאיפה נתחיל?»): the home page's chip,
 *           the delivery-day path and /map open it. This file is only the
 *           door: the window itself (components/LocationModalDialog.jsx) is a
 *           lazy chunk fetched when it first opens, because it opens on a
 *           tap and /map and /producers import it statically (the first-load
 *           JS budget, e2e/flows/60-first-load-js-budget.spec.ts).
 * Props:    the same as LocationModalDialog.
 * Does NOT: draw anything while closed, or when the chunk fails to download
 *           (optionalChunk: the page keeps working, the window stays shut).
 */
import dynamic from "next/dynamic";
import { optionalChunk } from "@/lib/optional-chunk";

const LocationModalDialog = dynamic(optionalChunk(() => import("@/components/LocationModalDialog"), "LocationModalDialog"), { ssr: false });

/** @param {import("react").ComponentProps<typeof LocationModalDialog>} props */
export default function LocationModal(props) {
  return props.open ? <LocationModalDialog {...props} /> : null;
}
