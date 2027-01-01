// @ts-check
"use client";

/**
 * Module:   admin/ApprovalsStart
 * Purpose:  The two panels of «מה מחכה לטיפול»: how many decisions wait and
 *           which is the most urgent, with «להתחיל»; then one row for each
 *           kind, which starts the same walk with that kind.
 * Touches:  GET /admin/approvals through approvals/use-approvals.js, the same
 *           read as the approvals screen, so the numbers never disagree.
 * Does NOT: call a list it could not read empty (MEH-2096), or hold the walk.
 * Related:  approvals/page.js; queues.js (requests that wait for an answer and
 *           WhatsApp messages that did not arrive are not decisions, so those
 *           rows come from the dashboard).
 * History:  MEH-2359 (creation; Sapir 30/12/2026).
 */
import { useTranslations } from "next-intl";
import {
  Bread, CheckCircle, HourglassSimple, Package, Quotes, Seal, Storefront, Table, Tag, TextAa, Ticket, VideoCamera, Warning,
} from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import { SkeletonTiles } from "@/components/Skeleton";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { buttonLook } from "@/components/ui/button-look";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import { useApprovals } from "./approvals/use-approvals";
import { useApprovalWords } from "./approvals/words";
import { titleOf } from "./approvals/use-approval-queue";
import { QUEUES, queueCount } from "./queues";

/** @type {[import("./approvals/decisions").ApprovalItem["kind"], typeof Warning][]} */
const KINDS = [
  ["report", Warning],
  ["business", Storefront],
  ["name", TextAa],
  ["certificate", Seal],
  ["stamp", Package],
  ["sheet", Table],
  ["recipe", Bread],
  ["experience", Ticket],
  ["video", VideoCamera],
  ["praise", Quotes],
  ["category", Tag],
];
/** What waits but is not a decision: its count is the dashboard's, its row opens its own page. */
const NOT_DECISIONS = QUEUES.filter((q) => ["requests", "whatsapp_failures"].includes(q.key));

/** @param {{ href: string, Icon: typeof Warning, name: string, count: number }} props */
function KindRow({ href, Icon, name, count }) {
  return (
    <li>
      <Link href={href} className="flex items-center justify-between gap-3 min-h-touch text-sm py-2.5 hover:text-primary transition">
        <span className="flex items-center gap-2">
          <Icon size={18} aria-hidden="true" className="text-primary" />
          {name}
        </span>
        <span className="bg-warning-200 text-warning-900 text-compact font-bold px-2 py-0.5 rounded-full leading-none">{count}</span>
      </Link>
    </li>
  );
}

/** @param {{ items: import("./approvals/decisions").ApprovalItem[] }} props */
function StartCard({ items }) {
  const t = useApprovalWords();
  const [first] = items;
  return (
    <section data-testid="admin-home-pending" className={`bg-surface border rounded-lg p-5 ${first ? "border-warning-300" : "border-border"}`}>
      {first ? (
        <>
          <Heading level={2} size={3} className="flex items-center gap-2">
            <HourglassSimple size={20} aria-hidden="true" className="text-warning-700" />
            {t("start.heading", { count: items.length })}
          </Heading>
          <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">
            {t("start.most_urgent", { what: t(`kind.${first.kind}`), name: titleOf(first, t) })}
          </p>
          <Link href="/admin/approvals" className={`${buttonLook("primary", "md")} mt-4 w-full md:w-auto`} data-testid="admin-home-start">
            {t("start.button")}
          </Link>
        </>
      ) : (
        <p className="text-sm text-muted flex items-center gap-2">
          <CheckCircle size={18} weight="fill" aria-hidden="true" className="text-primary" />
          {t("empty_title")}
        </p>
      )}
    </section>
  );
}

/**
 * @param {{ stats: Record<string, unknown>, children?: import("react").ReactNode }} props
 * stats: the dashboard's counts. children: what stands under the panels; drawn
 * once they have their height, so a faster answer below is never pushed down (MEH-4467).
 */
export default function ApprovalsStart({ stats, children }) {
  const t = useTranslations("admin");
  const words = useApprovalWords();
  const { items, error, reload } = useApprovals();
  const others = NOT_DECISIONS.map((q) => ({ ...q, count: queueCount(stats, q) }));
  const unknown = others.some((q) => q.count === null);
  const rows = KINDS.map(([kind, Icon]) => ({ kind, Icon, count: items?.filter((i) => i.kind === kind).length ?? 0 })).filter((r) => r.count > 0);
  if (!items && !error) return <SkeletonTiles count={2} label={t("common.loading")} />;
  return (
    <>
      {items ? <StartCard items={items} /> : <AdminLoadError testId="admin-home-pending-unknown" onRetry={() => reload()} />}
      {/* One row for each kind that waits; a count that could not be read is
          said, never shown as nothing (MEH-2096). */}
      {(rows.length > 0 || others.some((q) => q.count !== 0)) && (
        <Card as="section" padding="lg" data-testid="admin-home-queues">
          <Heading level={2} size={4} className="mb-3">{words("start.by_kind")}</Heading>
          <ul className="divide-y divide-border">
            {rows.map(({ kind, Icon, count }) => (
              <KindRow key={kind} href={`/admin/approvals?kind=${kind}`} Icon={Icon} name={words(`kinds.${kind}`)} count={count} />
            ))}
            {others.map(({ key, href, Icon, count }) =>
              count ? <KindRow key={key} href={href} Icon={Icon} name={t(`layout.nav.${key}`)} count={count} /> : null,
            )}
          </ul>
          {unknown && (
            <p className={`text-sm text-muted ${rows.length > 0 ? "mt-3" : ""}`} data-testid="admin-home-queues-unknown">
              {t("common.error_loading")}
            </p>
          )}
        </Card>
      )}
      {children}
    </>
  );
}
