// @ts-check
"use client";

/**
 * Module:   use-opportunities-tab
 * Purpose:  Whether «הזדמנויות» is in the phone's bottom bar and the computer's header. It joins once three
 *           businesses have something open and then stays (Sapir 28/12/2026), so
 *           this is not a question about today's supply: the backend remembers.
 * Does NOT: decide where the tab leads (lib/hub-landing.js), nor count anything
 *           (backend/app/services/offer_supply.py).
 * Related:  lib/listing-supply.js getNavSupply (the server's read),
 *           lib/use-main-links.js.
 * History:  MEH-4467 (creation).
 */
import { useEffect, useState } from "react";
import api from "@/lib/api";
import { useServerNavSupply } from "@/lib/nav-supply-context";

/** The server's answer is in the page's HTML. Only a page drawn while the
 *  backend did not answer asks from the browser.
 *  @returns {boolean} */
export function useOpportunitiesTab() {
  const server = useServerNavSupply("opportunitiesTab");
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (server !== null) return undefined;
    let alive = true;
    api.get("/opportunities-tab").then(
      (res) => alive && setAsked(res?.data?.shown === true),
      () => {}, // a missing tab is not an error to show
    );
    return () => {
      alive = false;
    };
  }, [server]);
  return server ?? asked;
}
