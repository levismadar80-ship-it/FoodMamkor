// @ts-check
/**
 * Module:   InsightBar
 * Purpose:  One counted line of an insights card: a name, its number, and a bar
 *           as long as its share of the longest line. Traffic sources and the AI
 *           assistants each drew it.
 * History:  MEH-4821 (creation, 2/1/2027).
 */
import { useLocale } from "next-intl";
import ProgressBar from "@/components/ui/ProgressBar";

const MIN_SHARE = 0.04; // a bar for one visit is still seen

/** @param {{ name: import("react").ReactNode, count: number, max: number }} props */
export default function InsightBar({ name, count, max }) {
  const locale = useLocale();
  return (
    <>
      <div className="flex items-baseline justify-between gap-3 text-sm text-text">
        <span dir="auto">{name}</span>
        <span className="tabular-nums font-semibold">{new Intl.NumberFormat(locale).format(count)}</span>
      </div>
      <ProgressBar className="mt-1" share={Math.max(MIN_SHARE, count / max)} />
    </>
  );
}
