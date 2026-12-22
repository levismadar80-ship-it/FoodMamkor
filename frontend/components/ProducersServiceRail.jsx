// @ts-check
"use client";
/**
 * Module:   ProducersServiceRail
 * Purpose:  The tail of the /producers filter rail after the categories: the
 *           hairline, the line break, the promoted service trio, the city chip,
 *           the delivery-day chip and «למתי?». On the phone they ride the
 *           scrolling rail as before. From md up, when the header owns the
 *           discovery controls (`desktopInSheet`), none of them is drawn: the
 *           desktop bar is one row (city row · «סינון» · categories), and they
 *           live in the «סינון» panel and the location dialog (MEH-3080,
 *           Sapir 15/12: «שורה אחת, כמו בטלפון»).
 * Does NOT: hold any filter state; ProducersClient passes values and handlers.
 * Related:  components/ProducersClient.jsx · components/FilterSheet.jsx
 */
import ChipScrollRow from "@/components/ChipScrollRow";
import PromotedServiceChips from "@/components/PromotedServiceChips";
import { DeliveryDayRow } from "@/components/DeliveryDayRow";
import OrderDateRow from "@/components/OrderDateRow";

export default function ProducersServiceRail({ desktopInSheet, hasCategories, visibleChipDefs, chips, toggleChip,
  cityRowChips, activeKeys, onChipClick, orderDate, orderDateEpoch, onOrderDate, cityFilter, dayFilters,
  onSelectDay, onClearDays, dayPanelHost }) {
  // `contents` keeps every chip a flex item of the rail (no reorder, VisualOrderGuard).
  const phoneOnly = desktopInSheet ? "contents md:hidden" : "contents";
  return (
    <div className={phoneOnly} data-testid="producers-service-rail">
      {/* MEH-3075: the hairline /map's phone row draws between the categories
          and the service chips (MEH-3062), below lg; at lg+ the line break
          after it starts the service chips' own line. */}
      {hasCategories && <span aria-hidden="true" className="shrink-0 self-stretch my-1.5 w-px bg-border lg:hidden" />}
      {hasCategories && <span aria-hidden="true" className="hidden lg:block lg:basis-full lg:h-0" data-testid="producers-filter-row-break" />}
      {/* MEH-2598 (Sapir 29/10, «אחיד»): the same promoted service trio as
          home and /map. `visibleChipDefs` is the gated list, so on_site
          appears only once the catalog carries it. */}
      <PromotedServiceChips data-chip-gate="prop" chips={visibleChipDefs} chipState={chips} onToggle={toggleChip}
        testIdPrefix="producers-promoted-chip" activeElsewhereClass="hidden md:inline-flex" />
      {/* The city chip keeps ChipScrollRow (roving tab stop, toolbar semantics,
          toggle visuals). -mb-1 cancels that scroller's pb-1. With the header
          connected its city button owns the city, so the chip would name it twice. */}
      {!desktopInSheet && <ChipScrollRow data-chip-gate="none: the chosen city as one chip that opens the city picker, not a filter value"
        variant="toggle" chips={cityRowChips} activeKeys={activeKeys} onChipClick={onChipClick} className="shrink-0 -mb-1" />}
      {!orderDate && <DeliveryDayRow cityActive={cityFilter} daysActive={dayFilters} onSelectDay={onSelectDay}
        onClearDays={onClearDays} inRow panelHost={dayPanelHost} />}
      <OrderDateRow key={orderDateEpoch} value={orderDate} onChange={onOrderDate} />
    </div>
  );
}
