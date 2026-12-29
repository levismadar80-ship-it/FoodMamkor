// Apart from image-cache.ts, because lib/home-hero-image.js imports by "@/", which a
// .mts file (the gallery, which uses that cache) can't resolve (MEH-4467).
// The URLs the home page preloads and its hero CSS draws (MEH-4519).
import { HERO_IMAGE, HERO_PHONE_IMAGE } from "../../lib/home-hero-image";

/** Every hero URL the home page can ask for, on any viewport or DPR. */
export const HERO_URLS: string[] = [HERO_IMAGE, HERO_PHONE_IMAGE];
