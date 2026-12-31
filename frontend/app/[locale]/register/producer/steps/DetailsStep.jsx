// guard-ok: moved verbatim out of RegisterProducerClient.jsx (MEH-3294), which was never type-checked; its aria-invalid string on CitySearch (typed boolean) is kept as is to keep the move byte-for-byte.
/**
 * DetailsStep — one frame of the business registration wizard.
 * MEH-3294: moved verbatim out of RegisterProducerClient.jsx; every value it
 * reads from the wizard arrives as a prop of the same name. The form lives in
 * RegisterProducerClient.jsx.
 */
import { useRef } from "react";
import { X } from "@phosphor-icons/react";
import CitySearch from "@/components/CitySearch";
import Input from "@/components/ui/Input";
import Heading from "@/components/ui/Heading";
import RegisterNameCheck from "@/components/RegisterNameCheck";
import RegisterIdentityCheck, { useIdentityMatch } from "@/components/RegisterIdentityCheck";
import { validateIsraeliPhone } from "@/lib/validators";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import PlaceWhenField from "@/components/PlaceWhenField";
import PartnerStoresField from "@/components/PartnerStoresField"; // MEH-4467
import { CROSS_STEP_REQUIRED, STEP, fulfilmentHasAxis, fulfilmentHasPlace, marketStandsProblem, partnerStoresProblem, toggleFulfilmentPlace, toggleFulfilmentAxis } from "../registerProducerShared";
import MarketStandsField from "./MarketStandsField"; // MEH-4423
import MissingCount from "./MissingCount";
import Pressable from "@/components/ui/Pressable";
import { typedDir } from "@/lib/typed-dir";
import SHARED from "@/lib/server-form-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";
import RequiredNote from "@/components/ui/RequiredNote";
import MarkedText from "@/components/ui/MarkedText";

/** The same three lines, for a business and for a market's organizer (MEH-4467). */
const WORDS = {
  business: { title: "auth.register.producer.steps.business.title", name: "auth.register.producer.fields.producer_name_label", phone: "auth.register.producer.fields.phone_hint" },
  organizer: { title: "auth.register.producer.steps.business.title_organizer", name: "auth.register.producer.fields.producer_name_label_organizer", phone: "auth.register.producer.fields.phone_hint_organizer" },
};

/** @param {Record<string, any>} props */
export default function DetailsStep({ accountRequester, bounceShown, detailsAttempted, fieldErrors, form, fulfilment, handleCityKnownChange, isOrganizer, isUpgrade, numberedTitle, phoneErrorMessage, requestFocus, runRequiredGate, set, setAndSave, setDetailsAttempted, setError, setStep, setStepError, t }) {
  const words = isOrganizer ? WORDS.organizer : WORDS.business;
  // Where the robot check draws its rare tick box (RegisterIdentityCheck).
  const robotBoxRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const existingPage = useIdentityMatch(form.phone, !!isUpgrade, robotBoxRef);
  const phoneTaken = !!existingPage && validateIsraeliPhone(form.phone);
  // MEH-2640: one question, one gate. MEH-4423: «דוכן בשוק» needs at least one
  // stand, and every row she started needs a name and a town (the server
  // refuses a half row; the empty row the box opens is fine). An organizer is
  // not asked (MEH-2460).
  const marketProblem = !isOrganizer && fulfilmentHasAxis(form.fulfilment, "market") ? marketStandsProblem(form.market_stands) : null;
  const fulfilmentMissing = !isOrganizer && !form.fulfilment;
  const fulfilmentKeys = fulfilmentMissing ? ["auth.register.producer.fields.fulfilment.required"] : marketProblem?.messageKeys ?? [];
  // MEH-4467: a ticked «נמכר דרך חנויות אחרות» needs its names; the message is at that field.
  const storesTicked = !isOrganizer && fulfilmentHasAxis(form.fulfilment, "stores");
  const storesKey = storesTicked ? partnerStoresProblem(form.partner_stores) : null;
  const storesMarked = detailsAttempted && !!storesKey;
  const fulfilmentMarked = detailsAttempted && fulfilmentKeys.length > 0;
  // Under the question when nothing is ticked, under the rows when a row is short.
  const fulfilmentMessage = fulfilmentMarked && (
    <p id="register-fulfilment-error" className="text-xs text-error text-start" data-testid="register-fulfilment-error">
      {fulfilmentKeys.map((key) => <span key={key} className="block">{t(key)}</span>)}
    </p>
  );
  // As many as the fields in red: a short market row counts each of its fields.
  const marked = [fieldErrors.producer_name, phoneErrorMessage, fieldErrors.city].filter(Boolean).length
    + (fulfilmentMarked ? marketProblem?.bad.length ?? 1 : 0) + (storesMarked ? 1 : 0);
  return (
    <div className="space-y-4" data-testid="register-frame-details">
            <Heading level={2} size={3}>{numberedTitle(t(words.title), STEP.DETAILS)}</Heading>
            <p className="text-sm text-fg-muted">
              {t("auth.register.producer.steps.business.subtitle")}
            </p>

            <RequiredNote />
            <Input
              id="producer-business-name"
              label={t(words.name)}
              data-testid="register-details-name"
              placeholder={t("auth.register.producer.fields.producer_name")}
              value={form.producer_name}
              onChange={set("producer_name")}
              dir={typedDir(form.producer_name)}
              {...serverTextLimit(SHARED.field_max.ProducerRegister.producer_name)}
              // MEH-1807: the primitive owns aria-invalid + aria-describedby +
              // the error text (MEH-602/MEH-1128) — this is the wiring the
              // pre-1807 code had available and never used.
              error={fieldErrors.producer_name}
              required
            />
            <RegisterNameCheck name={form.producer_name} />

            <div>
              <label htmlFor="producer-phone" className="block text-sm font-medium text-text mb-1 text-start">
                {t("auth.register.producer.fields.phone_label")}{" "}
                <span className="text-error" aria-hidden="true">
                  *
                </span>
              </label>
              <Input
                id="producer-phone"
                data-testid="register-details-phone"
                type="tel"
                autoComplete="tel"
                placeholder={t("auth.register.producer.fields.phone")}
                value={form.phone}
                onChange={set("phone")}
                required
                invalid={!!phoneErrorMessage}
                aria-describedby={phoneErrorMessage ? "register-phone-error" : undefined}
                dir="ltr"
              />
              {phoneErrorMessage && (
                <p id="register-phone-error" className="text-xs text-error mt-1 inline-flex items-center gap-1"><X size={14} className="text-current" />{phoneErrorMessage}</p>
              )}
              {form.phone && validateIsraeliPhone(form.phone) && (
                <p className="text-xs text-primary mt-1"><MarkedText mark="done">{t("auth.register.producer.validation.phone_valid")}</MarkedText></p>
              )}
              {/* A page with this phone already exists: the line takes the place
                  of the hint, which keeps its height, so nothing below it moves
                  (MEH-3918). The whole
                  story is in the card under «הבא». */}
              <div className="mt-1 grid text-xs">
                <p className={`[grid-area:1/1] text-fg-muted ${phoneTaken ? "invisible" : ""}`} aria-hidden={phoneTaken || undefined}>
                  {t(words.phone)}
                </p>
                {phoneTaken && (
                  <p className="[grid-area:1/1] text-text" data-testid="register-phone-existing">
                    {t("auth.register.producer.identity_check.phone_line")}{" "}
                    <Pressable
                      type="button"
                      className="relative after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-[''] font-semibold text-primary underline underline-offset-2 focus-ring rounded-sm"
                      onClick={() => requestFocus("register-identity-check")}
                      data-testid="register-phone-existing-link"
                    >
                      {t("auth.register.producer.identity_check.phone_link")}
                    </Pressable>
                  </p>
                )}
              </div>
            </div>

            {/* MEH-853: frame-01 city — reuses the MEH-201 CitySearch
                autocomplete (MEH-213: free-text city forbidden). CitySearch
                emits a string, so it can't use the event-based set() helper. */}
            <div data-testid="register-details-city">
            {/* MEH-2015 chunk B: `required` now gates — MEH-951's visual-only
                exception is revoked (Sapir's 14.8.2026 ruling). CROSS_STEP_REQUIRED
                blocks the DETAILS→CATEGORY advance and the final submit on an
                empty city. CitySearch is passthrough-only for aria-invalid/
                aria-describedby (MEH-2022) — the caller renders the message,
                same pattern as the phone field above. */}
            <CitySearch
              id="producer-city"
              labelVisible
              required
              label={t("auth.register.producer.fields.city_label")}
              placeholder={t("auth.register.producer.fields.city")}
              value={form.city}
              onChange={(v, meta) => {
                // MEH-2241 chunk B: the second argument is CitySearch's verdict
                // at emit time (chunk A contract); a one-argument emit reads
                // as unknown, which is the safe side of the MEH-213 rule.
                setAndSave((prev) => ({ ...prev, city: v, city_known: Boolean(meta?.known) }));
              }}
              onKnownChange={handleCityKnownChange}
              aria-invalid={fieldErrors.city ? "true" : undefined}
              aria-describedby={fieldErrors.city ? "register-city-error" : undefined}
            />
            {fieldErrors.city && (
              <p id="register-city-error" className="text-xs text-error mt-1 inline-flex items-center gap-1"><X size={14} className="text-current" />{fieldErrors.city}</p>
            )}
            </div>
{/* MEH-2640: step 2 is three fields and one question. What left, and
                where it went:
                  · address + the pin-drag/confirm/mismatch block — the dashboard
                  · "יותר מנקודת מכירה אחת"                        — the dashboard
                  · the organizer checkbox        — RegisterPreflight (Sapir, 03/11)
                  · the delivery-cities picker    — the dashboard, with the note below
                The payload simply stops carrying them, which the schema already
                allows: ProducerRegister gives has_physical_location /
                offers_delivery / delivery_nationwide / delivery_cities defaults
                (schemas.py:957-960) and address / lat / lng are optional
                (:838-840). `city` stays required there (:837) and stays a
                required field here.
                This also removes the LAST seven `admin.*` strings the register
                flow rendered — they were all inside the delivery block. */}
            {/* MEH-2640: not for an organizer. "איך קונים אצלכם?" is a
                business question — she runs markets, she has no counter and
                no deliveries — and MEH-2460 already hid the delivery axis this
                replaces for the same reason. The gate below skips with her. */}
            {/* MEH-3656: the helper lines that sat here (free_hint + pricing
                link, multi_hint, areas_note, hours_hint, whatsapp_note) and the
                optional store link are gone — six fields and six notes on one
                phone screen was the load Sapir named (MEH-3653). Delivery areas,
                hours and the store link are edited in the dashboard; «חינם»
                is already in the page subtitle. */}
            {!isOrganizer && (
            <fieldset
              id="register-fulfilment"
              // Focusable from code only, like the category group on the next step.
              tabIndex={-1}
              aria-describedby={fulfilmentMarked ? "register-fulfilment-error" : undefined}
              className="pt-1 space-y-3 focus-ring rounded-md"
              data-testid="register-fulfilment"
            >
              <legend className="block text-sm font-medium text-text mb-1 text-start">
                {t("auth.register.producer.fields.fulfilment.legend")}
                <span aria-hidden="true"> *</span>
              </legend>
              {!marketProblem && fulfilmentMessage}
              {/* MEH-4006: two yes/no questions, and the «when» only after a
                  yes (Google Business: a place customers visit, a delivery
                  area, or both). The two kinds of place are now one pick of
                  two (PlaceWhenField), not two boxes that undo each other.
                  Stored value and testids are as before: the place box is
                  register-fulfilment-onsite, a tick on it means fixed hours
                  until «בתיאום מראש» is picked (EXCLUSIVE in
                  registerProducerShared.js swaps the two). */}
              <PlaceWhenField
                testIdPrefix="register-fulfilment"
                hasPlace={fulfilmentHasPlace(fulfilment)}
                arranged={fulfilmentHasAxis(fulfilment, "arranged")}
                labels={{
                  place: t("auth.register.producer.fields.fulfilment.place"),
                  when: t("auth.register.producer.fields.fulfilment.when"),
                  onsite: t("auth.register.producer.fields.fulfilment.onsite"),
                  arranged: t("auth.register.producer.fields.fulfilment.arranged"),
                }}
                onPlace={() => {
                  setStepError("");
                  setAndSave((prev) => ({ ...prev, fulfilment: toggleFulfilmentPlace(prev.fulfilment) }));
                }}
                onWhen={(v) => {
                  setStepError("");
                  setAndSave((prev) => ({
                    ...prev,
                    fulfilment: fulfilmentHasAxis(prev.fulfilment, v) ? prev.fulfilment : toggleFulfilmentAxis(prev.fulfilment, v),
                  }));
                }}
              />
              <Checkbox
                className="flex items-center gap-3"
                id="fulfilment-delivery"
                name="fulfilment"
                value="delivery"
                data-testid="register-fulfilment-delivery"
                checked={fulfilmentHasAxis(fulfilment, "delivery")}
                onChange={() => {
                  setStepError("");
                  setAndSave((prev) => ({ ...prev, fulfilment: toggleFulfilmentAxis(prev.fulfilment, "delivery") }));
                }}
              >
                <span className="text-sm text-text">{t("auth.register.producer.fields.fulfilment.delivery")}</span>
              </Checkbox>
              {/* MEH-4423 (T9): a business that sells at a market stand —
                  alone, or beside a place or delivery. Ticked → the stand rows. */}
              <Checkbox
                className="flex items-center gap-3"
                id="fulfilment-market"
                name="fulfilment"
                value="market"
                data-testid="register-fulfilment-market"
                checked={fulfilmentHasAxis(fulfilment, "market")}
                onChange={() => {
                  setStepError("");
                  setAndSave((prev) => ({ ...prev, fulfilment: toggleFulfilmentAxis(prev.fulfilment, "market") }));
                }}
              >
                <span className="text-sm text-text">{t("market_stands.field_label")}</span>
              </Checkbox>
              {fulfilmentHasAxis(fulfilment, "market") && (
                <MarketStandsField
                  stands={form.market_stands || []}
                  // Review F9: the message is tied to the rows it is about.
                  problem={fulfilmentMarked ? marketProblem : null}
                  errorId="register-fulfilment-error"
                  onChange={(next) => {
                    setAndSave((prev) => ({ ...prev, market_stands: next }));
                  }}
                  t={t}
                />
              )}
              {marketProblem && fulfilmentMessage}
              {/* MEH-4467: sold only (or also) by other stores. The same field
                  as in the dashboard and the admin form. */}
              <PartnerStoresField
                testId="register-partner-stores"
                rowClassName="flex items-center gap-3"
                open={storesTicked}
                value={form.partner_stores || []}
                error={storesMarked && storesKey ? t(storesKey) : undefined}
                onOpenChange={(on) => {
                  setStepError("");
                  setAndSave((prev) => (fulfilmentHasAxis(prev.fulfilment, "stores") === on
                    ? prev
                    : { ...prev, fulfilment: toggleFulfilmentAxis(prev.fulfilment, "stores") }));
                }}
                onChange={(names) => setAndSave((prev) => ({ ...prev, partner_stores: names }))}
              />
            </fieldset>
            )}


            {/* After a bounce from the last step the summary at the top is the alert. */}
            {detailsAttempted && !bounceShown && <MissingCount count={marked} t={t} />}
            <div className="flex gap-3">
              {!isUpgrade && (
                <Pressable data-testid="register-details-back" onClick={() => { setStepError(""); setError(""); setStep(STEP.ACCOUNT); }} className="text-muted">{t("auth.register.producer.actions.back")}</Pressable>
              )}
              <Button
                data-testid="register-details-next"
                onClick={() => {
                  // MEH-1807: producer_name + phone + city (MEH-2015 chunk B) are
                  // validated HERE now, on the step that owns them, instead of two
                  // frames later next to the submit button. runRequiredGate focuses
                  // the first offender; a blocked advance is the whole point.
                  setDetailsAttempted(true);
                  const offenders = runRequiredGate(
                    CROSS_STEP_REQUIRED.filter((c) => c.step === STEP.DETAILS),
                  );
                  // MEH-1838 chunk B: mirror the server validator client-side
                  // (schemas.py:857+ _validate_location_mode) rather than relying
                  // on it. Marked in the same click as the fields above it.
                  if (offenders.length > 0) return;
                  if (fulfilmentKeys.length > 0) {
                    const first = marketProblem?.bad[0];
                    requestFocus(first ? `register-market-stand-${first.field}-${first.row}` : "register-fulfilment");
                    return;
                  }
                  if (storesKey) {
                    requestFocus("register-partner-stores-names");
                    return;
                  }
                  // MEH-2460: an organizer has no delivery axis and no
                  // category step — straight on to STORY.
                  if (isOrganizer) {
                    setStepError("");
                    setStep(STEP.STORY);
                    return;
                  }
                  setStepError("");
                  setStep(STEP.CATEGORY);
                }}
                variant="primary" size="lg" className="flex-1"
              >
                {t("auth.register.producer.actions.next")}
              </Button>
            </div>
            {/* MEH-3884: this business already has a page (phone, or the
                signed-in account's own email). A warning; she may go on.
                MEH-3918: under «הבא», not under the phone field. The answer
                lands 600 ms after the last keystroke or later, so a notice
                inserted above the fields pushed every field below it, and
                «הבא» itself, while she was using them. Here it pushes
                nothing on the form. */}
            <RegisterIdentityCheck hostRef={robotBoxRef} match={existingPage} phone={form.phone} requester={accountRequester} />
          </div>
  );
}
