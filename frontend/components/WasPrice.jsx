// @ts-check
/**
 * Module:   WasPrice
 * Purpose:  «במקום X» beside a sale price: the regular price, struck through.
 *           Only the number is struck; «במקום» stays plain, says what it is
 *           when read aloud, and never wraps away from its number.
 * Does NOT: know whether a sale runs (the caller renders it only then).
 * Related:  components/ui/StruckPrice.jsx.
 */
import { useTranslations } from "next-intl";
import StruckPrice from "@/components/ui/StruckPrice";
import { formatAgorot } from "@/lib/money";

/** @param {{ agorot: number, className?: string, testId?: string }} props */
export default function WasPrice({ agorot, className = "", testId }) {
  const t = useTranslations("product_variants");
  return (
    <span className={`whitespace-nowrap text-fg-muted ${className}`} data-testid={testId}>
      {t.rich("instead", {
        price: formatAgorot(agorot) ?? "",
        was: (chunks) => <StruckPrice decorative={false} className="numeric">{chunks}</StruckPrice>,
      })}
    </span>
  );
}
