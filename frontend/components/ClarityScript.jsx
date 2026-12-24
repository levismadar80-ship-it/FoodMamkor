// @ts-check
"use client";

import { useEffect, useState } from "react";
import Script from "next/script";
import { COOKIE_CONSENT_EVENT, hasFullCookieConsent } from "@/lib/cookie-consent";
import { usePathname } from "next/navigation";
import { carriesToken } from "@/lib/claim-token";

// MEH-2324: a session recorder keeps the page's address, so Clarity does not
// load while the address holds a credential (`carriesToken`, one list with
// Sentry replay). These pages swap the token out of the address on mount, so
// Clarity only waits for the swap; on any other the token stays in the address
// and in the tab's history, and «back» returns to it.
const SWAPS_ADDRESS = /\/(?:claim|owner-invite|staff-invite|c|verify-email)(?:$|[/?])/i;

const isOrderPage = (/** @type {string | null} */ pathname) => /\/order\//.test(pathname || "");

export default function ClarityScript({ projectId }) {
  const [consented, setConsented] = useState(false);
  const pathname = usePathname();
  const [keepsToken, setKeepsToken] = useState(false);

  useEffect(() => {
    const check = () => setConsented(hasFullCookieConsent());
    check();
    window.addEventListener(COOKIE_CONSENT_EVENT, check);
    return () => window.removeEventListener(COOKIE_CONSENT_EVENT, check);
  }, []);

  // This only keeps Clarity from loading on a token address. It cannot unload a
  // Clarity already running in the tab; the emailed link is a fresh page load.
  // `consented` turns true only in the browser, so `window` exists below it.
  if (!consented) return null;
  const { search, hash } = window.location;
  const address = `${pathname || ""}${search}`;
  const onToken = carriesToken(address + hash);
  // /order/<id> counts only with its `#t=`: her own order, opened from her
  // account, leaves no credential behind.
  const leavesToken = onToken && !SWAPS_ADDRESS.test(pathname || "") && (!isOrderPage(pathname) || carriesToken(`/${hash}`));
  if (leavesToken && !keepsToken) setKeepsToken(true);
  if (keepsToken || onToken) return null;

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
