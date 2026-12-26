// @ts-check
/**
 * Route:    /favorites/shared/<token>
 * Purpose:  What a shared favourites link opens: the businesses its owner has
 *           saved right now, with no sign-in (MEH-4783).
 * Touches:  GET /shared-favorites/<token>, on the server, never cached: a
 *           stopped link must be dead on the next open.
 * Does NOT: say whose list it is (the API does not tell us), or tell a stopped
 *           link from one that never existed. An API failure throws to error.js,
 *           so a hiccup never reads as «the link was stopped».
 * Related:  app/[locale]/favorites/FavoritesShare.jsx (makes and stops it),
 *           lib/claim-token.js (keeps the token out of telemetry)
 * History:  MEH-4783 (creation, 23/12/2026)
 */
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { HeartStraight } from "@phosphor-icons/react/dist/ssr";
import ProducerCard from "@/components/ProducerCard";
import EmptyState from "@/components/ui/EmptyState";
import PageTitle from "@/components/ui/PageTitle";
import { API_URL } from "@/lib/env";
import { buildNoindexPageMetadata } from "@/lib/noindex-page-metadata";
import { ProducersFeedSchema } from "@/lib/schemas";
import { serverFetch } from "@/lib/server-fetch";

// Read per request. The page streams, so a dead link answers 200 with the
// «no longer active» screen, not an HTTP 404; it is noindex either way.
export const instant = false;

// token_urlsafe(16) is 22 characters; anything else is not a link we made.
const TOKEN = /^[\w-]{22}$/;

/** @param {string} token @returns {Promise<any[] | null>} null = no such live link */
async function sharedBusinesses(token) {
  if (!TOKEN.test(token)) return null;
  const res = await serverFetch(`${API_URL}/shared-favorites/${token}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`shared favorites lookup failed: ${res.status}`);
  return ProducersFeedSchema.parse((await res.json())?.businesses);
}

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const meta = await buildNoindexPageMetadata(locale, { namespace: "favorites.shared", path: "/favorites" });
  // The address is the key to the list: it goes in no tag and to no other site.
  return { ...meta, alternates: undefined, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function SharedFavoritesPage({ params }) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  const businesses = await sharedBusinesses(token);
  if (!businesses) notFound();
  const t = await getTranslations({ locale, namespace: "favorites" });
  return (
    <div className="max-w-7xl mx-auto px-4 py-8" data-testid="shared-favorites">
      <PageTitle kind="page" className="mb-2">{t("shared.title")}</PageTitle>
      {businesses.length === 0 ? (
        <EmptyState
          icon={HeartStraight}
          circle
          headingLevel={2}
          title={t("shared.empty_title")}
          description={t("shared.empty_body")}
          ctaLabel={t("empty_cta")}
          ctaHref="/producers"
        />
      ) : (
        <>
          <p className="text-base text-fg-muted mb-6">{t("shared.intro")}</p>
          {/* The cards' names are h3s: the h2 between them and the title. */}
          <h2 className="sr-only">{t("filter_businesses")}</h2>
          <div className="grid grid-cols-2 gap-3 md:gap-6 lg:grid-cols-3 xl:grid-cols-4">
            {businesses.map((producer) => (
              <ProducerCard key={producer.id} producer={producer} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
