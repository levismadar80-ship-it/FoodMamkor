// @ts-check
"use client";

/**
 * PasskeySettings — the signed-in admin's own passkeys (MEH-3305).
 *
 * Top → bottom: what a passkey does here · the list (0 / 1 / many rows) ·
 * «הוספת מפתח גישה» · recovery codes (how many are left, new ones).
 * The codes are shown once, right after the first passkey or a renewal, and
 * never again (the server keeps only their hash).
 *
 * Proof before a change (the server decides, this card only collects it):
 * with a passkey → the device is asked; with no passkey but a password → the
 * password field; neither (a Google account) → nothing.
 * MEH-4804: every way the device can say no has its own line (`notice`): no
 * passkey of this account here → a recovery code, in the field above the add
 * button; the new passkey's prompt stopped → tap again, with the approval
 * kept; this device already has one. Opened from the OAuth consent page
 * (`?return=/oauth/authorize…`), the card offers the way back once a key is here.
 * Does NOT manage another admin's passkeys — the routes act on the session.
 */

import ActionButton from "@/components/ui/ActionButton";
import { surfaceLook } from "@/components/ui/surface-look";
import { serverTextLimit } from "@/lib/server-text-limit";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import api from "@/lib/api";
import { formatDate } from "@/lib/format-date";
import { detailToMessage } from "@/lib/errors";
import { safeInternalRedirect } from "@/lib/safe-redirect";
import { showToast } from "@/lib/toast";
import { copyText } from "@/lib/clipboard";
import { createPasskey, getPasskeyAssertion, passkeysSupported } from "@/lib/webauthn";
import ActionRow from "@/components/ui/ActionRow";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import PasswordField from "@/components/ui/PasswordField";
import InlineMessage from "@/components/ui/InlineMessage";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { SkeletonBlock } from "@/components/Skeleton";
import SHARED from "@/lib/server-form-constants.json";
import { splitLocale } from "@/i18n/languages";

/**
 * Proof for a change: a recovery code when one was typed (the device is
 * gone), else the device if there is a passkey, else the password.
 * @param {any} state @param {string} password @param {string} recovery
 */
async function stepUp(state, password, recovery) {
  if (state.passkeys.length > 0 && recovery.trim()) return { recovery_code: recovery.trim() };
  if (state.passkeys.length > 0) {
    const { data } = await api.post("/auth/passkey/step-up/options");
    try {
      return { ticket: data.ticket, credential: await getPasskeyAssertion(data.options) };
    } catch (err) {
      // The browser gives one answer for "no such passkey here" and for
      // "she closed the prompt", on purpose (privacy). Both lead to the code.
      if (/** @type {any} */ (err)?.name === "NotAllowedError") throw new DeviceSaidNo("elsewhere");
      throw err;
    }
  }
  return state.has_password ? { password } : {};
}

/** The device refused; `notice` is the message key that says what to do. */
class DeviceSaidNo extends Error {
  /** @param {"elsewhere" | "tap_again" | "already_here"} notice */
  constructor(notice) {
    super(notice);
    this.notice = notice;
  }
}

/** @param {any} options */
async function createHere(options) {
  try {
    return await createPasskey(options);
  } catch (err) {
    const name = /** @type {any} */ (err)?.name;
    if (name === "NotAllowedError") throw new DeviceSaidNo("tap_again");
    if (name === "InvalidStateError") throw new DeviceSaidNo("already_here");
    throw err;
  }
}

const RECOVERY_ID = "passkey-recovery-step-up";
// Under the server's TICKET_MINUTES (5), so a kept approval is never expired.
const APPROVAL_KEPT_MS = 4 * 60 * 1000;
const CARD_ID = "passkeys";

/** The consent page that sent her here, or null. Never any other address. */
function consentPage() {
  const back = safeInternalRedirect(new URLSearchParams(window.location.search).get("return"), "");
  const { prefix, bare } = splitLocale(back);
  const found = /^\/oauth\/authorize\?(.*)$/.exec(bare);
  if (!found) return null;
  // The path is written here; only the query comes from the address.
  return `${prefix}/oauth/authorize?${found[1]}`;
}

/** @param {{ codes: string[], onDone: () => void }} props */
function CodesOnce({ codes, onDone }) {
  const t = useTranslations("admin.passkeys");
  return (
    <div className={`${surfaceLook("line", "row", "gold")} grid gap-3 p-4`} data-testid="passkey-codes">
      <p className="font-semibold">{t("codes_title")}</p>
      <p className="text-sm text-fg-muted">{t("codes_body")}</p>
      <ul dir="ltr" className="grid grid-cols-2 gap-2 font-mono text-sm">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <ActionRow>
        <Button onClick={onDone}>{t("codes_done")}</Button>
        <Button variant="outlined" onClick={() => copyText(codes.join("\n"))}>
          {t("codes_copy")}
        </Button>
      </ActionRow>
    </div>
  );
}

/** @param {{ row: any, onRemove: (id: string) => void, busy: boolean }} props */
function PasskeyRow({ row, onRemove, busy }) {
  const t = useTranslations("admin.passkeys");
  const locale = useLocale();
  return (
    <li className="flex items-center justify-between gap-3 py-3" data-testid="passkey-row">
      <div className="grid min-w-0 gap-0.5">
        <span className="font-medium">
          {row.name || t("unnamed")}
          {row.synced && <span className="ms-2 text-xs text-fg-muted">{t("synced")}</span>}
        </span>
        <span className="text-xs text-fg-muted">
          {t("added", { date: formatDate(row.created_at, locale) })}
          {" · "}
          {row.last_used_at
            ? t("last_used", { date: formatDate(row.last_used_at, locale) })
            : t("never_used")}
        </span>
      </div>
      <Button variant="text" className="shrink-0" busy={busy} onClick={() => onRemove(row.id)}>
        {t("remove")}
      </Button>
    </li>
  );
}

/**
 * MEH-4724: the card while its read is still out. The settings page waits for
 * that read only up to SECTIONS_WAIT_MS; this used to be nothing, so a slower
 * answer put the whole card in above the sections already on screen and pushed
 * them down (0.53 layout shift, staging 18/12). The words are the card's own;
 * the bars take the place of the empty line, the name field, the password
 * field with its hint, and the button: an account with no passkey yet.
 * An account that has one gets a taller card and a site with passkeys off a
 * shorter one, so there the cards below still move, by the difference only.
 */
function PasskeyCardLoading() {
  const t = useTranslations("admin.passkeys");
  const tCommon = useTranslations("admin.common");
  return (
    <Card as="section" padding="lg"
      className="space-y-4"
      data-testid="passkey-settings-loading"
      aria-busy="true"
    >
      <Heading level={2} size={4}>{t("title")}</Heading>
      <p className="text-sm text-fg-muted">{t("subtitle")}</p>
      <p className="sr-only">{tCommon("loading")}</p>
      <SkeletonBlock watch className="block h-5 w-40 rounded-md" />
      <div className="grid gap-3 sm:max-w-md">
        <SkeletonBlock className="block h-[72px] rounded-md" />
        <SkeletonBlock className="block h-[96px] rounded-md" />
        <SkeletonBlock className="block h-11 rounded-md" />
      </div>
    </Card>
  );
}

/**
 * MEH-3818: `preload` as in ChecklistSettings — undefined → the card reads
 * /auth/passkey itself; null → the settings page is still reading it;
 * `{ data }` / `{ error: true }` → the page's answer.
 * @param {{ preload?: { data?: any, error?: boolean } | null }} props
 */
export default function PasskeySettings({ preload } = {}) {
  const t = useTranslations("admin.passkeys");
  const tLogin = useTranslations("auth.passkey");
  const [state, setState] = useState(/** @type {any} */ (null));
  const [loadError, setLoadError] = useState(false);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [recovery, setRecovery] = useState("");
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState(/** @type {string[] | null} */ (null));
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));
  const [added, setAdded] = useState(false);
  // Read only after a press, so never on the server.
  const backTo = added || notice === "already_here" ? consentPage() : null;
  // MEH-4804: an approval the server already gave, for a second tap. The code
  // that bought it is spent, and Safari may refuse a second passkey prompt in
  // one tap (the approval, then the creation).
  const approval = useRef(/** @type {{ data: any, until: number } | null} */ (null));

  const load = () =>
    api
      .get("/auth/passkey")
      .then((r) => {
        setState(r.data);
        setLoadError(false);
      })
      .catch(() => setLoadError(true));

  const selfLoad = preload === undefined;
  useEffect(() => {
    if (selfLoad) load();
  }, [selfLoad]);

  // The card arrives after the page, so the browser's own jump to #passkeys
  // has already missed it.
  const loaded = state !== null;
  useEffect(() => {
    if (!loaded) return;
    if (window.location.hash === `#${CARD_ID}`) document.getElementById(CARD_ID)?.scrollIntoView();
  }, [loaded]);

  // The page's answer, adopted once during render (see ChecklistSettings).
  const [adopted, setAdopted] = useState(false);
  if (preload && !adopted) {
    setAdopted(true);
    if (preload.error) setLoadError(true);
    else if (state === null) setState(preload.data);
  }

  /** @param {() => Promise<void>} work */
  const run = async (work) => {
    setBusy(true);
    setNotice(null);
    try {
      await work();
      setRecovery("");
      await load();
    } catch (err) {
      const anyErr = /** @type {any} */ (err);
      if (anyErr instanceof DeviceSaidNo) {
        setNotice(anyErr.notice);
        // Kept only for a second tap: its list of known keys goes stale.
        if (anyErr.notice !== "tap_again") approval.current = null;
        if (anyErr.notice === "elsewhere") document.getElementById(RECOVERY_ID)?.focus();
        return;
      }
      showToast.error(detailToMessage(anyErr?.response?.data?.detail) || t("error"));
    } finally {
      setBusy(false);
    }
  };

  const add = () =>
    run(async () => {
      if (!approval.current || approval.current.until < Date.now()) {
        const proof = await stepUp(state, password, recovery);
        const res = await api.post("/auth/passkey/register/options", proof);
        approval.current = { data: res.data, until: Date.now() + APPROVAL_KEPT_MS };
        setRecovery(""); // the server spent the code as it answered
      }
      const { data } = approval.current;
      const credential = await createHere(data.options);
      approval.current = null; // the ticket is single-use
      const res = await api.post("/auth/passkey/register/verify", {
        ticket: data.ticket,
        credential,
        name: name.trim() || null,
      });
      // MEH-3305: adding a passkey signs every older session out; the response
      // carries this device's new token, so the reload below needs no refresh.
      if (res.data.access_token) localStorage.setItem("token", res.data.access_token);
      setName("");
      setPassword("");
      if (res.data.recovery_codes) setCodes(res.data.recovery_codes);
      setAdded(true);
      showToast.success(t("added_toast"));
    });

  /** @param {string} id */
  const remove = (id) =>
    run(async () => {
      approval.current = null;
      await api.post(`/auth/passkey/${id}/delete`, await stepUp(state, password, recovery));
      showToast.success(t("removed_toast"));
    });

  const renew = () =>
    run(async () => {
      const res = await api.post("/auth/passkey/recovery-codes", await stepUp(state, password, recovery));
      setCodes(res.data.recovery_codes);
    });

  // The one-time codes outlive a failed reload: the server keeps only hashes.
  if (loadError)
    return (
      <>
        <AdminLoadError testId="passkey-load-error" onRetry={load} />
        {codes && <CodesOnce codes={codes} onDone={() => setCodes(null)} />}
      </>
    );
  if (!state) return <PasskeyCardLoading />;

  const none = state.passkeys.length === 0;
  return (
    <Card as="section" padding="lg"
      id={CARD_ID}
      className="space-y-4 scroll-mt-36"
      data-testid="passkey-settings"
    >
      <Heading level={2} size={4}>{t("title")}</Heading>
      <p className="text-sm text-fg-muted">{t("subtitle")}</p>

      {!state.enabled && <InlineMessage tone="info">{t("off")}</InlineMessage>}
      {state.enabled && !passkeysSupported() && (
        <InlineMessage tone="info">{t("unsupported")}</InlineMessage>
      )}

      {codes && <CodesOnce codes={codes} onDone={() => setCodes(null)} />}

      {none ? (
        <p className="text-sm" data-testid="passkey-empty">{t("empty")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {state.passkeys.map((row) => (
            <PasskeyRow key={row.id} row={row} onRemove={remove} busy={busy} />
          ))}
        </ul>
      )}

      {/* Also for removing a key or renewing the codes, so it stays where the
          browser itself has no passkeys. */}
      {!none && (
        <div className="grid gap-3 sm:max-w-md" data-testid="passkey-recovery">
          {notice === "elsewhere" && (
            <InlineMessage tone="info" variant="box" className="rounded-md p-3">
              {t("elsewhere")}
            </InlineMessage>
          )}
          <Input
            id={RECOVERY_ID}
            label={tLogin("code_label")}
            helperText={t("recovery_hint")}
            dir="ltr"
            autoComplete="one-time-code"
            value={recovery}
            onChange={(e) => setRecovery(e.target.value)}
          />
        </div>
      )}

      {state.enabled && passkeysSupported() && (
        <div className="grid gap-3 sm:max-w-md">
          <Input
            id="passkey-name"
            label={t("name_label")}
            placeholder={t("name_placeholder")}
            {...serverTextLimit(SHARED.field_max.RegisterVerify.name)}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {none && state.has_password && (
            <PasswordField
              id="passkey-password"
              label={t("password_label")}
              helperText={t("password_hint")}
              autoComplete="current-password"
              showLabel={t("eye_show")}
              hideLabel={t("eye_hide")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
          <Button onClick={add} busy={busy} data-testid="passkey-add">
            {t("add")}
          </Button>
          {(notice === "tap_again" || notice === "already_here") && (
            <InlineMessage tone="info" variant="box" className="rounded-md p-3">
              {t(notice)}
            </InlineMessage>
          )}
          {/* Not over unsaved codes: leaving the page would lose them for good. */}
          {backTo && !codes && (
            <ActionButton action="back" size="md" onClick={() => window.location.assign(backTo)}>
              {t("back_to_connect")}
            </ActionButton>
          )}
        </div>
      )}

      {!none && (
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <span className="text-sm">
            {t("codes_left", { count: state.recovery_codes_left })}
          </span>
          <Button variant="outlined" onClick={renew} busy={busy}>
            {t("codes_new")}
          </Button>
        </div>
      )}
    </Card>
  );
}
