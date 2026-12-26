// @ts-check
/**
 * EmailAddress — an email address as text that breaks before the «@» on a
 * narrow screen, never in the middle of a word (MEH-2109).
 *
 * Module:   EmailAddress
 * Purpose:  The one owner of how an email address wraps. The name and the
 *           «@domain» have a `<wbr>` between them, so a phone that cannot
 *           fit the whole address shows `name` on one line and `@domain` on
 *           the next. A part wider than the whole line (200% text on a phone)
 *           breaks by the site's `overflow-wrap: break-word` rather than
 *           leaving the screen, which nowrap did not (24/12). Plain inline
 *           spans, not inline-block: a link's underline does not reach into
 *           an inline-block. A name with a «-» may also break after it.
 * Does NOT: make a link. The caller wraps it in ExternalLink (`mailto:`) or in
 *           ui/Link (to /contact) and keeps its own classes.
 * Why:      `break-all` split the address anywhere, after its first letter at
 *           390 px (Sapir 22/11 on the sign-up consent line, 11/12 on /mcp).
 *           Each screen had picked its own fix or none.
 *           scripts/checks/text-wrap-guard.sh now fails any `break-all`.
 *           Used where we show OUR mailbox (contact, legal pages, sign-up).
 *           A list of other people's addresses (admin users, staff,
 *           registrations) keeps one text node and `[overflow-wrap:anywhere]`,
 *           which breaks only when the address cannot fit its line.
 * Related:  components/mcp/ServerUrl.jsx (the same idea for a web address) ·
 *           ui/ExternalLink.jsx.
 *
 * @example
 * <ExternalLink href={`mailto:${email}`} dir="ltr"><EmailAddress email={email} /></ExternalLink>
 */
import { Fragment } from "react";

/**
 * Splits at the last «@»: ["name", "@domain"]. No «@» → the whole string.
 * @param {string} email
 * @returns {string[]}
 */
export function emailParts(email) {
  const s = String(email ?? "");
  const at = s.lastIndexOf("@");
  if (at <= 0) return s ? [s] : [];
  return [s.slice(0, at), s.slice(at)];
}

/**
 * @param {{ email: string, className?: string }} props
 */
export default function EmailAddress({ email, className = "" }) {
  const parts = emailParts(email);
  return (
    <bdi dir="ltr" className={className || undefined} data-email-address="">
      {parts.map((part, i) => (
        <Fragment key={`${i}-${part}`}>
          {i > 0 && <wbr />}
          <span>{part}</span>
        </Fragment>
      ))}
    </bdi>
  );
}
