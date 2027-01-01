// @ts-check
// MEH-4376: the WhatsApp / Messenger card of a draft-preview link
// (/v/<code>, and the old /draft-preview/<jwt>). The same idea as the /c/
// card (claim-metadata.js, MEH-3403): with a link that still works, the card
// names HER business and shows its main photo, so the owner sees at once that
// the page is hers. Before this it was the generic logo card, and an owner who
// got one on 6/12 did not understand what he had received.
//
// It stays a private page: noindex, nofollow, no referrer, and the code is
// written into no tag (no og:url, no canonical), because the path is the
// credential. A dead link (expired, published, claimed, unknown), a rate
// limit or any backend failure keeps the generic card, with no name.
//
// The fetch is the same GET /producer-preview/<code> the page's client makes
// (DraftPreviewClient), uncached: the payload is one unpublished business's.

import { getTranslations } from "next-intl/server";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { brandNameFor } from "@/lib/constants";
import { siteOgImageUrl } from "@/lib/og-site-image";
import { cloudinaryOnly } from "../../claim/claim-metadata";
import { languageOf } from "@/i18n/languages";

const PREVIEW_TIMEOUT_MS = 3000;
// ProducerClaimPreviewRequest / _draft_from_link cap the token at 2048 too.
const MAX_TOKEN_LENGTH = 2048;

/** @param {string | undefined} token */
async function draftPreview(token) {
  if (!token || token.length > MAX_TOKEN_LENGTH) return null;
  try {
    const res = await serverFetch(
      `${API_URL}/producer-preview/${encodeURIComponent(token)}`,
      { cache: "no-store" },
      { timeoutMs: PREVIEW_TIMEOUT_MS, retries: 0 },
    );
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.name === "string" && data.name.trim() ? data : null;
  } catch {
    // serverFetch reported a failed read; the link preview uses the generic title
    return null;
  }
}

/** First non-blank photo of the page, as the backend's first_image picks it.
 * @param {unknown} images */
function firstImage(images) {
  if (!Array.isArray(images)) return null;
  const url = images.find((src) => typeof src === "string" && src.trim());
  return url ? url.trim() : null;
}

/** @param {Promise<{ locale: string, token?: string }>} params */
export async function draftPreviewMetadata(params) {
  const { locale, token } = await params;
  const t = await getTranslations({ locale, namespace: "seo.draft_preview" });
  const description = t("description");
  const base = {
    title: t("title"),
    description,
    // A private link to an unpublished page: never indexed, never followed,
    // and the address (which IS the token) is never sent as a referrer.
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
  const preview = await draftPreview(token);
  if (!preview) return base;

  // The /c/ card's named title, one string for both links (messages hygiene).
  // It already says «במהמקור», so it skips the brand template.
  const claim = await getTranslations({ locale, namespace: "seo.claim" });
  const title = claim("title_named", { name: preview.name.trim() });
  const image =
    cloudinaryOnly(firstImage(preview.images)) || siteOgImageUrl(locale);
  return {
    ...base,
    title: { absolute: title },
    openGraph: {
      title,
      description,
      images: [{ url: image, width: 1200, height: 630 }],
      type: "website",
      locale: languageOf(locale).ogLocale,
      siteName: brandNameFor(locale),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}
