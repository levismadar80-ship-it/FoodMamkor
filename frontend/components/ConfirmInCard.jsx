// @ts-check
/**
 * Module:   ConfirmInCard
 * Purpose:  The question a card on /settings asks in place before something
 *           that can't be undone: the words, a red button, «ביטול», the error.
 * Does NOT: decide when it is open, or send the request.
 * Related:  components/ConnectedAiAppsCard.jsx · app/[locale]/settings/page.jsx
 * History:  30/12/2026 (creation): both cards held a copy of it (MEH-4467).
 */

import { useTranslations } from "next-intl";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Notice from "@/components/ui/Notice";

/**
 * @param {{ prompt: string, confirmLabel: string, loadingText?: string, loading: boolean, error?: string | null, onConfirm: () => void, onCancel: () => void, className?: string }} props
 */
export default function ConfirmInCard({ prompt, confirmLabel, loadingText, loading, error, onConfirm, onCancel, className }) {
  const tCommon = useTranslations("settings.security.common");
  return (
    <Notice tone="warning" className={className}>
      <div className="space-y-3">
        <p className="text-sm text-text font-medium">{prompt}</p>
        <ActionRow>
          <Button variant="danger" size="sm" onClick={onConfirm} loading={loading} loadingText={loadingText}>
            {confirmLabel}
          </Button>
          <Button variant="outlined" size="sm" onClick={onCancel} disabled={loading}>
            {tCommon("cancel")}
          </Button>
        </ActionRow>
        {error && <InlineMessage size="xs">{error}</InlineMessage>}
      </div>
    </Notice>
  );
}
