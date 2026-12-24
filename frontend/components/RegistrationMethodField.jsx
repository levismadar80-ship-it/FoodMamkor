// @ts-check
"use client";

/**
 * Module:   RegistrationMethodField
 * Purpose:  «איך נרשמים?» — the owner picks how visitors sign up to an event
 *           or an experience (MEH-2762 chunk 2): on-site form (default),
 *           WhatsApp, phone, or an external link. Shared by EventForm and
 *           ExperienceForm so both read the same four options.
 * Touches:  GET /producers/me (once) — only to know whether the business has
 *           a mobile (WhatsApp) / any phone (phone). The server re-checks both
 *           (services/registrations.py::method_problem), so this is a hint,
 *           not the boundary.
 * Does NOT: submit anything; the hosting form owns state and the PUT/POST.
 * Related:  components/EventForm.jsx, components/ExperienceForm.jsx,
 *           backend/app/routers/registrations.py
 * History:  MEH-2766 (creation). Copy approved by Sapir 6/11 (items 1–4).
 *           MEH-4080: «בלי הרשמה» on events (allowNone), approved 30/11.
 *           MEH-4467, 23/12/2026: the options fold to the picked one
 *           (ui/ChoiceDisclosure); the link field sits outside the list.
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { normalizePhone } from "@/lib/utils";
import ChoiceDisclosure from "@/components/ui/ChoiceDisclosure";
import Input from "@/components/ui/Input";

/**
 * Which methods the business can use, from GET /producers/me.
 * `null` while loading — nothing is disabled until the answer arrives, so a
 * slow request never flashes the options off.
 */
function useBusinessPhone(businessUrl) {
  const [phone, setPhone] = useState(null);
  useEffect(() => {
    let alive = true;
    // Wrapped so a missing/mocked client degrades to "unknown" (nothing
    // disabled) instead of throwing inside the effect.
    Promise.resolve()
      .then(() => api.get(businessUrl))
      .then((r) => alive && setPhone(r.data?.phone || ""))
      // 403/404 = no business on this account → no phone to reach, so
      // WhatsApp and phone are off (the server would refuse them). Any other
      // failure stays "unknown".
      .catch((err) => {
        if (!alive) return;
        const status = err?.response?.status;
        setPhone(status === 403 || status === 404 ? "" : null);
      });
    return () => {
      alive = false;
    };
  }, [businessUrl]);
  return phone;
}

/**
 * @param {object} props
 * @param {string} props.value                 "site_form" | "whatsapp" | "phone" | "external_url"
 * @param {(m:string)=>void} props.onChange
 * @param {string} props.url                   registration_url (external_url only)
 * @param {(u:string)=>void} props.onUrlChange
 * @param {string} [props.urlError]
 * @param {string} [props.businessUrl]  MEH-3873: where the business's phone is read
 *                                       (`/admin/producers/{id}` when an admin writes for it)
 * @param {boolean} [props.allowNone]   MEH-4080: offer «בלי הרשמה» ("none"). Events
 *                                       only — a workshop has limited places.
 */
export default function RegistrationMethodField({ value, onChange, url, onUrlChange, urlError, businessUrl = "/producers/me", allowNone = false }) {
  const t = useTranslations("registration.form");
  const [open, setOpen] = useState(false);
  const phone = useBusinessPhone(businessUrl);
  // normalizePhone accepts Israeli MOBILE numbers only — the same rule the
  // public page uses to build wa.me (ExperienceDetailClient.jsx).
  const noMobile = phone !== null && !normalizePhone(phone);
  const noPhone = phone !== null && !phone.trim();

  /** @type {{ key: string, label: string, hint: string | null, short?: string, disabled?: boolean }[]} */
  const options = [
    { key: "site_form", label: t("site_form"), hint: t("site_form_hint"), short: t("site_form_short") },
    {
      key: "whatsapp",
      label: t("whatsapp"),
      hint: noMobile ? t("whatsapp_needs_mobile") : t("whatsapp_hint"),
      disabled: noMobile,
    },
    {
      key: "phone",
      label: t("phone"),
      hint: noPhone ? t("phone_needs_phone") : null,
      disabled: noPhone,
    },
    { key: "external_url", label: t("external_url"), hint: t("external_url_hint") },
    // MEH-4080: an event the visitor simply comes to (a market, an open day).
    ...(allowNone ? [{ key: "none", label: t("none"), hint: t("none_hint"), short: t("none_short") }] : []),
  ];

  const picked = options.find((o) => o.key === value);

  return (
    <div className="space-y-3" data-testid="registration-method">
      <ChoiceDisclosure
        id="registration_method"
        legend={t("legend")}
        options={options.map(({ key, label, hint, disabled }) => ({ key, label, hint, disabled, id: `registration_method_${key}` }))}
        value={value}
        onChange={onChange}
        summary={picked ? { label: picked.label, hint: picked.short ?? picked.hint } : null}
        open={open}
        onOpenChange={setOpen}
      />
      {value === "external_url" && (
        <Input
          id="registration_url"
          type="url"
          label={t("external_url")}
          required
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          placeholder={t("external_url_placeholder")}
          dir="ltr"
          error={urlError}
        />
      )}
    </div>
  );
}
