// @ts-check
import { getTranslations } from "next-intl/server";
import OAuthAuthorizeClient from "./OAuthAuthorizeClient";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// Owner MCP chunk A: the authorization endpoint of our OAuth server
// (backend/app/services/oauth_server.py authorization_server_metadata). Claude
// or ChatGPT opens it with the OAuth query; the owner approves here. Per
// request (never cached): the body reads the query and the signed-in user.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "seo.oauth_authorize" });
  return {
    title: t("title"),
    description: t("description"),
    // An auth screen with a one-time query: never indexed or followed.
    robots: { index: false, follow: false },
  };
}

export default function OAuthAuthorizePage() {
  return <OAuthAuthorizeClient />;
}
