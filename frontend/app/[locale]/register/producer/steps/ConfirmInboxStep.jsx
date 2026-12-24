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
      // MEH-328: the «if there is no account yet» stays. The screen is the same for
      // an address that already has an account, so it never says which.
      body={t("auth.register.producer.success.inbox_body")}
      // MEH-2920: login does not wait for the email link (auth.py login never
      // reads email_verified), so the screen offers the way that exists. This
      // path holds no token (MEH-328 ack), hence a link to /login that returns
      // to the dashboard — never router.push to a page that would bounce.
      primary={{
        href: `/login?redirect=${encodeURIComponent("/producer/dashboard")}`,
        label: t("auth.register.producer.success.inbox_cta"),
        testId: "register-confirm-dashboard-cta",
      }}
      secondary={{
        label: t("auth.register.producer.success.back_home"),
        onClick: () => router.push("/"),
        testId: "register-confirm-home",
      }}
    >
      {email && <SentAddress email={email} />}
      <div className="grid gap-2">
        {/* MEH-2492: say the next step up front — the link verifies, it does not log in. */}
        <p className="text-text" data-testid="register-confirm-next-step">
          {t("auth.register.producer.success.inbox_next")}
        </p>
        <p className="text-sm text-fg-muted">{t("auth.register.producer.success.inbox_hint")}</p>
        <p className="text-sm text-fg-muted">{t("auth.register.producer.success.tier_trust")}</p>
      </div>
    </DoneMessage>
  );
}
