// @ts-check
"use client";

import { useTranslations } from "next-intl";
import { ChatCircleText, WhatsappLogo } from "@phosphor-icons/react";
import { trackChannelClick, trackPrimaryCtaClick } from "@/lib/contact-tracking";
import { businessChatHandoff } from "@/lib/business-chat-handoff";
import AssistantQuestions from "@/components/AssistantQuestions";
import ExternalLink from "@/components/ui/ExternalLink";

/**
 * BusinessChatAfterAnswer — what shows under the latest answer in the
 * business-page chat (MEH-3513).
 *
 * 1. Follow-up questions: the business's suggested questions not yet asked
 *    (Amazon Rufus offers clickable follow-ups after every answer). None left
 *    → nothing.
 * 2. «לשאול את {name} ישירות»: hands the visitor's last question to the
 *    business itself (Yelp, Shopify Inbox). The href comes from the page
 *    (lib/business-chat-handoff.js); the click is tracked like the contact
 *    button (trackPrimaryCtaClick), so it also opens the review gate.
 *
 * On the page of an event, a workshop or an organizer (MEH-4821) the same two,
 * and the link reaches whoever runs it, with the event's name before the
 * question. It is counted like the page's own «שאלה» button.
 *
 * Does NOT: send anything to the API (the follow-up calls `onAsk`, the
 * widget's own send) or decide which channel (the page did).
 */

/**
 * @param {{
 *   business: import("@/lib/business-chat").ChatTarget,
 *   messages: { role: string, content: string }[],
 *   onAsk: (label: string) => void,
 * }} props
 */
export default function BusinessChatAfterAnswer({ business, messages, onAsk }) {
  const t = useTranslations("chat.business");
  const tAny = useTranslations();
  const words = business.kind ? "chat.subject" : "chat.business";
  // Whoever «ask directly» reaches: the business itself, or who runs the event.
  const contact = business.kind ? business.contact : business;
  const about = business.kind && business.kind !== "organizer" ? `${business.name}: ` : "";
  const handoff = business.kind
    ? business.contact
      ? businessChatHandoff(business.contact, {
          greeting: (q) => tAny("whatsapp.question_chips.greeting_template", { name: business.contact?.name ?? "", q: `${about}${q}` }),
          sourceLine: tAny("whatsapp.question_chips.source_line"),
        })
      : null
    : business.handoff;
  const asked = new Set(messages.filter((m) => m.role === "user").map((m) => m.content.trim()));
  const lastQuestion = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  // Exact match on the label the chip sends; a typed paraphrase is not matched.
  const followUps = (business.prompts || [])
    .map((p) => ({ id: p.id, label: tAny(`${words}.prompts.${p.id}`, p.values) }))
    .filter(({ label }) => !asked.has(label.trim()));
  const href = handoff ? handoff.href(lastQuestion) : null;
  if (followUps.length === 0 && !href) return null;
  const HandoffIcon = handoff?.method === "whatsapp" ? WhatsappLogo : ChatCircleText;
  return (
    <div className="flex flex-col gap-2 pt-1" data-testid="business-chat-after-answer">
      <AssistantQuestions onPage aria-label={t("page_title", { name: business.name })} questions={followUps} onAsk={onAsk} />
      {href && (
        <ExternalLink
          href={href}
          // MEH-3513: a new tab only where the contact button opens one
          // (website / social); wa.me, tel and mailto stay in place.
          {...(handoff?.external
            ? {
                target: "_blank",
                hint: false, // the label says it
                rel: handoff.isWebsite ? "noopener" : "noopener noreferrer",
                "aria-label": t("ask_business_aria", { name: contact?.name ?? "" }),
              }
            : {})}
          data-testid="business-chat-handoff"
          onClick={() => (business.kind ? trackChannelClick(contact?.id, handoff?.method) : trackPrimaryCtaClick(business.id, handoff?.method))}
          className="min-h-11 inline-flex items-center gap-1.5 self-start text-xs font-medium text-primary text-link px-1 py-2 focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
        >
          <HandoffIcon size={16} aria-hidden="true" />
          {t("ask_business", { name: contact?.name ?? "" })}
        </ExternalLink>
      )}
    </div>
  );
}
