// @ts-check
/**
 * MEH-4347: live readout for /dev/viewport. Every value is read on each
 * scroll, resize and visualViewport event, plus 4 times a second, so the
 * panel is current at the moment of a screenshot.
 */
"use client";

import { useEffect, useRef, useState } from "react";
import PageTitle from "@/components/ui/PageTitle";
import { useHeaderDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";

/** @param {Element | null} el */
function rect(el) {
  if (!el) return "—";
  const r = el.getBoundingClientRect();
  return `top ${Math.round(r.top)} · bottom ${Math.round(r.bottom)}`;
}

/** @param {HTMLElement | null} el */
function height(el) {
  return el ? Math.round(el.getBoundingClientRect().height) : 0;
}

/** @param {{ bare?: boolean }} props  bare: panel only, floated over another page */
export default function ViewportProbe({ bare = false }) {
  // Over the home page: the header draws home's bar at «/» only, and without it the
  // home feed swaps in its own row after the first frame (layout shift 0.101).
  useHeaderDiscoveryToolbar(bare ? "/" : "/dev/viewport");
  const svh = useRef(/** @type {HTMLDivElement | null} */ (null));
  const lvh = useRef(/** @type {HTMLDivElement | null} */ (null));
  const dvh = useRef(/** @type {HTMLDivElement | null} */ (null));
  const probe = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [rows, setRows] = useState(/** @type {[string, string][]} */ ([]));

  useEffect(() => {
    const vv = window.visualViewport;
    const read = () => {
      const nav = document.querySelector('[data-testid="bottom-nav"]');
      const shell = nav ? nav.closest(".vv-pin") : null;
      const root = getComputedStyle(document.documentElement);
      setRows([
        ["innerHeight", String(window.innerHeight)],
        ["clientHeight", String(document.documentElement.clientHeight)],
        ["screen.height", String(window.screen.height)],
        ["vv.height", vv ? vv.height.toFixed(1) : "—"],
        ["vv.offsetTop", vv ? vv.offsetTop.toFixed(1) : "—"],
        ["vv.scale", vv ? vv.scale.toFixed(2) : "—"],
        ["svh / lvh / dvh", `${height(svh.current)} / ${height(lvh.current)} / ${height(dvh.current)}`],
        ["probe bottom:0", rect(probe.current)],
        ["nav pill", rect(nav)],
        ["nav shell", rect(shell)],
        ["--vv-shift", root.getPropertyValue("--vv-shift").trim() || "none"],
        ["scrollY", String(Math.round(window.scrollY))],
        ["standalone", String(/** @type {any} */ (window.navigator).standalone === true)],
      ]);
    };
    read();
    const id = setInterval(read, 250);
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    vv?.addEventListener("resize", read);
    vv?.addEventListener("scroll", read);
    return () => {
      clearInterval(id);
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
      vv?.removeEventListener("resize", read);
      vv?.removeEventListener("scroll", read);
    };
  }, []);

  return (
    <div dir="ltr" className={bare ? "" : "px-4 pt-4"}>
      {/* Unit rulers: absolutely placed so they never add scroll. */}
      <div ref={svh} aria-hidden="true" className="pointer-events-none absolute start-0 top-0 w-px h-[100svh]" />
      <div ref={lvh} aria-hidden="true" className="pointer-events-none absolute start-0 top-0 w-px h-[100lvh]" />
      <div ref={dvh} aria-hidden="true" className="pointer-events-none absolute start-0 top-0 w-px h-[100dvh]" />
      {/* Same shape as IosViewportPin's probe, but visible as a red line.
          .vv-pin-exempt: the probe must stay unpinned to read where Safari really puts a bottom:0 layer. */}
      <div ref={probe} aria-hidden="true" className="vv-pin-exempt pointer-events-none fixed bottom-0 inset-x-0 h-[3px] bg-error z-cookie-banner" />

      <div
        data-testid="viewport-readout"
        className={`${bare ? "fixed inset-x-2 pointer-events-none" : "sticky"} top-20 z-cookie-banner min-h-[297px] rounded-lg bg-black/85 p-3 font-mono text-label-sm text-white`}
      >
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <span>{k}</span>
            <span>{v}</span>
          </div>
        ))}
      </div>

      {!bare && (<>
      <PageTitle kind="page" className="mt-4">Viewport readout</PageTitle>
      <p className="mt-4 text-sm">
        Scroll down fast, then up a little, until the bottom bar floats. Take a
        screenshot with the panel and the red line both visible.
      </p>
      {Array.from({ length: 60 }, (_, i) => (
        <p key={i} className="py-6 border-b border-border text-sm">
          row {i + 1}
        </p>
      ))}
      </>)}
    </div>
  );
}
