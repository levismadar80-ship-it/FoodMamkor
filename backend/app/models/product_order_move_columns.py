# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_move_columns
Purpose:  The columns of product_orders that hold a buyer's request to move a
          confirmed order, and the business's answer.
Touches:  nothing: a mixin of ProductOrder, no table of its own.
Does NOT: write them. services/product_order_move_request.py does, and
          services/product_order_moved.py drops them.
Related:  app/models/product_orders.py, which is near the file-size limit.
History:  MEH-4467 (creation).
"""

from sqlalchemy import Column, SmallInteger, String, text

from app.models.utc_datetime import UtcDateTime

PRODUCT_ORDER_CHANGE_ANSWERS = ("accepted", "declined")


class OrderMoveColumns:
    # MEH-4467: the buyer asked, after the confirmation, for another time (in
    # her site's slots) or another address in the same city. While
    # change_asked_at is set the request waits; the order itself has not moved.
    # Written only by services/product_order_move_request.py, and dropped when
    # the order leaves «confirmed» (services/product_order_moved.py::forget).
    asked_slot_start = Column(UtcDateTime, nullable=True)
    asked_slot_end = Column(UtcDateTime, nullable=True)
    asked_address = Column(String(300), nullable=True)
    change_asked_at = Column(UtcDateTime, nullable=True)
    # What the business answered to the last request, one of
    # PRODUCT_ORDER_CHANGE_ANSWERS; NULL = none yet.
    change_answer = Column(String(10), nullable=True)
    change_asks = Column(
        SmallInteger, default=0, nullable=False, server_default=text("0")
    )
