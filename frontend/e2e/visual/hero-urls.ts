// Apart from image-cache.ts, because lib/home-hero-image.js imports by "@/", which a
// .mts file (the gallery, which uses that cache) can't resolve (MEH-4467).
// The URLs the home page preloads and its hero CSS draws (MEH-4519).
import { HERO_IMAGE, HERO_PHONE_IMAGE, HERO_PHONE_SOURCE } from "../../lib/home-hero-image";

/** Every hero photo the home page can show, on any viewport or DPR. */
export const HERO_URLS: string[] = [HERO_IMAGE, HERO_PHONE_SOURCE];

/**
 * The phone's hero is the R2 copy resized by the app's own server
 * (/_next/image), which would fetch it from R2 inside page.goto. The VRT page
 * gets the copy itself from the cache instead (image-cache.ts).
 */
export const HERO_RESIZED: Record<string, string> = { [HERO_PHONE_IMAGE]: HERO_PHONE_SOURCE };
