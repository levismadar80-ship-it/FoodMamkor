// @ts-check
"use client";
/**
 * Module:   LocationModalLazy
 * Purpose:  The city window, downloaded when it is opened. Loaded with the
 *           page, the window and its city search are 23 KB of script that put
 *           /events over its limit in the post-deploy check of 1.5.52 (28/12).
 * Does NOT: keep the window mounted while closed, so nothing typed stays.
 * Related:  LocationModal.jsx (the window), ui/window-chunk.jsx (a failed
 *           download says so, and the next press tries again).
 * History:  MEH-4467 (creation).
 */
import dynamic from "next/dynamic";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";

const LocationModal = dynamic(windowChunk(() => import("@/components/LocationModal"), "LocationModal"), { ssr: false, loading: WindowLoading });

/** @param {import("react").ComponentProps<typeof import("@/components/LocationModal").default>} props */
export default function LocationModalLazy(props) {
  return props.open ? <LocationModal {...props} /> : null;
}
