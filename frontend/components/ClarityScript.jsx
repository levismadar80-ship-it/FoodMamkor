// @ts-check
"use client";

import { useEffect, useState } from "react";
import Script from "next/script";
import { COOKIE_CONSENT_EVENT, hasFullCookieConsent } from "@/lib/cookie-consent";
import { usePathname } from "next/navigation";

// MEH-2324: /claim/<token> carries a bearer credential in its path, and a
// session recorder keeps the page URL. The claim page swaps the address to
// /claim on mount; Clarity waits for that. MEH-2974: /owner-invite/<token>
// is the same shape and the same risk, so it waits the same way.
// MEH-3896: /c/<code>, the short claim link, is the same credential.
// MEH-4783: /favorites/shared/<token>, the link to someone's saved businesses,
// also encoded in /login?redirect=… when a guest there taps a heart.
// MEH-3975: /verify-email holds the verify token and ?claim=<code> in its
// query; the path is all this sees, so the whole page is off.
// MEH-4232: /order/<id> and /order/handover carry the token after `#`, and a
// recorder keeps the whole address, the hash included.
const CLAIM_TOKEN_PATH = /\/(claim|owner-invite|staff-invite|c|order)\/[^/]|(?:\/|%2F)favorites(?:\/|%2F)shared(?:\/|%2F)|\/verify-email(?:$|[/?])/i;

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
  if (!consented || sawSharedList || CLAIM_TOKEN_PATH.test((pathname || "") + window.location.search)) return null;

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
