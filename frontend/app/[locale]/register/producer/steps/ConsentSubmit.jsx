// @ts-check
/**
 * ConsentSubmit — the consent checkboxes, the collection notice and the
 * «הצטרפו» button that end the business registration wizard.
 * MEH-3656: moved verbatim out of StoryStep.jsx so the LAST visible step can
 * submit. A business now submits from CategoryStep (the story step is gone
 * from its path, MEH-3653); an organizer still submits from StoryStep.
 * Every value arrives as a prop from RegisterProducerClient.jsx; only «was the
 * button pressed here» lives in this file.
 */
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { BUSINESS_TERMS_PATH } from "@/lib/legal-paths";
import ButtonSpinner from "@/components/ButtonSpinner";
import { CONTACT_EMAIL } from "@/lib/env.client";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { CROSS_STEP_REQUIRED } from "../registerProducerShared";
import Checkbox from "@/components/ui/Checkbox";
import ExternalLink from "@/components/ui/ExternalLink";
import EmailAddress from "@/components/ui/EmailAddress";
import Pressable from "@/components/ui/Pressable";
import SocialConsentCheckbox from "@/components/SocialConsentCheckbox";
import MissingCount from "./MissingCount";
import { uiNames } from "@/components/ui/UiNames";

/**
 * One required consent row, with its message under it.
 * @param {{ id: string, error: string, checked: boolean, onChange: (e: any) => void, children: any }} props
 */
function RequiredConsent({ id, error, children, ...box }) {
  return (
    <div>
      <Checkbox
        id={id}
        data-testid={id}
        className="flex items-start gap-2 text-sm"
        boxClassName="mt-0.5"
        required
        invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        {...box}
      >
        {children}
      </Checkbox>
      {error && <p id={`${id}-error`} className="ps-7 mt-1 text-xs text-error text-start">{uiNames(error)}</p>}
    </div>
  );
}

/**
 * @param {Record<string, any>} props
 * `missingAbove` is how many items the step itself marked above this block;
 * `beforeSubmit` runs first and returns false to stop (the step's own gate,
 * e.g. the category + license checks); `onBack` is the step's back action.
 */
export default function ConsentSubmit({ agreedToTerms, backTestId, beforeSubmit, declarationConfirmed, error, farmerConfirmed, farmerDeclarationRequired, handleSubmit, loading, missingAbove = 0, onBack, runRequiredGate, setAgreedToTerms, setDeclarationConfirmed, setError, setFarmerConfirmed, setStep, socialConsentBox, submitTestId, t }) {
  // Pressed once: every box still empty is marked until it is ticked.
  const [attempted, setAttempted] = useState(false);
  const missing = [
    !agreedToTerms && "terms",
    !declarationConfirmed && "declaration",
    farmerDeclarationRequired && !farmerConfirmed && "farmer",
  ].filter(Boolean);
  /** @param {string} box */
  const errorOf = (box) => (attempted && missing.includes(box) ? t(`auth.register.producer.validation.${box}_required`) : "");
  const termsError = errorOf("terms");
  const declarationError = errorOf("declaration");
  const farmerError = errorOf("farmer");
  const marked = missingAbove + (attempted ? missing.length : 0);
  const submit = (/** @type {React.MouseEvent<HTMLElement>} */ e) => {
    // Clear stale error first so the next failure renders a
    // visible reset (otherwise the same error text appears
    // to "stick" across submit attempts even after the user
    // fixes one field).
    setError("");
    setAttempted(true);
    // MEH-1807: all CROSS_STEP_REQUIRED fields (four as of MEH-2015
    // chunk B) are still checked here — a restored draft can blank
    // one while the seller is already on STORY, so the per-step
    // gates are not a complete guarantee. What changed is the
    // OUTCOME: instead of painting "יש למלא שם עסק" next to a
    // button two frames away from the field, send the seller to
    // the step that owns the first offender, focused on it, with
    // the message inline.
    if (beforeSubmit && !beforeSubmit()) return;
    const offenders = runRequiredGate(CROSS_STEP_REQUIRED, {
      isSubmit: true,
    });
    if (offenders.length > 0) {
      setStep(offenders[0].step);
      return;
    }
    // MEH-2183: the MEH-1471 attribution gate is REMOVED. The
    // field stays and still rides the payload — it is simply no
    // longer a submit blocker, so an empty value reaches the
    // backend as NULL (the MEH-1471 upgrade path already accepts
    // that). Registration must not be blocked by an analytics
    // question.
    if (missing.length > 0) {
      document.getElementById(`register-consent-${missing[0]}`)?.focus();
      return;
    }
    // MEH-4467: the step itself is where a robot-check tick box would appear.
    handleSubmit(e.currentTarget.closest("[data-testid^='register-frame-']"));
  };

  return (
    <>
      {/* MEH-759 Chunk C: three separate affirmative acts — ToS/privacy
          consent (chrome, plural), the binding licensing declaration
          (first-person), and the conditional grower declaration. ADR-014
          voice separation; each locked string is its own verbatim key. */}
      <RequiredConsent
        id="register-consent-terms"
        error={termsError}
        checked={agreedToTerms}
        onChange={(e) => setAgreedToTerms(e.target.checked)}
      >
        <span className="leading-relaxed text-fg-muted">
          {t("auth.register.producer.terms.intro")}{" "}
          <Link href="/terms" target="_blank" className="text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current">{t("auth.register.producer.terms.tos_link")}</Link>,{" "}
          {/* MEH-4815: the business terms are part of /terms; a business accepts both when it joins. */}
          <Link href={BUSINESS_TERMS_PATH} target="_blank" className="text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current">{t("auth.register.producer.terms.btos_link")}</Link>{" "}
          {t("auth.register.producer.terms.and")}<Link href="/privacy" target="_blank" className="text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current">{t("auth.register.producer.terms.privacy_link")}</Link>
        </span>
      </RequiredConsent>

      <RequiredConsent
        id="register-consent-declaration"
        error={declarationError}
        checked={declarationConfirmed}
        onChange={(e) => setDeclarationConfirmed(e.target.checked)}
      >
        <span className="leading-relaxed text-fg-muted">
          {t("auth.register.producer.terms.declaration")}
        </span>
      </RequiredConsent>

      {farmerDeclarationRequired && (
        <RequiredConsent
          id="register-consent-farmer"
          error={farmerError}
          checked={farmerConfirmed}
          onChange={(e) => setFarmerConfirmed(e.target.checked)}
        >
          <span className="leading-relaxed text-fg-muted">
            {t("auth.register.producer.terms.farmer_declaration")}
          </span>
        </RequiredConsent>
      )}

      {/* MEH-3326: optional, unticked — consent to one post about the
          business on Mehamakor's Instagram and Facebook. Never required. */}
      <SocialConsentCheckbox {...socialConsentBox} />

      {/* MEH-328 Chunk D: emailExistsSubmitError render block removed.
          Non-upgrade collisions return identical 200 ack → step 3
          inbox-check UI. Upgrade-path 409 still surfaces via `error`. */}
      <MissingCount count={marked} t={t} />
      {error && marked === 0 && <InlineMessage>{error}</InlineMessage>}

      {/* MEH-2200 (Amendment 13, s.11 disclosure duty): the collection
          notice must be given AT collection, so it renders inline on the
          frame that submits — not behind a disclosure the seller can skip.
          Recipients are stated as "the service providers that run the
          site" with the full list one tap away in /privacy: Phase 0 found
          registration details also reach Anthropic (risk screening) and
          Meta (the WhatsApp reply promised one line below), so the
          narrower "infrastructure providers" wording would have
          under-stated them. CONTACT_EMAIL is the same constant the
          privacy page gives for rights requests, so the two surfaces
          cannot drift. */}
      <p
        data-testid="register-collection-notice"
        className="text-xs text-fg-muted text-start leading-relaxed"
      >
        {t.rich("auth.register.producer.collection_notice", {
          privacy: (chunks) => (
            <Link
              href="/privacy"
              target="_blank"
              className="text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
            >
              {chunks}
            </Link>
          ),
          // The placeholder text inside <email>…</email> in the message
          // files is deliberately discarded — the rendered address is
          // CONTACT_EMAIL, so the two surfaces cannot name different
          // mailboxes. Named `_chunks` rather than omitted so a
          // translator editing that placeholder can see it is inert.
          email: (_chunks) => (
            <ExternalLink
              href={`mailto:${CONTACT_EMAIL}`}
              // ui/EmailAddress, not break-all: break-all split the address after
              // its first letter at 390 (Sapir 22/11). It breaks only before «@».
              className="tap-area text-primary underline"
              dir="ltr"
            >
              <EmailAddress email={CONTACT_EMAIL} />
            </ExternalLink>
          ),
        })}
      </p>

      {/* MEH-2183: what-happens-next, immediately above the submit button.
          Phase 0 verified this was ABSENT from the STORY step — the only
          comparable copy lives on the post-submit CONFIRM frame
          (success.*, :1930+), which the seller cannot see while deciding
          to press this button. */}
      <p data-testid="register-submit-next-hint" className="text-xs text-fg-muted text-start">
        {t("auth.register.producer.submit_next_hint")}
      </p>

      <div className="flex gap-3">
        <Pressable data-testid={backTestId} onClick={onBack} className="min-h-touch min-w-touch md:min-h-0 md:min-w-0 text-muted">{t("auth.register.producer.actions.back")}</Pressable>
        <Button
          data-testid={submitTestId}
          onClick={submit}
          disabled={loading}
          variant="primary" size="lg" className="flex-1"
        >
          {loading ? (
            <span className="inline-flex items-center gap-2">
              <ButtonSpinner />
              {t("auth.register.producer.actions.submitting")}
            </span>
          ) : (
            t("auth.register.producer.actions.submit")
          )}
        </Button>
      </div>
    </>
  );
}
