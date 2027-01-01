"""MEH-4466: the two emails a business gets about its group buy link to the
group's own card in the dashboard (codes, how much to prepare), not to the
public page a buyer sees. Buyer emails keep the public page."""

from unittest import mock

import pytest

from app.services import group_buy_notifications as gbn

GB_ID = "5b0c1c2e-4d4a-4b8e-9a51-2f0c2d6a7e11"
OWNER_LINK = f"/producer/dashboard/group-buys?gb={GB_ID}"
PUBLIC_LINK = f"/group-buys/{GB_ID}"


def _capture() -> tuple[dict[str, str], object]:
    sent: dict[str, str] = {}

    def _send(to, subject, body, html=None, test_cause=False, kind=None, about=None):  # noqa: ANN001, ANN202, ARG001
        sent.update(to=to, body=body)

    return sent, _send


@pytest.mark.parametrize(
    "send",
    [
        lambda: gbn.notify_producer_funded("owner@test.com", "רכש קמח", 7, GB_ID),
        lambda: gbn.notify_producer_late_joiner("owner@test.com", "רכש קמח", 8, 12, GB_ID),
    ],
    ids=["funded", "late_joiner"],
)
def test_owner_email_links_to_the_dashboard_card(send) -> None:  # noqa: ANN001
    sent, fake = _capture()
    with mock.patch.object(gbn, "send_email", fake):
        send()
    assert OWNER_LINK in sent["body"]
    assert PUBLIC_LINK not in sent["body"]
    assert "קודי האיסוף" in sent["body"]


def test_a_buyer_email_keeps_the_public_page() -> None:
    sent, fake = _capture()
    with mock.patch.object(gbn, "send_email", fake):
        gbn.notify_participant_funded("buyer@test.com", "רכש קמח", "עסק", GB_ID, "f-1")
    assert PUBLIC_LINK in sent["body"]
    assert OWNER_LINK not in sent["body"]
