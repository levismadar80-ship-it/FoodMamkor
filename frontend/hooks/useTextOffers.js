// @ts-check
"use client";

/**
 * Module:   useTextOffers
 * Purpose:  The offers under «תיאור העסק» after a save: facts of the text that
 *           belong in a field, one-tap values the assistant read, and, once a
 *           field holds the fact, taking its sentence out of the text
 *           (MEH-2572, Sapir 27/12/2026).
 * Touches:  POST /producers/me/page-fill/read (the model; after a save that
 *           changed the description, silent when it fails) · PUT /producers/me
 *           and /producers/me/locations/{id}, only on the owner's click.
 * Does NOT: hold up a save, or change a field or the text by itself.
 * Placement: called by edit/page.js ABOVE the cards' `fillKey`, so accepting a
 *           value can remount the cards with it while the other offers stay.
 * Related:  lib/text-offers.js (the rules) · components/dashboard/TextOffers.jsx
 *           (the rows) · hooks/useDismissedHints.js (what the server keeps).
 * History:  MEH-2572 (creation)
 */
import { useRef, useState } from "react";
import api from "@/lib/api";
import { ReadMyPageTextProducersMePageFillReadPostResponse as PageFillOut } from "@/lib/generated/api.zod";
import { buildWrites } from "@/lib/page-fill";
import { withSeen } from "@/lib/use-seen";
import { factOffers, movedSentence, valueOffers } from "@/lib/text-offers";

const READ_MIN = 20; // what the read route asks for (PageFillIn.text)

/**
 * @typedef {import("@/lib/page-fill").FillRow} FillRow
 * @typedef {{ kind: "move", code: string, sentence: string }
 *   | { kind: "fact", code: string }
 *   | { kind: "value", code: string, row: FillRow }} Offer
 */

/**
 * @param {any} profile the business as GET /producers/me returns it
 * @param {(onReseed: () => void) => Promise<any>} reload reads the business again; onReseed runs when it remounts the cards
 */
export default function useTextOffers(profile, reload) {
  // Null until the description is saved in this visit: nothing is offered to
  // an owner who only opened the card.
  const [seen, setSeen] = useState(/** @type {string[] | null} */ (null));
  // The draft, not its rows: a field she filled since drops out by itself.
  const [draft, setDraft] = useState(/** @type {any} */ (null));
  const [accepted, setAccepted] = useState(/** @type {FillRow[]} */ ([]));
  const [kept, setKept] = useState(/** @type {string[]} */ ([]));
  const latest = useRef(0);
  // Accepting remounts the cards; the new block takes the keyboard back.
  const refocus = useRef(false);

  const text = String(profile?.description || "");
  const facts = seen ? factOffers(profile) : [];
  const rows = draft ? valueOffers(draft, profile) : [];

  /** @returns {Offer[]} */
  const list = () => {
    if (!seen) return [];
    // Offered before and gone now: the field holds it, so the text can let go.
    const filled = [...seen.filter((code) => !facts.includes(code)), ...accepted.map((r) => r.key)];
    const moves = filled
      .map((code) => ({ code, sentence: movedSentence(text, code, { profile, row: accepted.find((r) => r.key === code) }) }))
      .filter((m) => m.sentence);
    return /** @type {Offer[]} */ ([
      ...moves.map((m) => ({ kind: "move", ...m })),
      ...facts.filter((c) => c === "kashrut").map((code) => ({ kind: "fact", code })),
      ...rows.map((row) => ({ kind: "value", code: row.key, row })),
      ...facts.filter((c) => c !== "kashrut").map((code) => ({ kind: "fact", code })),
    ]).filter((o) => !kept.includes(`${o.kind}:${o.code}`));
  };

  /** @param {any} saved the business as the save returned it */
  const read = async (saved) => {
    const turn = ++latest.current;
    setDraft(null);
    if (String(saved.description || "").trim().length < READ_MIN) return;
    try {
      const res = await api.post("/producers/me/page-fill/read", { text: saved.description });
      const parsed = PageFillOut.safeParse(res.data);
      // A newer save asked again: this answer is about a text that is gone.
      if (parsed.success && turn === latest.current) setDraft(parsed.data.draft);
    } catch {
      // The offers are an extra; the save itself went through.
    }
  };

  return {
    offers: list(),
    /** True once, right after an accept remounted the cards. */
    takeFocus: () => {
      const wanted = refocus.current;
      refocus.current = false;
      return wanted;
    },
    /** After «תיאור העסק» was saved. @param {any} saved @param {boolean} changed the description itself changed */
    onSaved: (saved, changed) => {
      setSeen((before) => [...new Set([...(before ?? []), ...factOffers(saved)])]);
      if (!changed) return;
      setKept([]);
      setAccepted([]);
      read(saved);
    },
    /** Write one value the assistant read into its empty field. @param {FillRow} row */
    accept: async (row) => {
      const { producer, location } = buildWrites([row], profile);
      if (producer) await api.put("/producers/me", withSeen(producer, profile));
      if (location) await api.put(`/producers/me/locations/${location.id}`, { opening_hours: location.opening_hours });
      setAccepted((r) => [...r, row]);
      await reload(() => { refocus.current = true; });
    },
    /** Hide one offer for this visit. @param {Offer} offer */
    keep: (offer) => setKept((k) => [...k, `${offer.kind}:${offer.code}`]),
    /** Show it again. @param {Offer} offer */
    unkeep: (offer) => setKept((k) => k.filter((x) => x !== `${offer.kind}:${offer.code}`)),
  };
}
