// @ts-check
/**
 * ConfirmInboxStep — one frame of the business registration wizard.
 * MEH-3294: moved verbatim out of RegisterProducerClient.jsx; every value it
 * reads from the wizard arrives as a prop of the same name. State lives in
 * RegisterProducerClient.jsx — this file holds no hooks.
 */
import SentAddress from "@/components/auth/SentAddress";
import DoneMessage from "@/components/ui/DoneMessage";

/** @param {Record<string, any>} props */
export default function ConfirmInboxStep({ email, router, t }) {
  return (
    <DoneMessage
      heading="step"
      testId="register-frame-confirm"
      title={t("auth.register.producer.success.inbox_title")}
      // MEH-328: true of every address (a known one gets a mail too), so the
      // screen never says whether an account exists.
      body={t("auth.register.producer.success.inbox_body")}
      // MEH-2920: login does not wait for the email link (auth.py login never
      // reads email_verified), so the screen offers the way that exists. This
      // path holds no token (MEH-328 ack), hence a link to /login that returns
      // to the dashboard — never router.push to a page that would bounce.
      primary={{
        href: `/login?redirect=${encodeURIComponent("/producer/dashboard")}`,
        label: t("auth.register.producer.success.cta"),
        testId: "register-confirm-dashboard-cta",
      }}
      secondary={{
        label: t("auth.register.producer.success.back_home"),
        onClick: () => router.push("/"),
        testId: "register-confirm-home",
      }}
    >
      <div className="grid gap-2">
        {/* No «תיקון» here: a new business is already saved, and sending the form
            again would open a second one (an address that has an account saves
            nothing, and this screen must not tell the two apart, MEH-328). The line under it says where to fix. */}
        {email && <SentAddress email={email} />}
        <p className="text-sm text-fg-muted">{t("auth.register.producer.success.inbox_hint")}</p>
      </div>
    </DoneMessage>
  );
}
