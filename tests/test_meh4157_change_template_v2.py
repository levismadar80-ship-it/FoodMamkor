"""MEH-4157: a proposed change goes out on product_order_change_v2.

v1 was categorised MARKETING by Meta; v2 (UTILITY) was approved 08/12/2026.
The customer-messages preview reads the same builder, so it shows v2 too.
"""

from app.services import product_order_outbox as outbox
from app.services import whatsapp_templates as wt


def test_change_proposed_sends_the_utility_v2_template():
    template = outbox._buyer_template(  # noqa: SLF001
        "change_proposed", None, "מאפייה", "https://x"  # type: ignore[arg-type]
    )
    assert isinstance(template, wt.ProductOrderChangeV2)
    assert template.name == "product_order_change_v2"
    assert template.meta_category == "UTILITY"
    assert (template.business_name, template.link) == ("מאפייה", "https://x")
