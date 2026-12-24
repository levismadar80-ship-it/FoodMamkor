// @ts-check
/**
 * ConfirmUpgradedStep — one frame of the business registration wizard.
 * MEH-3294: moved verbatim out of RegisterProducerClient.jsx; every value it
 * reads from the wizard arrives as a prop of the same name. State lives in
 * RegisterProducerClient.jsx — this file holds no hooks.
 */
import { ShareNetwork } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";
import DoneMessage from "@/components/ui/DoneMessage";

/** @param {Record<string, any>} props */
export default function ConfirmUpgradedStep({ isOrganizer, router, shareRegisterInvite, t, whatsappSent }) {
  const next = isOrganizer ? "next_organizer" : "next";
  return (
    <div className="grid gap-6" data-testid="register-success-pending">
      {/* MEH-1814: names the state, then what the owner does next.
          MEH-2136: the dashboard button sits directly under the text that
          names the dashboard and is the only filled one; the share comes
          after it, then the signature and the approval line. */}
      <DoneMessage
        heading="step"
        title={t("auth.register.producer.success.title")}
        body={t("auth.register.producer.success.body")}
        primary={{
          label: t("auth.register.producer.success.cta"),
          onClick: () => router.push("/producer/dashboard"),
          testId: "register-success-dashboard-cta",
        }}
      >
        <p className="text-text leading-relaxed">{t(`auth.register.producer.success.${next}`)}</p>
        {!whatsappSent && (
          <p role="status" className="text-sm text-fg-muted">
            {t("auth.register.producer.success.whatsapp_warning")}
          </p>
        )}
      </DoneMessage>
      {/* MEH-2827 PR 8: the phone's own share sheet, not WhatsApp only.
          The message's link goes as `url`, the rest as text. */}
      <Pressable
        type="button"
        onClick={shareRegisterInvite}
        data-testid="register-success-share"
        className="w-full inline-flex min-h-[48px] items-center justify-center gap-2 px-6 rounded-full font-medium border border-border text-text hover:border-primary transition focus-ring"
      >
        <ShareNetwork size={20} aria-hidden="true" />
        {t("auth.register.producer.success.share_cta")}
      </Pressable>
      <div className="grid gap-2 text-start">
        {/* MEH-132: S7 06A founder sign-off */}
        <p className="font-headline-md text-text">{t("auth.register.producer.success.signature")}</p>
        <p className="text-sm text-fg-muted leading-relaxed">{t("auth.register.producer.success.tier_trust")}</p>
      </div>
    </div>
  );
}
