// @ts-check
/**
 * LogoLockup — the site logo in the visitor's language (MEH-4380).
 *
 * he: the five-seed mark + «מהמקור» set in Rubik 800 (MEH-3080, Sapir 15/12:
 *     the site's type moved to Rubik, and the wordmark with it; the word
 *     itself is ADR-012's, unchanged). Live text, like /en, so the word follows
 *     the theme's ink colour; the mark swaps to its on-dark set. Same box as the image
 *     it replaced (width × height), so nothing around it moves.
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
import SeedMark from "@/components/brand/SeedMark";
import { BRAND_NAME, BRAND_NAME_LATIN } from "@/lib/constants";
import { isDefaultLocale } from "@/i18n/languages";

// Seeds and letters as a share of the lockup height — the proportions of
// logo.png (seeds ~31px, letters ~22px in a 42px image).
const MARK_SHARE = 0.74;
const WORD_SHARE = 0.53;
// The Hebrew word in Rubik 800, as the preview set it (0.48 of the height).
const HE_WORD_SHARE = 0.48;

/**
 * @param {object} props
 * @param {string} props.locale "he" | "en"
 * @param {number} props.width  width of the Hebrew lockup box in px
 * @param {number} props.height height of the Hebrew lockup box in px
 * @param {string} [props.className] extra classes for each rendered part
 */
export default function LogoLockup({ locale, width, height, className = "" }) {
  if (!isDefaultLocale(locale)) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 ${className}`}
        dir="ltr"
        data-logo-locale={locale}
        aria-hidden="true"
      >
        <SeedMark size={Math.round(height * MARK_SHARE)} />
        <span
          className="font-headline-md font-bold text-text leading-none tracking-tight"
          style={{ fontSize: Math.round(height * WORD_SHARE) }}
        >
          {BRAND_NAME_LATIN}
        </span>
      </span>
    );
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 ${className}`}
      dir="rtl"
      data-logo-locale="he"
      aria-hidden="true"
      style={{ width, height }}
    >
      {/* The mark is never recoloured: the light set on cream, the on-dark
          set in dark mode (as the phone mark in Header.jsx). */}
      <SeedMark size={Math.round(height * MARK_SHARE)} className="theme-light-only" />
      <SeedMark size={Math.round(height * MARK_SHARE)} variant="dark" className="theme-dark-only" />
      <span
        className="whitespace-nowrap font-extrabold leading-none text-text"
        style={{ fontFamily: "var(--font-ui)", fontSize: Math.round(height * HE_WORD_SHARE) }}
      >
        {BRAND_NAME}
      </span>
    </span>
  );
}
