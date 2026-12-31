"""
Module:    models/catalog
Purpose:   What a business sells and where: products, delivery areas,
           locations (branches and sale points) and offers.
Does NOT:  Hold the business row itself (models.py) or home-kitchen
           products (home_products.py).
Split out of models/models.py (MEH-3269); the code is moved verbatim and
every name is still importable from app.models.models.
"""
# growth-ok: Mapped[...] = mapped_column(...) wraps to more lines; no new part (MEH-4467)

import uuid
from typing import Any

from sqlalchemy import (
    and_,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    cast,
    func,
    or_,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy import event, inspect as sa_inspect
from sqlalchemy.orm import Session, relationship, validates
from sqlalchemy.types import SmallInteger  # MEH-3511: delivery_areas day counts

from app.models.utc_datetime import CreatedAt, UpdatedAt, UtcDateTime
from app.data.cities import canonical_city
from app.database import Base
from app.market import MARKET
from app.utils.clock import utc_now
from datetime import date
from datetime import datetime
from decimal import Decimal
from sqlalchemy.orm import Mapped, mapped_column


class Product(CreatedAt, UpdatedAt, Base):
    __tablename__ = "products"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,  # MEH-4443 step C: FK index
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    # LEGACY(2027-03-31, MEH-2064)
    # MEH-2145: the swap MEH-1857 asked for. That marker pointed at ITSELF
    # because the "MEH-295 follow-up" the line below promised had never been
    # opened, and it said in as many words: "whoever opens it should swap the
    # id here." MEH-2064 was opened on 13/08 and is the real removal ticket,
    # so the marker now names it. **The DATE is unchanged** — swapping the
    # owner is not an extension, and extending an expiry is Sapir's call made
    # deliberately in a reviewed PR, never a side effect of re-pointing it.
    #
    # MEH-2064 is RED and carries its own entry conditions (a count of rows
    # with price_range set and price_min NULL, and the removal of the frontend
    # fallbacks) — naming it here records who removes this column, not that
    # the removal is ready.
    #
    # Separate instance from the producer-level price alias MEH-1855 retired
    # (chunk 2, 9849fab1637a) — same class, different column.
    price_range: Mapped[str | None] = mapped_column(
        String(50)
    )  # legacy: removal tracked in MEH-2064
    image_url: Mapped[str | None] = mapped_column(Text)
    price_min: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    price_max: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    # MEH-293: per-product dietary flags. Old producer-level columns
    # (producers.gluten_free / vegan / lactose_free) preserved during the
    # 7-day overlap; reads aggregate `any(p.is_X for p in producer.products)`
    # and the public filter switches to an EXISTS subquery on these.
    is_gluten_free: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    is_vegan: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    # MEH-1438: vegetarian axis (4th dietary flag). A vegan product is
    # vegetarian by definition, so the public ?vegetarian filter matches
    # `is_vegetarian OR is_vegan` (producer_listing.py) and the aggregation
    # counts is_vegan too — the owner needn't mark both. Mirrors MEH-293.
    is_vegetarian: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    is_lactose_free: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    # MEH-1934: fifth + sixth dietary axes — "ללא סוכר מוסף" / "דל פחמימות".
    # Same any-product, self-declared mechanic as the four above. Unlike
    # MEH-1438's is_vegetarian these are NOT backfilled from any existing flag:
    # nothing in the catalog implies "no added sugar" or "low carb", so seeding
    # would invent a nutrition claim on the business's behalf. The owner's
    # product form is the only writer.
    is_no_added_sugar: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    is_low_carb: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    # MEH-2662: owner-declared, optional — free-text ingredient list and
    # allergen codes from the closed list in app/allergens.py. NULL = not
    # filled (the sheet shows nothing), never "contains none".
    ingredients: Mapped[str | None] = mapped_column(Text, nullable=True)
    # MEH-3055: owner order (NULL = never ordered) + group id from
    # producers.product_groups (no FK; cleared by routers/product_organize.py).
    position: Mapped[int | None] = mapped_column(Integer, nullable=True)
    group_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    allergens: Mapped[list[str] | None] = mapped_column(ARRAY(Text), nullable=True)
    # MEH-3439: «עלול להכיל» — cross-contact codes, same closed list. NULL =
    # not filled, never "no cross-contact". A code in `allergens` is never
    # stored here too (ProductCreate/Update drop it: «מכיל» wins).
    may_contain: Mapped[list[str] | None] = mapped_column(ARRAY(Text), nullable=True)
    # MEH-3444: «אחסון ותוקף» — owner-declared free text (e.g. «בקירור, עד 10
    # ימים מיום הקנייה»). NULL = not filled, the sheet shows nothing.
    storage_info: Mapped[str | None] = mapped_column(Text, nullable=True)
    # MEH-3442: «איזה דגן?» / «איזה אגוז?» — owner free text naming the source of
    # gluten / tree nuts; kept only while that code is declared (allergens.py).
    gluten_detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    nuts_detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    # MEH-3445: «אין במוצר אלרגנים מהרשימה» — the owner's explicit declaration
    # that none of the listed allergens is in the product. Distinct from NULL
    # lists («לא ציין»). Never true while a code is in `allergens` or
    # `may_contain` (schemas/catalog.py, producer_me.update_my_product).
    no_allergens: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    # MEH-4254: «על האריזה: בהשגחת X» — the supervising body as PRINTED on the
    # package, and the owner's photo of that stamp. A product fact, never the
    # business's kashrut badge (ADR-022) and never the word «כשר» on the page.
    # Public only while packaging_stamp_status = 'approved' (admin, /admin/kashrut);
    # NULL status = nothing submitted. Revision e5b7d9f1a3c6.
    packaging_supervisor: Mapped[str | None] = mapped_column(Text, nullable=True)
    packaging_stamp_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    packaging_stamp_status: Mapped[str | None] = mapped_column(
        String(10), nullable=True
    )
    # Sale price «במקום X» (Sapir 26/12/2026, revision f6a2c8e4b1d7). The
    # prior price is the regular price above, never a typed one; the rules
    # (30 days at the regular price, at most 30 days of sale) live in
    # app/services/product_sale.py, which also sets price_changed_at.
    sale_price_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Or a percent off every size, when the sizes have prices of their own
    # (27/12/2026, revision a5d7f9b1c3e6); a product has one of the two.
    sale_percent: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    sale_started_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    sale_ends_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    price_changed_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # «3 ב-100» (Sapir 26/12/2026, revision d8b2f4a6c0e3): this many for this
    # price; both NULL = no deal. Priced in app/services/product_multi_buy.py.
    multi_buy_qty: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    multi_buy_price_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Or a percent off from a quantity (Sapir 27/12/2026, revision e4c6a8d0b2f5):
    # [{"min_qty": 5, "percent": 10}, …], up to three rising steps; NULL = none.
    qty_discounts: Mapped[Any | None] = mapped_column(
        JSONB(none_as_null=True), nullable=True
    )

    @property
    def public_packaging_stamp(self) -> Any:
        """MEH-4254: the approved stamp for ProductOut, or None (schemas/packaging_stamp.py)."""
        from app.schemas.packaging_stamp import public_packaging_stamp  # noqa: PLC0415 — models must not import schemas at load

        return public_packaging_stamp(self)

    @property
    def public_sale(self) -> Any:
        """The running sale for ProductOut, or None (services/product_sale.py)."""
        from app.services.product_sale import public_sale  # noqa: PLC0415 — the service imports this model

        return public_sale(self)

    @property
    def public_multi_buy(self) -> Any:
        """The «3 ב-100» deal for ProductOut, or None (services/product_multi_buy.py)."""
        from app.services.product_multi_buy import public_deal  # noqa: PLC0415 — the service imports this model

        return public_deal(self)

    @property
    def public_qty_discounts(self) -> Any:
        """The percent steps for ProductOut, or None (services/product_multi_buy.py)."""
        from app.services.product_multi_buy import public_steps  # noqa: PLC0415 — the service imports this model

        return public_steps(self)

    @property
    def sale_opens_at(self) -> Any:
        """When the owner may open the next sale; None = now (services/product_sale.py)."""
        from app.services.product_sale import opens_at  # noqa: PLC0415 — the service imports this model

        return opens_at(self)

    # MEH-3218: on-site ordering (parent MEH-3216). The PRICE stays where it
    # is: `price_min == price_max` is an exact price, a real range means the
    # final price is set at confirmation. No second price column, so one owner
    # of what a product costs.
    price_unit: Mapped[str] = mapped_column(
        String(10), default="unit", nullable=False, server_default=text("'unit'")
    )
    is_orderable: Mapped[bool] = mapped_column(
        Boolean, default=True, nullable=False, server_default=text("true")
    )
    in_stock: Mapped[bool] = mapped_column(
        Boolean, default=True, nullable=False, server_default=text("true")
    )
    # MEH-3218: an alcoholic drink. Left unset, the name answers (product_alcohol.py).
    contains_alcohol: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    # Above 15.5% alcohol: the law has another warning text for it.
    alcohol_strong: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    # MEH-3618: the days the product is made — a bitmask, Sunday = 1 …
    # Saturday = 64. NULL = every day, as before. Conversions and the order
    # check: services/product_weekdays.py.
    available_weekdays: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    # Daily stock: how many units (in the product's own order unit) can be
    # ordered for one pickup day, counted across all its variants. NULL = no
    # limit. Counting and refusal: services/product_daily_stock.py.
    daily_limit: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    # MEH-3932: how many days ahead it must be ordered — the pickup's Israel
    # day is at least today + lead_days. NULL = no product rule (the
    # business's lead_time_hours still applies). services/product_lead_days.py.
    lead_days: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    # Season dates (26/12/2026): the first and last pickup day it is sold, on
    # the Israel calendar, both included. NULL = no bound on that side. One
    # season at a time, never yearly: a holiday item moves with the Hebrew
    # calendar. After the last day the product leaves every public read by
    # itself; before the first it is shown with its date. The rule:
    # services/product_weekdays.py.
    available_from: Mapped[date | None] = mapped_column(Date, nullable=True)
    available_until: Mapped[date | None] = mapped_column(Date, nullable=True)
    # The fewest units of it one order may ask for, and the step above that
    # («ארוז בשישיות»), counted over all the order's lines of the product.
    # NULL = no rule. Checked for buyers only: services/product_daily_stock.py.
    min_order_qty: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    order_qty_step: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    # «מתאים גם»: up to three of the business's own products, in her order,
    # offered in the order sheet beside this one. Ids, not a foreign key: a
    # deleted or hidden product is simply not on the menu that is read against
    # (services/product_order_menu_view.py). NULL = none.
    pairs_with: Mapped[list[uuid.UUID] | None] = mapped_column(
        ARRAY(UUID(as_uuid=True)), nullable=True
    )
    # MEH-4293 stage 0: the product can travel by post or courier to anywhere
    # in the country (oil, honey, hard cheese). Off by default: a fresh loaf
    # must never be offered «משלוח לכל הארץ». Read by the order menu and
    # services/product_order_shipping.py.
    ships: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    # MEH-3962: what one unit costs the business (materials and packaging, and
    # her own work), agorot, the calculator's split. NULL = not entered; no
    # «נשאר לכם» on an order with such a product. Owner-only (OwnerProductOut).
    # CHECK 0..1,000,000 in revision c6d3c555b20c.
    cost_materials_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cost_labour_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # MEH-2312: an imported product lands as a draft. A draft is invisible to
    # every public read (producer page, search, sitemap, counts) until an
    # admin approves it. Owner-created products never set it.
    is_draft: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    # MEH-3926: the admin hid this product from a live page (wrong, duplicate
    # or not fit to show), also on a page with an owner. NULL = shown. A
    # hidden product is out of every public read exactly like a draft
    # (Producer.products, search, ordering); the owner still sees it in her
    # dashboard, marked, and cannot show it again herself. Only
    # PUT /admin/producers/{id}/products/{product_id}/hidden sets it.
    hidden_by_admin_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    @classmethod
    def on_public_page(cls) -> Any:
        """MEH-3926: the SQL test for a product the public may see — not an
        import draft (MEH-2312), not hidden by the admin, and its season not
        over."""
        return and_(
            cls.is_draft.is_(False),
            cls.hidden_by_admin_at.is_(None),
            cls.season_not_over(),
        )

    @classmethod
    def public_of(cls, producer: Any) -> Any:
        """The join of Producer.products (models.py): her products the public
        may see. A hidden or ended one is read by a query of its own."""
        return and_(producer.id == cls.producer_id, cls.on_public_page())

    @classmethod
    def season_not_over(cls) -> Any:
        """The SQL test «no last day, or it has not passed» on the Israel
        calendar. The database's clock, so the products relationship
        (models.py) can hold it too. Never NULL."""
        return or_(
            cls.available_until.is_(None),
            cls.available_until
            >= cast(func.timezone(MARKET.time_zone, func.now()), Date),
        )

    # MEH-2312: the source store's image URL, kept for a future image import
    # (pending MEH-1184, image licence). Never rendered, never uploaded.
    # DO NOT expose this in a public schema — it points at a third-party host.
    source_image_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    # MEH-3977: «מבית» — the business on the site that makes this product,
    # when a shop sells someone else's (Pri Teva's eggs come from Ilan
    # Halulan). Picked from businesses, never free text. NULL = the business
    # makes it itself, or nobody said. SET NULL: the source leaving the site
    # never takes the shop's product with it. Shown only while the source is
    # a live business (services/product_source.py).
    source_producer_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    # MEH-4422 (ADR-044 §7): where a synced product came from. All NULL for a
    # product the owner typed. SET NULL: disconnecting a source never takes a
    # product with it; the product simply stops syncing.
    connection_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("catalog_connections.id", ondelete="SET NULL"),
        nullable=True,
        index=True,  # MEH-4443 step C: FK index
    )
    # The item's id in the source (a SKU, a row id); unique per connection.
    external_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # sha256 of the source item as last applied: an unchanged item is skipped.
    source_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # MEH-4425: why a synced draft waits for the admin and does not go live by
    # itself: "unit" / "price" (that cell was not understood) or "text:<sha256>" (the AI
    # did not approve that exact text, so it is not asked again until it changes).
    # "reading:<seconds>:<sha256>": a task sent that text to the AI a moment ago.
    publish_hold: Mapped[str | None] = mapped_column(String(80), nullable=True)
    # Fields the owner edited on the site after a sync; a sync never overwrites
    # them (ADR-044 §4). Names of Product columns, e.g. {'price_min','name'}.
    owner_edited_fields: Mapped[list[str] | None] = mapped_column(
        ARRAY(Text), nullable=True
    )
    # Last time the source still listed this item; missing → out of stock.
    source_seen_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    # MEH-2137: the other half of the same disambiguation — see the comment on
    # Producer.products. Without it this side raises the same error.
    producer = relationship(
        "Producer", back_populates="products", foreign_keys="Product.producer_id"
    )
    # MEH-3977: selectin — the business page reads every product's source in
    # one IN query. No back-ref: nothing lists a business's resellers yet.
    source_producer = relationship(
        "Producer", foreign_keys="Product.source_producer_id", lazy="selectin"
    )
    # MEH-4572: the business's add-on groups this dish uses («רטבים», «בלי…»),
    # in the order the buyer sees them. A group belongs to the business and
    # is shared by every dish that links it (services/product_options.py).
    option_links = relationship(
        "ProductOptionLink",
        order_by="ProductOptionLink.position",
        cascade="all, delete-orphan",
        lazy="selectin",
    )

    @property
    def option_groups(self) -> list[dict[str, Any]]:
        """The groups as a dish shows them (ProductOut reads this)."""
        from app.services.product_options import dish_groups  # cycle: it imports models

        return dish_groups(self)

    # MEH-3617: sizes or flavours, each with its own optional price. Empty =
    # the product as before. selectin: the business page reads every
    # product's variants, so one IN query, not one query per product.
    variants = relationship(
        "ProductVariant",
        back_populates="product",
        order_by="ProductVariant.position",
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="selectin",
    )
    # MEH-4237: one row per diet tag, with who set it (app/diet_tags.py).
    # Lazy on purpose: nothing reads tags yet, so listings must not pay an
    # extra IN query per page; services/product_tags.py loads it on save.
    tags = relationship(
        "ProductTag",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    # MEH-588: M2M back-ref so a Product can list the producer's recipes
    # that promote it. `secondary` points to the link Table defined in models/recipes.py.
    recipes = relationship(
        "ProducerRecipe",
        secondary="producer_recipe_products",
        back_populates="products",
    )

    # idx_products_dietary — added in MEH-293 migration 1afe844d11f4
    # (2026-05-07). Partial index covers products with at least one
    # dietary flag set; mirrors EXISTS-subquery filter pattern.
    # MEH-1438: predicate extended with is_vegetarian (the MEH-1438 migration
    # drops + recreates the index). Keep this text byte-identical to the
    # migration's create_index predicate so `alembic check` stays drift-free.
    # MEH-1934: extended again with is_no_added_sugar + is_low_carb (revision
    # a2f7d4c8e153 drops + recreates). Without them in the predicate, a product
    # marked ONLY low-carb falls outside the partial index and the ?low_carb
    # EXISTS subquery seq-scans products.
    __table_args__ = (
        # MEH-1665: trigram index for spelling correction (services/spelling.py,
        # `<%` word_similarity). Revision 20261206_1400_b7d3e9a1c5f2.
        Index(
            "ix_products_name_trgm",
            "name",
            postgresql_using="gin",
            postgresql_ops={"name": "gin_trgm_ops"},
        ),
        CheckConstraint(
            "price_unit IN ('unit', 'kg', '100g', 'bottle', 'box', 'pack', "
            "'jar', 'liter', 'tray', 'pan', 'loaf', 'person')",
            name="products_price_unit_check",
        ),
        CheckConstraint(
            "available_weekdays >= 1 AND available_weekdays <= 127",
            name="products_available_weekdays_check",
        ),
        CheckConstraint(
            "daily_limit >= 1 AND daily_limit <= 999",
            name="products_daily_limit_check",
        ),
        CheckConstraint(
            "lead_days >= 1 AND lead_days <= 30",  # MEH-4012 (revision f4b8d2a6c1e9)
            name="products_lead_days_check",
        ),
        CheckConstraint(
            "available_until >= available_from",
            name="products_season_dates_check",
        ),
        CheckConstraint(
            "min_order_qty >= 2 AND min_order_qty <= 99",
            name="products_min_order_qty_check",
        ),
        CheckConstraint(
            "order_qty_step >= 2 AND order_qty_step <= 99",
            name="products_order_qty_step_check",
        ),
        CheckConstraint(
            "min_order_qty % order_qty_step = 0",
            name="products_min_order_qty_in_steps_check",
        ),
        CheckConstraint(
            "cardinality(pairs_with) <= 3",
            name="products_pairs_with_check",
        ),
        # MEH-3962 (revision c6d3c555b20c): a cost is 0..10,000 shekels in agorot (a price caps at 10,000 too).
        CheckConstraint(
            "cost_materials_agorot >= 0 AND cost_materials_agorot <= 1000000",
            name="products_cost_materials_agorot_check",
        ),
        CheckConstraint(
            "cost_labour_agorot >= 0 AND cost_labour_agorot <= 1000000",
            name="products_cost_labour_agorot_check",
        ),
        CheckConstraint(
            "packaging_stamp_status IN ('pending', 'approved', 'rejected')",  # MEH-4254
            name="products_packaging_stamp_status_check",
        ),
        CheckConstraint(
            "sale_price_agorot >= 0 AND sale_price_agorot <= 1000000",
            name="products_sale_price_agorot_check",
        ),
        CheckConstraint(
            "sale_percent IS NULL OR (sale_percent >= 1 AND sale_percent <= 90 "
            "AND sale_price_agorot IS NULL)",
            name="products_sale_percent_check",
        ),
        CheckConstraint(
            "(multi_buy_qty IS NULL AND multi_buy_price_agorot IS NULL) OR "
            "(multi_buy_qty >= 2 AND multi_buy_qty <= 20 "
            "AND multi_buy_price_agorot >= 1 AND multi_buy_price_agorot <= 1000000)",
            name="products_multi_buy_check",
        ),
        CheckConstraint(
            "qty_discounts IS NULL OR "
            "(jsonb_typeof(qty_discounts) = 'array' AND multi_buy_qty IS NULL)",
            name="products_qty_discounts_check",
        ),
        # MEH-4422: one product per source item (revision of meh4422_catalog_sync).
        Index(
            "uq_products_connection_external",
            "connection_id",
            "external_id",
            unique=True,
            postgresql_where=text(
                "connection_id IS NOT NULL AND external_id IS NOT NULL"
            ),
        ),
        Index(
            "idx_products_dietary",
            "producer_id",
            postgresql_where=text(
                "is_gluten_free OR is_vegan OR is_vegetarian OR is_lactose_free "
                "OR is_no_added_sugar OR is_low_carb"
            ),
        ),
        CheckConstraint(
            "price_min >= 0 AND price_max >= 0",
            name="ck_products_amounts",
        ),
    )


_REGULAR_PRICE_FIELDS = ("price_min", "price_max", "price_unit")


@event.listens_for(Product, "before_insert")
def _stamp_new_price(_mapper: Any, _conn: Any, product: Product) -> None:
    """A new product's price starts its 30 days now (services/product_sale.py)."""
    if product.price_min is not None and product.price_changed_at is None:
        product.price_changed_at = utc_now()


@event.listens_for(Product, "before_update")
def _stamp_price_change(_mapper: Any, _conn: Any, product: Product) -> None:
    """Every writer of a price (owner form, admin, MCP, imports) flushes
    through here, so none can change the regular price and keep a sale whose
    «במקום» shows the old one: the change is stamped and the sale ends now."""
    state = sa_inspect(product)
    if not any(
        state.attrs[name].history.has_changes() for name in _REGULAR_PRICE_FIELDS
    ):
        return
    _mark_price_changed(product)


def _mark_price_changed(product: Product) -> None:
    """The price a buyer pays changed: its 30 days start again, and a running
    sale ends now (its «במקום» would no longer be the real price)."""
    now = utc_now()
    product.price_changed_at = now
    if product.sale_ends_at is not None and product.sale_ends_at > now:
        product.sale_ends_at = now


# MEH-3617: the cap on variants per product is MAX_VARIANTS_PER_PRODUCT in
# app/limits.py, enforced by routers/product_variants.py.
VARIANT_NAME_MAX = 40


class ProductVariant(CreatedAt, UpdatedAt, Base):
    """One size or flavour of a product («קטנה», «שוקולד»).

    `price_agorot` NULL = the product's own price. `in_stock` false = shown
    disabled; when every variant is out, the product is out
    (services/product_variants.py::has_stock).
    """

    __tablename__ = "product_variants"
    __table_args__ = (
        CheckConstraint(
            "price_agorot IS NULL OR price_agorot >= 0",
            name="product_variants_price_check",
        ),
        CheckConstraint(
            "daily_limit >= 1 AND daily_limit <= 999",
            name="product_variants_daily_limit_check",
        ),
        CheckConstraint(
            "cost_agorot IS NULL OR (cost_agorot >= 0 AND cost_agorot <= 1000000)",
            name="product_variants_cost_check",
        ),
        Index("ix_product_variants_product_id", "product_id"),
        # MEH-4422: a synced variant's id in its source (ADR-044 §7,
        # variant_external_id in docs/api/catalog-v1.openapi.yaml).
        Index(
            "uq_product_variants_external",
            "product_id",
            "external_id",
            unique=True,
            postgresql_where=text("external_id IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("products.id", ondelete="CASCADE"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(VARIANT_NAME_MAX), nullable=False)
    price_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # What one costs the business, her own work included; NULL = not filled.
    # Owner-only (schemas/product_variants.py OwnerVariantOut).
    cost_agorot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    in_stock: Mapped[bool] = mapped_column(
        Boolean, default=True, nullable=False, server_default=text("true")
    )
    position: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0")
    )
    # Daily stock of this size or flavour alone; NULL = only the product's
    # own limit (if any) applies. services/product_daily_stock.py.
    daily_limit: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    # MEH-4422: the variant's id in the catalog source; NULL = not synced.
    external_id: Mapped[str | None] = mapped_column(String(200), nullable=True)

    product = relationship("Product", back_populates="variants")


# MEH-4572: the caps are in app/limits.py (MAX_OPTION_GROUPS_PER_BUSINESS)
# and app/schemas/product_options.py (options per group, groups per dish).
OPTION_NAME_MAX = 40


def _priced_by_size(product: Product) -> bool:
    from app.services.product_variants import priced_by_size  # noqa: PLC0415 — the service imports this model

    return priced_by_size(product)


@event.listens_for(Session, "before_flush")
def _stamp_variant_price(session: Session, _ctx: Any, _instances: Any) -> None:
    """A size with its own price is what the buyer pays, so adding, changing
    or removing one changes the product's price too (rule 1 of
    services/product_sale.py): without this, an owner could price the only
    size at 100 under a «200» product, drop the size, and open a sale
    «במקום 200» at once. Runs in before_flush because a mapper event on the
    variant cannot reliably change the product in the same flush."""
    seen: set[Any] = set()
    for variant in [*session.new, *session.dirty, *session.deleted]:
        if not isinstance(variant, ProductVariant) or variant.product_id is None:
            continue
        if variant in session.dirty:
            if not sa_inspect(variant).attrs.price_agorot.history.has_changes():
                continue
        elif variant.price_agorot is None and variant in session.deleted:
            continue  # it was sold at the product's own price
        if variant.product_id in seen:
            continue
        with session.no_autoflush:
            product = session.get(Product, variant.product_id)
            # A new size at the product's own price changes nothing, unless
            # the other sizes have prices of their own: then nobody was
            # charged that price, and a sale must not write «במקום» it.
            if (
                variant in session.new
                and variant.price_agorot is None
                and not (product is not None and _priced_by_size(product))
            ):
                continue
        seen.add(variant.product_id)
        if product is not None:
            _mark_price_changed(product)


class ProductOptionGroup(Base):
    """One group of add-ons or removals a business offers («רטבים», «בלי…»).

    It belongs to the business, not to a dish: every dish that links it
    (ProductOptionLink) shows the same options, so «אזל» on one option is
    marked once. `options` is the ordered list services/product_options.py
    reads: each {id, name, price_agorot, in_stock, is_default, size_prices},
    where size_prices maps a variant name to that size's price.
    """

    __tablename__ = "product_option_groups"
    __table_args__ = (
        CheckConstraint(
            "min_select >= 0 AND max_select >= 1 AND min_select <= max_select",
            name="product_option_groups_range_check",
        ),
        CheckConstraint(
            "max_per_option >= 1", name="product_option_groups_per_option_check"
        ),
        Index("ix_product_option_groups_producer_id", "producer_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(OPTION_NAME_MAX), nullable=False)
    min_select: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, default=0, server_default=text("0")
    )
    max_select: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, default=1, server_default=text("1")
    )
    # How many of ONE option a buyer may take («פעמיים גבינה»); 1 = once.
    max_per_option: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, default=1, server_default=text("1")
    )
    options: Mapped[Any] = mapped_column(JSONB, nullable=False)
    position: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    links = relationship(
        "ProductOptionLink", back_populates="group", cascade="all, delete-orphan"
    )


class ProductOptionLink(Base):
    """A dish uses a group, at a place in its list."""

    __tablename__ = "product_option_links"
    __table_args__ = (Index("ix_product_option_links_group_id", "group_id"),)

    product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("products.id", ondelete="CASCADE"),
        primary_key=True,
    )
    group_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("product_option_groups.id", ondelete="CASCADE"),
        primary_key=True,
    )
    position: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0")
    )
    # MEH-4460 base rule (train 10).
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
        server_default=text("now()"),
    )

    group = relationship("ProductOptionGroup", back_populates="links", lazy="selectin")


class ProductTag(UpdatedAt, Base):
    """MEH-4237 §6: a diet tag on a product, and who set it.

    `code` is one of app/diet_tags.py DIET_TAGS. No CHECK on it, so a new tag
    is a line of code, not a migration; the write path only writes codes from
    the registry. `source` is a CHECK (TAG_SOURCES): who may set what is the
    point of the table. Part A: written next to the products.is_* ticks,
    read by nothing yet.
    """

    __tablename__ = "product_tags"
    __table_args__ = (
        UniqueConstraint("product_id", "code", name="uq_product_tags_product_code"),
        CheckConstraint(
            "source IN ('owner', 'team', 'suggested', 'unknown')",
            name="product_tags_source_check",
        ),
        Index("ix_product_tags_code", "code"),
        Index("ix_product_tags_confirmed_by", "confirmed_by"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("products.id", ondelete="CASCADE"),
        nullable=False,
    )
    code: Mapped[str] = mapped_column(Text, nullable=False)
    source: Mapped[str] = mapped_column(Text, nullable=False)
    confirmed_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    confirmed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        server_default=text("now()"),
    )


class DeliveryArea(CreatedAt, UpdatedAt, Base):
    __tablename__ = "delivery_areas"
    __table_args__ = (
        CheckConstraint(
            "min_order >= 0 AND delivery_fee >= 0 AND "
            "free_delivery_above >= 0 AND delivery_days_min >= 0 AND "
            "delivery_days_max >= 0",
            name="ck_delivery_areas_amounts",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,  # MEH-4443 step C: FK index
    )
    city: Mapped[str] = mapped_column(String(100), nullable=False)
    min_order: Mapped[int | None] = mapped_column(Integer)
    delivery_day: Mapped[str | None] = mapped_column(String(50))
    # MEH-1772: per-area OVERRIDE of producers.delivery_fee (MEH-1577).
    # NULL = no override → the public page inherits the producer-level fee.
    # 0 is NOT absence: it means "משלוח חינם" to this area specifically, so
    # every read must gate on `is not None`, never on truthiness.
    # INTEGER to match min_order above AND the producer-level column it
    # overrides — a Decimal/int fork would serialize two JSON shapes for the
    # same rendered "₪" (whole shekels, display-only; Sapir 27/07).
    # DO NOT add the column here without the paired Alembic revision —
    # Alembic is the sole schema authority since MEH-267 (a4f7c2e91b58).
    delivery_fee: Mapped[int | None] = mapped_column(Integer)
    # MEH-3484 (f2c6a8e4b0d7). Several days per city; NULL = read
    # delivery_day, which stays written (the first day) so single-day readers
    # answer as before. zone_name = the producers.delivery_zones entry this
    # city belongs to; free_delivery_above = that zone's threshold (NULL =
    # the business-level one). Zone values are COPIED onto the row by
    # services/delivery_zones.py — the one writer — so every reader of
    # min_order / delivery_fee / delivery_day stays unchanged.
    zone_name: Mapped[str | None] = mapped_column(String(40))
    delivery_days: Mapped[list[str] | None] = mapped_column(
        ARRAY(String(10)), nullable=True
    )
    free_delivery_above: Mapped[int | None] = mapped_column(Integer)
    # MEH-3511 (b4e6a8c0d2f3): the zone's delivery time in business days and
    # its own order cutoff, copied by services/delivery_zones.py like the
    # rest. NULL = the business-level days / order_window apply.
    delivery_days_min: Mapped[int | None] = mapped_column(SmallInteger)
    delivery_days_max: Mapped[int | None] = mapped_column(SmallInteger)
    order_cutoff_day: Mapped[str | None] = mapped_column(String(10))
    order_cutoff_time: Mapped[str | None] = mapped_column(String(5))

    producer = relationship("Producer", back_populates="delivery_areas")

    @validates("city")
    def _canonical_city(self, _key: str, value: str | None) -> str | None:
        # MEH-2602 — same one-spelling rule as Producer.city.
        return canonical_city(value)


class ProducerLocation(Base):
    """MEH-1395 (MEH-1388 chunk 1): a physical presence point of a producer —
    a branch, a self-pickup point, or a market stand. One producer can have
    many (evidence: "הלחם של גל" self-pickup from 10 points, MEH-1382). This
    chunk lays the Expand-phase data layer ONLY: no serialization (schemas),
    no routers, no map/geo query wiring — those are MEH-1388 chunks 2-4.

    Conventions mirrored from the recent child models:
      - id / producer_id FK CASCADE / created_at / updated_at follow
        ProducerRecipe (models.py:1328-1365) and DeliveryArea (models.py:511).
      - `opening_hours` is the SAME unbounded free-text String as
        Producer.opening_hours (models.py:166, MEH-102) — the ticket asks for
        parity; not a bounded column.
      - `kind` / `location_precision` CHECK constraints are declared BOTH here
        (so a fresh create_all test DB has them) AND mirrored in the paired
        Alembic revision, matching the Producer MEH-272 precedent
        (models.py:292-306). Alembic autogenerate does not diff CHECK
        conditions, so no canonical-form worry (unlike the MEH-291 index
        predicate at models.py:269-272).

    Delivery *areas* stay in the separate `delivery_areas` table — a delivery
    zone is not a physical location (MEH-1382 constraint). Paired migration:
    drafted in the MEH-1395 PR body, committed by Sapir (alembic/versions is
    CC-deny).

    History: MEH-1395 (creation, chunk 1/5 of the producer_locations epic
    MEH-1388).
    """

    __tablename__ = "producer_locations"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # branch | pickup | market_stand — CHECK mirrored in the revision.
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    label: Mapped[str | None] = mapped_column(String(200), nullable=True)
    city: Mapped[str | None] = mapped_column(String(100), nullable=True, index=True)
    address: Mapped[str | None] = mapped_column(String(255), nullable=True)
    lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    # Same unbounded free-text type as Producer.opening_hours (MEH-102).
    opening_hours: Mapped[str | None] = mapped_column(String, nullable=True)
    # MEH-3512 (a3d5f7b9c1e2): the pickup weekdays as a field, not inside the
    # label. NULL/[] = «בתיאום» (renders as before). Cutoff NULL = the
    # business-wide order_window applies.
    pickup_days: Mapped[list[str] | None] = mapped_column(
        ARRAY(String(10)), nullable=True
    )
    order_cutoff_day: Mapped[str | None] = mapped_column(String(10), nullable=True)
    order_cutoff_time: Mapped[str | None] = mapped_column(String(5), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # MEH-3593: «הוראות איסוף» for this point («נכנסים מהכניסה האחורית»). On
    # the address, not on a bag or an order, so every pickup here reads one
    # text. NULL = none; the schema stores "" as NULL.
    pickup_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # MEH-4478: what a visitor finds here (seating, takeaway, accessibility…),
    # declared by the business. Closed list app.constants.PLACE_FEATURES,
    # enforced by the schema. NULL / [] = nothing declared.
    place_features: Mapped[list[str] | None] = mapped_column(
        ARRAY(String(30)), nullable=True
    )
    # MEH-3703: the weekly surprise-bag routine at this point — weekdays,
    # window, qty, price, paused, skipped dates. Its shape is
    # schemas/rescue_schedule.py RescueScheduleStored; services/rescue_schedule.py publishes
    # from it. NULL = no routine. A column, not a table (revision docstring).
    # none_as_null: Python None must write SQL NULL, not the JSON value null,
    # which the CHECK (an object or NULL) refuses — a DELETE of the routine
    # would otherwise fail.
    rescue_schedule: Mapped[Any | None] = mapped_column(
        JSONB(none_as_null=True), nullable=True
    )
    is_primary: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    # exact | approximate — CHECK mirrored in the revision.
    location_precision: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="exact",
        server_default=text("'exact'"),
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now, server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
        server_default=text("now()"),
    )

    producer = relationship("Producer", back_populates="locations")

    @validates("city")
    def _canonical_city(self, _key: str, value: str | None) -> str | None:
        # MEH-2602 — same one-spelling rule as Producer.city.
        return canonical_city(value)

    __table_args__ = (
        CheckConstraint(
            "kind IN ('branch', 'pickup', 'market_stand')",
            name="producer_location_kind",
        ),
        CheckConstraint(
            "location_precision IN ('exact', 'approximate')",
            name="producer_location_precision",
        ),
        # MEH-3703, mirrored from revision b7d9f1a3c5e8.
        CheckConstraint(
            "rescue_schedule IS NULL OR jsonb_typeof(rescue_schedule) = 'object'",
            name="producer_locations_rescue_schedule_check",
        ),
    )


class ProducerOffer(Base):
    """MEH-1823 chunk 1: ONE owner-declared, typed, expiring offer per business.

    An offer is a bounded, dated object with its own lifecycle — it expires and
    it is replaced — so it is a table, not columns on `producers`. The five
    types are a closed vocabulary:

      free_delivery_above  — free delivery over a threshold
      gift_above           — a gift with a purchase over a threshold
      first_order          — a first-order benefit
      pickup_discount      — a discount on self-pickup
      custom               — MEH-1898: the owner words the offer herself

    `custom` is the only type with no typed sentence behind it, so on every
    consumer surface its `headline` IS the offer text rather than a secondary
    line under one. That is a RENDERING rule and it lives on the rendering
    side (OfferBadge.jsx), which is also where the empty case resolves: a
    `custom` offer with no headline renders nothing at all, instead of a bare
    gift icon with no words next to it.

    **It is deliberately NOT a sixth CHECK.** "custom implies headline IS NOT
    NULL" is expressible in SQL and was still rejected: the agreed set is five
    CHECKs (02/08), and it would be the first constraint in this table that
    branches on `offer_type` — the exact shape of the cross-constraint that
    decision turned down. The empty-headline row is not corrupt data; it is an
    offer the site declines to display, which the reader never sees either way.
    Full reasoning: ProducerOfferCreate's docstring in schemas.py.

    `threshold_value` + `threshold_unit` exist because the evidence that opened
    the ticket had nowhere to live: a litres/units/kg threshold cannot be stored
    in `producers.free_delivery_above`, which is INTEGER shekels (models.py:262).
    The pair is both-or-neither — a number with no unit is unrenderable, a unit
    with no number is meaningless.

    `expires_at` is NOT NULL, and that is the property protecting the business
    rather than the reader: an always-on offer converges on discounting buyers
    who would have paid full price. An offer that cannot expire is a permanent
    discount nobody decided to give.

    **The threshold is optional for EVERY type, and is deliberately NOT gated by
    offer_type — at this layer or any other.** An automated reviewer proposed a
    cross-constraint forcing a threshold on free_delivery_above / gift_above and
    forbidding it on the other two. It was rejected on 02/08 (Sapir) because the
    forbidden combinations are real offers: "10% off pickup over ₪100" and
    "first order over ₪150". Which types may carry a threshold is a product
    question, not a data invariant, so there is no CHECK here and no
    type-conditional branch in ProducerOfferCreate either. Do not add one
    without a decision that overturns this note — five CHECKs is the agreed set.

    All five CHECKs and the unique partial index are declared BOTH here (so a
    fresh `create_all` test DB has them) AND in the paired Alembic revision —
    the MEH-272 precedent (models.py:380-401) and the same choice
    ProducerLocation made above. Alembic autogenerate does not diff CHECK
    conditions, so there is no canonical-form worry for those; the INDEX
    predicate does round-trip through `alembic check`, so its text is kept
    byte-identical to the revision's `postgresql_where`.

    # DO NOT add a column here without the paired Alembic revision — Alembic is
    #        the sole schema authority since MEH-267 (revision b6e1d94a3f27).

    Does NOT: serialize, validate, or expose anything. Pydantic schemas, the
    owner write path and the public read path are chunk 2 — see
    producer_me.py's delivery_areas pattern for the shape they will take.

    History: MEH-1823 (creation, chunk 1/3).
    """

    __tablename__ = "producer_offers"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,  # MEH-4443 step C: FK index
    )
    offer_type: Mapped[str] = mapped_column(Text, nullable=False)
    # NULL together with threshold_unit = "no threshold"; > 0 when stated.
    threshold_value: Mapped[int | None] = mapped_column(Integer, nullable=True)
    threshold_unit: Mapped[str | None] = mapped_column(Text, nullable=True)
    headline: Mapped[str | None] = mapped_column(Text, nullable=True)
    # NULL = active now. A future date is a scheduled offer; nothing reads it
    # in chunks 2-3.
    starts_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    expires_at: Mapped[date] = mapped_column(Date, nullable=False)
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now, server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
        server_default=text("now()"),
    )

    producer = relationship("Producer", back_populates="offers")

    __table_args__ = (
        CheckConstraint(
            # MEH-1898 added 'custom'. Kept byte-identical to the condition in
            # revision e4b1c72d9a35, which DROPs and re-ADDs this constraint —
            # Postgres has no ALTER CHECK, and autogenerate does not diff CHECK
            # conditions, so a drift between the two surfaces would be silent.
            "offer_type IN ('free_delivery_above', 'gift_above', "
            "'first_order', 'pickup_discount', 'custom')",
            name="producer_offer_type",
        ),
        CheckConstraint(
            "threshold_unit IN ('ils', 'units', 'liters', 'kg')",
            name="producer_offer_threshold_unit",
        ),
        # Equality form, not two OR'd implications: it is total, so neither
        # direction can be added later and forgotten, and IS NULL always
        # yields true/false (no three-valued-logic edge).
        CheckConstraint(
            "(threshold_value IS NULL) = (threshold_unit IS NULL)",
            name="producer_offer_threshold_pair",
        ),
        # A stated threshold is positive. "Over 0" is not a threshold — it is
        # unconditional, which NULL already spells; rejecting 0 removes a
        # duplicate spelling rather than a meaning.
        CheckConstraint(
            "threshold_value IS NULL OR threshold_value > 0",
            name="producer_offer_threshold_positive",
        ),
        # A dated window runs forwards. Strict `>`: a same-day window would
        # expire on the day it opens.
        CheckConstraint(
            "starts_at IS NULL OR expires_at > starts_at",
            name="producer_offer_date_order",
        ),
        # At most ONE active offer per business — and the lookup index for that
        # active row, which is the same index. A non-unique twin would carry
        # identical columns and predicate: double the write cost, no read gain.
        Index(
            "uq_producer_offers_active_per_producer",
            "producer_id",
            unique=True,
            postgresql_where=text("is_active"),
        ),
    )
