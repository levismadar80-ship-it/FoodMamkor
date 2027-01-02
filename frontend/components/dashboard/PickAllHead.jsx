// @ts-check
/**
 * Module:   PickAllHead
 * Purpose:  The top line of a bar that changes many rows at once: how many are
 *           picked, and «pick all» / «clear». Orders and products share it.
 * History:  MEH-4821 (creation, 2/1/2027).
 */
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";

/** @param {{ count: string, allOn: boolean, onPress: () => void, countTestId: string, testId: string }} props */
export default function PickAllHead({ count, allOn, onPress, countTestId, testId }) {
  const tOrganize = useTranslations("settings.products.organize");
  const tPay = useTranslations("dashboard.producer.payment_info");
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-text" aria-live="polite" data-testid={countTestId}>{count}</p>
      <Button size="sm" variant="text" onClick={onPress} data-testid={testId}>
        {allOn ? tOrganize("clear_selection") : tPay("select_all")}
      </Button>
    </div>
  );
}
