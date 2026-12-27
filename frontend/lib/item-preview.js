// @ts-check
"use client";

/**
 * Module:   item-preview
 * Purpose:  Is this event / workshop page open as its OWNER'S preview? Asked
 *           with ?preview=1 and confirmed by who is signed in, so a preview
 *           link that reached a customer stays an ordinary page she can sign
 *           up on.
 * Does NOT: decide who may read the item (the server does), or what a
 *           preview switches off (each usePreviewMode consumer does).
 * Related:  lib/preview-mode.js, lib/owner-preview.js (the server half),
 *           components/RegistrationCta.jsx, app/[locale]/events/[id] and
 *           experiences/[id].
 * History:  MEH-4316 (creation, 26/12/2026).
 */

import { useOptionalAuth } from "@/lib/auth-context";
import { useUrlSearch } from "@/lib/use-client-store";

/**
 * @param {(user: { id?: string, producer_id?: string | null }) => boolean} owns
 * @returns {{ preview: boolean, inert: boolean }}
 *   preview: the owner or an admin, for the banner. inert: also while the
 *   account is still loading, so an owner never meets a live form.
 */
export function useItemPreview(owns) {
  // Not useSearchParams, which could take the event out of the first HTML (MEH-3199).
  const wanted = new URLSearchParams(useUrlSearch()).get("preview") === "1";
  const auth = useOptionalAuth();
  if (!wanted || !auth) return { preview: false, inert: false };
  if (auth.loading) return { preview: false, inert: true };
  const { user } = auth;
  const preview = Boolean(user && (user.role === "admin" || owns(user)));
  return { preview, inert: preview };
}
