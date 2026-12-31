// @ts-check
"use client";

/**
 * Module:   admin/approvals/ItemBody
 * Purpose:  What she reads before she decides, one layout for each kind, and
 *           the few fields she fills on the item itself: a certificate's date,
 *           the name on a stamp, which sheet products go up.
 * Does NOT: decide or send (ItemScreen.jsx, decisions.js).
 * Related:  backend/app/schemas/admin_approvals.py (the shapes);
 *           components/admin/KashrutCertReading.jsx, NameTakenBy.jsx (shared
 *           with the queue pages).
 * History:  MEH-2359 (creation; the layout Sapir approved 30/12/2026).
 */
import { useLocale, useTranslations } from "next-intl";
import KashrutCertReading from "@/components/admin/KashrutCertReading";
import NameTakenBy from "@/components/admin/NameTakenBy";
import Card from "@/components/ui/Card";
import Checkbox from "@/components/ui/Checkbox";
import DateField from "@/components/ui/DateField";
import ExternalLink from "@/components/ui/ExternalLink";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import Link from "@/components/ui/Link";
import { youtubeEmbedSrc } from "@/components/VideoChip";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { formatEventDate } from "@/lib/format-date";
import { israelToday } from "@/lib/israel-date";
import { reportCategoryKey } from "@/lib/report-categories";
import SHARED from "@/lib/server-form-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";
import { useBadgeCodeLabel, isSupervisorCode } from "@/lib/use-badge-code-label";
import { useNow } from "@/lib/use-israel-today";
import { formatPrice } from "@/lib/utils";
import { pickedOf, supervisorOf } from "./decisions";

/** @typedef {import("./decisions").ApprovalItem} ApprovalItem */
/** @typedef {import("./decisions").Draft} Draft */
/** @typedef {{ item: ApprovalItem, draft: Draft, setDraft: (part: Draft) => void }} PartProps */

const DAY_MS = 86_400_000;
const CERT_MAX_DAYS = 400; // KASHRUT_EXPIRY_MAX_DAYS on the server
const LINK = "tap-area text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current";
/** @type {Intl.DateTimeFormatOptions} */
const SENT_AT = { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" };

/** A label over what it names. @param {{ label: string, big?: boolean, children: import("react").ReactNode }} props */
function Fact({ label, big = false, children }) {
  return (
    <div>
      <p className="text-sm text-fg-muted">{label}</p>
      <div className={`[overflow-wrap:anywhere] whitespace-pre-line ${big ? "text-xl font-bold" : ""}`}>{children}</div>
    </div>
  );
}

/** The pictures she must read, each one opening at full size.
 * @param {{ images: string[] }} props */
function Pictures({ images }) {
  const t = useTranslations("admin.approvals");
  if (images.length === 0) return null;
  const [first, ...more] = images;
  /** @param {string} url @param {number} width @param {string} look @param {number} n */
  const picture = (url, width, look, n) => (
    <ExternalLink key={url} href={url} newTab className="block rounded-md focus-ring" aria-label={t("open_picture", { n })}>
      {/* eslint-disable-next-line @next/next/no-img-element -- shown whole, at whatever shape it was sent */}
      <img src={optimizeCloudinary(url, { width })} alt="" className={`rounded-md bg-background-alt object-contain ${look}`} />
    </ExternalLink>
  );
  return (
    <div className="space-y-2" data-testid="approval-pictures">
      {picture(first, 1200, "w-full h-[min(22rem,55dvh)]", 1)}
      {more.length > 0 && (
        <div className="flex gap-2 overflow-x-auto">
          {more.map((url, i) => <div key={url} className="shrink-0">{picture(url, 320, "w-20 h-20", i + 2)}</div>)}
        </div>
      )}
    </div>
  );
}

/** @param {PartProps} props */
function ReportPart({ item }) {
  const t = useTranslations("admin.approvals");
  const tAll = useTranslations();
  const locale = useLocale();
  const report = /** @type {NonNullable<ApprovalItem["report"]>} */ (item.report);
  return (
    <>
      {report.target_kind !== "business" && (
        <Fact label={t(`about.${report.target_kind}`)} big>
          {report.target_title ?? tAll("admin.reports.item_deleted")}
        </Fact>
      )}
      <ul className="divide-y divide-border">
        {report.lines.map((line) => (
          <li key={line.id} className="py-3 first:pt-0 last:pb-0">
            <p className="text-sm text-fg-muted">
              {line.guest ? tAll("admin.reports.from_guest") : t("from_customer")}
              {" · "}
              {formatEventDate(line.created_at, locale, SENT_AT)}
            </p>
            {line.category && <p className="font-medium">{tAll(reportCategoryKey(line.category))}</p>}
            <p className="[overflow-wrap:anywhere] whitespace-pre-line">{line.reason}</p>
          </li>
        ))}
      </ul>
      {report.target_path && <Link href={report.target_path} target="_blank" className={LINK}>{t("open_on_site")}</Link>}
      {!report.take_down && <p className="text-sm text-fg-muted">{t("take_down_by_hand")}</p>}
    </>
  );
}

/** @param {PartProps} props */
function BusinessPart({ item }) {
  const t = useTranslations("admin.approvals");
  const tMissing = useTranslations("dashboard.producer.draft.missing");
  const about = /** @type {NonNullable<ApprovalItem["new_business"]>} */ (item.new_business);
  const missing = about.missing ?? [];
  const sameAs = about.same_as ?? [];
  return (
    <>
      {about.resubmitted && <p className="font-medium">{t("resubmitted")}</p>}
      <Fact label={t("what_they_make")}>{about.description || t("nothing_written")}</Fact>
      {(about.categories ?? []).length > 0 && <Fact label={t("categories")}>{about.categories?.join(", ")}</Fact>}
      <Fact label={t("on_the_page")}>
        {t("pictures", { count: item.images?.length ?? 0 })}
        {", "}
        {t("products", { count: about.products ?? 0 })}
        {about.phone && <>{", "}<bdi dir="ltr">{about.phone}</bdi></>}
      </Fact>
      {missing.length > 0 && (
        <Fact label={t("missing")}>
          <ul className="list-disc ps-5">
            {missing.map((code) => <li key={code}>{tMissing.has(code) ? tMissing(code) : code}</li>)}
          </ul>
        </Fact>
      )}
      {sameAs.length > 0 && (
        <Fact label={t("same_as")}>
          <ul>
            {sameAs.map((b) => (
              <li key={b.id}><Link href={`/admin/producers/${b.id}/edit`} target="_blank" className={LINK}>{b.name}</Link></li>
            ))}
          </ul>
        </Fact>
      )}
      <Link href={`/admin/producers/${item.id}/edit`} target="_blank" className={LINK}>{t("open_page")}</Link>
      {about.blocked && <InlineMessage variant="box" className="rounded-md p-3" data-testid="approval-blocked">{about.blocked}</InlineMessage>}
    </>
  );
}

/** @param {PartProps} props */
function NamePart({ item }) {
  const t = useTranslations("admin.approvals");
  const name = /** @type {NonNullable<ApprovalItem["name"]>} */ (item.name);
  return (
    <>
      <Fact label={t("name_now")}>{name.current}</Fact>
      <Fact label={t("name_new")} big>{name.requested}</Fact>
      {name.note && <Fact label={t("name_note")}>{name.note}</Fact>}
      <NameTakenBy businesses={/** @type {any} */ (name.taken_by)} />
    </>
  );
}

/** @param {PartProps} props */
function CertificatePart({ item, draft, setDraft }) {
  const t = useTranslations("admin.approvals");
  const tk = useTranslations("admin.kashrut");
  const labelOf = useBadgeCodeLabel();
  const now = useNow().getTime();
  const cert = /** @type {NonNullable<ApprovalItem["certificate"]>} */ (item.certificate);
  return (
    <>
      <Fact label={t("badge")} big>{labelOf(cert.badge_code, cert.supervisor_name)}</Fact>
      {!cert.cert_url && <p>{tk("no_cert")}</p>}
      <KashrutCertReading
        producerId={item.business?.id ?? ""}
        certUrl={cert.cert_url}
        onExpiry={(iso) => {
          if (draft.expiresOn !== undefined) return false;
          setDraft({ expiresOn: iso });
          return true;
        }}
      />
      <div>
        <label htmlFor="approval-expires-on" className="block text-sm font-medium mb-1.5">{tk("approve_modal.date_label")}</label>
        <DateField
          id="approval-expires-on"
          size="sm"
          required
          min={israelToday(new Date(now + DAY_MS))}
          max={israelToday(new Date(now + CERT_MAX_DAYS * DAY_MS))}
          value={draft.expiresOn ?? ""}
          onChange={(expiresOn) => setDraft({ expiresOn })}
        />
      </div>
      {isSupervisorCode(cert.badge_code) && <p className="text-sm text-fg-muted">{tk("approve_modal.supervisor_hint")}</p>}
      {cert.badge_code === "olive-oil-lab" && <p className="text-sm text-fg-muted">{tk("approve_modal.lab_hint")}</p>}
    </>
  );
}

/** @param {PartProps} props */
function StampPart({ item, draft, setDraft }) {
  const t = useTranslations("admin.approvals");
  return (
    <>
      <Fact label={t("product")} big>{item.stamp?.product_name}</Fact>
      <Input
        label={t("stamp_supervisor")}
        value={supervisorOf(item, draft)}
        {...serverTextLimit(SHARED.field_max.ProductCreate.packaging_supervisor)}
        onChange={(/** @type {any} */ e) => setDraft({ supervisor: e.target.value })}
      />
    </>
  );
}

/** @param {PartProps} props */
function SheetPart({ item, draft, setDraft }) {
  const products = item.sheet ?? [];
  const picked = pickedOf(item, draft);
  return (
    <ul className="divide-y divide-border">
      {products.map((p) => (
        <li key={p.id}>
          <Checkbox
            className="flex w-full items-start gap-3 py-2.5"
            boxClassName="mt-0.5"
            checked={picked.includes(p.id)}
            onChange={(/** @type {any} */ e) => setDraft({
              picked: e.target.checked ? [...picked, p.id] : picked.filter((id) => id !== p.id),
            })}
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="font-medium">{p.name}</span>
              {p.price != null && <span className="text-fg-muted"> · {formatPrice(p.price, { unit: p.price_unit })}</span>}
              {p.description && <span className="block text-sm text-fg-muted">{p.description}</span>}
            </span>
          </Checkbox>
        </li>
      ))}
    </ul>
  );
}

/** @param {PartProps} props */
function ContentPart({ item }) {
  const content = item.content;
  return (
    <>
      {/* With no business behind it, the title is already the page's heading. */}
      {item.business && <p className="text-xl font-bold [overflow-wrap:anywhere]">{content?.title}</p>}
      {content?.sections?.map((text) => (
        <p key={text} className="[overflow-wrap:anywhere] whitespace-pre-line">{text}</p>
      ))}
    </>
  );
}

/** @param {PartProps} props */
function VideoPart({ item }) {
  const t = useTranslations("admin.videos");
  const video = /** @type {NonNullable<ApprovalItem["video"]>} */ (item.video);
  return (
    <>
      {video.plays_in_page ? (
        <div className="aspect-video w-full bg-black rounded-md overflow-hidden">
          <iframe
            src={youtubeEmbedSrc(video.id, { autoplay: false })}
            title={t("player_title", { name: item.business?.name ?? "" })}
            className="w-full h-full"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        </div>
      ) : (
        <ExternalLink href={video.url} newTab dir="ltr" className={`${LINK} [overflow-wrap:anywhere]`}>{video.url}</ExternalLink>
      )}
      <ul className="text-sm list-disc ps-5 space-y-0.5">
        <li>{t("check_owner")}</li>
        <li>{t("check_people")}</li>
        <li>{t("check_plays")}</li>
      </ul>
    </>
  );
}

/** @param {PartProps} props */
function CategoryPart({ item }) {
  const t = useTranslations("admin.approvals");
  const asked = /** @type {NonNullable<ApprovalItem["category"]>} */ (item.category);
  return (
    <>
      {/* With no business behind it, the category is already the page's heading. */}
      {item.business && <Fact label={t("category_asked")} big>{asked.requested}</Fact>}
      {asked.request_ids.length > 1 && <p>{t("category_asked_by", { count: asked.request_ids.length })}</p>}
      {(asked.examples ?? []).length > 0 && <Fact label={t("category_examples")}>{asked.examples?.join("\n")}</Fact>}
    </>
  );
}

/** @type {Record<ApprovalItem["kind"], ((props: PartProps) => import("react").ReactNode) | null>} */
const PART = {
  report: ReportPart,
  business: BusinessPart,
  name: NamePart,
  certificate: CertificatePart,
  stamp: StampPart,
  sheet: SheetPart,
  recipe: ContentPart,
  experience: ContentPart,
  video: VideoPart,
  praise: null, // the picture is all of it
  category: CategoryPart,
};

/** @param {PartProps} props */
export default function ItemBody({ item, draft, setDraft }) {
  const Part = PART[item.kind];
  // A new business is judged by what it makes; the rest by the picture itself.
  const wordsFirst = item.kind === "business";
  return (
    <Card as="section" padding="lg" className="space-y-4" data-testid="approval-body">
      {!wordsFirst && <Pictures images={item.images ?? []} />}
      {Part && <Part item={item} draft={draft} setDraft={setDraft} />}
      {wordsFirst && <Pictures images={item.images ?? []} />}
    </Card>
  );
}
