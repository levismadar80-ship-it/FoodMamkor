// @ts-check
/**
 * Module:   ProducersPageLinks
 * Purpose:  The /producers page links for the server-rendered pages: «previous /
 *           next» under the grid, and the state for a ?page= past the end.
 *           Moved out of ProducersClient.jsx unchanged, to keep that file under
 *           the 1,500-line ratchet (01/12 train).
 */
import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";

export function PageOverflowState() {
  const t = useTranslations("producers.page_overflow");
  return (
    <div className="text-center py-16">
      <p className="text-fg-muted mb-4">{t("message")}</p>
      <Link
        href="/producers"
        className="inline-flex items-center bg-primary text-white px-5 py-2 rounded-full hover:bg-primary-dark transition"
      >
        {t("back_cta")}
      </Link>
    </div>
  );
}

/**
 * @param {{ page: number, totalPages: number }} props
 */
export function ServerPageLinks({ page, totalPages }) {
  const t = useTranslations("producers.pagination");
  if (totalPages <= 1) return null;
  const prev =
    page > 1 ? (page - 1 === 1 ? "/producers" : `/producers?page=${page - 1}`) : null;
  const next = page < totalPages ? `/producers?page=${page + 1}` : null;

  return (
    <nav
      aria-label={t("aria")}
      className="flex items-center justify-center gap-3 mt-8 text-sm"
    >
      {prev ? (
        <Link
          href={prev}
          className="border border-border bg-surface text-text px-4 py-2 rounded-md hover:bg-green-50 transition"
        >
          {t("prev")}
        </Link>
      ) : (
        <span className="border border-border text-fg-muted px-4 py-2 rounded-md opacity-50">
          {t("prev")}
        </span>
      )}
      <span className="text-fg-muted">{t("page_of", { page, totalPages })}</span>
      {next ? (
        <Link
          href={next}
          className="border border-border bg-surface text-text px-4 py-2 rounded-md hover:bg-green-50 transition"
        >
          {t("next")}
        </Link>
      ) : (
        <span className="border border-border text-fg-muted px-4 py-2 rounded-md opacity-50">
          {t("next")}
        </span>
      )}
    </nav>
  );
}
