// @ts-check
"use client";

/**
 * Module:   PresenceMapsSearch
 * Purpose:  Beside a question about Google Maps in the presence check
 *           (MEH-4407, Sapir 23/12): type the business's name and open it on
 *           Google Maps in a new tab, to answer from what is there and not
 *           from memory. A plain link: no Google key, no cost.
 * Does NOT: call Google or our server, or keep the name anywhere. An empty
 *           field opens Google Maps itself.
 * Related:  lib/nav-links.js (builds the link) · components/join/PresenceLookup.jsx (the box).
 */

import { useTranslations } from "next-intl";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { addressNavLinks } from "@/lib/nav-links";
import PresenceLookup from "@/components/join/PresenceLookup";

const MAPS_HOME = "https://www.google.com/maps";

/** @param {{ name: string, onName: (name: string) => void }} props */
export default function PresenceMapsSearch({ name, onName }) {
  const t = useTranslations("presence_check.maps_search");
  const href = addressNavLinks(name)?.google ?? MAPS_HOME;
  return (
    <PresenceLookup
      label={t("label")} cta={t("cta")} icon={<MagnifyingGlass size={18} aria-hidden="true" />}
      href={href} value={name} onValue={onName}
      testIds={{ box: "presence-maps-search", field: "presence-maps-name", open: "presence-maps-open" }}
    />
  );
}
