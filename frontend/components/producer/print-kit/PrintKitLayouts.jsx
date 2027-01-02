// @ts-check

/**
 * Module:   PrintKitLayouts
 * Purpose:  The four things a business prints from /producer/dashboard/qr-card:
 *           the A6 card, an A4 poster, a folded table sign and a sheet of 12
 *           round stickers. Each is sized in mm for paper and capped to the
 *           screen width on a phone (the MEH-2733 lesson: a fixed 105mm
 *           overflows a 375px screen).
 * Touches:  nothing. The QR markup and the business name come in as props.
 * Does NOT: fetch, gate or build the QR URL. The page owns the gate and
 *           lib/qr.js owns the URL, so every format points at the same place.
 * Related:  app/[locale]/producer/dashboard/qr-card/page.js (the page);
 *           lib/qr.js (URL + render options).
 * History:  MEH-2785 (A6 card, in the page); MEH-3557 (the kit);
 *           MEH-4298 (brand: green top bar, framed code, mark by the domain,
 *           brand-green name and sticker ring).
 *
 * NO ANCHOR MAY SIT INSIDE A PRINTED <article>. globals.css appends ` (href)`
 * after every `a[href]` in print, so a link would print its own URL. The domain
 * under a code is plain text on purpose.
 */

import { surfaceLook } from "@/components/ui/surface-look";
import SeedMark from "@/components/brand/SeedMark";
import { MARKET } from "@/lib/site-region"; // MEH-4443

export const PRINT_FORMATS = /** @type {const} */ (["a6", "poster", "table", "sticker"]);
const STICKER_COUNT = 12;

/**
 * The QR markup, drawn at the size of its box. The SVG paints its own quiet
 * zone and background (lib/qr.js), so the wrapper sets none.
 * @param {{ svg: string|null, className: string, testId?: string }} props
 */
function QrBox({ svg, className, testId }) {
  return (
    <div
      data-testid={testId}
      aria-hidden="true"
      className={`${className} [&>svg]:w-full [&>svg]:h-full`}
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
}

/**
 * MEH-4298: the brand under every code: the Mehamakor mark beside the domain.
 * Plain text, no anchor (see the module note).
 * @param {{ className?: string }} props
 */
function BrandLine({ className = "" }) {
  return (
    <p className={`flex items-center justify-center gap-[1.5mm] font-body-sm text-fg-muted ${className}`} dir="ltr">
      <SeedMark size={18} className="w-[1.4em] h-[1.4em]" />
      <span>{MARKET.siteDomain}</span>
    </p>
  );
}

/** MEH-4298: the code sits in a rounded brand-green frame. */
const QR_FRAME = `print-kit-frame p-[2mm] ${surfaceLook("white", "card", "strong")}`;

/** MEH-4298: a brand-green bar across the top edge of a card or poster. */
function TopBar() {
  return <div aria-hidden="true" data-testid="print-kit-topbar" className="absolute inset-x-0 top-0 h-[5mm] bg-primary" />;
}

/** @typedef {{ name: string, svg: string|null, t: (key: string, values?: Record<string, string>) => string }} LayoutProps */

/** A6 is 105×148mm. 50mm of code satisfies the 10:1 rule at ~500mm. @param {LayoutProps} props */
function A6Card({ name, svg, t }) {
  return (
    <article
      data-testid="print-kit-a6"
      className="relative w-full max-w-[105mm] print:w-[105mm] print:max-w-none mx-auto bg-surface text-text px-5 print:px-6 py-8 flex flex-col items-center justify-center text-center"
      style={{ minHeight: "148mm" }}
    >
      <TopBar />
      <h1 className="font-headline-md text-2xl font-bold text-primary mb-5 break-words">{name}</h1>
      <div className={QR_FRAME}>
        <QrBox svg={svg} testId="business-qr-print-code" className="w-[50mm] h-[50mm]" />
      </div>
      <BrandLine className="text-sm mt-3" />
      <p className="font-body-md text-lg font-bold leading-snug mt-6">{t("cta")}</p>
    </article>
  );
}

/** A4 is 210×297mm; a 110mm code scans from about a metre. @param {LayoutProps} props */
function A4Poster({ name, svg, t }) {
  return (
    <article
      data-testid="print-kit-poster"
      className="relative w-full max-w-[210mm] print:w-[210mm] print:max-w-none print:h-[297mm] print:overflow-hidden mx-auto bg-surface text-text px-6 print:px-[15mm] py-10 flex flex-col items-center justify-center text-center"
      style={{ minHeight: "297mm" }}
    >
      <TopBar />
      <h1 className="font-headline-md text-4xl print:text-5xl font-bold text-primary mb-8 break-words line-clamp-3">{name}</h1>
      <div className={QR_FRAME}>
        <QrBox svg={svg} className="w-[min(110mm,70vw)] h-[min(110mm,70vw)] print:w-[110mm] print:h-[110mm]" />
      </div>
      <BrandLine className="text-base mt-4" />
      <p className="font-headline-md text-2xl print:text-4xl font-bold text-primary leading-snug mt-10">{t("cta")}</p>
      <p className="font-body-md text-lg print:text-2xl leading-snug mt-4">{t("poster_line")}</p>
    </article>
  );
}

const TABLE_NAME = "font-headline-md text-2xl print:text-3xl font-bold text-primary mb-5 break-words";

/** @param {LayoutProps & { flipped?: boolean }} props */
function TableSignHalf({ name, svg, t, flipped = false }) {
  return (
    <div
      data-testid={flipped ? "print-kit-table-top" : "print-kit-table-bottom"}
      className={`flex flex-col items-center justify-center text-center px-6 min-h-[148.5mm] print:min-h-0 print:flex-1 ${flipped ? "rotate-180" : ""}`}
    >
      {/* One page heading: the readable half carries it, the upside-down copy is the same name again. */}
      {flipped ? (
        <p aria-hidden="true" className={TABLE_NAME}>{name}</p>
      ) : (
        <h1 className={TABLE_NAME}>{name}</h1>
      )}
      <div className={QR_FRAME}>
        <QrBox svg={svg} className="w-[min(60mm,50vw)] h-[min(60mm,50vw)] print:w-[60mm] print:h-[60mm]" />
      </div>
      <BrandLine className="text-sm mt-3" />
      <p className="font-body-md text-lg font-bold leading-snug mt-5">{t("cta")}</p>
    </div>
  );
}

/**
 * An A4 sheet folded across the middle into a tent. The top half is turned
 * 180° so that, standing, both faces read the right way up.
 * @param {LayoutProps} props
 */
function TableSign(props) {
  return (
    <article
      data-testid="print-kit-table"
      className="w-full max-w-[210mm] print:w-[210mm] print:max-w-none print:h-[297mm] print:overflow-hidden print:flex print:flex-col mx-auto bg-surface text-text"
    >
      <TableSignHalf {...props} flipped />
      {/* The fold line: dashed, so it guides the fold and reads as one. */}
      <div aria-hidden="true" className="border-t border-dashed border-border" />
      <TableSignHalf {...props} />
    </article>
  );
}

/**
 * 12 round stickers, 3 × 4 on A4. Each cell is 70 × 74mm and each circle 64mm,
 * so a 3mm margin keeps a printer's edge clear of every cut line. On a phone
 * the sheet scales by percentage; on paper it is exact.
 * @param {LayoutProps} props
 */
function StickerSheet({ name, svg, t }) {
  const label = t("sticker_label", { name });
  return (
    <article
      data-testid="print-kit-sticker"
      className="w-full max-w-[210mm] print:w-[210mm] print:max-w-none mx-auto bg-surface text-text grid grid-cols-3 print:h-[297mm] print:overflow-hidden print:px-0 py-4 print:py-[2mm]"
    >
      {Array.from({ length: STICKER_COUNT }, (_, i) => (
        <div key={i} className="flex items-center justify-center p-1 print:p-0 print:h-[73mm]">
          <div
            data-testid="print-kit-sticker-item"
            className="w-full max-w-[64mm] print:w-[64mm] aspect-square rounded-full border-[3px] border-primary flex flex-col items-center justify-center text-center overflow-hidden"
          >
            <QrBox svg={svg} className="w-1/2 aspect-square" />
            <p className="font-body-sm text-2xs print:text-[8pt] font-bold text-primary leading-tight mt-1 px-[12%] break-words line-clamp-2">
              {label}
            </p>
          </div>
        </div>
      ))}
    </article>
  );
}

export const LAYOUTS = { a6: A6Card, poster: A4Poster, table: TableSign, sticker: StickerSheet };
