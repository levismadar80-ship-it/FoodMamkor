// @ts-check
/**
 * Module:   AlcoholField
 * Purpose:  «משקה אלכוהולי» in the product form: a switch that is already on
 *           when the name says so, and the owner can correct it. While on, a
 *           checkbox asks if the drink is above 15.5%, because the law has a
 *           different warning for it.
 * Does NOT: ask whether the business may sell alcohol (the admin's licence
 *           switch, components/admin/AdminAlcoholPanel.jsx).
 * Related:  lib/alcohol-name.js · components/public/AlcoholWarning.jsx.
 * History:  MEH-3218 (creation; Sapir 30/12, «מתג שנדלק לבד»).
 */
import { useTranslations } from "next-intl";
import FieldHelpLabel from "@/components/FieldHelpLabel";
import Checkbox from "@/components/ui/Checkbox";
import Switch from "@/components/ui/Switch";
import { alcoholPayload } from "@/lib/alcohol-name";

/** @param {{ idPrefix: string, form: Record<string, any>, set: (patch: Record<string, any>) => void }} props */
export default function AlcoholField({ idPrefix, form, set }) {
  const t = useTranslations("settings.products.form");
  const { contains_alcohol: on, alcohol_strong: strong } = alcoholPayload(form);
  const labelId = `${idPrefix}-alcohol-label`;
  const helpId = `${idPrefix}-alcohol-help`;
  return (
    <div className="space-y-2" data-testid="product-alcohol">
      <div className="flex items-start justify-between gap-3">
        <FieldHelpLabel labelId={labelId} label={t("alcohol_label")} help={t("alcohol_help")} testId="alcohol-help" />
        <Switch checked={on} aria-labelledby={labelId} aria-describedby={helpId} onClick={() => set({ contains_alcohol: !on })} />
      </div>
      <p id={helpId} className="text-xs text-fg-muted">{t("alcohol_helper")}</p>
      {on && (
        <Checkbox className="flex min-h-touch items-center gap-2 text-sm text-text" checked={strong} onChange={(e) => set({ alcohol_strong: e.target.checked })}>
          {t("alcohol_strong_label")}
        </Checkbox>
      )}
    </div>
  );
}
