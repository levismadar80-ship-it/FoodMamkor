// @ts-check
"use client";

/**
 * Module:   PresenceOpening
 * Purpose:  The opening question of the presence check (MEH-4407, Sapir
 *           23/12): where customers find the business today, several at once,
 *           so one check fits a business with a website and one without. A
 *           website link is asked only when «our website» is picked, and what
 *           the site shows is marked in advance.
 * Touches:  lib/presence-read.js (the site scan), only after the owner ticked
 *           that it is hers.
 * Does NOT: decide what an answer means (lib/presence-flow.js,
 *           lib/presence-prefill.js), or block the check: nothing picked, or
 *           a read that fails, asks the questions. An Instagram, Facebook or
 *           Wolt link is recognised by its host and never fetched.
 * Related:  components/join/PresenceCheck.jsx (Intro renders this) ·
 *           app/[locale]/register/producer/steps/ImportOpener.jsx (same reads).
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { GlobeX, MapPin } from "@phosphor-icons/react";
import { CHANNEL_ICONS } from "@/lib/channel-icons";
import { PLACES, suggestFromPlaces, togglePlace } from "@/lib/presence-flow";
import { linkKind, suggestFromLink } from "@/lib/presence-prefill";
import { startHumanCheck } from "@/lib/human-check";
import { readSite } from "@/lib/presence-read";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import LongWaitNote from "@/components/ui/LongWaitNote";
import ToggleChips from "@/components/ui/ToggleChips";

/**
 * @typedef {{ places: string[], url: string, owner: boolean, name: string,
 *   suggested: Record<string, string>, origin: Record<string, "site">, failed: "site" | null }} Start
 *   `origin`: the suggestions that were read, by question; the rest come from what she told us.
 */

// The site's own channel icons; only a map and "not online yet" are not channels.
/** @type {Record<string, import("@phosphor-icons/react").Icon[]>} */
const PLACE_ICONS = {
  site: [CHANNEL_ICONS.website],
  social: [CHANNEL_ICONS.instagram, CHANNEL_ICONS.facebook],
  whatsapp: [CHANNEL_ICONS.whatsapp],
  maps: [MapPin],
  ordering: [CHANNEL_ICONS.external_order],
  none: [GlobeX], // the "our website" globe, crossed out
};

/**
 * What was read wins over what the places imply, except that a WhatsApp link
 * on her site does not undo «customers order on Wolt».
 * @param {string[]} places @param {Record<string, string>} found @param {"site" | null} by
 */
function merge(places, found, by) {
  const told = suggestFromPlaces(places);
  const read = { ...found };
  if (told.ordering === "online" && read.ordering === "whatsapp") delete read.ordering;
  const origin = by ? Object.fromEntries(Object.keys(read).map((id) => [id, by])) : {};
  return { suggested: { ...told, ...read }, origin };
}

/**
 * @param {{ last: Start | null, quiet: boolean, onStart: (start: Start) => void }} props
 *   `quiet`: a check can be continued, so that button is the main one.
 *   `last`: the previous start, so Back to this screen keeps what she gave
 *   and a second start does not read the same site again.
 */
export default function PresenceOpening({ last, quiet, onStart }) {
  const t = useTranslations("presence_check");
  const [places, setPlaces] = useState(/** @type {string[]} */ (last?.places ?? []));
  const [url, setUrl] = useState(last?.url ?? "");
  const [owner, setOwner] = useState(last?.owner ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // She may leave the page while something is read: no step is pushed then.
  const alive = useRef(true);
  const ownerBox = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const asksSite = places.includes("site");
  const link = asksSite ? url.trim() : "";
  const kind = linkKind(link);
  const reads = kind === "site" ? "site" : null;

  const change = () => { setOwner(false); setError(""); };
  /** @param {string} place */
  const toggle = (place) => {
    const next = togglePlace(places, place);
    if (next.includes("site") !== asksSite) change();
    setPlaces(next);
  };

  /** @returns {Promise<{ found: Record<string, string>, name: string } | null>} */
  const read = async (/** @type {Element} */ host) => {
    const site = await readSite(link, host);
    return site && { found: site.suggested, name: site.name };
  };

  const start = async (/** @type {Element} */ host) => {
    // MEH-3457: nothing is read until she ticked that it is hers.
    if (reads && !owner) {
      setError(t("owner_required"));
      ownerBox.current?.querySelector("input")?.focus();
      return undefined;
    }
    if (last && !last.failed && last.places.join() === places.join() && last.url === link) return onStart(last);
    const base = { places, url: link, owner, name: "" };
    if (!reads) {
      const unread = Boolean(link) && !kind;
      return onStart({ ...base, ...merge(places, suggestFromLink(link), null), failed: unread ? "site" : null });
    }
    setBusy(true);
    const result = await read(host);
    // Before the check: a page left with a link is hidden, not removed, and Back shows it again.
    setBusy(false);
    if (!alive.current) return undefined;
    return onStart({ ...base, name: result?.name ?? "", ...merge(places, result?.found ?? {}, reads), failed: result ? null : reads });
  };

  return (
    <form
      onFocus={() => startHumanCheck("signup_import")} onChange={() => startHumanCheck("signup_import")}
      className="mx-auto max-w-md space-y-5 text-start" data-testid="presence-opening" noValidate
      onSubmit={(e) => { e.preventDefault(); if (!busy) start(e.currentTarget); }}
    >
      <div>
        <p id="presence-where" className="font-semibold">{t("where.title")}</p>
        <p id="presence-where-hint" className="mb-3 text-sm text-fg-muted">{t("where.hint")}</p>
        <ToggleChips
          labelledBy="presence-where" describedBy="presence-where-hint" value={places} testIdPrefix="presence-place" busy={busy}
          tiles
          options={PLACES.map((p) => ({ value: p, label: t(`where.a.${p}`), icon: PLACE_ICONS[p].map((Icon, i) => <Icon key={i} size={22} />) }))} onToggle={(p) => { if (!busy) toggle(p); }}
        />
      </div>
      {asksSite && (
        <Input
          type="url" inputMode="url" dir="ltr" name="website" autoComplete="url" spellCheck={false}
          label={t("link.label")} helperText={t("link.hint")} placeholder="www.example.co.il"
          value={url} onChange={(e) => { setUrl(e.target.value); change(); }} className="text-base" data-testid="presence-url"
        />
      )}
      {reads && (
        <div ref={ownerBox}>
          <Checkbox
            className="flex items-start gap-2 text-sm" boxClassName="mt-0.5" checked={owner}
            onChange={(e) => { setOwner(e.target.checked); setError(""); }} data-testid="presence-owner"
            aria-invalid={Boolean(error)} aria-describedby={error ? "presence-owner-error" : undefined}
          >
            {t("link.owner")}
          </Checkbox>
        </div>
      )}
      {error && <InlineMessage size="sm" id="presence-owner-error" data-testid="presence-link-error">{error}</InlineMessage>}
      <div className="sm:text-center">
        <Button type="submit" size="lg" variant={quiet ? "outlined" : "primary"} loading={busy} loadingText={t("link.scanning")} disabled={busy} className="w-full sm:w-auto" data-testid="presence-start">
          {t("start")}
        </Button>
        {busy && <LongWaitNote className="mt-2" />}
      </div>
    </form>
  );
}
