"""
Module:   _test_order_messages__common
Purpose:  One fixture for the order messages that exist and are switched off
          (MEH-4467): a test that asks for `order_messages_on` sees the site as
          it will be once Sapir turns them on. Every other test sees it as it
          is today.
"""

import pytest

from app.services import product_order_handed_message as handed_message
from app.services import product_order_moved as moved
from app.services import product_order_update_message as update_message


@pytest.fixture
def order_messages_on(monkeypatch):
    monkeypatch.setattr(handed_message, "SHIPPED_MESSAGES_LIVE", True)
    monkeypatch.setattr(handed_message, "REVIEW_WHATSAPP_LIVE", True)
    monkeypatch.setattr(update_message, "ORDER_UPDATES_LIVE", True)
    monkeypatch.setattr(moved, "MOVE_REQUESTS_LIVE", True)
