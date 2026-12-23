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
 * Related:  lib/nav-links.js (builds the link) · components/join/PresenceCheck.jsx.
 */

import { useTranslations } from "next-intl";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { addressNavLinks } from "@/lib/nav-links";
import { buttonLook } from "@/components/ui/Button";
import ExternalLink from "@/components/ui/ExternalLink";
import Input from "@/components/ui/Input";

const MAPS_HOME = "https://www.google.com/maps";

/** @param {{ name: string, onName: (name: string) => void }} props */
export default function PresenceMapsSearch({ name, onName }) {
  const t = useTranslations("presence_check.maps_search");
  const href = addressNavLinks(name)?.google ?? MAPS_HOME;
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); window.open(href, "_blank", "noopener"); }}
      className="mb-6 space-y-3 rounded-lg bg-primary/5 p-4" data-testid="presence-maps-search"
    >
      <Input label={t("label")} value={name} onChange={(e) => onName(e.target.value)} className="text-base" autoComplete="off" data-testid="presence-maps-name" />
      <ExternalLink href={href} newTab className={buttonLook("outlined", "md")} data-testid="presence-maps-open">
        <MagnifyingGlass size={18} aria-hidden="true" />
        {t("cta")}
      </ExternalLink>
    </form>
  );
}
