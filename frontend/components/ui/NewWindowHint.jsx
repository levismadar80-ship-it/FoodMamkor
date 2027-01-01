// @ts-check

/**
 * Module:   NewWindowHint
 * Purpose:  The hidden words «נפתח בחלון חדש», once a page (app/[locale]/layout.js).
 *           A link that opens a new window points at them (aria-describedby), so
 *           a screen reader says them after the link's own words. Nothing shows,
 *           and the link's text and name stay as they are.
 * Does NOT: open the window. ui/Link and ui/ExternalLink point here by
 *           themselves; only a link from i18n/navigation with target="_blank"
 *           writes aria-describedby={NEW_WINDOW_ID}.
 * Related:  __tests__/NewWindowLinksSayIt.test.jsx (a silent link fails).
 * History:  MEH-4821.
 */

import { useTranslations } from "next-intl";

export const NEW_WINDOW_ID = "opens-new-window";

/**
 * The link's own description, if any, and then the new window.
 * @param {unknown} own the caller's aria-describedby
 */
export const withNewWindow = (own) => (own ? `${own} ${NEW_WINDOW_ID}` : NEW_WINDOW_ID);

export default function NewWindowHint() {
  const t = useTranslations("a11y");
  return <span id={NEW_WINDOW_ID} hidden>{t("new_window")}</span>;
}
