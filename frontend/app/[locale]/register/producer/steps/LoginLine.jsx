// @ts-check
/**
 * Module:   LoginLine
 * Purpose:  «כבר יש חשבון? כניסה לחשבון» under the sign-up opener and the
 *           account step. On a phone the header «כניסה» is hidden and
 *           BottomNav is off on register routes, so this is the only way in.
 * Does NOT: decide when it shows (RegisterProducerClient.jsx does).
 * Related:  the same words and destination as /register (RegisterClient.jsx).
 * History:  MEH-3816 (design sweep #59) · MEH-4590 (also on the opener).
 */
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { FORM_PATH } from "../openerStart";

/** @param {{ formShown: boolean, routeIsOrganizer: boolean, routePath: string }} props */
export default function LoginLine({ formShown, routeIsOrganizer, routePath }) {
  const t = useTranslations("auth.register.consumer");
  // Signing in brings her back to the screen she left.
  const back = formShown && !routeIsOrganizer ? FORM_PATH : routePath;
  return (
    <p className="mt-6 text-center text-sm text-fg-muted" data-testid="register-producer-login">
      {t("have_account")}{" "}
      <Link
        href={`/login?redirect=${encodeURIComponent(back)}`}
        data-testid="register-producer-login-link"
        className="inline-flex items-center min-h-touch md:min-h-8 text-primary underline underline-offset-4 hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {t("login_link")}
      </Link>
    </p>
  );
}
