"""
Module:   product_restock (schemas)
Purpose:  The shape the business page reads for «לעדכן אותי».
History:  MEH-4000 follow-up (creation, 29/11/2026)
"""

from uuid import UUID

from pydantic import BaseModel


class MyRestockRequestsOut(BaseModel):
    product_ids: list[UUID]
