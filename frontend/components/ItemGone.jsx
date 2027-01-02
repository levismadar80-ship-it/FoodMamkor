// @ts-check
/**
 * Module:   ItemGone
 * Purpose:  The page of an event or a workshop that is not there any more: the
 *           seed, one sentence, and the way back to the list.
 * Related:  components/ui or lib FailedOrGone (a read that failed offers «again» instead)
 * History:  MEH-4821 (creation, 2/1/2027).
 */
import MarkedText from "@/components/ui/MarkedText";
import SeedMark from "@/components/brand/SeedMark";
import { Link } from "@/i18n/navigation";

/** @param {{ message: string, back: string, href: string }} props */
export default function ItemGone({ message, back, href }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-16 text-center">
      <div className="mb-4 flex justify-center"><SeedMark size={76} /></div>
      <p className="mb-6 text-fg-muted">{message}</p>
      <Link href={href} className="tap-area text-primary hover:underline">
        <MarkedText mark="back">{back}</MarkedText>
      </Link>
    </div>
  );
}
