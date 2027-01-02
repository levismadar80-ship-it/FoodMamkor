// @ts-check
"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { BUSINESS_TERMS_PATH } from "@/lib/legal-paths";
import Checkbox from "@/components/ui/Checkbox";
import Box from "@/components/ui/Box";
import Pressable from "@/components/ui/Pressable";
import { NEW_WINDOW_ID } from "@/components/ui/NewWindowHint";

/**
 * Module:   OwnerInviteConsents
 * Purpose:  The consent box and (for a grower line) the farmer declaration,
 *           shared by every way a business takes a page we prepared for it: a
 *           new account (OwnerInviteClient), an account that already exists
 *           (OwnerInviteExistingAccount, MEH-3256 D8) and a draft claim
 *           (claim/ClaimClient).
 * Does NOT: validate or submit — the forms own their own state and requests.
 *           Does not reword the declaration: its full text still comes from
 *           `auth.register.producer.terms.declaration` by KEY, one wording.
 * History:  MEH-3256 (moved out of OwnerInviteClient). MEH-3662: terms and
 *           the licensing declaration became ONE box (Sapir, 21/11). The parent
 *           sends it as both flags, so the server stamps both exactly as
 *           before; the declaration's text sits behind «הצהרת הרישוי», closed
 *           until she opens it, instead of 45 words inside the label. The
 *           farmer line stays its own box: the server records it apart
 *           (MEH-3137).
 */

const LINK_CLASS =
  "text-primary text-link";

/**
 * @param {{
 *   consent: boolean, onConsent: (v: boolean) => void,
 *   farmerRequired: boolean, farmer: boolean, onFarmer: (v: boolean) => void,
 *   testIdPrefix?: string,
 * }} props
 */
export default function OwnerInviteConsents({ testIdPrefix = "owner-invite", ...props }) {
  const tReg = useTranslations("auth.register.producer");
  const [declarationOpen, setDeclarationOpen] = useState(false);
  const declarationId = useId();
  return (
    <>
      <div>
        <Checkbox
          className="flex items-start gap-2 text-sm"
          boxClassName="mt-0.5"
          data-testid={`${testIdPrefix}-consent`}
          checked={props.consent}
          onChange={(e) => props.onConsent(e.target.checked)}
        >
          <span className="isolate leading-relaxed text-fg-muted">
            {tReg.rich("terms.combined", {
              tos: (chunks) => (
                <Link href="/terms" target="_blank" aria-describedby={NEW_WINDOW_ID} className={LINK_CLASS}>{chunks}</Link>
              ),
              // MEH-4815: the business terms, part of /terms.
              btos: (chunks) => (
                <Link href={BUSINESS_TERMS_PATH} target="_blank" aria-describedby={NEW_WINDOW_ID} className={LINK_CLASS}>{chunks}</Link>
              ),
              privacy: (chunks) => (
                <Link href="/privacy" target="_blank" aria-describedby={NEW_WINDOW_ID} className={LINK_CLASS}>{chunks}</Link>
              ),
              // MEH-4467: a line may break before any <button>, so the one-letter
              // «ו» stayed alone at the end of the line above. Kept as one piece.
              together: (chunks) => <span className="whitespace-nowrap">{chunks}</span>,
              // A button inside the label is interactive content, so a click
              // on it opens the text and does not tick the box. Its 44px tap
              // area lies behind the sentence, so the links on the line above
              // keep every tap of their own.
              declaration: (chunks) => (
                <Pressable
                  type="button"
                  aria-expanded={declarationOpen}
                  aria-controls={declarationId}
                  onClick={() => setDeclarationOpen((open) => !open)}
                  data-testid={`${testIdPrefix}-declaration-toggle`}
                  className={`tap-area before:-z-10 ${LINK_CLASS}`}
                >
                  {chunks}
                </Pressable>
              ),
            })}
          </span>
        </Checkbox>
        {/* Always in the DOM so aria-controls resolves; `hidden` while closed. */}
        <Box as="p" tone="cream"
          id={declarationId}
          hidden={!declarationOpen}
          className="text-sm leading-relaxed text-fg-muted mt-2 ms-7 p-3"
          data-testid={`${testIdPrefix}-declaration-text`}
        >
          {tReg("terms.declaration")}
        </Box>
      </div>

      {props.farmerRequired && (
        <Checkbox
          className="flex items-start gap-2 text-sm"
          boxClassName="mt-0.5"
          data-testid={`${testIdPrefix}-farmer`}
          checked={props.farmer}
          onChange={(e) => props.onFarmer(e.target.checked)}
        >
          <span className="leading-relaxed text-fg-muted">{tReg("terms.farmer_declaration")}</span>
        </Checkbox>
      )}
    </>
  );
}
