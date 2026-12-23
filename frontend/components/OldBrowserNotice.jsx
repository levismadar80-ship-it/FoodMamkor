// @ts-check
/**
 * OldBrowserNotice — «the site does not work on this phone», at the top of
 * every page, only where our JavaScript cannot run.
 *
 * Server markup with no handlers: nothing of ours runs in the browser that
 * needs it, so there is no close button and no state. Hidden by
 * app/globals.css unless lib/old-browser-gate-inline.js left the flag on
 * <html>. The text is in every page's HTML, so data-nosnippet keeps it out of
 * search results. The same rules hide the cookie banner there: its buttons do nothing.
 *
 * @param {{ title: string, body: string }} props
 */
export default function OldBrowserNotice({ title, body }) {
  return (
    <div data-old-browser-notice="" data-nosnippet="" className="bg-green-50 text-text border-b border-primary px-4 py-4 text-center">
      <p className="font-semibold text-base">{title}</p>
      <p className="text-sm mt-1 mx-auto max-w-prose leading-relaxed text-balance">{body}</p>
    </div>
  );
}
