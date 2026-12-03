"""
Module:   test_meh4254_packaging_stamp
Purpose:  MEH-4254 chunk 1 — products carry the package's kashrut stamp as a
          product fact: the body as printed, the stamp photo, and a review
          status that only admin moves to 'approved'.
Touches:  products (revision e5b7d9f1a3c6).
Cells:    new product → all three NULL · the three statuses store · any
          other status value is refused by the CHECK constraint.
"""

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.models import Product
from conftest import make_producer

BODY = "בד״ץ קהילת חב״ד ליובאוויטש בת חפר"
STAMP = "https://res.cloudinary.com/demo/image/upload/v1/stamp.jpg"


def _product(db, **kw):
    p = Product(producer_id=make_producer(db).id, name="חסה ערבית בשקית", **kw)
    db.add(p)
    db.commit()
    db.refresh(p)
    return p


def test_new_product_has_no_stamp(db):
    p = _product(db)
    assert (
        p.packaging_supervisor,
        p.packaging_stamp_url,
        p.packaging_stamp_status,
    ) == (None, None, None)


@pytest.mark.parametrize("status", ["pending", "approved", "rejected"])
def test_each_review_status_is_stored(db, status):
    p = _product(
        db,
        packaging_supervisor=BODY,
        packaging_stamp_url=STAMP,
        packaging_stamp_status=status,
    )
    assert db.get(Product, p.id).packaging_stamp_status == status
    assert db.get(Product, p.id).packaging_supervisor == BODY


def test_any_other_status_is_refused(db):
    with pytest.raises(IntegrityError, match="products_packaging_stamp_status_check"):
        _product(db, packaging_stamp_status="kosher")
    db.rollback()
