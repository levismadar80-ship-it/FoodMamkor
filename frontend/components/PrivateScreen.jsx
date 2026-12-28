// @ts-check
/**
 * Module:   PrivateScreen
 * Purpose:  Marks a screen that shows people's own details (names, orders,
 *           messages) so the session recorder, Microsoft Clarity, records its
 *           shape and not its words. Clarity's default setting hides numbers
 *           and emails, not names (MEH-4467).
 * Used by:  the owner dashboard's and the admin's layouts, and the personal
 *           routes named in RouteMessagesProvider.jsx PERSONAL_ROUTES.
 *           PrivateScreens.test.js lists the routes that must have it.
 * Does NOT: cover what is drawn outside it, on document.body: ui/Dialog and
 *           the other panels there carry `data-clarity-mask` themselves.
 *
 * `contents`: the wrapper has no box, so no layout changes.
 *
 * @param {{ children: import("react").ReactNode }} props
 */
export default function PrivateScreen({ children }) {
  return <div className="contents" data-clarity-mask="true">{children}</div>;
}
