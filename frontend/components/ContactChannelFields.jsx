// @ts-check
"use client";

/**
 * Module:   ContactChannelFields
 * Purpose:  The value fields of a business's contact channels (Instagram,
 *           site, WhatsApp updates, email, Facebook, TikTok, order form), one look and
 *           one set of labels; a form can reword some with `labels`.
 * Does NOT: hold state, save, or choose the primary channel: the caller owns
 *           the values and any error («ערוצי קשר» in the dashboard keeps its
 *           primary-method radio and phone fields). Validation is the server's.
 * Related:  app/[locale]/producer/dashboard/edit/cards/ContactChannelsCard.jsx
 *           (all fields) · app/[locale]/recommend/OwnBusinessRequestClient.jsx
 *           (a subset, no helpers: the business has no page yet).
 * History:  MEH-4399 — moved out of ContactChannelsCard so the «הכינו לי
 *           עמוד» form uses the same fields (Sapir 07/12: no duplicates).
 */

import { useId } from "react";
import { useTranslations } from "next-intl";
import Input from "@/components/ui/Input";
import { CHANNEL_ICONS } from "@/lib/channel-icons";
import SHARED from "@/lib/server-constants.json";
import FieldHelpLabel from "@/components/FieldHelpLabel";

// MEH-4443: each field's cap is the server's own (lib/server-constants.json,
// generated from ProducerUpdate: field_max), so a long value stops while typing instead
// of a 422, and a changed server limit reaches the form with no second edit.
const FIELD_MAX = SHARED.field_max.ProducerUpdate;

/** Every field this component can draw, in the dashboard's order. */
const CONTACT_CHANNEL_FIELDS = [
  "instagram",
  "website",
  "whatsapp_group",
  "contact_email",
  "facebook",
  "tiktok", // MEH-4564
  "external_order_form",
  "reservation_url", // MEH-4564
];

// The field names that differ from their channel's name. Each field shows the
// icon customers see for that channel (Sapir 23/12, «כמו איזי»); decorative,
// the label names the field.
const FIELD_CHANNEL = {
  contact_email: "email",
  external_order_form: "external_order",
  reservation_url: "reservation",
};

/**
 * @param {(key: string) => string} t `contact_fields` translator
 * @returns {Record<string, object>} the Input props of each field
 */
function fieldProps(t) {
  return {
    // MEH-1597: instagram has no validator, and ContactCard builds the URL
    // from a bare handle, so the placeholder is a handle on purpose.
    instagram: { type: "text", maxLength: SHARED.instagram_max, label: t("field_instagram"), placeholder: t("instagram_placeholder") },
    website: {
      type: "url",
      maxLength: FIELD_MAX.website,
      label: t("field_website"),
      placeholder: t("website_placeholder"),
      helperText: t("website_helper"),
    },
    // MEH-2626: the WhatsApp UPDATES link (group or channel).
    whatsapp_group: {
      type: "url",
      maxLength: FIELD_MAX.whatsapp_group,
      label: t("field_whatsapp_group"),
      placeholder: t("whatsapp_group_placeholder"),
      helperText: t("whatsapp_group_helper"),
    },
    contact_email: { type: "email", inputMode: "email", maxLength: FIELD_MAX.contact_email, label: t("field_email"), placeholder: t("email_placeholder") },
    facebook: { type: "url", maxLength: FIELD_MAX.facebook, label: t("field_facebook"), placeholder: t("facebook_placeholder") },
    // Text, not url: a bare handle is accepted, the server stores the address.
    tiktok: { type: "text", maxLength: FIELD_MAX.tiktok, label: t("field_tiktok"), placeholder: t("tiktok_placeholder") },
    external_order_form: { type: "url", maxLength: FIELD_MAX.external_order_form, label: t("field_external_order") },
    // MEH-4564: the table-booking link (Ontopo, Tabit…).
    reservation_url: {
      type: "url",
      maxLength: FIELD_MAX.reservation_url,
      label: t("field_reservation"),
      placeholder: t("reservation_placeholder"),
      helperText: t("reservation_helper"),
    },
  };
}

/**
 * @param {{
 *   values: Record<string, string>,
 *   onChange: (field: string, value: string) => void,
 *   fields?: string[],
 *   errorFor?: (field: string) => string | undefined,
 *   helpers?: boolean,
 *   after?: Record<string, import("react").ReactNode>,
 *   labels?: Record<string, string>,
 * }} props
 */
export default function ContactChannelFields({
  values,
  onChange,
  fields = CONTACT_CHANNEL_FIELDS,
  errorFor = () => undefined,
  helpers = true,
  after = {},
  labels = {},
}) {
  const t = useTranslations("contact_fields");
  const tWhat = useTranslations("whats_this");
  const props = fieldProps(t);
  const orderFormId = useId();
  return (
    <>
      {fields.map((field) => {
        const { helperText, ...rest } = props[field];
        // A caller's own label for one field (the «הכינו לי אתר» form marks
        // each optional field «(לא חובה)», Sapir 22/12).
        if (labels[field]) rest.label = labels[field];
        const Icon = CHANNEL_ICONS[FIELD_CHANNEL[field] || field];
        // MEH-1115: what an external order form is, by the «?» beside its label.
        const explained = field === "external_order_form" && helpers;
        return (
          <div key={field}>
            {explained && (
              <FieldHelpLabel htmlFor={orderFormId} label={rest.label} help={tWhat("order_form")} testId="whats-this-order-form" />
            )}
            <Input
              dir="ltr"
              startAdornment={<Icon size={20} className="text-fg-muted" />}
              {...rest}
              {...(explained ? { id: orderFormId, label: undefined } : {})}
              helperText={helpers ? helperText : undefined}
              value={values[field] || ""}
              onChange={(e) => onChange(field, e.target.value)}
              error={errorFor(field)}
              data-channel={field}
            />
            {/* MEH-3326: a caller's row under one field (the dashboard puts
                the brand-post switch under Instagram). */}
            {after[field]}
          </div>
        );
      })}
    </>
  );
}
