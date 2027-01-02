// @ts-check
"use client";

/**
 * Module:   RegistrationCta
 * Purpose:  The sign-up block on a public event / workshop page, by the
 *           owner's «איך נרשמים?» choice (MEH-2768):
 *             site_form    → «הרשמה לסדנה/לאירוע» opens the form below it,
 *                            plus «או שאלה למארגנים» through the business phone;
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
 * History:  MEH-4316 (26/12): in the owner's preview everything shows and
 *           nothing acts: no sign-up is sent, no link opens, nothing counts.
 *           MEH-2991 (20/11): a WhatsApp / call / question tap is counted for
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
import { Phone, WhatsappLogo, X } from "@phosphor-icons/react";
import api from "@/lib/api";
import { humanCheck, robotRefusal, startHumanCheck } from "@/lib/human-check";
import { detailToMessage, tooLongRefusal } from "@/lib/errors";
import { formatPrice, getWhatsAppHref, normalizePhone } from "@/lib/utils";
import { telHref } from "@/lib/contact-method"; // MEH-3461: the one tel: builder
import { trackChannelClick } from "@/lib/contact-tracking";
import { trackEvent } from "@/lib/analytics";
import Input from "@/components/ui/Input";
import EmailField from "@/components/ui/EmailField";
import PhoneField from "@/components/ui/PhoneField";
import Heading from "@/components/ui/Heading";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import CollectionNotice from "@/components/CollectionNotice";
import revealOnMount from "@/lib/reveal-on-mount";
import InlineMessage from "@/components/ui/InlineMessage";
import { RegistrationSheet, StickyRegistrationBar, isDesktop, useInView } from "@/components/RegistrationOverlays";
import EmailTypoHint from "@/components/EmailTypoHint";
import { useAccountPrefill } from "@/lib/use-account-prefill";
import RegistrationSessionSelect, { isFullSession, sessionKey } from "@/components/RegistrationSessionSelect";
import Pressable from "@/components/ui/Pressable";
import AddNoteLink from "@/components/AddNoteLink";
import DateTile from "@/components/DateTile";
import DoneMessage from "@/components/ui/DoneMessage";
import { bloomOnShow } from "@/lib/bloom-on-show";
import IconButton from "@/components/ui/IconButton";
import ExternalLink from "@/components/ui/ExternalLink";
import NotAPartyLine from "@/components/public/NotAPartyLine"; // MEH-3570
import { usePreviewMode } from "@/lib/preview-mode"; // MEH-4316
import { tokenFromHash } from "@/lib/buyer-order";
import { loadSignupSeller } from "@/lib/seller-details"; // MEH-4467
import { fieldSetter } from "@/lib/field-setter";
import { validateEmail } from "@/lib/validators";
import SHARED from "@/lib/server-form-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";
import MarkedText from "@/components/ui/MarkedText";
import { TicketAction, TicketStub } from "@/components/business/EntityTicket";

const BTN =
  "flex items-center justify-center min-h-[48px] w-full bg-primary text-white px-6 rounded-full font-semibold hover:bg-primary-dark transition focus-ring disabled:opacity-50";

// form field → account field (MEH-3112).
/** @type {Record<string, import("@/lib/use-account-prefill").AccountField>} */
const SIGNUP_PREFILL = { name: "name", phone: "phone", email: "email" };

// MEH-3315: one sign-up for up to 10 people (the server's 1–10 rule).
const PARTY_SIZES = Array.from({ length: 10 }, (_, i) => String(i + 1));

// Letters in any script — the server's 2-letter rule for a name.
const LETTERS_RE = /\p{L}/gu;

// MEH-4467: «הערה לבית העסק», as the server cuts it.
const NOTE_MAX = SHARED.field_max.RegistrationCreate.note;
/** @param {string} text undefined is left out of the request */
const typedOrNothing = (text) => text.trim() || undefined;

/** Which form fields a FastAPI 422 body names: [{loc: [..., "email"]}] → ["email"].
 * The server's own text is Hebrew whatever the page language, so the caller
 * shows its own message per field. */
function fieldsFrom(detail) {
  if (!Array.isArray(detail)) return [];
  const fields = detail.map((d) => (Array.isArray(d?.loc) ? d.loc[d.loc.length - 1] : null));
  return [...new Set(fields.filter((f) => ["name", "phone", "email"].includes(f)))];
}

/** MEH-4821 (31/12 sweep): a workshop with one date has nothing to choose, so
 * that date starts chosen instead of a one-option list she must open.
 * @param {any[]} sessions */
const onlySessionKey = (sessions) => (sessions.length === 1 ? sessionKey(sessions[0]) : "");

/** MEH-4821: the token of the personal link in a waitlist email. It can also
 * cancel her sign-up, so it leaves the address bar at once: an address she
 * copies for a friend does not carry it. A ref, not state: nothing on screen
 * shows it, it only goes with the form. */
function useLinkToken(itemId) {
  const token = useRef(/** @type {string | null} */ (null));
  useEffect(() => {
    const key = `mehamakor.signupLink.${itemId}`;
    const found = tokenFromHash(window.location.hash);
    token.current = found; // storage is blocked: it holds until a reload
    try {
      // Kept for this tab: a reload or a language switch must not lose it.
      if (found) sessionStorage.setItem(key, found);
      // eslint-disable-next-line no-restricted-syntax -- never drawn: it only goes with the sign-up she sends
      else token.current = sessionStorage.getItem(key);
    } catch {
      // nothing kept, and the link she came from still counts
    }
    // null, not history.state: Next then updates its own address too.
    if (found) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, [itemId]);
  return token;
}

/** How many people. A workshop for one person has nothing to choose: no field.
 * @param {{ t: (key: string) => string, interest: boolean, max: number, value: string, onChange: (e: any) => void }} props */
function PartySizeSelect({ t, interest, max, value, onChange }) {
  if (max === 1) return null;
  return (
    <div className="flex items-center justify-between gap-3">
      <label htmlFor="signup-party" className="text-sm font-medium text-text">{interest ? t("party_size_optional") : t("party_size")}</label>
      <Select inline id="signup-party" size="md" className="w-24 shrink-0" value={value} onChange={onChange} data-testid="registration-party">
        {PARTY_SIZES.slice(0, max).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </Select>
    </div>
  );
}

/** A note to the business: most people have none, so it is one line until she
 * asks for it (MEH-4821). Once opened it stays open.
 * @param {{ t: (key: string) => string, value: string, onChange: (e: any) => void }} props */
function SignupNote({ t, value, onChange }) {
  const tShared = useTranslations("common");
  const [asked, setAsked] = useState(false);
  useEffect(() => { if (asked) document.getElementById("signup-note")?.focus(); }, [asked]);
  if (!asked && !value) {
    return <AddNoteLink onClick={() => setAsked(true)} testId="registration-note-open">{t("note_open")}</AddNoteLink>;
  }
  return <Textarea id="signup-note" label={tShared("signup_note")} helperText={t("note_help")} maxLength={NOTE_MAX} rows={2} value={value} onChange={onChange} data-testid="registration-note" />;
}

/** What she is signing up to, above the form in the phone's window: the page
 * that said it is covered. With several dates the form asks for the date, so
 * the caller passes none here.
 * @param {{ title: string, host?: string | null, date?: { day: string, month: string, when: string } | null }} props */
function SignupSummary({ title, host, date }) {
  const line = [date?.when, host].filter(Boolean).join(" · ");
  return (
    <div className="flex items-center gap-3 border-b border-border pb-4" data-testid="registration-summary">
      {date && <DateTile soft day={date.day} month={date.month} />}
      <div className="min-w-0">
        <p className="font-semibold text-text">{title}</p>
        {/* The tile is a picture to a screen reader; the day is said here. */}
        {date && <span className="sr-only">{`${date.day} ${date.month}`}</span>}
        {line && <p className="mt-0.5 text-sm text-fg-muted">{line}</p>}
      </div>
    </div>
  );
}

function SignupForm({ kind, itemId, waitlist: wholeItemFull = false, sessions = [], sellerName = null, sellerKnown = false, linkToken = null, interest = false, maxParty = null, pricePerPerson = null, paid = false, onDone }) {
  const t = useTranslations("registration.signup");
  const tEvents = useTranslations("events");
  // Same namespace EventForm.jsx:165 reads it from — one owner for the label.
  const tPrivacyLink = useTranslations("auth.register.consumer.terms");
  const isPreview = usePreviewMode();
  const [listFull, setListFull] = useState("");
  const onlySession = onlySessionKey(sessions);
  const [form, setForm] = useState(/** @type {Record<string, string>} */ ({ name: "", phone: "", email: "", party: "1", session: onlySession, note: "" }));
  // MEH-3112: a signed-in visitor finds her own details already in place.
  useAccountPrefill(setForm, SIGNUP_PREFILL);
  const [errors, setErrors] = useState(/** @type {{ session?: string, name?: string, party?: string, note?: string, phone?: boolean, email?: boolean }} */ ({}));
  const [banner, setBanner] = useState("");
  const [sending, setSending] = useState(false);
  // MEH-3315: places are left, but fewer than her party — the waitlist is
  // still a way in, from the same filled form.
  const [canWait, setCanWait] = useState(false);

  // MEH-3447: a workshop with dates books one; a full date is its waitlist.
  const chosen = sessions.find((s) => sessionKey(s) === form.session);
  const waitlist = wholeItemFull || isFullSession(chosen);
  const hasSessions = sessions.length > 0;
  const asksDate = sessions.length > 1;

  // The button that opened the form is gone; focus lands on the first field.
  useEffect(() => {
    document.getElementById(asksDate ? "signup-session" : "signup-name")?.focus();
  }, [asksDate]);

  const set = fieldSetter(setForm, setErrors);

  const validate = () => {
    /** @type {{ session?: string, name?: string, party?: string, note?: string, phone?: boolean, email?: boolean }} */
    const errs = {};
    if (hasSessions && !chosen) errs.session = t("session_required");
    if (!form.name.trim()) errs.name = t("required");
    if (!errs.name && (form.name.match(LETTERS_RE) || []).length < 2) errs.name = t("name_short");
    // EmailField and PhoneField hold their own texts.
    if (!validateEmail(form.email)) errs.email = true;
    if (String(form.phone).replace(/\D/g, "").length < 9) errs.phone = true;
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
        // MEH-4467: only the business reads it.
        note: typedOrNothing(form.note),
        // MEH-4821: she came from her own waitlist email, so the sign-up is hers.
        ...(linkToken?.current ? { link_token: linkToken.current } : {}),
        ...(chosen ? { session_date: chosen.date, session_time: chosen.time } : {}),
        // MEH-3314: a full item takes the same fields onto its waitlist.
        ...(asWaitlist ? { waitlist: true } : {}),
      }, ...(await humanCheck("registration", host)));
      // The server decides: a place may have freed since the page loaded.
      // MEH-4020: «interested» = a by-arrangement workshop with no date yet.
      onDone(res?.data?.status ?? "registered");
    } catch (err) {
      const detail = err.response?.data?.detail;
      const tooLong = tooLongRefusal(err);
      const fields = err.response?.status === 422 && !tooLong ? fieldsFrom(detail) : [];
      if (fields.length) setErrors(Object.fromEntries(fields.map((f) => [f, f === "name" ? t("name_short") : true])));
      // A full waiting list takes nobody: the form has nothing left to do.
      // With dates, only the chosen date's list is full: keep the form.
      else if (detail?.code === "waitlist_full" && !hasSessions) setListFull(detailToMessage(detail) ?? detail.message);
      else setBanner(tooLong || robotRefusal(err) || (detail && typeof detail === "object" && !Array.isArray(detail) && detailToMessage(detail)) || t("generic"));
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
      <div ref={revealOnMount} data-testid="registration-list-full">
        {/* A fact, not her mistake: the quiet box, no red. */}
        <InlineMessage tone="info" variant="box" className="rounded-md p-3">
          {listFull}
        </InlineMessage>
      </div>
    );
  }

  return (
    <form onSubmit={isPreview ? holdForm : submit} onFocus={() => isPreview || startHumanCheck("registration")} onChange={() => isPreview || startHumanCheck("registration")} noValidate className="space-y-3" data-testid="registration-form">
      {banner && (
        <InlineMessage variant="box" className="rounded-md p-3">
          {banner}
        </InlineMessage>
      )}
      {canWait && (
        <Pressable
          type="button"
          busy={sending}
          onClick={(e) => submit(e, true)}
          className="block w-full text-center text-sm text-primary text-link min-h-touch"
          data-testid="registration-join-waitlist"
        >
          {t("waitlist_submit")}
        </Pressable>
      )}
      {hasSessions && <RegistrationSessionSelect sessions={sessions} value={form.session} onChange={set("session")} error={errors.session} />}
      {/* MEH-3447: why the button now says waitlist — the line a full item shows. */}
      {isFullSession(chosen) && (
        <p className="text-sm font-semibold text-text" data-testid="registration-session-full">
          {tEvents("no_places")}
        </p>
      )}
      <Input id="signup-name" {...serverTextLimit(SHARED.field_max.RegistrationCreate.name)} label={t("name")} required autoComplete="name" value={form.name} onChange={set("name")} error={errors.name} />
      <PhoneField
        id="signup-phone"
        required
        autoComplete="tel"
        value={form.phone}
        onChange={set("phone")}
        invalid={!!errors.phone}
      />
      <EmailField
        id="signup-email"
        {...serverTextLimit(SHARED.field_max.RegistrationCreate.email)}
        required
        autoComplete="email"
        value={form.email}
        onChange={set("email")}
        invalid={!!errors.email}
      />
      <EmailTypoHint fieldId="signup-email" value={form.email} onAccept={(email) => set("email")({ target: { value: email } })} />
      <PartySizeSelect t={t} interest={interest} max={maxParty || PARTY_SIZES.length} value={form.party} onChange={set("party")} />
      <SignupNote t={t} value={form.note} onChange={set("note")} />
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
      {/* MEH-4467: a distance sale says before the sign-up how it is cancelled
          and who gives the money back. A waitlist or an arranged date is no sale. */}
      {paid && !waitlist && !interest && (
        <p className="text-xs text-fg-muted leading-relaxed text-start" data-testid="registration-cancel-terms">{t("cancel_terms")}</p>
      )}
      <Pressable type="submit" disabled={sending || isPreview} className={BTN} data-testid="registration-submit">
        {isPreview ? t("preview_submit") : sending ? t("submitting") : waitlist ? t("waitlist_submit") : interest ? t("interest_submit") : t("submit")}
      </Pressable>
      {/* MEH-4467: who sells, by law, where a price is paid. A host with no
          business page has no details to show. */}
      <NotAPartyLine
        name={sellerName}
        loadSeller={paid && sellerKnown && !waitlist && !interest ? () => loadSignupSeller(kind, itemId) : null}
        testId="registration-not-a-party"
      />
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

/**
 * MEH-3180: a business that takes no new paid sign-up. Not «full»: no waitlist.
 *
 * @param {{ closed?: boolean } & Parameters<typeof resolveAction>[0]} props
 */
function actionFor({ closed = false, ...props }) {
  return closed ? { kind: "closed" } : resolveAction(props);
}

// As ContactCard: visible, out of the tab order, announced as disabled.
const PREVIEW_INERT = { "aria-disabled": /** @type {const} */ ("true"), tabIndex: -1 };

/** The preview's submit: Enter in a field sends the form too. */
const holdForm = (/** @type {import("react").FormEvent} */ e) => e.preventDefault();

/** A link off the site. In the owner's preview it shows and does nothing. */
function ContactLink({ href, onClick, external, ...rest }) {
  const isPreview = usePreviewMode();
  return (
    <ExternalLink
      {...(isPreview ? PREVIEW_INERT : { href, onClick })}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      {...rest}
    />
  );
}

/** The action as a link — every kind except the on-site form and «full». */
function ActionLink({ action, label, testId, onClick }) {
  return (
    <ContactLink
      href={action.href}
      onClick={onClick}
      external={action.kind !== "phone"}
      className={BTN}
      data-testid={testId}
      data-inline-cta=""
    >
      {label}
    </ContactLink>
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
 * @param {boolean} [props.closed]     the server takes no sign-up now (signup_closed)
 * @param {string} [props.waitlistHref] WhatsApp waitlist link when full (workshops)
 * @param {Function} [props.onWaitlistClick] counts the tap for the host (MEH-2991)
 * @param {string|null} [props.producerId] the business a WhatsApp / call tap is counted for (MEH-2991)
 * @param {string|null} [props.producerName] the business the customer deals with, named under the sign-up button (MEH-3570)
 * @param {string} [props.waitlistLabel]
 * @param {(slots: { action?: any, status?: any, under?: any, question?: any }) => import("react").ReactNode} [props.frame] draws the card's stub around what this block offers
 * @param {string} [props.barNote]     the date line beside the button on the phone bar
 * @param {{ day: string, month: string, when: string } | null} [props.date] the one date, for the window's summary
 * @param {Array<{date: string, time: string, spots_left?: number | null}>} [props.sessions] MEH-3447: a recurring workshop's upcoming dates
 * @param {boolean} [props.paid] the item has a price (or «on request»): the form says how a paid sign-up is cancelled (MEH-4467)
 * @param {boolean} [props.interest] MEH-4020: a by-arrangement workshop with no date yet — «אני רוצה להשתתף»
 *
 * MEH-3043 (Sapir 13/11, option ב): the form opened and could never close.
 * Now: on a phone the sign-up button also rides a sticky bar while the inline
 * one is off screen, and the form opens in a full-screen sheet with ×
 * (Eventbrite's mobile checkout). On a desktop the form opens in place in the
 * side card, under a heading with ×.
 */
export default function RegistrationCta(props) {
  const { kind, itemId, title, waitlistLabel, onWaitlistClick, barNote, frame = bareStub } = props;
  const t = useTranslations("registration.cta");
  const tEvents = useTranslations("events"); // one key with the list rows (MEH-4467)
  const tSignup = useTranslations("registration.signup");
  const tCommon = useTranslations("common.aria");
  // null = closed · "inline" = in the card (desktop) · "sheet" = full screen (phone)
  const [open, setOpen] = useState(null);
  // false = not sent · "registered" | "waitlisted" | "interested" = what the server answered
  const [done, setDone] = useState(/** @type {false | string} */ (false));
  const inlineRef = useRef(null);
  const linkToken = useLinkToken(itemId);
  const action = actionFor({ ...props, t });
  const inlineVisible = useInView(inlineRef, action && `${action.kind} ${open === "inline"} ${done}`);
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
  const success =
    done === "waitlisted"
      ? { title: tSignup("waitlist_success_title"), body: tSignup("waitlist_success") }
      : done === "interested"
        ? {
            title: tSignup("interest_success_title"),
            body: props.producerName
              ? tSignup("interest_success", { name: props.producerName })
              : tSignup("interest_success_bare"),
          }
        : { title: tSignup("success_title"), body: tSignup("success") };

  // The phone sheet closes once the sign-up went through: the answer stands in
  // the event's own card, with the date, the calendar and the share beside it,
  // and not alone on an empty screen (Sapir 24/12, MEH-4467).
  const onDone = (/** @type {string} */ result) => {
    setDone(result);
    setOpen(null);
  };
  const openForm = () => setOpen(isDesktop() ? "inline" : "sheet");
  const closeForm = useCallback(() => {
    setOpen(null);
    // Focus goes back to the button that opened it (WAI-ARIA dialog pattern),
    // without scrolling: a sheet opened from the sticky bar must close onto
    // the same reading position. After a sign-up the button is gone and the
    // confirmation that replaced it takes focus by itself (DoneMessage).
    requestAnimationFrame(() => inlineRef.current?.querySelector("[data-inline-cta]")?.focus({ preventScroll: true }));
  }, []);

  if (!action) return frame({});

  const label = {
    waitlist: waitlistLabel,
    external: <MarkedText mark="next">{t("external")}</MarkedText>,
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
  const showBar = !["full", "none", "closed"].includes(action.kind) && !done && !open && inlineVisible === false;

  // Open, the heading names the list, not the button that opened it.
  const formHeading = onWaitlist ? t("waitlist_heading") : signupLabel;
  const form = <SignupForm kind={kind} itemId={itemId} waitlist={onWaitlist} sessions={props.sessions ?? []} sellerName={props.producerName ?? null} sellerKnown={Boolean(props.producerId)} linkToken={linkToken} interest={interest} maxParty={props.maxParty} pricePerPerson={props.pricePerPerson} paid={props.paid} onDone={onDone} />;
  const countQuestion = () => trackQuestion(action, props.producerId, trackOffSite);
  const asks = formAction && action.questionHref;
  const openButton = (
    <Pressable type="button" className={BTN} onClick={openForm} data-testid="registration-open" data-inline-cta="">
      {signupLabel}
    </Pressable>
  );
  const closeButton = (
    <IconButton
      type="button"
      onClick={closeForm}
      label={tCommon("close")}
      className="absolute top-0 end-0 w-11 h-11 flex items-center justify-center rounded-full text-fg-muted hover:bg-background focus-ring"
      data-testid="registration-close"
    >
      <X size={20} aria-hidden="true" />
    </IconButton>
  );
  const slots = stubSlots({
    action, label, done, open, form, formHeading, openButton, closeButton, onActionClick, success, whenText, t,
    fullText: tEvents("no_places"),
    interestNote: interest ? t("interest_note") : null,
  });

  return (
    <>
      {frame({
        ...slots,
        action: slots.action && <div ref={inlineRef}>{slots.action}</div>,
        // One short word in the card's row of actions; the open sheet says it in full.
        question: asks && <QuestionAction key="question" action={action} onClick={countQuestion} />,
      })}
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
        <RegistrationSheet title={formHeading} closeLabel={tCommon("close")} onClose={closeForm}>
          <SignupSummary title={title} host={props.producerName} date={props.date} />
          <div id="registration-form-panel">{form}</div>
          {asks && (
            <ContactLink
              href={action.questionHref}
              external={action.questionExternal}
              onClick={countQuestion}
              className="block text-center text-sm text-primary text-link min-h-touch leading-[44px]"
              data-testid="registration-sheet-question"
            >
              {t("question")}
            </ContactLink>
          )}
        </RegistrationSheet>
      )}
    </>
  );
}

/** The stub with nothing of the page's in it. @param {any} slots */
const bareStub = ({ question, ...slots }) => <TicketStub {...slots} actions={[question]} />;

/** «שאלה» in the card's row of actions: to the business's WhatsApp, or a call. */
function QuestionAction({ action, onClick }) {
  const t = useTranslations("ticket");
  const isPreview = usePreviewMode();
  return (
    <TicketAction
      icon={action.questionExternal ? WhatsappLogo : Phone}
      label={t("ask")}
      newTab={action.questionExternal}
      testId="registration-question"
      href={isPreview ? undefined : action.questionHref}
      {...(isPreview ? { ...PREVIEW_INERT, onClick: holdForm } : { onClick })}
    />
  );
}

/** A question is a contact with the business, by WhatsApp or by phone. */
function trackQuestion(action, producerId, trackOffSite) {
  trackChannelClick(producerId, action.questionExternal ? "whatsapp" : "phone");
  if (action.questionExternal) trackOffSite("question");
}

/** What stands beside the price, under it and under the button, by the state of the sign-up. */
function stubSlots({ action, label, done, open, form, formHeading, openButton, closeButton, onActionClick, fullText, success, whenText, interestNote, t }) {
  const words = { none: t("none"), closed: t("closed"), full: fullText }[action.kind];
  if (words) return { status: <span data-testid={`registration-${action.kind}`}>{words}</span> };
  const full = (action.kind === "waitlist" || action.waitlist) && <span data-testid="registration-full">{fullText}</span>;
  if (action.kind !== "form") {
    return { status: full, action: <ActionLink action={action} label={label} testId={`registration-${action.kind}`} onClick={onActionClick} /> };
  }
  if (done) {
    return {
      under: (
        <DoneMessage heading="panel" testId="registration-success" title={done === "registered" ? <span ref={bloomOnShow}>{success.title}</span> : success.title} body={success.body}>
          {/* GOV.UK: a confirmation repeats what was booked. */}
          {whenText && <p className="font-semibold text-text" data-testid="registration-success-when">{whenText}</p>}
        </DoneMessage>
      ),
    };
  }
  if (open === "inline") {
    return {
      status: full,
      under: (
        <div id="registration-form-panel" data-testid="registration-site-form">
          {/* MEH-3043: the heading names what is open, × closes it. */}
          <div className="relative mb-1">
            <Heading level={3} size={4} className="pe-12 min-h-touch flex items-center">{formHeading}</Heading>
            {closeButton}
          </div>
          {form}
        </div>
      ),
    };
  }
  return {
    status: full,
    action: (
      <div data-testid="registration-site-form">{openButton}</div>
    ),
    // MEH-4020: what happens after «אני רוצה להשתתף», under the button.
    under: interestNote && <p className="text-sm text-fg-muted" data-testid="registration-interest-note">{interestNote}</p>,
  };
}
