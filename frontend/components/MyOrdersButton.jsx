// @ts-check
/**
 * Module:   MyOrdersButton
 * Purpose:  The one button that leads to /my-orders: the same words, colour
 *           and size wherever it stands on its own (/help, an order link that
 *           no longer works).
 * Does NOT: replace the link inside a sentence (/help/cancel) or the menu
 *           rows (lib/nav-registry.js), which follow their own list.
 * Related:  components/ui/button-look.js (the look).
 * History:  MEH-4821 (creation, Sapir 1/1/2027: one button across the site).
 */
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { buttonLook } from "@/components/ui/button-look";

/** @param {{ className?: string }} props */
export default function MyOrdersButton({ className = "" }) {
  const t = useTranslations("my_orders");
  return (
    <Link href="/my-orders" className={`${buttonLook("outlined", "md")} ${className}`}>
      {t("title")}
    </Link>
  );
}
