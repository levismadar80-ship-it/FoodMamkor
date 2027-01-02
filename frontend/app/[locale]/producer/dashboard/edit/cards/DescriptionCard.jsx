"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/DescriptionCard
 * Purpose:  Hero description + tagline editor with the AI writing assist.
 * Does NOT: write the owner story: that is OwnerStoryCard.jsx.
 * Related:  ../cards.jsx (re-exports this, so existing imports keep working);
 *           ../page.js (renders the cards).
 * History:  MEH-3152 — moved VERBATIM out of edit/cards.jsx (2,618 lines) into
 *           its own file; the per-change history is in the comments below.
 */

import { useState, useEffect, useId } from "react";
import { OrganicHint } from "@/components/dashboard/ListingHints";
import { useTranslations } from "next-intl";
import { Warning, X, Sparkle } from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import AiNotice from "@/components/AiNotice";
import Input from "@/components/ui/Input";
import Box from "@/components/ui/Box";
import Button from "@/components/ui/Button";
import CardSaveButton from "@/components/dashboard/edit/cards/CardSaveButton";
import TextOffers from "@/components/dashboard/TextOffers"; // MEH-2572
import InlineMessage from "@/components/ui/InlineMessage";
import { ViewOnPageLink } from "@/components/dashboard/edit/cards/ViewOnPageLink";
import IconButton from "@/components/ui/IconButton";
import { DESC_MAX, TAGLINE_MAX } from "@/lib/business-text-limits";
import { hasLongDash, replaceLongDashes } from "@/lib/long-dash";
import SHARED from "@/lib/server-form-constants.json";

// MEH-4443: what POST /producers/me/bio/generate accepts per question.
const ASSIST_MAX = SHARED.field_max.BioGenerateIn;
import Textarea from "@/components/ui/Textarea";
import Pressable from "@/components/ui/Pressable";
import { useSeen } from "@/lib/use-seen";
import { uiNames } from "@/components/ui/UiNames";

// ============================================================
// MEH-1173: "תיאור העסק" card (was "ביו AI" / BioPanelCard). Direction 2 —
// Shopify Magic pattern: ONE hero description field is the product; AI is a
// quiet assist INSIDE the card. The assist replaces the old free-text source
// + Instagram scrape (deleted backend-side) with a 3-question structured form.
//   • hero textarea = description (always visible, prefilled, 750 counter, MEH-4014)
//   • tagline input = short_description (public card, MEH-1002 gap closed)
//   • ONE save → PUT /producers/me {description, short_description}
//   • generate fills the hero with a transient primary/10 highlight + toast;
//     an empty fail-open result NEVER wipes existing text (MEH-1163 guard).
//   • error mapping split by cause preserved 1:1 (MEH-1157): 401 / 429 /
//     200 {"bio":""} fail-open / other.
// ============================================================

// Deliberately TIGHTER than the schemas.py sanitize caps (description 2000,
// short_description 160/200) — product-length choices, not mirrors. The
// invariant that must hold is client <= server (otherwise the UI accepts
// input the server silently truncates); enforced by
// scripts/checks/length-cap-sync-guard.sh (MEH-1393).
// MEH-4014: 150 → 750 (Google Business Profile's description cap). Admin-built
// pages run 400–1,000 chars, and the 150 box cut them on the owner's first
// edit (משק 24, 29/11). MEH-4229: both caps live in lib/business-text-limits.js,
// shared with the admin form and registration.
const HIGHLIGHT_MS = 2500;

// The inline 3-question assist form. Bundled state passed as one `assist`
// object so this stays a 2-arg component (exec §8 / max-params). q_sell is the
// only required field — the "צרו תיאור" button gates on it, with a visible
// reason line so a disabled button is never a dead end.
function AssistForm({ t, assist }) {
  const {
    sells, setSells, area, setArea, special, setSpecial,
    generate, close, loading, error,
  } = assist;
  const canGenerate = !!sells.trim();

  return (
    <Box tone="tint" className="p-3 space-y-3">
      <div className="flex items-center gap-2">
        <Sparkle size={16} weight="fill" className="text-accent shrink-0" aria-hidden="true" />
        <strong className="text-sm flex-1">{t("assist_title")}</strong>
        <IconButton
          onClick={close}
          label={t("assist_close")}
          className="text-fg-muted hover:text-text transition"
        >
          <X size={14} aria-hidden="true" />
        </IconButton>
      </div>

      <AssistField
        label={t("q_sell_label")}
        value={sells}
        onChange={setSells}
        placeholder={t("q_sell_placeholder")}
        max={ASSIST_MAX.sells}
      />
      <AssistField
        label={t("q_area_label")}
        value={area}
        onChange={setArea}
        placeholder={t("q_area_placeholder")}
        max={ASSIST_MAX.area}
        optional={t("optional")}
      />
      <AssistField
        label={t("q_special_label")}
        value={special}
        onChange={setSpecial}
        placeholder={t("q_special_placeholder")}
        max={ASSIST_MAX.special}
        optional={t("optional")}
      />
      <AiNotice kind="ai_suggest" testId="description-assist-notice" />

      <Button variant="primary" size="sm"
        type="button"
        onClick={generate}
        disabled={!canGenerate || loading}
        className="w-full"
      >
        <Sparkle size={16} weight="fill" aria-hidden="true" />
        {loading ? t("generating") : t("generate_cta")}
      </Button>
      {!canGenerate && (
        <p className="text-xs text-fg-muted text-center">{t("generate_hint_disabled")}</p>
      )}
      {error && (
        <InlineMessage size="xs" className="flex items-start gap-1.5">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0 mt-px" />
          {uiNames(error)}
        </InlineMessage>
      )}
    </Box>
  );
}

// One structured question row. dir="auto" once there is text (an empty field
// would draw its Hebrew placeholder left to right) so Hebrew answers flow RTL (fixes the
// old LTR source field's broken bidi).
function AssistField({ label, value, onChange, placeholder, optional, max }) {
  const fieldId = useId();
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <label htmlFor={fieldId} className="text-xs font-medium">{label}</label>
        {optional && (
          <span className="text-compact text-fg-muted">
            {optional}
          </span>
        )}
      </div>
      <Input inline size="sm"
        id={fieldId}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, max))}
        placeholder={placeholder}
        className="w-full"
        dir={value ? "auto" : undefined}
        maxLength={max}
      />
    </div>
  );
}

// MEH-3652: long dashes make a text read as written by AI (Sapir, 22/12). The
// words are the owner's, so the site only offers: a click swaps the dashes in
// the field, nothing is saved, and an ignored offer never blocks the save.
function LongDashOffer({ t, text, max, fieldId, onReplace }) {
  if (!hasLongDash(text)) return null;
  const replaced = replaceLongDashes(text);
  // A dash with no spaces grows by one character; never past the field's limit.
  if (replaced.length > max && replaced.length > text.length) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-xs text-fg-muted">
      {t("dash_offer", { mark: text.includes("\u2014") ? "\u2014" : "\u2013" })}
      <Pressable
        type="button"
        aria-describedby={`${fieldId}-label`}
        onClick={() => {
          onReplace(replaced);
          // The button leaves the screen; keep the keyboard in the field.
          document.getElementById(fieldId)?.focus();
        }}
        className="min-h-touch min-w-touch inline-flex items-center text-primary font-medium text-sm hover:text-primary-dark transition"
      >
        {t("dash_offer_cta")}
      </Pressable>
    </p>
  );
}

// Exported for isolation tests (EditTabDescriptionCard.test.jsx) — see CategoriesCard.
export function DescriptionCard({ profile, onSave, reportDirty = () => {}, textOffers = null, onOpenCard, blocked = false }) {
  const t = useTranslations("dashboard.producer.description_card");
  const seen = useSeen(profile); // MEH-3625
  const descId = useId(); // MEH-3351: ties the visible label to its textarea
  const taglineId = useId();
  const [description, setDescription] = useState(profile.description || "");
  const [savedDescription, setSavedDescription] = useState(profile.description || "");
  const [tagline, setTagline] = useState(profile.short_description || "");
  const [savedTagline, setSavedTagline] = useState(profile.short_description || "");
  const [assistOpen, setAssistOpen] = useState(false);
  const [sells, setSells] = useState("");
  const [area, setArea] = useState("");
  const [special, setSpecial] = useState("");
  // MEH-4235: the instagram field left this card. The contact card
  // (ContactChannelsCard.jsx) is its one editor, and the description writer no
  // longer sends the handle to the model. Saving it here too sent this card's
  // mount-time copy, which undid a newer edit made in the contact card.
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  // Back to «שמירה» after 3 seconds, as on the other cards.
  useEffect(() => {
    if (!saved) return undefined;
    const id = setTimeout(() => setSaved(false), 3000);
    return () => clearTimeout(id);
  }, [saved]);
  const [highlight, setHighlight] = useState(false);
  const [error, setError] = useState("");

  // Dirty covers ALL saved fields — the single save button owns them together.
  const dirty =
    description !== savedDescription ||
    tagline !== savedTagline;
  useEffect(() => {
    reportDirty("bio", dirty);
    return () => reportDirty("bio", false);
  }, [dirty, reportDirty]);

  // The generated-highlight is transient — fades on its own (calm idiom, no
  // manual dismissal). Respects prefers-reduced-motion via the CSS transition.
  useEffect(() => {
    if (!highlight) return undefined;
    const id = setTimeout(() => setHighlight(false), HIGHLIGHT_MS);
    return () => clearTimeout(id);
  }, [highlight]);

  const generate = async () => {
    if (!sells.trim()) return;
    setLoading(true);
    setError("");
    try {
      const r = await api.post("/producers/me/bio/generate", {
        sells: sells.trim(),
        area: area.trim() || null,
        special: special.trim() || null,
      });
      // MEH-1157: fail-open backend returns 200 {"bio":""} when AI is down —
      // say so. MEH-1163: an empty result must NEVER wipe existing text.
      if (r.data.bio) {
        setDescription(r.data.bio.slice(0, DESC_MAX));
        setSaved(false);
        setHighlight(true);
        setAssistOpen(false);
        showToast.success(t("toast_generated"));
      } else {
        setError(t("error_unavailable"));
      }
    } catch (err) {
      const status = err?.response?.status;
      if (status === 401) setError(t("error_session_expired"));
      else if (status === 429) setError(t("error_rate_limit"));
      else setError(t("error_generate"));
    }
    setLoading(false);
  };

  // `next`: the text with one sentence taken out, or put back (TextOffers).
  const save = async (next = description) => {
    if (!dirty && next === savedDescription) return false;
    setSaving(true);
    setError("");
    const short_description = tagline.trim() ? tagline : null;
    let ok = false;
    try {
      const payload = { description: next, short_description };
      const answer = await api.put("/producers/me", seen.add(payload));
      seen.saved(payload, answer);
      // Only the server knows if it holds a kashrut sentence back (MEH-2572).
      const hidden = answer?.data?.kashrut_text_hidden;
      const patch = hidden === undefined ? payload : { ...payload, kashrut_text_hidden: hidden };
      onSave(patch);
      if (next === description) textOffers?.onSaved({ ...profile, ...patch }, description !== savedDescription);
      // What she typed while the save ran stays.
      setDescription((now) => (now === description ? next : now));
      setSavedDescription(next);
      setSavedTagline(tagline);
      setSaved(true);
      ok = true;
    } catch (err) {
      // MEH-3261: an approved business's text refused by the AI check (422)
      // shows the backend's sentence, not the generic "save failed".
      setError(detailToMessage(err?.response?.data?.detail) || t("error_save"));
    }
    setSaving(false);
    return ok;
  };

  return (
    <div className="space-y-4">
      {/* MEH-1116: card chrome + heading live in the EditAccordionCard header. */}
      <p className="text-xs text-fg-muted">{t("intro")}</p>
      {/* MEH-1306: back-link to the public description section. */}
      <ViewOnPageLink producerId={profile?.id} status={profile?.status} kind={profile?.kind} slug={profile?.slug} anchor="section-bio" />

      {/* Hero: the description IS the product. Always visible, prefilled. */}
      <div className="space-y-1.5">
        <div className="flex items-baseline gap-2">
          <label id={`${descId}-label`} htmlFor={descId} className="text-sm font-medium">{t("desc_label")}</label>
          <span className="text-xs text-fg-muted">{t("desc_where")}</span>
        </div>
        <Textarea counter={false}
          tone="tinted"
          value={description}
          // MEH-4014: DO NOT slice here. maxLength stops new input past DESC_MAX,
          // and a longer saved text stays whole: the owner can only shorten it.
          onChange={(e) => { setDescription(e.target.value); setSaved(false); }}
          id={descId}
          placeholder={t("desc_placeholder")}
          className={`resize-none h-48 !duration-slow ${
            // The save flash outranks the tinted fill and border (MEH-4467).
            highlight ? "!border-primary !bg-primary/10 ring-2 ring-primary/20" : ""
          }`}
          dir={description ? "auto" : undefined}
          maxLength={DESC_MAX}
        />
        <div className="flex items-center justify-end">
          <span className="text-xs text-fg-muted tabular-nums" dir="ltr">
            {description.length}/{DESC_MAX}
          </span>
        </div>
        {textOffers && <AiNotice kind="ai_offer" testId="description-offer-notice" />}
        <LongDashOffer
          t={t}
          text={description}
          max={DESC_MAX}
          fieldId={descId}
          onReplace={(text) => { setDescription(text); setSaved(false); }}
        />
        <OrganicHint texts={[description]} />
      </div>

      {/* Assist: quiet text-button → inline structured form. */}
      {assistOpen ? (
        <AssistForm
          t={t}
          assist={{
            sells, setSells, area, setArea, special, setSpecial,
            generate, close: () => setAssistOpen(false),
            loading, error,
          }}
        />
      ) : (
        <Pressable
          type="button"
          onClick={() => setAssistOpen(true)}
          className="min-h-touch inline-flex items-center gap-2 text-primary font-medium text-sm self-start hover:text-primary-dark transition"
        >
          <Sparkle size={16} weight="fill" aria-hidden="true" />
          {t("assist_cta")}
        </Pressable>
      )}

      {/* Tagline → short_description (public card in search + listings). */}
      <div className="space-y-1.5">
        <div className="flex items-baseline gap-2">
          <label id={`${taglineId}-label`} htmlFor={taglineId} className="text-sm font-medium">{t("tagline_label")}</label>
          <span className="text-xs text-fg-muted">{t("tagline_where")}</span>
        </div>
        <Input inline size="sm"
          id={taglineId}
          type="text"
          value={tagline}
          onChange={(e) => { setTagline(e.target.value.slice(0, TAGLINE_MAX)); setSaved(false); }}
          placeholder={t("tagline_placeholder")}
          className="w-full"
          dir={tagline ? "auto" : undefined}
          maxLength={TAGLINE_MAX}
        />
        <div className="flex items-center justify-end">
          <span className="text-xs text-fg-muted tabular-nums" dir="ltr">
            {tagline.length}/{TAGLINE_MAX}
          </span>
        </div>
        <LongDashOffer
          t={t}
          text={tagline}
          max={TAGLINE_MAX}
          fieldId={taglineId}
          onReplace={(text) => { setTagline(text); setSaved(false); }}
        />
      </div>

      {/* ONE explicit save for the whole card. */}
      <CardSaveButton t={t} saving={saving} saved={saved && !dirty} onClick={() => save()} disabled={!dirty} />
      {textOffers && (
        <TextOffers profile={profile} state={textOffers} text={savedDescription} onText={save} onOpenCard={onOpenCard} blocked={blocked || dirty} />
      )}

      {error && !assistOpen && (
        <InlineMessage size="xs" className="flex items-start gap-1.5">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0 mt-px" />
          {uiNames(error)}
        </InlineMessage>
      )}
    </div>
  );
}
