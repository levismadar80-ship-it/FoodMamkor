// @ts-check
"use client";
/**
 * Module:   McpGuide
 * Purpose:  The two cards of /mcp: «מה רוצים לעשות?» (search / order / run a
 *           business) and «איך מחברים» (pick an assistant, then numbered
 *           steps with one address). The pick decides which address and which
 *           steps show.
 *           Every panel, address and step is in the server HTML, hidden by a
 *           class: /mcp is the public documentation URL of the Claude and
 *           ChatGPT directories, and a reader without JavaScript gets it all
 *           (the <noscript> style shows the parts, each under its name).
 *           /mcp#customers and /mcp#business (the footer, the FAQ, /join)
 *           open «להזמין» and «לנהל עסק».
 * Does NOT: hold words or addresses (app/[locale]/mcp/page.js passes both),
 *           or decide who may connect (lib/ai-assistants.js).
 * Related:  lib/mcp-goal-inline.js (the anchor's goal before hydration),
 *           components/mcp/InstallLinks.jsx, components/mcp/ServerUrl.jsx,
 *           ui/PillTabs, ui/PillChoice; __tests__/McpGuide.test.jsx.
 * History:  Refs MEH-2827 (creation, 23/12/2026: one goal at a time instead
 *           of nine sections; 5,410px → about 1,500px on a phone).
 */
import { useLayoutEffect, useState } from "react";
import PillTabs, { pillPanelId, pillTabId } from "@/components/ui/PillTabs";
import { surfaceLook } from "@/components/ui/surface-look";
import PillChoice from "@/components/ui/PillChoice";
import SectionHeading from "@/components/ui/SectionHeading";
import { OpenAssistant } from "@/components/mcp/InstallLinks";
import { GOAL_OF_HASH, MCP_GOAL_ATTR, MCP_GOAL_CSS } from "@/lib/mcp-goal-inline";

/** @typedef {import("@/lib/mcp-goal-inline").Goal} Goal */
/** @type {Goal[]} */
const GOALS = ["search", "order", "manage"];
const OTHER = "other";
const CARD = `${surfaceLook("white", "card")} relative p-5 md:p-7`;
// The number is a CSS counter: a hidden step is not counted, so what shows is
// always 1, 2, 3.
const STEP =
  "relative ps-10 [counter-increment:step] before:content-[counter(step)] before:absolute before:start-0 before:top-0 before:grid before:place-items-center before:w-7 before:h-7 before:rounded-full before:bg-background-alt before:text-sm before:font-semibold group-data-[plain]/steps:ps-0 group-data-[plain]/steps:before:hidden";

/** A name shown only without JavaScript, above a part a pick would open.
 * @param {{ children: import("react").ReactNode }} props */
const NoScriptName = ({ children }) => (
  <noscript>
    <strong className="block mb-1">{children}</strong>
  </noscript>
);

/** Follows the address bar's hash, and links to this page that only change it
 * (Next's router fires no hashchange for those). A layout effect, so a visit
 * from another page never paints «search» first. Next keeps a left page and
 * its state (cacheComponents) and runs this again on return, so each visit
 * starts from its own address. @param {(goal: Goal | null) => void} open */
function useGoalFromHash(open) {
  useLayoutEffect(() => {
    /** No hash is search; an anchor of another part leaves the pick alone.
     * @param {string} hash */
    const follow = (hash) => {
      const goal = GOAL_OF_HASH.get(hash) ?? null;
      if (goal || !hash) open(goal);
    };
    const onHash = () => follow(window.location.hash);
    /** @param {MouseEvent} event */
    const onClick = (event) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (link instanceof HTMLAnchorElement && link.pathname === window.location.pathname) follow(link.hash);
    };
    open(GOAL_OF_HASH.get(window.location.hash) ?? null);
    // The pick holds from here on; the inline script's mark has done its work.
    document.documentElement.removeAttribute(MCP_GOAL_ATTR);
    window.addEventListener("hashchange", onHash);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("click", onClick);
    };
  }, [open]);
}

/**
 * @typedef {import("react").ReactNode} Node
 * @param {{
 *   labels: { goals: Record<Goal, string>, goalTitle: string, connectTitle: string, other: string, copy: Node, newWindow: string },
 *   panels: Record<Goal, Node>,
 *   addresses: Record<Goal, { url: string, box: Node }>,
 *   assistants: { name: string, href?: string, openLabel?: Node, before?: Node, paste: Node, signedIn?: Node, prefill?: Record<Goal, string>, fallback?: Node }[],
 *   otherApp: Node,
 *   signIn: Node,
 * }} props
 *   assistants: `before` is a step of its own ahead of the paste step;
 *   `signedIn` is a step of its own after it, only for the goals that sign in;
 *   `prefill` is a link per goal that fills the address in, and `fallback` says
 *   what to do when it does not open;
 *   `href` adds the button that copies the address and opens that screen.
 */
export default function McpGuide({ labels, panels, addresses, assistants, otherApp, signIn }) {
  const [chosen, setChosen] = useState(/** @type {Goal | null} */ (null));
  const goal = chosen ?? "search";
  const [app, setApp] = useState(assistants[0].name);
  useGoalFromHash(setChosen);
  // «אחר» connects to the public search only: signing in to order or to run a
  // business works from the listed assistants (the backend's allowlist).
  const picked = goal !== "search" && app === OTHER ? assistants[0].name : app;
  // An assistant with a filled-in link needs no copying (PREFILL_LINK).
  const prefilled = Boolean(assistants.find((a) => a.name === picked)?.prefill);
  // A lone step carries no number.
  const plain = picked === OTHER || (prefilled && goal === "search");
  /** @param {boolean} on @param {string} [cls] */
  const part = (on, cls = "") => ({ "data-mcp-part": "", className: `${cls} ${on ? "" : "hidden"}`.trim() });
  const apps = assistants.map(({ name }) => ({ value: name, label: name }));
  if (goal === "search") apps.push({ value: OTHER, label: labels.other });

  const fallback = assistants.find((a) => a.name === picked)?.fallback;
  // One copy on the page: in the copy step, or under the button that fills it in.
  const addressOfGoal = GOALS.map((value) => (
    <div key={value} data-mcp-goal={value} {...part(value === goal)}>
      <NoScriptName>{labels.goals[value]}</NoScriptName>
      {addresses[value].box}
    </div>
  ));

  return (
    <div className="space-y-4" data-mcp-guide={chosen ? "picked" : "fresh"}>
      <style>{MCP_GOAL_CSS}</style>
      <noscript>
        <style>{"[data-mcp-part]{display:revert!important}[data-mcp-pick]{display:none}"}</style>
      </noscript>
      <section className={CARD}>
        <span id="customers" aria-hidden="true" className="absolute top-0 scroll-mt-24" />
        <span id="business" aria-hidden="true" className="absolute top-0 scroll-mt-24" />
        <SectionHeading size="content" className="mb-3">
          {labels.goalTitle}
        </SectionHeading>
        <div data-mcp-pick="">
          <PillTabs
            idPrefix="mcp"
            label={labels.goalTitle}
            tabs={GOALS.map((value) => ({ value, label: labels.goals[value] }))}
            value={goal}
            onChange={(value) => setChosen(/** @type {Goal} */ (value))}
            className="mb-4 [&>button]:flex-1"
          />
        </div>
        {GOALS.map((value) => (
          <div
            key={value}
            data-mcp-goal={value}
            role="tabpanel"
            id={pillPanelId("mcp", value)}
            aria-labelledby={pillTabId("mcp", value)}
            {...part(value === goal, "text-text/90 leading-relaxed")}
          >
            <NoScriptName>{labels.goals[value]}</NoScriptName>
            {panels[value]}
          </div>
        ))}
      </section>

      <section id="connect" className={`${CARD} scroll-mt-24`}>
        <SectionHeading size="content" className="mb-3">
          {labels.connectTitle}
        </SectionHeading>
        <div data-mcp-pick="" className="mb-5">
          <PillChoice label={labels.connectTitle} hideLabel layout="tiles" options={apps} value={picked} onChange={setApp} testId="mcp-assistant" />
        </div>
        {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari/VoiceOver drops an unstyled list's role */}
        <ol
          role="list" // list-none drops the list in Safari + VoiceOver
          data-testid="mcp-steps"
          data-plain={plain ? "" : undefined}
          className="group/steps list-none space-y-4 leading-relaxed text-text/90 [counter-reset:step]"
        >
          <li {...part(!prefilled, STEP)}>
            <p className="mb-2">{labels.copy}</p>
            {!prefilled && addressOfGoal}
          </li>
          {assistants.flatMap((a) => [
            a.before && (
              <li key={`${a.name}-before`} {...part(a.name === picked, STEP)}>
                <NoScriptName>{a.name}</NoScriptName>
                {a.before}
              </li>
            ),
            <li key={a.name} {...part(a.name === picked, STEP)}>
              <NoScriptName>{a.name}</NoScriptName>
              {a.href && (
                <OpenAssistant
                  name={a.name}
                  href={a.prefill ? a.prefill[goal] : a.href}
                  url={addresses[goal].url}
                  label={a.openLabel}
                  newWindow={labels.newWindow}
                />
              )}
              <p>{a.paste}</p>
            </li>,
            // No data-mcp-goal: the pre-hydration mark would show it for every assistant.
            a.signedIn && (
              <li key={`${a.name}-signed-in`} {...part(a.name === picked && goal !== "search", STEP)}>
                <NoScriptName>{a.name}</NoScriptName>
                {a.signedIn}
              </li>
            ),
          ])}
          <li {...part(picked === OTHER)}>
            <NoScriptName>{labels.other}</NoScriptName>
            {otherApp}
          </li>
          <li data-mcp-goal="order manage" {...part(goal !== "search", STEP)}>{signIn}</li>
        </ol>
        {prefilled && (
          <div data-testid="mcp-fallback" className="mt-5 border-t border-border pt-4">
            <p className="mb-3 text-sm text-fg-muted">{fallback}</p>
            {addressOfGoal}
          </div>
        )}
      </section>
    </div>
  );
}
