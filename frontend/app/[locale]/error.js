// @ts-check
"use client";

import MarkedText from "@/components/ui/MarkedText";
import { useEffect, useTransition } from "react";
import { Link } from "@/i18n/navigation";
import { WarningCircle } from "@phosphor-icons/react";
import * as Sentry from "@/lib/sentry-capture";
import { useTranslations, useLocale } from "next-intl";
import LogoLockup from "@/components/brand/LogoLockup";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import { isLostCode, useComeBack } from "@/lib/lost-connection";
import PageTitle from "@/components/ui/PageTitle";

/**
 * `retry` asks the server for the page again; `reset` only draws the same data
 * again, so after a page whose download was cut mid-way (a phone that lost its
 * network) the button brought the error back every time (MEH-4467). After a
 * lost connection the screen also tries by itself: lib/lost-connection.js.
 *
 * @param {{ error: Error, retry: () => void }} props
 */
export default function GlobalError({ error, retry }) {
  const [loading, startRetry] = useTransition();
  const again = () => (isLostCode(error) ? window.location.reload() : startRetry(() => retry()));
  const soon = useComeBack(error, again);
  const t = useTranslations("errors.boundary");
  const tHome = useTranslations("errors.not_found");
  const locale = useLocale();
  useEffect(() => {
    if (soon) return; // the page is about to try by itself: a failed try arrives here as a new error
    Sentry.captureException(error);
    if (process.env.NODE_ENV === "development") {
      console.error("[global error]", error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per error: the end of the wait is not a failure
  }, [error]);

  return (
    <div className="min-h-[calc(100svh-200px)] flex items-center justify-center px-4 py-16">
      <div className="text-center max-w-md">
        <Link href="/" className="inline-block mb-8" tabIndex={-1} aria-hidden="true">
          {/* MEH-4380: the lockup in the page's language (seeds + «מהמקור» on
              /he, seeds + «Mehamakor» on /en; live text since MEH-3080). The
              link is aria-hidden, so the lockup needs no alt. */}
          <LogoLockup locale={locale} width={120} height={40} className="mx-auto" />
        </Link>
        <WarningCircle
          size={64}
          className="text-primary mx-auto mb-5"
          aria-hidden="true"
        />
        <PageTitle kind="page" className="mb-3">
          {t("heading")}
        </PageTitle>
        <p className="text-fg-muted text-lg mb-8 leading-relaxed">
          {t("message")}
        </p>
        <ActionRow className="sm:mx-auto">
          <Button
            type="button"
            onClick={again}
            loading={loading || soon}
            variant="primary" size="lg"
          >
            {t("retry")}
          </Button>
        </ActionRow>
        <p className="mt-4">
          <Link href="/" className="tap-area text-primary text-link hover:text-primary-dark transition">
            <MarkedText mark="back">{tHome("home")}</MarkedText>
          </Link>
        </p>
        <p className="mt-6 text-sm text-fg-muted">
          {t("contact_prefix")}{" "}
          <Link href="/contact" className="text-primary text-link hover:text-primary-dark transition">
            {t("contact_link")}
          </Link>
        </p>
        {process.env.NODE_ENV === "development" && error?.message && (
          // rtl-ok — dev-only dump of an English error message: physical left IS its start.
          <pre className="mt-8 text-left text-xs text-fg-muted bg-surface border border-border rounded-sm p-4 overflow-auto max-h-40">
            {error.message}
          </pre>
        )}
      </div>
    </div>
  );
}
