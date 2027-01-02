// @ts-check
"use client";

/**
 * Module:   GroupBuyPhoneTicket
 * Purpose:  The phone's one card of a group buy: how far it got, until when,
 *           the price, and a way to the join form or the reason there is none.
 *           From lg the join card beside the page says all of it.
 * Does NOT: decide who may join or send the join (GroupBuyDetailClient.jsx), or
 *           draw the title and the business (business/EntityHead.jsx).
 * Related:  components/business/EntityTicket.jsx (the card) ·
 *           components/group-buy/GroupBuyJoinAction.jsx (the bar, which waits
 *           for this card's button through `buttonRef`).
 * History:  MEH-4821 (creation).
 */
import { useLocale, useTranslations } from "next-intl";
import { CalendarBlank, UsersThree } from "@phosphor-icons/react";

import EntityTicket, { TicketFact, TicketFacts, TicketNotices, TicketStub } from "@/components/business/EntityTicket";
import Button from "@/components/ui/Button";
import DotFacts from "@/components/ui/DotFacts";
import OffNotice from "@/components/ui/OffNotice";
import { isDefaultLocale } from "@/i18n/languages";
import { formatGroupBuyDeadline } from "@/lib/group-buy-deadline";
import { formatPrice } from "@/lib/utils";

/** The group was cancelled, and the way to the business. @param {{ gb: any, testId: string }} props */
export function GroupBuyOffNotice({ gb, testId }) {
  const t = useTranslations("group_buys.detail");
  const tCommon = useTranslations("common");
  return (
    <OffNotice
      data-testid={testId}
      href={gb.producer_id ? `/producer/${gb.producer_id}` : null}
      linkLabel={gb.producer_name ? tCommon("owner_page", { name: gb.producer_name }) : ""}
    >
      {t("cancelled")}
    </OffNotice>
  );
}

/** «לק"ג, במקום …», the regular price, under the price. @param {{ gb: any, discount: number }} props */
function PriceNote({ gb, discount }) {
  const t = useTranslations("group_buys.detail");
  const tTicket = useTranslations("ticket");
  const locale = useLocale();
  // «ל-» joins a Hebrew word only; «500 גרם» keeps the form with a slash.
  const unitIsWord = /^[א-ת]/.test(gb.unit ?? "") || !isDefaultLocale(locale);
  const unit = gb.unit && (unitIsWord ? tTicket("per_unit", { unit: gb.unit }) : t("unit_suffix", { unit: gb.unit }));
  const instead = discount > 0 && tTicket("instead_of", { price: formatPrice(gb.price_per_unit_regular) });
  return <>{unit}{unit && instead && ", "}{instead}</>;
}

/**
 * @param {{
 *   gb: any,
 *   headline: string,
 *   spots: string | null,
 *   status: string | null,
 *   discount: number,
 *   joinable: boolean,
 *   canJoin: boolean,
 *   buttonRef: import("react").RefObject<HTMLDivElement | null>,
 *   onJoin: () => void,
 * }} props
 *   headline  how far the group got
 *   status    why there is no button
 */
export default function GroupBuyPhoneTicket({ gb, headline, spots, status, discount, joinable, canJoin, buttonRef, onJoin }) {
  const t = useTranslations("group_buys.detail");
  const tTicket = useTranslations("ticket");
  const locale = useLocale();
  const cancelled = gb.status === "cancelled";
  const date = formatGroupBuyDeadline(gb.deadline, locale, "long");
  return (
    <EntityTicket testId="group-buy-ticket" className="lg:hidden">
      {cancelled && <TicketNotices><GroupBuyOffNotice gb={gb} testId="group-buy-ticket-off" /></TicketNotices>}
      <TicketFacts>
        {!cancelled && (
          <TicketFact icon={UsersThree} testId="group-buy-ticket-progress"><b className="font-semibold">{headline}</b></TicketFact>
        )}
        <TicketFact icon={CalendarBlank}>
          <DotFacts as="div" facts={[joinable ? tTicket("until", { date }) : t("deadline_prefix", { date }), spots]} />
        </TicketFact>
      </TicketFacts>
      <TicketStub
        price={formatPrice(gb.price_per_unit_group)}
        note={<PriceNote gb={gb} discount={discount} />}
        status={status}
        action={canJoin && (
          <div ref={buttonRef}>
            <Button onClick={onJoin} variant="primary" size="lg" className="w-full" data-testid="group-buy-ticket-join">{tTicket("join")}</Button>
          </div>
        )}
      />
    </EntityTicket>
  );
}
