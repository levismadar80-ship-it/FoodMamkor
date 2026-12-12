"""
Module:   product_order_month
Purpose:  How many product orders a business handed over in one Israel
          calendar month, and their value, for the dashboard's «החודש הגיעו
          דרך האתר» line (MEH-3980).
Touches:  product_orders (read only).
Does NOT: write the billable-events ledger or count toward a fee or the
          results threshold. Since MEH-4320 a handover writes its own ledger
          row (billing_ledger.record_product_order_handed), which the
          summary already counts; this adds only the handed orders that have
          no row (handed before MEH-4320), so nothing is counted twice.
          Orders the business entered itself (source "owner") did not come
          through the site and are counted by neither.
Related:  app/services/billing_summary.py (Month) · app/routers/billing.py
          (my_billing_summary merges this in)
History:  MEH-3980 (creation).
"""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import exists, func
from sqlalchemy.orm import Session

from app.models.billing import BillableEvent
from app.models.product_orders import ProductOrder
from app.services.billing_summary import Month


def _utc_naive(moment: datetime) -> datetime:
    """`handed_at` is stored as naive UTC; the month edges are Israel time."""
    return moment.astimezone(timezone.utc).replace(tzinfo=None)


def month_product_orders(
    db: Session, producer_id: UUID, month: Month
) -> dict[str, int]:
    """Handed site orders in the month that the ledger does not hold, and
    their value: the final total, or the estimate when the business never
    set one."""
    count, value = (
        db.query(
            func.count(ProductOrder.id),
            func.coalesce(
                func.sum(
                    func.coalesce(
                        ProductOrder.final_total_agorot,
                        ProductOrder.estimated_total_agorot,
                    )
                ),
                0,
            ),
        )
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.status == "handed",
            ProductOrder.source != "owner",
            # MEH-4320: an order already in the ledger is counted by the summary.
            ~exists().where(
                BillableEvent.kind == "product_order",
                BillableEvent.source_id == ProductOrder.id,
            ),
            ProductOrder.handed_at >= _utc_naive(month.start()),
            ProductOrder.handed_at < _utc_naive(month.next().start()),
        )
        .one()
    )
    return {"product_orders": int(count), "product_orders_value_agorot": int(value)}
