// @ts-check
"use client";

import { useEffect } from "react";
import Image from "next/image";
import { Link } from "@/i18n/navigation";
import { WarningCircle } from "@phosphor-icons/react";
import * as Sentry from "@/lib/sentry-capture";
import { useTranslations } from "next-intl";
import { BRAND_NAME } from "@/lib/constants";
import Button from "@/components/ui/Button";
import { COLOR } from "@/lib/color-tokens";

export default function GlobalError({ error, reset }) {
  const t = useTranslations("errors.boundary");
  useEffect(() => {
    Sentry.captureException(error);
    if (process.env.NODE_ENV === "development") {
      console.error("[global error]", error);
    }
  }, [error]);

  return (
    <main className="min-h-[calc(100svh-200px)] flex items-center justify-center px-4 py-16">
      <div className="text-center max-w-md">
        <Link href="/" className="inline-block mb-8" tabIndex={-1} aria-hidden="true">
          <Image src="/logo.png" alt={BRAND_NAME} width={120} height={40} className="mx-auto theme-light-only" />
          {/* MEH-4353: cream wordmark in dark mode, see Header.jsx. */}
          <Image src="/logo-dark.png" alt={BRAND_NAME} width={120} height={40} className="mx-auto theme-dark-only" />
        </Link>
        <WarningCircle
          size={64}
          color={COLOR.primary}
          className="mx-auto mb-5"
          aria-hidden="true"
        />
        <h1 className="font-headline-lg text-4xl font-bold text-text mb-3">
          {t("heading")}
        </h1>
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
            {t("home")}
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
    </main>
  );
}
