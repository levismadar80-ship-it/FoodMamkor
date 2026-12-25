// @ts-check
"use client";

/**
 * Module:   RegistrationCta
 * Purpose:  The sign-up block on a public event / workshop page, by the
 *           owner's «איך נרשמים?» choice (MEH-2768):
 *             site_form    → «הרשמה לסדנה/לאירוע» opens the form below it,
 *                            plus «או שאלה למארחת» through the business phone;
 *             whatsapp     → «הרשמה ב-WhatsApp» to the business mobile;
 *             phone        → «התקשרות להרשמה» (tel:);
 *             external_url → «להרשמה ←» to the owner's link;
 *             none         → «לא צריך להירשם, פשוט מגיעים», no button and
 *                            no sticky bar (events only, MEH-4080).
 *           A method whose channel is missing renders NOTHING rather than a
 *           link that reaches nobody — the recipient-less wa.me that started
 *           MEH-2762. WhatsApp falls back to a call when only a landline exists.
 * Touches:  POST /{events|experiences}/{id}/registrations (no account).
 * Does NOT: decide whether sign-up is open at all (past / cancelled /
 *           unapproved) — the caller renders it only when it is; the server
 *           re-checks everything (routers/registrations.py).
 * Related:  app/[locale]/experiences/[id]/ExperienceDetailClient.jsx,
 *           app/[locale]/events/[id]/EventDetailClient.jsx
 * History:  MEH-2991 (20/11): a WhatsApp / call / question tap is counted for
 *           the business (trackChannelClick, `producerId`).
 *           MEH-3315 (18/11): «כמה אנשים» 1–10 (party_size); a workshop stops
 *           at its max_participants (MEH-4467).
 *           MEH-3314 (18/11): a full site_form item offers the same form as
 *           «להצטרף לרשימת ההמתנה» (POST with waitlist: true).
 *           MEH-2768 (creation). Copy approved by Sapir 6/11 (items 5–9).
 *           MEH-3043 (13/11): the open form can be closed again (× in the
 *           card on desktop, a full-screen sheet with × on a phone) and a
 *           sticky phone bar keeps the action in reach — RegistrationOverlays.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { X } from "@phosphor-icons/react";
import api from "@/lib/api";
import { humanCheck, robotRefusal } from "@/lib/human-check";
import { formatPrice, getWhatsAppHref, normalizePhone } from "@/lib/utils";
import { telHref } from "@/lib/contact-method"; // MEH-3461: the one tel: builder
import { trackChannelClick } from "@/lib/contact-tracking";
import { trackEvent } from "@/lib/analytics";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import CollectionNotice from "@/components/CollectionNotice";
import ShareSiteActions from "@/components/ShareSiteActions";
import InlineMessage from "@/components/ui/InlineMessage";
import { RegistrationSheet, StickyRegistrationBar, isDesktop, useInView } from "@/components/RegistrationOverlays";
import EmailTypoHint from "@/components/EmailTypoHint";
import { useAccountPrefill } from "@/lib/use-account-prefill";
import RegistrationSessionSelect, { isFullSession, sessionKey } from "@/components/RegistrationSessionSelect";
import Pressable from "@/components/ui/Pressable";
import IconButton from "@/components/ui/IconButton";
import ExternalLink from "@/components/ui/ExternalLink";
import NotAPartyLine from "@/components/public/NotAPartyLine"; // MEH-3570

const BTN =
  "flex items-center justify-center min-h-[48px] w-full bg-primary text-white px-6 rounded-full font-semibold hover:bg-primary-dark transition focus-ring disabled:opacity-50";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// form field → account field (MEH-3112).
/** @type {Record<string, import("@/lib/use-account-prefill").AccountField>} */
const SIGNUP_PREFILL = { name: "name", phone: "phone", email: "email" };

// MEH-3315: one sign-up for up to 10 people (the server's 1–10 rule).
const PARTY_SIZES = Array.from({ length: 10 }, (_, i) => String(i + 1));

// Letters in any script — the server's 2-letter rule for a name.
const LETTERS_RE = /\p{L}/gu;

/** Which form fields a FastAPI 422 body names: [{loc: [..., "email"]}] → ["email"].
 * The server's own text is Hebrew whatever the page language, so the caller
 * shows its own message per field. */
function fieldsFrom(detail) {
  if (!Array.isArray(detail)) return [];
  const fields = detail.map((d) => (Array.isArray(d?.loc) ? d.loc[d.loc.length - 1] : null));
  return [...new Set(fields.filter((f) => ["name", "phone", "email"].includes(f)))];
}

function SignupForm({ kind, itemId, waitlist: wholeItemFull = false, sessions = [], sellerName = null, interest = false, maxParty = null, pricePerPerson = null, onDone }) {
  const t = useTranslations("registration.signup");
  const tCta = useTranslations("registration.cta");
  // Same namespace EventForm.jsx:165 reads it from — one owner for the label.
  const tPrivacyLink = useTranslations("auth.register.consumer.terms");
  const [listFull, setListFull] = useState("");
  const [form, setForm] = useState(/** @type {Record<string, string>} */ ({ name: "", phone: "", email: "", party: "1", session: "" }));
  // MEH-3112: a signed-in visitor finds her own details already in place.
  useAccountPrefill(setForm, SIGNUP_PREFILL);
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [banner, setBanner] = useState("");
  const [sending, setSending] = useState(false);
  // MEH-3315: places are left, but fewer than her party — the waitlist is
  // still a way in, from the same filled form.
  const [canWait, setCanWait] = useState(false);

  // MEH-3447: a workshop with dates books one; a full date is its waitlist.
  const chosen = sessions.find((s) => sessionKey(s) === form.session);
  const waitlist = wholeItemFull || isFullSession(chosen);
  const hasSessions = sessions.length > 0;

  // The button that opened the form is gone; focus lands on the first field.
  useEffect(() => {
    document.getElementById(hasSessions ? "signup-session" : "signup-name")?.focus();
  }, [hasSessions]);

  const set = (field) => (e) => {
    const { value } = e.target;
    setForm((f) => ({ ...f, [field]: value }));
    setErrors((errs) => (errs[field] ? { ...errs, [field]: undefined } : errs));
  };

  const validate = () => {
    /** @type {Record<string, string>} */
    const errs = {};
    if (hasSessions && !chosen) errs.session = t("session_required");
    for (const f of ["name", "phone", "email"]) if (!form[f].trim()) errs[f] = t("required");
    if (!errs.name && (form.name.match(LETTERS_RE) || []).length < 2) errs.name = t("name_short");
    if (!errs.email && !EMAIL_RE.test(form.email.trim())) errs.email = t("email_invalid");
    if (!errs.phone && String(form.phone).replace(/\D/g, "").length < 9) errs.phone = t("phone_invalid");
    return errs;
  };

  const submit = async (e, asWaitlist = waitlist) => {
    e.preventDefault();
    // The waitlist button sends too, and it is not the form.
    const host = e.currentTarget.closest("form");
    setBanner("");
    setCanWait(false);
    const errs = validate();
    if (Object.keys(errs).length) {
      setErrors(errs);
      document.getElementById(`signup-${["session", "name", "phone", "email"].find((f) => errs[f])}`)?.focus();
      return;
    }
    setSending(true);
    try {
      // Literal paths, so the API-contract audit can resolve both routes.
      const path = kind === "events" ? `/events/${itemId}/registrations` : `/experiences/${itemId}/registrations`;
      const res = await api.post(path, {
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        party_size: Number(form.party),
        ...(chosen ? { session_date: chosen.date, session_time: chosen.time } : {}),
        // MEH-3314: a full item takes the same fields onto its waitlist.
        ...(asWaitlist ? { waitlist: true } : {}),
      }, ...(await humanCheck("registration", host)));
      // The server decides: a place may have freed since the page loaded.
      // MEH-4020: «interested» = a by-arrangement workshop with no date yet.
      onDone(res?.data?.status ?? "registered");
    } catch (err) {
      const detail = err.response?.data?.detail;
      const fields = err.response?.status === 422 ? fieldsFrom(detail) : [];
      const own = { name: "name_short", phone: "phone_invalid", email: "email_invalid" };
      if (fields.length) setErrors(Object.fromEntries(fields.map((f) => [f, t(own[f])])));
      // A full waiting list takes nobody: the form has nothing left to do.
      // With dates, only the chosen date's list is full: keep the form.
      else if (detail?.code === "waitlist_full" && !hasSessions) setListFull(detail.message);
      else setBanner(robotRefusal(err) || (detail && typeof detail === "object" && !Array.isArray(detail) && detail.message) || t("generic"));
      if (detail?.code === "registration_not_enough") setCanWait(true);
      // MEH-3447: a date that passed or was removed since the page loaded.
      if (detail?.code === "registration_session_required") {
        setBanner("");
        setErrors({ session: t("session_required") });
      }
    } finally {
      setSending(false);
    }
  };

  if (listFull) {
    return (
      <InlineMessage variant="box" className="rounded-md p-3">
        {listFull}
      </InlineMessage>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3" data-testid="registration-form">
      {banner && (
        <InlineMessage variant="box" className="rounded-md p-3">
          {banner}
        </InlineMessage>
      )}
      {canWait && (
        <Pressable
          type="button"
          disabled={sending}
          onClick={(e) => submit(e, true)}
          className="block w-full text-center text-sm text-primary underline underline-offset-2 min-h-touch"
          data-testid="registration-join-waitlist"
        >
          {t("waitlist_submit")}
        </Pressable>
      )}
      {hasSessions && <RegistrationSessionSelect sessions={sessions} value={form.session} onChange={set("session")} error={errors.session} />}
      {/* MEH-3447: why the button now says waitlist — the line a full item shows. */}
      {isFullSession(chosen) && (
        <p className="text-sm font-semibold text-text" data-testid="registration-session-full">
          {tCta("full")}
        </p>
      )}
      <Input id="signup-name" label={t("name")} required autoComplete="name" value={form.name} onChange={set("name")} error={errors.name} />
      <Input
        id="signup-phone"
        type="tel"
        label={t("phone")}
        required
        autoComplete="tel"
        inputMode="tel"
        dir="ltr"
        value={form.phone}
        onChange={set("phone")}
        error={errors.phone}
      />
      <Input
        id="signup-email"
        type="email"
        label={t("email")}
        required
        autoComplete="email"
        dir="ltr"
        value={form.email}
        onChange={set("email")}
        error={errors.email}
      />
      <EmailTypoHint fieldId="signup-email" value={form.email} onAccept={(email) => set("email")({ target: { value: email } })} />
      <Select id="signup-party" size="md" label={interest ? t("party_size_optional") : t("party_size")} value={form.party} onChange={set("party")} data-testid="registration-party">
        {PARTY_SIZES.slice(0, maxParty || PARTY_SIZES.length).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </Select>
      {/* Several people: what they pay together (skills sweep 24/12, finding 4). */}
      {!waitlist && !canWait && !interest && Number(pricePerPerson) > 0 && Number(form.party) > 1 && (
        <p className="text-sm font-semibold text-text" data-testid="registration-total">
          {t("total_line", {
            qty: form.party,
            price: formatPrice(pricePerPerson),
            total: formatPrice(Number(form.party) * Number(pricePerPerson)),
          })}
        </p>
      )}
      {/* MEH-2777: the SAME approved sentence, now through the
          notice-at-collection component (MEH-1981) so it carries the
          /privacy link the other eight collection points already have.
          The message string is unchanged — `registration.signup.privacy`,
          approved 6/11 — so this adds the link, not new copy.

          MEH-2798 removed the `className="text-fg-muted"` that used to sit
          here: it existed only because CollectionNotice's default tone was
          `text-muted-foreground`, which is not a token and emitted no CSS.
          The component's default is now that same token, so pinning it at
          this one call site would be a second owner for the fact. */}
      <CollectionNotice
        message={interest ? t("interest_privacy") : t("privacy")}
        linkLabel={tPrivacyLink("privacy_link")}
        testId="registration-collection-notice"
      />
      <Pressable type="submit" disabled={sending} className={BTN} data-testid="registration-submit">
        {sending ? t("submitting") : waitlist ? t("waitlist_submit") : interest ? t("interest_submit") : t("submit")}
      </Pressable>
      <NotAPartyLine name={sellerName} testId="registration-not-a-party" />
    </form>
  );
}

/**
 * Which action the CTA offers — one answer for the inline block AND the
 * sticky phone bar (MEH-3043), so the two can never disagree. `null` = no
 * channel reaches anyone, so nothing renders anywhere.
 *
 * @param {{ method: string, phone?: string | null, url?: string | null, isFull?: boolean, waitlistHref?: string, title?: string, interest?: boolean, t: (key: string, values?: Record<string, string | number>) => string }} props
 */
function resolveAction({ method, phone, url, isFull, waitlistHref, title, interest = false, t }) {
  // MEH-4080: «בלי הרשמה» — no button, no bar; one line says so. Checked
  // before «full»: an event nobody signs up to cannot fill.
  if (method === "none") return { kind: "none" };
  const mobile = normalizePhone(phone);
  const anyPhone = phone && String(phone).replace(/\D/g, "").length >= 9 ? phone : null;
  const offSite = method === "external_url" || method === "whatsapp" || method === "phone";
  // MEH-3314: a full on-site form becomes the waitlist form; the other
  // methods keep the owner's WhatsApp waitlist link, or «full».
  if (isFull && offSite) return waitlistHref ? { kind: "waitlist", href: waitlistHref } : { kind: "full" };
  if (method === "external_url") return url ? { kind: "external", href: url } : null;
  if (method === "whatsapp" || method === "phone") {
    if (method === "whatsapp" && mobile) {
      // MEH-4020: no date yet — the message asks to arrange one.
      const message = interest ? t("interest_message", { title }) : t("whatsapp_message", { title });
      return { kind: "whatsapp", href: getWhatsAppHref(mobile, message) };
    }
    // No mobile for WhatsApp → a call still reaches the business.
    return anyPhone ? { kind: "phone", href: telHref(anyPhone) } : null;
  }
  // site_form (the default for anything unknown — the server only accepts
  // the four methods (+ "none" on events, above), and the on-site form is the one that needs no channel).
  const questionHref = mobile
    ? getWhatsAppHref(mobile, t("question_message", { title }))
    : anyPhone
      ? telHref(anyPhone)
      : null;
  return { kind: "form", waitlist: Boolean(isFull), questionHref, questionExternal: Boolean(mobile) };
}

/** The action as a link — every kind except the on-site form and «full». */
function ActionLink({ action, label, testId, onClick }) {
  const external = action.kind !== "phone";
  return (
    <ExternalLink
      href={action.href}
      onClick={onClick}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={BTN}
      data-testid={testId}
    >
      {label}
    </ExternalLink>
  );
}

/**
 * @param {object} props
 * @param {"events"|"experiences"} props.kind
 * @param {string} props.itemId
 * @param {string} props.title
 * @param {string} props.method        registration_method
 * @param {number|null} [props.maxParty]  the workshop's own cap; the list never offers more
 * @param {number|string|null} [props.pricePerPerson]  shows the total for several people
 * @param {string|null} props.phone    the business phone (raw)
 * @param {string|null} props.url      registration_url (external_url only)
 * @param {boolean} props.isFull       no spots left
 * @param {string} [props.waitlistHref] WhatsApp waitlist link when full (workshops)
 * @param {Function} [props.onWaitlistClick] counts the tap for the host (MEH-2991)
 * @param {string|null} [props.producerId] the business a WhatsApp / call tap is counted for (MEH-2991)
 * @param {string|null} [props.producerName] the business the customer deals with, named under the sign-up button (MEH-3570)
 * @param {string} [props.waitlistLabel]
 * @param {string} [props.barNote]     the date line beside the button on the phone bar
 * @param {Array<{date: string, time: string, spots_left?: number | null}>} [props.sessions] MEH-3447: a recurring workshop's upcoming dates
 * @param {boolean} [props.interest] MEH-4020: a by-arrangement workshop with no date yet — «אני רוצה להשתתף»
 *
 * MEH-3043 (Sapir 13/11, option ב): the form opened and could never close.
 * Now: on a phone the sign-up button also rides a sticky bar while the inline
 * one is off screen, and the form opens in a full-screen sheet with ×
 * (Eventbrite's mobile checkout). On a desktop the form opens in place in the
 * side card, under a heading with ×.
 */
export default function RegistrationCta(props) {
  const { kind, itemId, title, waitlistLabel, onWaitlistClick, barNote } = props;
  const t = useTranslations("registration.cta");
  const tSignup = useTranslations("registration.signup");
  const tCommon = useTranslations("common.aria");
  // null = closed · "inline" = in the card (desktop) · "sheet" = full screen (phone)
  const [open, setOpen] = useState(null);
  // false = not sent · "registered" | "waitlisted" | "interested" = what the server answered
  const [done, setDone] = useState(/** @type {false | string} */ (false));
  const openBtnRef = useRef(null);
  const inlineRef = useRef(null);
  const action = resolveAction({ ...props, t });
  const inlineVisible = useInView(inlineRef, Boolean(action));
  const onWaitlist = Boolean(action?.waitlist);
  const interest = Boolean(props.interest);
  const signupLabel = onWaitlist
    ? t("waitlist_join")
    : interest
      ? t("interest")
      : kind === "events"
        ? t("signup_event")
        : t("signup_experience");
  // Events only: a workshop may have several dates to choose from.
  const whenText = kind === "events" ? (barNote ?? "") : "";
  const successText =
    done === "waitlisted"
      ? tSignup("waitlist_success")
      : done === "interested"
        ? props.producerName
          ? tSignup("interest_success", { name: props.producerName })
          : tSignup("interest_success_bare")
        : tSignup("success");

  const openForm = () => setOpen(isDesktop() ? "inline" : "sheet");
  const closeForm = useCallback(() => {
    setOpen(null);
    // Focus goes back to the button that opened it (WAI-ARIA dialog pattern),
    // without scrolling: a sheet opened from the sticky bar must close onto
    // the same reading position. After a sign-up the button is gone and focus
    // goes to the confirmation that replaced it.
    requestAnimationFrame(() => {
      const target = openBtnRef.current ?? document.querySelector('[data-testid="registration-success"]');
      target?.focus({ preventScroll: true });
    });
  }, []);

  if (!action) return null;

  const label = {
    waitlist: waitlistLabel,
    external: t("external"),
    // MEH-4020: one button, «אני רוצה להשתתף», whatever the channel.
    whatsapp: interest ? t("interest") : t("whatsapp"),
    phone: interest ? t("interest") : t("phone"),
    form: signupLabel,
  }[action.kind];
  const formAction = action.kind === "form";
  // MEH-2991: a WhatsApp or call tap is a contact with the business, counted
  // for it exactly as on its own page (trackChannelClick). The waitlist link
  // keeps the caller's own counter; an external sign-up link is not a contact.
  // MEH-3194: a WhatsApp tap from an event / workshop page is a booking that
  // may close OFF the site. Counted in PostHog per business and item, never
  // blocked; read against the on-site bookings in the billing ledger.
  // `placement` = which link: the main action, the waitlist, the question.
  const trackOffSite = (placement) =>
    trackEvent("item_whatsapp_click", {
      surface: kind === "events" ? "event" : "experience",
      item_id: itemId,
      producer_id: props.producerId ?? null,
      placement,
    });
  const onActionClick =
    action.kind === "waitlist"
      ? () => {
          onWaitlistClick?.();
          trackOffSite("waitlist");
        }
      : action.kind === "whatsapp" || action.kind === "phone"
        ? () => {
            trackChannelClick(props.producerId, action.kind);
            if (action.kind === "whatsapp") trackOffSite("action");
          }
        : undefined;
  const showBar = action.kind !== "full" && action.kind !== "none" && !done && !open && inlineVisible === false;

  const form = <SignupForm kind={kind} itemId={itemId} waitlist={onWaitlist} sessions={props.sessions ?? []} sellerName={props.producerName ?? null} interest={interest} maxParty={props.maxParty} pricePerPerson={props.pricePerPerson} onDone={setDone} />;
  const question = formAction && action.questionHref && (
    <ExternalLink
      href={action.questionHref}
      onClick={() => {
        trackChannelClick(props.producerId, action.questionExternal ? "whatsapp" : "phone");
        if (action.questionExternal) trackOffSite("question");
      }}
      {...(action.questionExternal ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className="block text-center text-sm text-primary underline underline-offset-2 min-h-touch leading-[44px]"
      data-testid="registration-question"
    >
      {t("question")}
    </ExternalLink>
  );

  return (
    <>
      <div ref={inlineRef}>
        <InlineBlock
          action={action}
          label={label}
          done={done}
          open={open}
          kind={kind}
          title={title}
          form={form}
          question={question}
          signupLabel={signupLabel}
          closeLabel={tCommon("close")}
          onOpen={openForm}
          onClose={closeForm}
          openBtnRef={openBtnRef}
          onActionClick={onActionClick}
          fullText={t("full")}
          noneText={t("none")}
          successText={successText}
          whenText={whenText}
          interestNote={interest ? t("interest_note") : null}
        />
      </div>
      {showBar && (
        <StickyRegistrationBar note={barNote}>
          {formAction ? (
            <Pressable type="button" className={BTN} onClick={() => setOpen("sheet")} data-testid="registration-bar-action">
              {label}
            </Pressable>
          ) : (
            <ActionLink action={action} label={label} testId="registration-bar-action" onClick={onActionClick} />
          )}
        </StickyRegistrationBar>
      )}
      {open === "sheet" && (
        <RegistrationSheet title={`${signupLabel} · ${title}`} closeLabel={tCommon("close")} onClose={closeForm}>
          {done ? (
            <DoneBlock kind={kind} title={title} successText={successText} when={whenText} />
          ) : (
            <>
              <div id="registration-form-panel">{form}</div>
              {question}
            </>
          )}
        </RegistrationSheet>
      )}
    </>
  );
}

function InlineBlock({ action, label, done, open, kind, title, form, question, signupLabel, closeLabel, onOpen, onClose, openBtnRef, onActionClick, fullText, noneText, successText, whenText = "", interestNote = null }) {
  if (action.kind === "none") {
    return (
      <p className="text-center font-semibold text-text" data-testid="registration-none">
        {noneText}
      </p>
    );
  }
  if (action.kind === "full") {
    return (
      <p className="text-center font-semibold text-text" data-testid="registration-full">
        {fullText}
      </p>
    );
  }
  if (action.kind !== "form") {
    const testId = { waitlist: "registration-waitlist", external: "registration-external", whatsapp: "registration-whatsapp", phone: "registration-phone" }[action.kind];
    return <ActionLink action={action} label={label} testId={testId} onClick={onActionClick} />;
  }
  // MEH-4020: what happens after «אני רוצה להשתתף», under the button.
  const note = interestNote && (
    <p className="text-sm text-fg-muted text-center" data-testid="registration-interest-note">
      {interestNote}
    </p>
  );

  // While the phone sheet is open it carries the confirmation itself; the
  // card shows it once the sheet closes (one copy on screen at a time).
  if (done && open !== "sheet") return <DoneBlock kind={kind} title={title} successText={successText} when={whenText} />;

  return (
    <div className="space-y-3" data-testid="registration-site-form">
      {/* MEH-3314: on a full item the form is the waitlist — say why first. */}
      {action.waitlist && (
        <p className="text-center font-semibold text-text" data-testid="registration-full">
          {fullText}
        </p>
      )}
      {open === "inline" ? (
        <div id="registration-form-panel">
          {/* MEH-3043: the heading names what is open, × closes it. RTL: the
              × mirrors to the inline END and the heading reserves its width
              (rtl.md, MEH-2038). */}
          <div className="relative mb-1">
            <h3 className="font-semibold text-text pe-12 min-h-touch flex items-center">{signupLabel}</h3>
            <IconButton
              type="button"
              onClick={onClose}
              label={closeLabel}
              className="absolute top-0 end-0 w-11 h-11 flex items-center justify-center rounded-full text-fg-muted hover:bg-background focus-ring"
              data-testid="registration-close"
            >
              <X size={20} aria-hidden="true" />
            </IconButton>
          </div>
          {form}
        </div>
      ) : (
        <Pressable
          ref={openBtnRef}
          type="button"
          className={BTN}
          onClick={onOpen}
          data-testid="registration-open"
        >
          {signupLabel}
        </Pressable>
      )}
      {open !== "inline" && note}
      {/* While the phone sheet is open it carries the question link. */}
      {open !== "sheet" && question}
    </div>
  );
}

function DoneBlock({ kind, title, successText, when = "" }) {
  // MEH-2827 PR 5: just signed up is when a friend gets invited — one «שתפו»
  // that shares THIS event page (title + its own URL, no site message).
  // Events only; experiences keep the plain confirmation.
  const eventUrl = kind === "events" && typeof window !== "undefined"
    ? `${window.location.origin}${window.location.pathname}`
    : "";
  return (
    <div className="space-y-3">
      <p role="status" tabIndex={-1} className="text-sm bg-green-50 border border-primary/30 text-text rounded-md p-3 focus:outline-none" data-testid="registration-success">
        {successText}
        {/* GOV.UK: a confirmation repeats what was booked. */}
        {when && <span className="block font-semibold mt-1" data-testid="registration-success-when">{when}</span>}
      </p>
      {eventUrl && (
        <ShareSiteActions layout="compact" url={eventUrl} title={title} message="" />
      )}
    </div>
  );
}
