// @ts-check
"use client";

/**
 * Module:   PresenceOpening
 * Purpose:  The opening question of the presence check (MEH-4407, Sapir
 *           23/12): where customers find the business today, several at once,
 *           so one check fits a business with a website and one without. A
 *           website link is asked only when «our website» is picked; a
 *           business online without one may give a screenshot of its price
 *           list instead. What they show is marked in advance.
 * Touches:  lib/presence-read.js (the site scan, or one paid AI read of the
 *           screenshot), each only after the owner ticked that it is hers.
 * Does NOT: decide what an answer means (lib/presence-flow.js,
 *           lib/presence-prefill.js), or block the check: nothing picked, or
 *           a read that fails, asks the questions. An Instagram, Facebook or
 *           Wolt link is recognised by its host and never fetched.
 * Related:  components/join/PresenceCheck.jsx (Intro renders this) ·
 *           app/[locale]/register/producer/steps/ImportOpener.jsx (same reads).
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ImageSquare } from "@phosphor-icons/react";
import { PLACES, suggestFromPlaces, togglePlace } from "@/lib/presence-flow";
import { linkKind, suggestFromLink } from "@/lib/presence-prefill";
import { readShot, readSite } from "@/lib/presence-read";
import FeatureTip from "@/components/join/FeatureTip";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import ToggleChips from "@/components/ui/ToggleChips";

const ACCEPT = "image/jpeg,image/png,image/webp";

/**
 * @typedef {{ places: string[], url: string, owner: boolean, name: string, shot: File | null,
 *   suggested: Record<string, string>, origin: Record<string, "site" | "shot">, failed: "site" | "shot" | null }} Start
 *   `origin`: the suggestions that were read, by question; the rest come from what she told us.
 */

/**
 * What was read wins over what the places imply, except that a WhatsApp link
 * on her site does not undo «customers order on Wolt».
 * @param {string[]} places @param {Record<string, string>} found @param {"site" | "shot" | null} by
 * @param {ReturnType<typeof linkKind>} [kind]
 */
function merge(places, found, by, kind) {
  const told = suggestFromPlaces(places);
  // The link she gave as her website is another site's page: ask her.
  if (kind === "other" || kind === "ordering") delete told.website;
  const read = { ...found };
  if (told.ordering === "online" && read.ordering === "whatsapp") delete read.ordering;
  const origin = by ? Object.fromEntries(Object.keys(read).map((id) => [id, by])) : {};
  return { suggested: { ...told, ...read }, origin };
}

/** @param {{ file: File | null, onPick: (file: File) => void }} props */
function ShotPicker({ file, onPick }) {
  const t = useTranslations("presence_check.shot");
  const tip = useTranslations("whats_this");
  const ref = useRef(/** @type {HTMLInputElement | null} */ (null));
  return (
    <div className="space-y-2">
      <div className="relative text-sm">
        <span className="font-medium" id="presence-shot-label">{t("label")}</span>
        <FeatureTip label={tip("trigger")} text={t("hint")} describedBy="presence-shot-label" glyph="i" />
      </div>
      <input
        ref={ref} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="presence-shot-file"
        onChange={(e) => { const picked = e.target.files?.[0]; e.target.value = ""; if (picked) onPick(picked); }}
      />
      <Button
        type="button" variant="outlined" leadingIcon={<ImageSquare size={18} aria-hidden="true" />}
        aria-describedby="presence-shot-label" onClick={() => ref.current?.click()} data-testid="presence-shot"
      >
        {file ? t("replace") : t("cta")}
      </Button>
      {file && <p className="text-sm text-fg-muted" role="status" data-testid="presence-shot-name">{t("picked")}</p>}
    </div>
  );
}

/**
 * @param {{ last: Start | null, quiet: boolean, onStart: (start: Start) => void }} props
 *   `quiet`: a check can be continued, so that button is the main one.
 *   `last`: the previous start, so Back to this screen keeps what she gave
 *   and a second start does not read the same site or image again.
 */
export default function PresenceOpening({ last, quiet, onStart }) {
  const t = useTranslations("presence_check");
  const [places, setPlaces] = useState(/** @type {string[]} */ (last?.places ?? []));
  const [url, setUrl] = useState(last?.url ?? "");
  const [shot, setShot] = useState(/** @type {File | null} */ (last?.shot ?? null));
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
  const asksShot = !asksSite && places.some((p) => p === "social" || p === "whatsapp" || p === "ordering");
  const link = asksSite ? url.trim() : "";
  const kind = linkKind(link);
  const image = asksShot ? shot : null;
  const reads = kind === "site" ? "site" : image ? "shot" : null;

  const change = () => { setOwner(false); setError(""); };
  /** @param {string} place */
  const toggle = (place) => {
    const next = togglePlace(places, place);
    // The box says «my website» or «my price list»: a tick for one is not a tick for the other.
    if (next.includes("site") !== asksSite) change();
    setPlaces(next);
  };

  /** @returns {Promise<{ found: Record<string, string>, name: string } | null>} */
  const read = async () => {
    if (reads === "site") {
      const site = await readSite(link);
      return site && { found: site.suggested, name: site.name };
    }
    const found = image && await readShot(image);
    return found && { found, name: "" };
  };

  const start = async () => {
    // MEH-3457: nothing is read until she ticked that it is hers.
    if (reads && !owner) {
      setError(t("owner_required"));
      ownerBox.current?.querySelector("input")?.focus();
      return undefined;
    }
    // A continued check has no image to read again, but keeps what it marked.
    if (last && !last.failed && last.places.join() === places.join() && last.url === link && last.shot === image) return onStart(last);
    const base = { places, url: link, owner, shot: image, name: "" };
    if (!reads) {
      const unread = Boolean(link) && !kind;
      return onStart({ ...base, ...merge(places, suggestFromLink(link), null, kind), failed: unread ? "site" : null });
    }
    setBusy(true);
    const result = await read();
    // Before the check: a page left with a link is hidden, not removed, and Back shows it again.
    setBusy(false);
    if (!alive.current) return undefined;
    return onStart({ ...base, name: result?.name ?? "", ...merge(places, result?.found ?? {}, reads), failed: result ? null : reads });
  };

  return (
    <form
      className="mx-auto max-w-md space-y-5 text-start" data-testid="presence-opening" noValidate
      onSubmit={(e) => { e.preventDefault(); if (!busy) start(); }}
    >
      <div>
        <p id="presence-where" className="font-semibold">{t("where.title")}</p>
        <p id="presence-where-hint" className="mb-3 text-sm text-fg-muted">{t("where.hint")}</p>
        <ToggleChips
          labelledBy="presence-where" describedBy="presence-where-hint" value={places} testIdPrefix="presence-place" busy={busy}
          options={PLACES.map((p) => ({ value: p, label: t(`where.a.${p}`) }))} onToggle={(p) => { if (!busy) toggle(p); }}
        />
      </div>
      {asksSite && (
        <Input
          type="url" inputMode="url" dir="ltr" name="website" autoComplete="url" spellCheck={false}
          label={t("link.label")} helperText={t("link.hint")} placeholder="www.example.co.il"
          value={url} onChange={(e) => { setUrl(e.target.value); change(); }} className="text-base" data-testid="presence-url"
        />
      )}
      {asksShot && <ShotPicker file={shot} onPick={(file) => { setShot(file); change(); }} />}
      {reads && (
        <div ref={ownerBox}>
          <Checkbox
            className="flex items-start gap-2 text-sm" boxClassName="mt-0.5" checked={owner}
            onChange={(e) => { setOwner(e.target.checked); setError(""); }} data-testid="presence-owner"
            aria-invalid={Boolean(error)} aria-describedby={error ? "presence-owner-error" : undefined}
          >
            {reads === "site" ? t("link.owner") : t("shot.owner")}
          </Checkbox>
        </div>
      )}
      {error && <InlineMessage size="sm" id="presence-owner-error" data-testid="presence-link-error">{error}</InlineMessage>}
      <div className="text-center">
        <Button type="submit" size="lg" variant={quiet ? "outlined" : "primary"} loading={busy} disabled={busy} data-testid="presence-start">
          {busy ? t(reads === "shot" ? "shot.reading" : "link.scanning") : t("start")}
        </Button>
      </div>
    </form>
  );
}
