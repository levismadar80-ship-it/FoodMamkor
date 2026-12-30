// @ts-check
/**
 * AccountStep — one frame of the business registration wizard.
 * MEH-3294: moved verbatim out of RegisterProducerClient.jsx; every value it
 * reads from the wizard arrives as a prop of the same name. The form lives in
 * RegisterProducerClient.jsx; only what this step has marked lives here.
 */
import { useState } from "react";
import PasswordStrength from "@/components/PasswordStrength";
import ProducerOAuthButtons from "@/components/ProducerOAuthButtons";
import Input from "@/components/ui/Input";
import Heading from "@/components/ui/Heading";
import { passwordValid, validateEmail } from "@/lib/validators";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import EmailTypoHint from "@/components/EmailTypoHint";
import { STEP } from "../registerProducerShared";
import { typedDir } from "@/lib/typed-dir";
import RequiredNote from "@/components/ui/RequiredNote";
import MissingCount from "./MissingCount";
import SHARED from "@/lib/server-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";

const V = "auth.register.producer.validation";

/**
 * The message key of each field that is empty or invalid, in screen order.
 * @param {{ name: string, email: string, password: string }} form
 * @returns {Record<string, string>}
 */
function accountProblems(form) {
  /** @type {Record<string, string>} */
  const problems = {};
  if (!form.name) problems.name = `${V}.name_required`;
  if (!form.email) problems.email = `${V}.email_required`;
  else if (!validateEmail(form.email)) problems.email = `${V}.email_invalid`;
  if (!form.password) problems.password = `${V}.password_required`;
  else if (!passwordValid(form.password)) problems.password = `${V}.password_complexity`;
  return problems;
}

/** @param {Record<string, any>} props */
export default function AccountStep({ form, numberedTitle, refreshUser, requestFocus, routePath, router, set, setStep, setStepError, stepError, t }) {
  // «הבא» was pressed: from here each field shows its problem until it is fixed.
  const [attempted, setAttempted] = useState(false);
  // The email was left with something wrong in it, before any «הבא».
  const [emailLeft, setEmailLeft] = useState(false);
  const problems = accountProblems(form);
  const nameError = attempted && problems.name ? t(problems.name) : "";
  const passwordError = attempted && problems.password ? t(problems.password) : "";
  const showEmail = attempted || (emailLeft && !!form.email);
  const emailError = showEmail && problems.email ? t(problems.email) : "";
  return (
    <div className="space-y-4" data-testid="register-frame-account">
      <Heading level={2} size={3}>{numberedTitle(t("auth.register.producer.steps.account.title"), STEP.ACCOUNT)}</Heading>
      {/* MEH-3663: the step-top «אפשר לעצור…» line and the «כל בית עסק עובר
          אישור אישי» card are gone (Sapir 22/11) — the frame opens on the
          sign-in options. Manual approval itself is unchanged (DNA lock). */}

      {/* MEH-170 — Step 0 OAuth on top. Unmounts gracefully when
          no Google/Apple client_id is configured. */}
      <ProducerOAuthButtons
        onSuccess={async () => {
          // She has an account from here on: a failed read must not go on as a guest.
          await refreshUser({ roleChanged: true });
          setStep(STEP.DETAILS);
        }}
        onError={(msg, meta) => {
          if (meta?.redirectToLogin) {
            router.push(`/login?redirect=${encodeURIComponent(routePath)}`);
            return;
          }
          setStepError(msg);
        }}
      />

      <h3 className="text-sm font-medium text-fg-muted pt-2">{t("auth.register.producer.steps.account.email_section")}</h3>

      {/* MEH-register-a11y (F4): the account/details inputs were
          placeholder-only — no persistent label. Each now gets a visible
          <label htmlFor> (the *_label key carries the "*"); the *.fields.<x>
          key is repurposed as an example placeholder. required attr added.
          (F3): min-h-touch enforces the WCAG 2.5.5 touch-target floor,
          matching CitySearch.jsx:118. */}
      <RequiredNote />
      <Input
        id="producer-account-name"
        {...serverTextLimit(SHARED.person_name_max)}
        label={t("auth.register.producer.fields.name_label")}
        data-testid="register-account-name"
        placeholder={t("auth.register.producer.fields.name")}
        value={form.name}
        dir={typedDir(form.name)}
        onChange={set("name")}
        error={nameError}
        required
        // MEH-2481: without these, Chrome's autofill put the saved
        // EMAIL into the name field and the saved PASSWORD into the
        // new-password field (measured on staging, 28/10). The
        // attributes tell the browser which slot is which.
        autoComplete="name"
      />
      <div>
      <Input
        id="producer-account-email"
        type="email"
        label={t("auth.register.producer.fields.email_label")}
        data-testid="register-account-email"
        placeholder={t("auth.register.producer.fields.email")}
        value={form.email}
        onChange={(e) => {
          if (validateEmail(e.target.value)) setEmailLeft(false);
          set("email")(e);
        }}
        onBlur={() => setEmailLeft(!!form.email)}
        invalid={!!emailError}
        aria-describedby={emailError ? "register-email-error" : undefined}
        required
        dir="ltr"
        autoComplete="email"
      />
      {/* The line keeps its height while empty: the message appears on leaving
          the field, often by pressing «הבא», and a button that moved under the
          finger would miss that press. The negative margin sits it in the
          normal gap between two fields, so an empty line leaves no hole.
          After «הבא» every error gets the full gap below it. */}
      <p id="register-email-error" aria-live="polite" className={`min-h-5 md:min-h-4 text-xs text-error text-start ${attempted && emailError ? "mt-1.5" : "mt-1 -mb-2.5"}`}>{emailError}</p>
      </div>
      <EmailTypoHint fieldId="producer-account-email" value={form.email} onAccept={(email) => set("email")({ target: { value: email } })} />
      {/* MEH-328 Chunk C: emailExistsWarning render block removed
          with handleEmailBlur. emailExistsSubmitError block below
          (rendered on 409 from submit) is preserved by Chunk D. */}
      <div>
        <label htmlFor="producer-account-password" className="block text-sm font-medium text-text mb-1 text-start">
          {t("auth.register.producer.fields.password_label")}{" "}
          <span className="text-error" aria-hidden="true">
            *
          </span>
        </label>
        <Input
          id="producer-account-password"
          type="password"
          data-testid="register-account-password"
          placeholder={t("forms.password.placeholder_default")}
          value={form.password}
          onChange={set("password")}
          error={passwordError}
          required
          dir="ltr"
          // MEH-3663: on a Hebrew page the placeholder text sits on the right
          // like the other fields; the caret and the typed password stay ltr.
          // (text-end of an ltr input is its right edge.)
          className="rtl:placeholder:text-end"
          minLength={12}
          autoComplete="new-password"
        />
        <PasswordStrength password={form.password} />
      </div>
      {/* Only after «הבא»: on leaving the email it would push the button down. */}
      {stepError
        ? <InlineMessage>{stepError}</InlineMessage>
        : <MissingCount count={attempted ? Object.keys(problems).length : 0} t={t} />}
      <Button
        data-testid="register-account-next"
        onClick={() => {
          // Every empty or invalid field is marked in this one click
          // (Sapir 23/12/2026); the form-level role="alert" of MEH-886 is
          // now the count line.
          setAttempted(true);
          setStepError("");
          const firstBad = Object.keys(problems)[0];
          if (firstBad) {
            requestFocus(`producer-account-${firstBad}`);
            return;
          }
          setStep(STEP.DETAILS);
        }}
        variant="primary" size="lg" className="w-full"
      >
        {t("auth.register.producer.actions.next")}
      </Button>
    </div>
  );
}
