// @ts-check
"use client";

/**
 * Module:   LinkEverywhere
 * Purpose:  MEH-3331 — «קישור אחד לכל מקום»: the places a business puts its
 *           page link once (Instagram bio, Facebook page button, Google
 *           profile, WhatsApp Business profile, and since MEH-2854 its own
 *           website). Each row: where, one how-to line, a copy button with a
 *           tracked link, and «עשיתי». The website row copies the HTML of our
 *           badge (lib/share-post.js badgeSnippet) and shows the badge.
 * Touches:  browser localStorage (`mehamakor.link-everywhere.<producer id>`):
 *           which rows she ticked. A per-device reminder, not a record — a
 *           cleared or blocked storage just shows every row unticked.
 * Does NOT: count the visits (backend share_visits; the «קישורים ששיתפתם» row of TrafficSourcesCard.jsx), or
 *           build the link (lib/share-post.js trackedLink).
 * Related:  components/producer/ShareKitSection.jsx (the only mount point).
 * History:  MEH-3331 (creation); MEH-2854 (website row + badge).
 */

import { useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react";
import useCopied from "@/lib/use-copied";
import { badgeSnippet, SITE_BADGE_PATH, SITE_BADGE_SIZE, trackedLink } from "@/lib/share-post";
import { showToast } from "@/lib/toast";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import CopyLabel from "@/components/ui/CopyLabel";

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
    <li data-testid={`link-place-${place}`} className="py-3 border-b border-border last:border-b-0">
      <p className={`font-semibold ${done ? "text-fg-muted" : "text-text"}`}>{t(`${place}.label`)}</p>
      <p className="text-sm text-fg-muted">{t(`${place}.how`)}</p>
      {isSite && (
        <Image src={SITE_BADGE_PATH} alt={t("website.badge_alt")} width={SITE_BADGE_SIZE.width} height={SITE_BADGE_SIZE.height} unoptimized className="mt-2" data-testid="link-website-badge" />
      )}
      <ActionRow className="mt-2">
        <Button variant="outlined" size="sm" onClick={copy} data-testid={`link-copy-${place}`}>
          <CopyLabel copied={copied} label={t(isSite ? "website.copy" : "copy")} copiedLabel={t("copied")} />
        </Button>
        <Button
          variant={done ? "secondary" : "text"} // never outlined: copying is the action here, this only marks it done
          size="sm"
          aria-pressed={done}
          leadingIcon={done ? <Check size={16} aria-hidden="true" /> : undefined}
          onClick={onToggle}
          data-testid={`link-done-${place}`}
        >
          {t("done")}
        </Button>
      </ActionRow>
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
      <p className="text-sm text-fg-muted">{t("subtitle")}</p>
      <ul className="mt-2">
        {LINK_PLACES.map((place) => (
          <PlaceRow key={place} place={place} slug={producer.slug || ""} done={done.includes(place)} onToggle={() => toggle(place)} />
        ))}
      </ul>
    </div>
  );
}
