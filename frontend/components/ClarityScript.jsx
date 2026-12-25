// @ts-check
"use client";

import { useEffect, useState } from "react";
import Script from "next/script";
import { COOKIE_CONSENT_EVENT, hasFullCookieConsent } from "@/lib/cookie-consent";
import { usePathname } from "next/navigation";
import { isSecretLink } from "@/lib/secret-link";

// Clarity keeps the page address, so it never loads on a secret link
// (lib/secret-link.js holds the one list, shared with Sentry replay).
export default function ClarityScript({ projectId }) {
  const [consented, setConsented] = useState(false);
  const pathname = usePathname();
  const [sawSharedList, setSawSharedList] = useState(false);

  useEffect(() => {
    const check = () => setConsented(hasFullCookieConsent());
    check();
    window.addEventListener(COOKIE_CONSENT_EVENT, check);
    return () => window.removeEventListener(COOKIE_CONSENT_EVENT, check);
  }, []);

  // This only keeps Clarity from loading on a token path. It cannot unload a
  // Clarity already running in the tab; the emailed link is a fresh page load.
  // A shared list keeps its token in the address, and «back» from a business
  // returns to it, so a tab that opened one stays without Clarity (MEH-4783).
  if (!sawSharedList && (pathname || "").includes("/favorites/shared/")) setSawSharedList(true);
  // `consented` turns true only in the browser, so `window` exists here.
  if (!consented || sawSharedList || isSecretLink((pathname || "") + window.location.search + window.location.hash)) return null;

  return (
    <Script id="ms-clarity" strategy="afterInteractive">
      {`(function(c,l,a,r,i,t,y){
        c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
        t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
        y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
      })(window, document, "clarity", "script", "${projectId}");`}
    </Script>
  );
}
