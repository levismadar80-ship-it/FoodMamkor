// @ts-check
"use client";

/**
 * Module:   LinkEverywhere
 * Purpose:  MEH-3331 — «קישור אחד לכל מקום»: the places a business puts its
 *           page link once (Instagram bio, Facebook page button, Google
 *           profile, WhatsApp Business profile, and since MEH-2854 its own
 *           website). A checklist: each row is a tick with the place's name, a
 *           quiet copy with that place's own tracked link, and one how-to line. The website row copies the HTML of our
 *           badge (lib/share-post.js badgeSnippet) and shows the badge.
 * Touches:  browser localStorage (`mehamakor.link-everywhere.<producer id>`):
 *           which rows she ticked. A per-device reminder, not a record — a
 *           cleared or blocked storage just shows every row unticked.
 * Does NOT: count the visits (backend share_visits; the «קישורים ששיתפתם» row of TrafficSourcesCard.jsx), or
 *           build the link (lib/share-post.js trackedLink).
 * Related:  components/producer/ShareKitSection.jsx (the only mount point).
 * History:  MEH-3331 (creation); MEH-2854 (website row + badge); MEH-4821
 *           (ten wide buttons became a checklist, Sapir 26/12/2026).
 */

import { useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import useCopied from "@/lib/use-copied";
import { badgeSnippet, SITE_BADGE_PATH, SITE_BADGE_SIZE, trackedLink } from "@/lib/share-post";
import { showToast } from "@/lib/toast";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import Heading from "@/components/ui/Heading";
import CopyLabel from "@/components/ui/CopyLabel";
import { uiNames } from "@/components/ui/UiNames";

/** The places, in the order a business usually fills them. `website` copies
 *  the badge's HTML instead of a bare link (MEH-2854). */
export const LINK_PLACES = ["instagram", "facebook", "google", "whatsapp", "website"];
const COPIED_MS = 2500;

/** @param {string} id */
const storageKey = (id) => `mehamakor.link-everywhere.${id}`;

/** @param {string} id @returns {string[]} */
function readDone(id) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- the screen it feeds renders only after the client has auth, so nothing server-painted changes (measured 0 on the dashboard, MEH-3858)
    const raw = window.localStorage.getItem(storageKey(id));
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((p) => LINK_PLACES.includes(p)) : [];
  } catch {
    // unreadable or garbled list: no place ticked
    return [];
  }
}

/** @param {string} id @param {string[]} done */
function writeDone(id, done) {
  try {
    window.localStorage.setItem(storageKey(id), JSON.stringify(done));
  } catch {
    // Private mode / blocked storage: the tick lasts until reload. Fine.
  }
}

/** @param {{ place: string, slug: string, done: boolean, onToggle: () => void }} props */
function PlaceRow({ place, slug, done, onToggle }) {
  const t = useTranslations("story.canvas.owner.links");
  const tError = useTranslations("error");
  const { copy: copyIt, copied } = useCopied({ ms: COPIED_MS });
  const isSite = place === "website";
  const text = isSite ? badgeSnippet(slug, t("website.badge_alt")) : trackedLink(slug, place);
  const copy = () =>
    copyIt(text).then((ok) => {
      if (!ok) showToast.error(tError("generic"));
    });

  return (
    <li data-testid={`link-place-${place}`} className="py-2 border-b border-border last:border-b-0">
      <div className="flex items-center justify-between gap-2">
        <Checkbox className="min-w-0 flex-1" checked={done} onChange={onToggle} data-testid={`link-done-${place}`}>
          <span className={`font-semibold ${done ? "text-fg-muted" : "text-text"}`}>{t(`${place}.label`)}</span>
        </Checkbox>
        <Button variant="text" size="sm" className="shrink-0" onClick={copy} aria-label={`${t(copied ? "copied" : "copy")}: ${t(`${place}.label`)}`} data-testid={`link-copy-${place}`}>
          <CopyLabel copied={copied} label={t("copy")} copiedLabel={t("copied")} />
        </Button>
      </div>
      <p className="ps-7 text-sm text-fg-muted">{uiNames(t(`${place}.how`))}</p>
      {isSite && (
        <Image src={SITE_BADGE_PATH} alt={t("website.badge_alt")} width={SITE_BADGE_SIZE.width} height={SITE_BADGE_SIZE.height} unoptimized className="ms-7 my-2" data-testid="link-website-badge" />
      )}
    </li>
  );
}

/** @param {{ producer: { id?: string, slug?: string } }} props */
export default function LinkEverywhere({ producer }) {
  const t = useTranslations("story.canvas.owner.links");
  const id = String(producer.id || producer.slug || "");
  // Lazy init, not an effect: the card mounts only after the owner's profile
  // has loaded on the client, so there is no server render to mismatch.
  const [done, setDone] = useState(() => (typeof window === "undefined" ? [] : readDone(id)));

  if (!producer.slug) return null;
  /** @param {string} place */
  const toggle = (place) => {
    const next = done.includes(place) ? done.filter((p) => p !== place) : [...done, place];
    setDone(next);
    writeDone(id, next);
  };

  return (
    <div data-testid="link-everywhere" className="mt-4 pb-5 border-b border-border">
      <Heading level={3} size={4}>{t("title")}</Heading>
      <p className="text-sm text-fg-muted">{t("subtitle")} {t("done_hint")}</p>
      <ul className="mt-2">
        {LINK_PLACES.map((place) => (
          <PlaceRow key={place} place={place} slug={producer.slug || ""} done={done.includes(place)} onToggle={() => toggle(place)} />
        ))}
      </ul>
    </div>
  );
}
