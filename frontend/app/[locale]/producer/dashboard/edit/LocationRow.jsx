/**
 * Module:   LocationRow
 * Purpose:  One saved place in the owner's list of places: its name, kind and
 *           town, «ראשי», and the actions (make primary, edit, delete).
 * Does NOT: ask or save anything. LocationsEditor passes the handlers.
 * Related:  ./LocationsEditor.jsx (the only caller).
 * History:  MEH-1421 (creation, inside LocationsEditor); MEH-4467 (own file).
 */
import { useTranslations } from "next-intl";
import { MapPin, Pencil, Star, Trash } from "@phosphor-icons/react";
import { useCityLabel } from "@/lib/place-names-context";
import IconButton from "@/components/ui/IconButton";
import StatePill from "@/components/ui/StatePill";
import TextAction from "@/components/ui/TextAction";

export default function LocationRow({ loc, kindLabel, deleting, onEdit, onDelete, onSetPrimary }) {
  const t = useTranslations("settings.locations");
  const cityLabel = useCityLabel();
  // MEH-2429: at 375 the name, "קבעו כראשי" and two 16px icons shared one
  // line, so names truncated to "איסוף — מרכז ז…" (staging, 27/10). The row
  // now wraps: the text block keeps at least 60% of the row, and the actions
  // drop to their own line when they do not fit. Icon buttons are 44px
  // targets.
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-surface p-3"
      data-testid="location-row"
    >
      <div className="flex min-w-[60%] flex-1 items-center gap-3">
        <MapPin size={18} weight="fill" className="shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="break-words font-medium text-text">
              {loc.label || kindLabel}
            </span>
            {loc.is_primary ? (
              <StatePill tone="success">
                <Star size={12} weight="fill" className="me-0.5" />
                {t("primary_badge")}
              </StatePill>
            ) : null}
          </div>
          <div className="break-words text-xs text-fg-muted">
            {kindLabel}
            {loc.city ? ` · ${cityLabel(loc.city)}` : ""}
          </div>
        </div>
      </div>
      <div className="ms-auto flex shrink-0 items-center" data-testid="location-row-actions">
        {!loc.is_primary ? (
          <TextAction
            type="button"
            onClick={onSetPrimary}
            className="mx-2"
          >
            {t("set_primary_cta")}
          </TextAction>
        ) : null}
        <IconButton
          onClick={onEdit}
          label={t("edit_aria")}
          className="inline-flex min-h-touch min-w-touch items-center justify-center text-fg-muted hover:text-primary"
        >
          <Pencil size={18} />
        </IconButton>
        <IconButton
          onClick={onDelete}
          busy={deleting}
          label={t("delete_aria")}
          className="inline-flex min-h-touch min-w-touch items-center justify-center text-fg-muted hover:text-error disabled:opacity-50"
        >
          <Trash size={18} />
        </IconButton>
      </div>
    </div>
  );
}
