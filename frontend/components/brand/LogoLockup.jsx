// @ts-check
/**
 * LogoLockup — the site logo in the visitor's language (MEH-4380).
 *
 * he: the Hebrew lockup images, unchanged (logo.png, and logo-dark.png in
 *     dark mode — MEH-4353; CSS «theme-light-only» picks one, no script).
 * en: the same five-seed mark + «Mehamakor» set in the headline face
 *     (Frank Ruhl Libre 900, already loaded for the English headings), mark
 *     first in reading order. Live text, so it follows the theme's ink colour
 *     and needs no second asset for dark mode.
 *
 * Sapir 06/12/2026: «לוגו באנגלית שגם מתחלף». ADR-012 locks the Hebrew
 * wordmark «מהמקור»; it does not forbid a Latin one, and the brand guide
 * (03-Brand-Hub/02-מדריך-מותג §7) requires the logo to read in both.
 *
 * Always decorative: the wrapping link carries the accessible name
 * (nav.footer.brand_aria, MEH-3412), so the image alt is "" and the English
 * word is aria-hidden.
 */
import Image from "next/image";
import SeedMark from "@/components/brand/SeedMark";
import { BRAND_NAME_LATIN } from "@/lib/constants";

// Seeds and letters as a share of the lockup height — the proportions of
// logo.png (seeds ~31px, letters ~22px in a 42px image).
const MARK_SHARE = 0.74;
const WORD_SHARE = 0.53;

/**
 * @param {object} props
 * @param {string} props.locale "he" | "en"
 * @param {number} props.width  width of the Hebrew lockup image in px
 * @param {number} props.height height of the Hebrew lockup image in px
 * @param {boolean} [props.priority] preload the light Hebrew image (header)
 * @param {boolean} [props.onPhoto] use the light wordmark independently of theme
 * @param {string} [props.className] extra classes for each rendered part
 */
export default function LogoLockup({ locale, width, height, priority = false, onPhoto = false, className = "" }) {
  if (locale === "en") {
    return (
      <span
        className={`inline-flex items-center gap-1.5 ${className}`}
        dir="ltr"
        data-logo-locale="en"
        aria-hidden="true"
      >
        <SeedMark size={Math.round(height * MARK_SHARE)} variant={onPhoto ? "dark" : undefined} />
        <span
          className={`font-headline-md font-black leading-none tracking-tight ${onPhoto ? "text-white" : "text-text"}`}
          style={{ fontSize: Math.round(height * WORD_SHARE) }}
        >
          {BRAND_NAME_LATIN}
        </span>
      </span>
    );
  }
  if (onPhoto) return (
    <Image src="/logo-dark.png" alt="" width={width} height={height}
      loading="eager" className={className} data-logo-locale="he" />
  );
  return (
    <>
      <Image
        src="/logo.png"
        alt=""
        width={width}
        height={height}
        priority={priority}
        className={`theme-light-only ${className}`}
        data-logo-locale="he"
      />
      <Image
        src="/logo-dark.png"
        alt=""
        width={width}
        height={height}
        // eager, not priority: no preload for the light default.
        loading="eager"
        className={`theme-dark-only ${className}`}
      />
    </>
  );
}
