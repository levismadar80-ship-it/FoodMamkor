// @ts-check
"use client";

import { useEffect } from "react";
import { Link } from "@/i18n/navigation";
import { WarningCircle } from "@phosphor-icons/react";
import * as Sentry from "@/lib/sentry-capture";
import { useTranslations, useLocale } from "next-intl";
import LogoLockup from "@/components/brand/LogoLockup";
import Button from "@/components/ui/Button";
import { COLOR } from "@/lib/color-tokens";
import PageTitle from "@/components/ui/PageTitle";

export default function GlobalError({ error, reset }) {
  const t = useTranslations("errors.boundary");
  const tHome = useTranslations("errors.not_found");
  const locale = useLocale();
  useEffect(() => {
    Sentry.captureException(error);
    if (process.env.NODE_ENV === "development") {
      console.error("[global error]", error);
    }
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
          color={COLOR.primary}
          className="mx-auto mb-5"
          aria-hidden="true"
        />
        <PageTitle kind="page" className="mb-3">
          {t("heading")}
        </PageTitle>
        <p className="text-fg-muted text-lg mb-8 leading-relaxed">
          {t("message")}
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Button
            type="button"
            onClick={() => reset()}
            variant="primary" size="lg"
          >
            {t("retry")}
          </Button>
          <Link
            href="/"
            className="border border-primary text-primary px-6 py-3 rounded-full hover:bg-green-50 transition font-medium focus-visible:ring-2 focus-visible:ring-primary"
          >
            {tHome("home")}
          </Link>
        </div>
        <p className="mt-6 text-sm text-fg-muted">
          {t("contact_prefix")}{" "}
          <Link href="/contact" className="text-primary underline underline-offset-2 hover:text-primary-dark transition">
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
