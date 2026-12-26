// @ts-check
"use client";

/**
 * Module:   lib/use-badge-code-label
 * Purpose:  One label for every badge code an owner may request and an admin
 *           may approve: a kashrut code («מהדרין») or a certificate code
 *           («אורגני בתעודה»), in the words the public page uses.
 * Does NOT: decide which badges a page shows (lib/badges.js) or own the
 *           kashrut code list (components/KashrutBadgeStrip.jsx CODE_TO_KEY).
 * Related:  backend/app/services/trust_tier.py CERT_BADGE_CODES, held equal by
 *           __tests__/BadgeCodeRegistrySync.test.js.
 * History:  MEH-4159 chunk B: the admin queue printed «organic-certified».
 */

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { CODE_TO_KEY } from "@/components/KashrutBadgeStrip";
import { SUPERVISOR_CODES } from "@/lib/filter-taxonomy";
import SERVER from "@/lib/server-constants.json";

/** Certificate code (server) → its key in lib/badges.js and `badges.*`. */
export const CERT_CODE_TO_KEY = {
  "organic-certified": "cert_organic",
  "olive-oil-lab": "cert_olive_oil_lab",
  "olive-oil-board": "cert_olive_oil_board",
};

export const KASHRUT_CODES = Object.keys(CODE_TO_KEY);
export const CERT_CODES = Object.keys(CERT_CODE_TO_KEY);
/** MEH-4467 «מי משגיח»: the body whose name is typed, and the whole pick list. */
export const OTHER_SUPERVISOR = SERVER.other_supervisor;
export const MAX_SUPERVISOR_NAME = SERVER.max_supervisor_name;
export const SUPERVISOR_REQUEST_CODES = [...SUPERVISOR_CODES, OTHER_SUPERVISOR];

/** @param {string} code */
export const isSupervisorCode = (code) => SUPERVISOR_REQUEST_CODES.includes(code);

/**
 * An unknown code comes back as it is; a typed body reads by its typed name.
 * @returns {(code: string, typedName?: string | null) => string}
 */
export function useBadgeCodeLabel() {
  const tKashrut = useTranslations("kashrut.badges");
  const tBadges = useTranslations("badges");
  const tSupervisors = useTranslations("kashrut.supervisors");
  return useCallback(
    (code, typedName) => {
      if (isSupervisorCode(code)) return typedName || tSupervisors(code);
      const kashrut = /** @type {Record<string, string>} */ (CODE_TO_KEY)[code];
      if (kashrut) return tKashrut(`${kashrut}.label`);
      const cert = /** @type {Record<string, string>} */ (CERT_CODE_TO_KEY)[code];
      return cert ? tBadges(`${cert}.label`) : code;
    },
    [tKashrut, tBadges, tSupervisors],
  );
}
