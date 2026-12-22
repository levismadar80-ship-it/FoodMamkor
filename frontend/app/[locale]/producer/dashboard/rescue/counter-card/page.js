// @ts-check
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Basket, ChatText, CheckCircle, HandCoins, ListChecks } from "@phosphor-icons/react/ssr";

import { rescueBagsEnabled } from "@/lib/rescue";
import { MARKET } from "@/lib/site-region"; // MEH-4443
import BackLink from "@/components/ui/BackLink";
import CounterCardBusinessName from "@/components/producer/CounterCardBusinessName";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/** One row per step; the icon tells the step apart at a glance from the till. */
const STEPS = [
  { key: "ask", Icon: ChatText },
  { key: "check", Icon: ListChecks },
  { key: "hand", Icon: Basket },
  { key: "mark", Icon: CheckCircle },
];

const CODE_DIGITS = [0, 1, 2, 3];

/**
 * One step: the icon in a green circle with its number, the line, and the
 * step's extra (the four code boxes on «ask», the no-show line on «mark»).
 * @param {{ stepKey: string, Icon: import("react").ElementType, stepNumber: number, t: (key: string) => string }} props
 */
function CounterStepRow({ stepKey, Icon, stepNumber, t }) {
  return (
    <li
      className="flex gap-[4mm] items-start rounded-xl bg-background p-[4mm] print:p-[5mm]"
      data-testid={`counter-step-${stepKey}`}
    >
      <span
        aria-hidden="true"
        data-testid={`counter-step-${stepKey}-icon`}
        className="relative shrink-0 w-[14mm] h-[14mm] rounded-full bg-primary text-white flex items-center justify-center"
      >
        <Icon size="55%" weight="bold" />
        <span className="absolute -top-[2mm] -start-[2mm] w-[6.5mm] h-[6.5mm] rounded-full bg-surface text-primary border-2 border-primary text-xs font-bold flex items-center justify-center">
          {stepNumber}
        </span>
      </span>
      <div className="pt-[1.5mm] min-w-0">
        <p className="font-body-md text-lg print:text-xl font-bold leading-snug">{t(`step.${stepKey}`)}</p>
        {stepKey === "mark" && (
          <p className="font-body-md text-base leading-snug text-fg-muted mt-[1.5mm]">{t("step.mark_no_show")}</p>
        )}
        {stepKey === "ask" && (
          <div aria-hidden="true" data-testid="counter-code-boxes" className="flex gap-[2mm] mt-[2.5mm]">
            {CODE_DIGITS.map((digit) => (
              <span key={digit} className="w-[8mm] h-[10mm] rounded-md border-2 border-dashed border-primary bg-surface" />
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
 *           (the business's name on the brand row)
 */
export default async function CounterCardPage() {
  if (!rescueBagsEnabled()) notFound();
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
        <p className="hidden md:block font-body-sm text-sm text-fg-muted mt-1">{t("print_hint")}</p>
      </div>

      {/* A5 is 148×210mm. The card is sized in mm so what prints matches what
          the business expects to tape beside the till. MEH-2733: on screen it
          is capped at 148mm instead of fixed to it — a fixed 148mm (~559px)
          overflowed a 375px phone. Print keeps the exact A5 size. */}
      <article
        className="w-full max-w-[148mm] print:w-[148mm] print:h-[210mm] print:max-w-none print:overflow-hidden mx-auto sm:my-6 print:my-0 bg-surface text-text sm:rounded-lg sm:shadow-sm print:rounded-none print:shadow-none px-4 sm:px-[9mm] print:px-[9mm] py-6 sm:py-[9mm] print:py-[8mm] flex flex-col"
        style={{ minHeight: "210mm" }}
      >
        {/* MEH-4314: the business's own name between the mark and the domain. */}
        <div className="flex items-center gap-[3mm] pb-[4mm] border-b-2 border-primary">
          {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG mark; next/image adds nothing to a print page */}
          <img src="/logo.svg" alt="" width={36} height={36} className="w-9 h-9 shrink-0" />
          <CounterCardBusinessName />
          <span className="font-body-sm text-sm text-fg-muted shrink-0" dir="ltr">{MARKET.siteDomain}</span>
        </div>

        <h1 className="font-headline-md text-3xl print:text-4xl font-bold text-primary leading-tight mt-[7mm]">
          {t("title")}
        </h1>
        <p className="font-body-sm text-base text-fg-muted mt-[2mm]">{t("subtitle")}</p>

        <ol className="flex flex-col gap-[4mm] mt-[7mm]">
          {STEPS.map(({ key, Icon }, i) => (
            <CounterStepRow key={key} stepKey={key} Icon={Icon} stepNumber={i + 1} t={t} />
          ))}
        </ol>

        <div className="mt-auto pt-[6mm]">
          <div className="flex gap-[3mm] items-center rounded-xl border border-border p-[4mm]">
            <HandCoins aria-hidden="true" size={24} weight="bold" className="shrink-0 text-primary" />
            <p className="font-body-sm text-base leading-relaxed">{t("footer")}</p>
          </div>
        </div>
      </article>
    </div>
  );
}
