// @ts-check
"use client";

import { serverTextLimit } from "@/lib/server-text-limit";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { showToast } from "@/lib/toast";
import { useMissingFields } from "@/lib/use-missing-fields";
import api from "@/lib/api";
import { refusalText } from "@/lib/errors";
import { humanCheck, robotRefusal, startHumanCheck } from "@/lib/human-check";
import CollectionNotice from "@/components/CollectionNotice";
import ModalSendRow from "@/components/ModalSendRow";
import Input from "@/components/ui/Input";
import Heading from "@/components/ui/Heading";
import Textarea from "@/components/ui/Textarea";
import Dialog from "@/components/ui/Dialog";
import SHARED from "@/lib/server-constants.json";
import RequiredNote from "@/components/ui/RequiredNote";

function countLetters(s) {
  return (s.match(/[א-תa-zA-Z]/g) || []).length;
}

export default function CategoryRequestModal({ open, onClose, producerId }) {
  const t = useTranslations("modals.category_request");
  const tMissing = useTranslations("forms.missing");
  // MEH-1981: notice-at-collection (copy approved verbatim 02/09, rule 22).
  const tNotice = useTranslations("privacy.collection_notice");
  const tPrivacyLink = useTranslations("auth.register.consumer.terms");
  const [name, setName] = useState("");
  const [examples, setExamples] = useState("");
  const [loading, setLoading] = useState(false);

  const missing = useMissingFields([
    { id: "cat-req-name", problem: countLetters(name) < 3 && tMissing("category") },
  ], { open });

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (missing.stop()) return;
    const host = e.currentTarget;
    setLoading(true);
    try {
      await api.post("/category-requests", {
        requested_name: name.trim(),
        examples: examples.trim() || null,
        producer_id: producerId || null,
      }, ...(await humanCheck("category_request", host)));
      showToast.success(t("toasts.success"), { duration: 4000 });
      setName("");
      setExamples("");
      onClose();
    } catch (err) {
      showToast.error(refusalText(err) || robotRefusal(err) || t("toasts.error"));
    } finally {
      setLoading(false);
    }
  };

  // MEH-2039: role="dialog" + aria-modal moved off the full-screen overlay onto
  // the inner panel — with the role on the overlay, the whole page sat inside the
  // dialog boundary. Backdrop click-to-close is unchanged; the
  // `e.target === e.currentTarget` guard still separates backdrop from panel.
  // REUSES: LoginPromptModal.jsx:87 for the role="presentation" wrapper.
  return (
    <Dialog labelledBy="cat-req-title" size="sm" mobileSheet onClose={onClose}>
        <Heading level={2} size={3} id="cat-req-title" className="mb-4">
          {t("title")}
        </Heading>

        <form noValidate onSubmit={handleSubmit} onChange={() => startHumanCheck("category_request")} className="space-y-4">
          <RequiredNote />
          <Input
            size="sm"
            id="cat-req-name"
            error={missing.of("cat-req-name")}
            type="text"
            data-autofocus
            required
            {...serverTextLimit(SHARED.field_max.CategoryRequestCreate.requested_name)}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("name_placeholder")}
            aria-labelledby="cat-req-title"
            helperText={t("name_example")}
            className="text-start"
          />

          <Textarea
            {...serverTextLimit(SHARED.field_max.CategoryRequestCreate.examples)}
            rows={3}
            value={examples}
            onChange={(e) => setExamples(e.target.value)}
            placeholder={t("examples_placeholder")}
            aria-label={t("examples_placeholder")}
            helperText={t("examples_hint")}
            className="text-start resize-none"
          />

          <CollectionNotice
            message={tNotice("category_request")}
            linkLabel={tPrivacyLink("privacy_link")}
            testId="category-request-collection-notice"
          />

          <ModalSendRow t={t} loading={loading} onClose={onClose} />
        </form>
    </Dialog>
  );
}
