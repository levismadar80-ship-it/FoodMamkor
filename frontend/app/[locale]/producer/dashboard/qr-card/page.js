// @ts-check
"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Printer } from "@phosphor-icons/react";

import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useRouter } from "@/i18n/navigation";
import { producerCompleteness } from "@/lib/producer-completeness";
import { buildBusinessQrUrl, renderQrSvg } from "@/lib/qr";
import BackLink from "@/components/ui/BackLink";
import ListLoadError from "@/components/ui/ListLoadError";
import { LAYOUTS, PRINT_FORMATS } from "@/components/producer/print-kit/PrintKitLayouts";
import Pressable from "@/components/ui/Pressable";
import Button from "@/components/ui/Button";

/**
 * Route:    /producer/dashboard/qr-card
 * Purpose:  The A6 card a business prints and puts by the till, on its stall
 *           or on its packaging: its name, a QR code of at least 50mm, one
 *           CTA line, and the domain under the code.
 * Touches:  GET /producers/me (the owner's own record) — nothing else.
 * Does NOT: generate a PDF. Same call as the rescue counter card (MEH-2649):
 *           a print-styled route, so the business prints from the browser and
 *           nothing has to render, store or serve a document.
 * Related:  components/producer/BusinessQrCard.jsx (the dashboard entry point);
 *           lib/qr.js (the URL + render options);
 *           app/[locale]/producer/dashboard/rescue/counter-card/page.js (the
 *           mm-sizing / print:hidden pattern this follows).
 * History:  MEH-2785 (creation); MEH-3557 (print kit: A4 poster, table sign,
 *           sticker sheet — layouts in components/producer/print-kit/);
 *           MEH-4386 (a business that takes site orders prints «סרקו להזמנה»)
 *
 * NO ANCHOR MAY SIT INSIDE THE PRINTED <article>. globals.css:614 appends
 * ` (href)` after every `a[href]` in print, so a link in the card would print
 * its own URL as visible text — including inside the QR's quiet zone. The back
 * link is the only anchor on the page and it is `print:hidden`; the domain
 * under the code is plain text, deliberately not a link.
 *
 * The gate is the dashboard's share gate (approved + complete + a slug + not
 * an organizer), duplicated here rather than inherited: the layout guards the
 * ROLE (DashboardLayoutClient.jsx:147), not the approval state, and this URL
 * is reachable directly. A failed gate replaces the history entry rather than
 * pushing, so the browser Back button does not bounce between the two.
 */
export default function QrCardPage() {
  const t = useTranslations("qr_card");
  const tErrors = useTranslations("dashboard.producer.section_errors");
  // The word «הדפסה» already lives with the day sheet's print button.
  const tDaySheet = useTranslations("dashboard.producer.orders.day");
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [producer, setProducer] = useState(null);
  const [svg, setSvg] = useState(null);
  const [denied, setDenied] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // MEH-3557: one format at a time; A6 stays the default, as before the kit.
  const [format, setFormat] = useState(/** @type {typeof PRINT_FORMATS[number]} */ ("a6"));

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") return; // the layout owns these two
    let alive = true;
    api
      .get("/producers/me")
      .then(({ data }) => {
        if (!alive) return;
        const gateOpen =
          Boolean(data?.slug) &&
          data?.status === "approved" &&
          data?.kind !== "organizer" &&
          producerCompleteness(data).missing.length === 0;
        if (!gateOpen) {
          setDenied(true);
          return;
        }
        setProducer(data);
      })
      .catch((error) => {
        if (!alive) return;
        // A refusal goes back to the dashboard, like a closed gate. A dropped
        // connection is not a refusal: say so, and let her try again.
        if ([401, 403, 404].includes(error?.response?.status)) setDenied(true);
        else setLoadFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [authLoading, user, attempt]);

  useEffect(() => {
    if (denied) router.replace("/producer/dashboard");
  }, [denied, router]);

  const url = buildBusinessQrUrl(producer);

  useEffect(() => {
    if (!url) return;
    let alive = true;
    renderQrSvg(url)
      .then((markup) => {
        if (alive) setSvg(markup);
      })
      .catch(() => {
        if (alive) setSvg(null);
      });
    return () => {
      alive = false;
    };
  }, [url]);

  if (!producer && loadFailed) {
    const retry = () => {
      setLoadFailed(false);
      setAttempt((n) => n + 1);
    };
    return <ListLoadError message={tErrors("profile")} onRetry={retry} testId="qr-card-load-error" />;
  }
  if (!producer) return null;

  const Layout = LAYOUTS[format];
  // MEH-4386: a business that takes site orders prints «סרקו להזמנה» on every
  // layout. Automatic, no picker (Square makes an order QR only for a seller
  // that turned ordering on); the code still opens the business page, whose
  // order button is there. Every other key reads through unchanged.
  const takesOrders = Boolean(producer.takes_site_orders);
  /** @type {(key: string, values?: Record<string, string>) => string} */
  const tLayout = (key, values) => t(key === "cta" && takesOrders ? "cta_orders" : key, values);
  // A4 formats print edge to edge on an A4 sheet; the A6 card keeps the
  // browser's own page setup, as it did before the kit.
  const a4 = format !== "a6";

  return (
    <div className="min-h-svh bg-surface" data-testid="business-qr-card-print">
      {/* MEH-3557: the body keeps a bottom padding for the phone nav (68px),
          and it prints too: an A4 layout that fills the page then spills onto a
          second sheet. Zeroed for print on this page only. */}
      {/* MEH-4298: the brand green (top bar, frame, ring) prints as shown. */}
      <style>
        {`@media print { body { padding-bottom: 0 !important; min-height: 0 !important; } [data-testid="business-qr-card-print"] { -webkit-print-color-adjust: exact; print-color-adjust: exact; }${
          a4 ? " @page { size: A4; margin: 0; }" : ""
        } }`}
      </style>
      {/* Screen-only: neither the way back, the picker nor the hint belongs on the paper. */}
      <div className="print:hidden px-4 py-3 border-b border-border">
        {/* MEH-3749: the QR card lives on the «שיתוף» page (was «כלים» → #share). */}
        <BackLink href="/producer/dashboard/share" label={t("back")} />
        <div role="group" aria-label={t("formats.label")} className="flex flex-wrap gap-2 mt-3">
          {PRINT_FORMATS.map((f) => (
            <Pressable
              key={f}
              type="button"
              data-testid={`print-kit-format-${f}`}
              aria-pressed={format === f}
              onClick={() => setFormat(f)}
              className={`min-h-11 px-4 rounded-full border text-sm font-medium transition-colors ${
                format === f
                  ? "bg-primary text-white border-primary"
                  : "bg-surface text-fg border-border hover:bg-bg-subtle"
              }`}
            >
              {t(`formats.${f}`)}
            </Pressable>
          ))}
        </div>
        <p data-testid="print-kit-hint" className="font-body-sm text-sm text-fg-muted mt-2">
          {t(`hints.${format}`)}
        </p>
        {/* Sweep 24/12: not before the code is drawn, or the paper has none. */}
        <Button variant="outlined" size="sm" className="mt-3" disabled={!svg} onClick={() => window.print()} data-testid="print-kit-print">
          <Printer size={18} aria-hidden="true" />
          {tDaySheet("print")}
        </Button>
      </div>

      <Layout name={producer.name} svg={svg} t={tLayout} />
    </div>
  );
}
