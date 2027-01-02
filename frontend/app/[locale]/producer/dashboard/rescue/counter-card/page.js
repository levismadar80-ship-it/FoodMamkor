// @ts-check
import { surfaceLook } from "@/components/ui/surface-look";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { rescueBagsEnabled } from "@/lib/rescue";
import { MARKET } from "@/lib/site-region"; // MEH-4443
import BackLink from "@/components/ui/BackLink";
import CounterCardBusinessName from "@/components/producer/CounterCardBusinessName";
import PrintButton from "@/components/producer/PrintButton";
import { uiNames } from "@/components/ui/UiNames";

const STEPS = ["ask", "check", "hand", "mark"];

const CODE_DIGITS = [0, 1, 2, 3];

/**
 * One step: a large number, the line, and the step's extra (the four code
 * boxes on «ask», the no-show line on «mark»). A number, not an icon: it is
 * read from across the counter, and the order is the message.
 * @param {{ stepKey: string, stepNumber: number, t: (key: string) => string }} props
 */
function CounterStepRow({ stepKey, stepNumber, t }) {
  return (
    <li className="flex gap-[5mm] items-start py-[5mm] first:pt-0 last:pb-0" data-testid={`counter-step-${stepKey}`}>
      <span
        aria-hidden="true"
        data-testid={`counter-step-${stepKey}-number`}
        className="shrink-0 w-[10mm] text-center text-5xl font-bold leading-none text-primary tabular-nums"
      >
        {stepNumber}
      </span>
      <div className="min-w-0 pt-[1mm]">
        <p className="text-xl print:text-2xl font-bold leading-snug text-balance">{t(`step.${stepKey}`)}</p>
        {stepKey === "mark" && (
          <p className="text-base leading-snug text-fg-muted mt-[1.5mm]">{uiNames(t("step.mark_no_show"))}</p>
        )}
        {stepKey === "ask" && (
          <div aria-hidden="true" data-testid="counter-code-boxes" className="flex gap-[2mm] mt-[3mm]">
            {CODE_DIGITS.map((digit) => (
              <span key={digit} className={`w-[10mm] h-[12mm] ${surfaceLook("line", "row", "strong")}`} />
            ))}
          </div>
        )}
      </div>
    </li>
  );
}

/**
 * Route:    /producer/dashboard/rescue/counter-card
 * Purpose:  The A5 card that sits by the till: ask for the code, check it,
 *           hand the bag over, mark it.
 * Does NOT: generate a PDF. Sapir's call (04/11) — a print-styled route, so
 *           the business prints from the browser and nothing has to render,
 *           store or serve a document.
 * History:  MEH-2649 (creation) · MEH-4292 (redesign: brand row, an icon and
 *           a number per step, four digit boxes for the code, the no-show case
 *           as a secondary line, the payment line framed at the foot) · MEH-4314
 *           (the business's name on the brand row) · MEH-4467 (four large
 *           numbered lines; the icon, number badge and tinted box per step
 *           are gone)
 */
/** @param {{ params: Promise<{ locale: string }> }} props */
export default async function CounterCardPage({ params }) {
  if (!rescueBagsEnabled()) notFound();
  // Without it next-intl reads the locale from the request, which blocks the page (MEH-4085).
  setRequestLocale((await params).locale);
  const t = await getTranslations("rescue.counter_card");

  return (
    <div className="min-h-svh bg-background print:bg-surface" data-testid="rescue-counter-card">
      {/* MEH-4292: A5 with no browser margin, so the card is the page; the
          phone-nav padding on body is zeroed so nothing spills to a 2nd sheet
          (same as qr-card, MEH-3557). Colours print as shown. */}
      <style>
        {`@media print { @page { size: A5; margin: 0; } body { padding-bottom: 0 !important; min-height: 0 !important; } [data-testid="rescue-counter-card"] { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}
      </style>
      {/* Screen-only: the button must never appear on the paper. */}
      <div className="print:hidden px-4 py-3 border-b border-border bg-surface">
        {/* MEH-2733: a way back to the rescue screen; screen-only like the hint. */}
        <BackLink href="/producer/dashboard/rescue" label={t("back")} />
        <p className="font-body-sm text-sm text-fg-muted mt-1">{uiNames(t("print_hint"))}</p>
        <PrintButton className="mt-3" data-testid="counter-card-print" />
      </div>

      {/* A5 is 148×210mm. The card is sized in mm so what prints matches what
          the business expects to tape beside the till. MEH-2733: on screen it
          is capped at 148mm instead of fixed to it — a fixed 148mm (~559px)
          overflowed a 375px phone. Print keeps the exact A5 size. */}
      <article
        className="w-full max-w-[148mm] print:w-[148mm] print:h-[210mm] print:max-w-none print:overflow-hidden mx-auto sm:my-6 print:my-0 bg-surface text-text px-4 sm:px-[9mm] print:px-[9mm] py-6 sm:py-[9mm] print:py-[8mm] flex flex-col"
        style={{ minHeight: "210mm" }}
      >
        {/* MEH-4314: the business's own name between the mark and the domain. */}
        <div className="flex flex-wrap print:flex-nowrap items-center gap-[3mm] pb-[4mm] border-b-2 border-primary">
          {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG mark; next/image adds nothing to a print page */}
          <img src="/logo.svg" alt="" width={36} height={36} className="w-9 h-9 shrink-0" />
          <CounterCardBusinessName />
          <span className="font-body-sm text-sm text-fg-muted shrink-0" dir="ltr">{MARKET.siteDomain}</span>
        </div>

        <h1 className="font-headline-md text-3xl print:text-4xl font-bold text-primary leading-tight mt-[7mm]">
          {t("title")}
        </h1>
        <p className="font-body-sm text-base text-fg-muted mt-[2mm]">{t("subtitle")}</p>

        <ol className="flex flex-col divide-y divide-border mt-[9mm] print:mt-[4mm]">
          {STEPS.map((key, i) => (
            <CounterStepRow key={key} stepKey={key} stepNumber={i + 1} t={t} />
          ))}
        </ol>

        <p className="mt-auto pt-[5mm] border-t-2 border-primary text-base leading-relaxed">{t("footer")}</p>
      </article>
    </div>
  );
}
