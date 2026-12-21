/**
 * Format one he.json message the way the app does (ICU MessageFormat, the
 * same parser next-intl uses), so a test that builds its expected text from
 * the catalog reads plural strings right: «מוצר אחד», «שני מוצרים», «3 מוצרים».
 * A plain `.replace("{count}", "1")` leaves the whole `{count, plural, …}`
 * block in the string.
 *
 *   import { heFmt } from "./helpers/he-format";
 *   heFmt(M.publish, { count: 1 })
 */
import { IntlMessageFormat } from "intl-messageformat";

export function heFmt(message, values = {}, locale = "he") {
  return String(new IntlMessageFormat(message, locale).format(values));
}
