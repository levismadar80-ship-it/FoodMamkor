// @ts-check
"use client";
// The /producers page with no businesses at all (moved out of ProducersClient
// to keep it under the 1,500-line cap, file-size-ratchet).
import { Leaf } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/lib/auth-context";
import SectionHeading from "@/components/ui/SectionHeading";

export default function CatalogEmptyState() {
  const t = useTranslations("producers.catalog_empty");
  // MEH-669: hide the "register as producer" CTA from admins.
  // Server-side guard at backend/app/routers/auth.py:432 enforces; this
  // is defense-in-depth UX. notify_cta link stays visible to everyone.
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  return (
    <div className="text-center py-16" data-testid="producers-catalog-empty">
      <div
        className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-green-50 mb-4"
        aria-hidden="true"
      >
        <Leaf size={24} weight="fill" className="text-primary" aria-hidden="true" />
      </div>
      <SectionHeading size="content" className="mb-2">
        {t("title")}
      </SectionHeading>
      <p className="text-fg-muted text-sm mb-6 max-w-sm mx-auto">
        {t("subtitle")}
      </p>
      <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
        {!isAdmin && (
          <Link
            href="/join"
            className="bg-primary text-white px-6 py-3 rounded-full font-medium hover:bg-primary-dark transition"
          >
            {t("add_cta")}
          </Link>
        )}
        {/* MEH-1963: was `/about#newsletter` — a dead anchor. /about has no
            element with that id (its sections are #contact / #editors-pick /
            #verification), so the link navigated away and landed at the top of
            an unrelated page. The newsletter signup this CTA promises lives in
            the Footer, which renders on THIS page too, so the fix is a
            same-page jump rather than a cross-page hop. */}
        <Link
          href="#newsletter"
          className="border border-primary text-primary px-6 py-3 rounded-full font-medium hover:bg-green-50 transition"
        >
          {t("notify_cta")}
        </Link>
      </div>
    </div>
  );
}
