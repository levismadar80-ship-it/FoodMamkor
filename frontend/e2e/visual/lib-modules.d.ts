// lib/ is plain JavaScript, which the e2e type check does not read (no allowJs): the three values hero-urls.ts takes (MEH-4467).
declare module "*/lib/home-hero-image" {
  export const HERO_IMAGE: string;
  export const HERO_PHONE_IMAGE: string;
  export const HERO_PHONE_SOURCE: string;
}
