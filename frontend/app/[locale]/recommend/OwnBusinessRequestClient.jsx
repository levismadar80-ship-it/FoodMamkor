// @ts-check
"use client";

/**
 * Module:   OwnBusinessRequestClient
 * Purpose:  The form a business owner uses to ask for a sample page of her own
 *           business (/recommend?mine=1, linked from the /join draft card).
 *           We build a draft and send her the /v/ link on WhatsApp.
 * Touches:  POST /business-suggestions with `own_business: true` — filed as an
 *           outreach lead with source `self_request` (business_suggestions.py
 *           _submit_own_business).
 * Does NOT: build the draft or send anything; the admin does both from
 *           /admin/outreach (components/admin/OutreachDemoRequest.jsx). Not the
 *           community recommendation form, which is RecommendClient.jsx.
 * Related:  app/[locale]/recommend/RecommendClient.jsx (the shape this follows:
 *           the same honeypot, the same state names) · page.js (picks the form).
 *
 * States: idle · submitting (button disabled) · success (form replaced) ·
 * error (form kept, message above the button; a 429 shows the same message).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import Button from "@/components/ui/Button";
import CitySearch from "@/components/CitySearch";
import InlineMessage from "@/components/ui/InlineMessage";
import SeedBurst from "@/components/brand/SeedBurst";
import api from "@/lib/api";

const EMPTY = { name: "", city: "", instagram: "", website: "", extra_links: "", phone: "", company: "" };

export default function OwnBusinessRequestClient() {
  const t = useTranslations("recommend");
  const tContact = useTranslations("contact");
  const [form, setForm] = useState(EMPTY);
  const [status, setStatus] = useState("idle");

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatus("submitting");
    try {
      await api.post("/business-suggestions", { ...form, own_business: true });
      setStatus("success");
    } catch {
      setStatus("error");
    }
  };

  if (status === "success") {
    return (
      <section>
        <div className="max-w-2xl mx-auto px-4 py-16 text-center" data-testid="own-request-success">
          <SeedBurst variant="light" className="mb-2" />
          <p className="text-fg-muted" role="status">
            {t("own.success")}
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="min-h-svh">
      <div className="max-w-2xl mx-auto px-4 py-16">
        <div className="md:bg-surface md:rounded-lg md:p-8 md:border md:border-border md:shadow-sm">
          {/* Same title classes as RecommendClient.jsx. */}
          <h1 className="font-headline-lg mb-3 text-primary-dark text-[clamp(28px,6vw,44px)] leading-[1.15] font-black text-start">
            {t("own.title")}
          </h1>
          <p className="text-fg-muted text-start mb-8">{t("own.subtitle")}</p>

          <form onSubmit={handleSubmit} data-testid="own-request-form" data-chat-hide="">
            <Input
              id="own-name"
              label={t("field_name_label")}
              value={form.name}
              onChange={set("name")}
              maxLength={200}
              required
            />
            <div className="mt-4">
              <CitySearch
                id="own-city"
                label={t("field_city_label")}
                labelVisible
                required
                value={form.city}
                onChange={(next) => setForm((prev) => ({ ...prev, city: next }))}
              />
            </div>
            <div className="mt-4">
              <Input
                id="own-instagram"
                label={t("field_instagram_label")}
                value={form.instagram}
                onChange={set("instagram")}
                maxLength={100}
              />
            </div>
            <div className="mt-4">
              <Input
                id="own-website"
                type="url"
                label={t("own.field_link_label")}
                value={form.website}
                onChange={set("website")}
                maxLength={200}
              />
            </div>
            <div className="mt-4">
              {/* Sapir 07/12: a business may show itself in several places
                  (Facebook, Wolt, a second Instagram) — one per line, at most
                  10 (the server holds the cap). */}
              <Textarea
                id="own-extra-links"
                label={t("own.field_more_links_label")}
                value={form.extra_links}
                onChange={set("extra_links")}
                maxLength={1000}
                rows={3}
                dir="ltr"
              />
            </div>
            <div className="mt-4">
              {/* Required: the link goes to this number, and the /v/ page
                  claims with a code sent to it (MEH-4370). The server holds
                  the same rule (422). */}
              <Input
                id="own-phone"
                type="tel"
                autoComplete="tel"
                label={t("own.field_phone_label")}
                value={form.phone}
                onChange={set("phone")}
                required
              />
            </div>

            {/* HONEYPOT — same field and handling as RecommendClient.jsx. */}
            <div className="hidden" aria-hidden="true">
              <label htmlFor="own-company">company</label>
              <input
                id="own-company"
                name="company"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={form.company}
                onChange={set("company")}
              />
            </div>

            {status === "error" && (
              <InlineMessage className="mt-4" data-testid="own-request-error">
                {t("error_generic")}
              </InlineMessage>
            )}

            <Button
              type="submit"
              disabled={status === "submitting"}
              data-testid="own-request-submit"
              variant="primary"
              size="lg"
              className="mt-6 w-full"
            >
              {status === "submitting" ? tContact("submit_loading") : t("own.submit")}
            </Button>

            <p className="mt-4 text-xs text-fg-muted">
              {tContact.rich("privacy_notice", {
                link: (chunks) => (
                  <Link href="/privacy" className="text-primary underline">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          </form>
        </div>
      </div>
    </section>
  );
}
