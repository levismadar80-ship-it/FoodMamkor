// @ts-check
/**
 * ConfirmUpgradedStep — one frame of the business registration wizard.
 * MEH-3294: moved verbatim out of RegisterProducerClient.jsx; every value it
 * reads from the wizard arrives as a prop of the same name. State lives in
 * RegisterProducerClient.jsx — this file holds no hooks.
 */
import { ShareNetwork } from "@phosphor-icons/react";
import DoneMessage from "@/components/ui/DoneMessage";
import { uiNames } from "@/components/ui/UiNames";

/** @param {Record<string, any>} props */
export default function ConfirmUpgradedStep({ isOrganizer, router, shareRegisterInvite, t, whatsappSent }) {
  const next = isOrganizer ? "next_organizer" : "next";
  return (
    <DoneMessage
      heading="step"
      testId="register-success-pending"
      title={t("auth.register.producer.success.title")}
      body={t("auth.register.producer.success.body")}
      // MEH-2136: the dashboard button is the only filled one, and the share
      // comes after it.
      primary={{
        label: t("auth.register.producer.success.cta"),
        onClick: () => router.push("/producer/dashboard"),
        testId: "register-success-dashboard-cta",
      }}
      // MEH-2827 PR 8: the phone's own share sheet, not WhatsApp only.
      // The message's link goes as `url`, the rest as text.
      secondary={{
        label: (
          <>
            <ShareNetwork size={20} aria-hidden="true" />
            {t("auth.register.producer.success.share_cta")}
          </>
        ),
        onClick: shareRegisterInvite,
        testId: "register-success-share",
      }}
    >
      <p className="text-text leading-relaxed">{uiNames(t(`auth.register.producer.success.${next}`))}</p>
      {!whatsappSent && (
        <p role="status" className="text-sm text-fg-muted">
          {t("auth.register.producer.success.whatsapp_warning")}
        </p>
      )}
      <div className="grid gap-2">
        <p className="text-sm text-fg-muted leading-relaxed">{uiNames(t("auth.register.producer.success.tier_trust"))}</p>
        {/* MEH-132: S7 06A founder sign-off */}
        <p className="font-headline-md text-text">{t("auth.register.producer.success.signature")}</p>
      </div>
    </DoneMessage>
  );
}
