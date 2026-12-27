"""
Module:   product_order_late (schemas)
Purpose:  The body of «מתעכבים?»: the new start, an Israel wall-clock hour on
          the order's own day. The end follows: the window keeps its length.
Related:  app/services/product_order_late.py
History:  MEH-4035 (creation)
"""

from datetime import time

from pydantic import BaseModel, ConfigDict


class OrderLateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    starts: time
