// @ts-check
/**
 * ExternalLink — a link that leaves the site: another site, mailto:, tel:,
 * a WhatsApp or Waze deep link (MEH-4467 debt sweep).
 *
 * Module:   ExternalLink
 * Purpose:  The one owner of a hand-written `<a>` to somewhere that is not a
 *           page of ours. `newTab` sets `target="_blank"` with
 *           `rel="noopener noreferrer"`, kept with any rel the caller adds
 *           (e.g. nofollow).
 *           A new window is said to a screen reader (ui/NewWindowHint);
 *           `hint={false}` only where the link's own words already say it.
 * Does NOT: style the link — `className` is the caller's, so moving a pill or
 *           a button-looking anchor here changes no pixel. A page of ours is
 *           ui/Link (locale prefix, prefetch); an in-page `#anchor` stays `<a>`.
 * Why:      74 raw anchors each chose their own target/rel; two files had
 *           already grown a private ExternalLink (ReviewEvidence,
 *           GuideHelpLine) — the rule of two moves it to ui/.
 * Related:  ui/Link.jsx · eslint-rules/design-system.mjs (no-html-anchor) ·
 *           scripts/codemods/external-link.mjs.
 *
 * @example
 * <ExternalLink href={`mailto:${email}`}>{email}</ExternalLink>
 * <ExternalLink href={wazeUrl} newTab className="underline">Waze</ExternalLink>
 */

import { withNewWindow } from "./NewWindowHint";

/**
 * @param {{
 *   href?: string,
 *   newTab?: boolean,
 *   hint?: boolean,
 *   rel?: string,
 *   target?: import("react").HTMLAttributeAnchorTarget,
 *   children?: import("react").ReactNode,
 *   [key: string]: unknown,
 * }} props
 */
export default function ExternalLink({ href, newTab = false, hint = true, rel = undefined, target = undefined, children = null, ...rest }) {
  const tokens = new Set(String(rel ?? "").split(/\s+/).filter(Boolean));
  if (newTab) {
    tokens.add("noopener");
    tokens.add("noreferrer");
  }
  const opens = newTab ? "_blank" : target;
  const described = hint && opens === "_blank" ? withNewWindow(rest["aria-describedby"]) : rest["aria-describedby"];
  return (
    // rest first: newTab and rel always win over a stray prop of the same name.
    <a {...rest} aria-describedby={/** @type {string | undefined} */ (described)} href={href} target={opens} rel={tokens.size ? [...tokens].join(" ") : undefined}>
      {children}
    </a>
  );
}
