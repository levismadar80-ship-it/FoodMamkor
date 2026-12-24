// @ts-check
"use client";

/**
 * Module:   PresenceAskChatGpt
 * Purpose:  Beside the ChatGPT question of the presence check (MEH-4407,
 *           Sapir 23/12): opens ChatGPT in a new tab with the question from
 *           the screen, «in my area» replaced by the town she types, so she answers from what it says and
 *           not from memory. A plain link: no key, no cost.
 * Does NOT: put the business's name in the link, or keep the town. With no
 *           town the question says «in my area», and ChatGPT then guesses one
 *           (it assumed Tel Aviv, seen 23/12), hence the field.
 * Note:     ChatGPT sends a `?q=` question by itself (seen 23/12, desktop,
 *           signed out). OpenAI does not document `?q=`; without it the link
 *           still opens ChatGPT.
 * Related:  components/join/PresenceLookup.jsx (the box) · PresenceCheck.jsx.
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ChatCircleText } from "@phosphor-icons/react";
import PresenceLookup from "@/components/join/PresenceLookup";

/** @param {{ type: string }} props the business type she picked, or "other" */
export default function PresenceAskChatGpt({ type }) {
  const t = useTranslations("presence_check");
  const [city, setCity] = useState("");
  const area = city.trim() ? t("q.ai.area.city", { city: city.trim() }) : t("q.ai.area.mine");
  const question = `${t(`q.ai.example.${type}`, { area })}?`;
  return (
    <PresenceLookup
      label={t("ask_ai.label")} cta={t("ask_ai.cta")} icon={<ChatCircleText size={18} aria-hidden="true" />}
      href={`https://chatgpt.com/?q=${encodeURIComponent(question)}`} value={city} onValue={setCity}
      testIds={{ box: "presence-ask-ai", field: "presence-ask-ai-city", open: "presence-ask-ai-open" }}
    />
  );
}
