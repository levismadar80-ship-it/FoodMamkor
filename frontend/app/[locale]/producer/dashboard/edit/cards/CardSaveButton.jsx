// @ts-check
"use client";

/**
 * CardSaveButton — the one save button of an owner's edit card (Sapir 23/12/2026).
 *
 * Module:   CardSaveButton
 * Purpose:  «שמירה» → a spinner in the same place → a check and «נשמר», in one
 *           width from start to end.
 * Does NOT: save, or own the timer that takes `saved` back to false: the card
 *           does. `t` is the card's own translator and must hold `save_cta`
 *           and `saving`; `savedText` stands in where it has no `saved`.
 * Related:  components/ui/Button.jsx (`loading`, `saved`, `savedText`).
 */
import Button from "@/components/ui/Button";

/**
 * @param {{
 *   t: (key: string) => string,
 *   saving: boolean,
 *   saved: boolean,
 *   savedText?: string,
 *   [key: string]: any,
 * }} props
 */
export default function CardSaveButton({ t, saving, saved, savedText, ...rest }) {
  return (
    <Button
      variant="primary"
      size="sm"
      loading={saving}
      loadingLabel={t("saving")}
      saved={saved}
      savedText={savedText || t("saved")}
      {...rest}
    >
      {t("save_cta")}
    </Button>
  );
}
