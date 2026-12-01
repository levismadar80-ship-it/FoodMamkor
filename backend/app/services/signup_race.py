"""
Module:   signup_race
Purpose:  Commit a brand-new signup, and tell the caller when a parallel
          signup with the same email committed first, so both signup routes
          answer with the same anti-enumeration ack instead of a 500.
Touches:  The caller's DB session: commit, or rollback on the lost race.
Does NOT: decide what to answer — routers/auth.py `register` and
          routers/auth_register_producer.py `register_producer` return
          their own RegisterAck. Does not send the duplicate-attempt email:
          the rival signup already mailed the address it registered.
Related:  backend/app/models/models.py `User.email` (unique=True), the
          constraint that a lost race hits.
History:  MEH-4104 (creation).
"""

import logging

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import User

logger = logging.getLogger(__name__)


def commit_new_signup(db: Session, email: str) -> bool:
    """Commit the pending signup rows. False = another signup took the email.

    On a lost race everything the route added in this transaction (the user,
    and on the business route the flushed producer, its categories and the
    lead status) is rolled back, so no ownerless business is left behind.
    An IntegrityError that is NOT about this email is re-raised: the route
    must not tell someone "check your inbox" for an account that was never
    created.
    """
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        # MEH-4104: re-read after the rollback. Only a row that now owns the
        # email proves the failure was the race and not another constraint.
        if db.query(User.id).filter(User.email == email).first() is None:
            raise
        logger.info("signup lost a same-email race; answering with the ack")
        return False
    return True
