// @ts-check
"use client";
// The /producers page with no businesses at all (moved out of ProducersClient
// to keep it under the 1,500-line cap, file-size-ratchet).
import { Leaf, Bell } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/lib/auth-context";
import SectionHeading from "@/components/ui/SectionHeading";
import IconCircle from "@/components/ui/IconCircle";
import { buttonLook } from "@/components/ui/Button";

export default function CatalogEmptyState() {
  const t = useTranslations("producers.catalog_empty");
  // MEH-669: hide the "register as producer" CTA from admins.
  // Server-side guard at backend/app/routers/auth.py:432 enforces; this
  // is defense-in-depth UX. notify_cta link stays visible to everyone.
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  return (
    <div className="text-center py-16" data-testid="producers-catalog-empty">
      <IconCircle as="div" size="lg"
        className="mb-4"
        aria-hidden="true"
      >
        <Leaf size={24} weight="fill" className="text-primary" aria-hidden="true" />
      </IconCircle>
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
            className={buttonLook("primary", "lg")}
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
          className={buttonLook("outlined", "lg")}
        >
          <Bell size={18} aria-hidden="true" />
          {t("notify_cta")}
        </Link>
      </div>
    </div>
  );
}
