# guard-ok: [tool.mypy].files is in pyproject.toml, Sapir's; mypy --strict run by hand
"""
Module:   people_photo_columns
Purpose:  For every column that stores an image: does it show people, or what
          people wrote? Those are kept in our own R2 bucket (people_photos.py);
          the rest stays where it is, each with its reason. The nightly move
          reads this list, so a column added here is also moved.
Touches:  nothing.
Does NOT: list the image columns (image_refs.py does;
          tests/test_meh3247_shared_image_destroy.py fails on one that is there
          and not here, or in both groups here).
Related:  backend/app/services/people_photos_move.py.
History:  MEH-4839 (creation: on 25/12 four such columns were found only after
          the first two had been moved).
"""

from typing import Any, NamedTuple

from sqlalchemy import func, select

from app.models import ProducerReview, ReviewPhoto, User
from app.models.models import Producer, RescueOrder, RescueReview
from app.models.product_orders import ProductOrder
from app.services.people_photos import (
    AVATARS,
    CONSENT,
    ORDERS,
    OWNERS,
    PRAISE,
    REVIEWS,
)


class Source(NamedTuple):
    kind: str
    column: Any
    whose: Any  # whose folder: a person, or the business for its own photos


PEOPLE: tuple[Source, ...] = (
    Source(
        REVIEWS,
        ReviewPhoto.url,
        select(ProducerReview.user_id)
        .where(ProducerReview.id == ReviewPhoto.review_id)
        .scalar_subquery(),
    ),
    Source(AVATARS, User.avatar_url, User.id),
    Source(OWNERS, Producer.owner_photo_url, Producer.id),
    Source(PRAISE, Producer.testimonial_images, Producer.id),
    Source(
        ORDERS,
        ProductOrder.inspiration_image_url,
        func.coalesce(ProductOrder.user_id, ProductOrder.id),
    ),
    # A photo on a rescue-bag review is a review photo like any other.
    Source(
        REVIEWS,
        RescueReview.photo_url,
        select(func.coalesce(RescueOrder.user_id, RescueOrder.id))
        .where(RescueOrder.id == RescueReview.order_id)
        .scalar_subquery(),
    ),
    Source(CONSENT, Producer.consent_screenshot_url, Producer.id),
)

_GOODS = "food, a product or a place, chosen by the business for the public"
NOT_PEOPLE: dict[str, str] = {
    "producers.story_card_url": "drawn by us from the business page",
    "producers.logo_url": "a logo",
    "producers.images": _GOODS,
    "products.image_url": _GOODS,
    "products.packaging_stamp_url": "print on a package",
    "home_products.photo": _GOODS,
    "home_products.images": _GOODS,
    "events.image_url": _GOODS,
    "experiences.image_url": _GOODS,
    "producer_recipes.image_url": _GOODS,
    "rescue_offers.item_image_url": _GOODS,
    "producer_posts.image_url": _GOODS,
    "social_posts.image_url": "a photo of the gallery, queued for our own post",
    "social_posts.story_image_url": "the same post's picture, drawn for a story",
    "kashrut_badge_requests.cert_url": "a certificate that hangs in the business",
}
