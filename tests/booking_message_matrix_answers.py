"""
Module:   booking_message_matrix_answers (data, no tests)
Purpose:  For everything that can happen to a sign-up, a surprise bag, a group
          buy or the delivery waiting list: which emails each person gets, in
          every status, and why somebody gets none. The played twin is
          test_booking_message_matrix.py.
How to add: a new event fails the test until it has a row. A row names who
          did it, who hears, and a reason for everyone else. `Gap` is a
          silence that is wrong, with why; it stays on the list until fixed.
Related:  booking_message_register.py (what each message has to say) ·
          order_message_register.py (the same for product orders)
History:  MEH-4467 (creation)
"""

from dataclasses import dataclass, field

from tests.booking_message_register import Gap, No

Quiet = dict[str, No | Gap]


@dataclass(frozen=True)
class Row:
    by: str  # who did it: she knows, so she needs no email
    heard: dict[str, list[str]] = field(default_factory=dict)
    quiet: Quiet = field(default_factory=dict)


# Everyone in each area's world. Whoever is OVER has nothing left to hear of.
PEOPLE = {
    "event": ("business", "registered", "waitlisted", "cancelled"),
    "workshop": ("business", "registered", "waitlisted", "interested", "cancelled"),
    "bag": ("business", "reserved", "handed", "no_show", "cancelled"),
    "group": ("business", "joined", "joined too", "waiting", "left"),
    "big_group": ("business", "joined", "joined too", "waiting", "left"),
    "open_group": ("business", "joined", "joined too", "waiting", "left"),
    "delivery": ("business", "waiting", "waiting elsewhere"),
}
OVER = {"cancelled", "handed", "no_show", "left"}
CLOCK = "the clock"
SITE = "the site"

SAME = No("nothing changes for her")
HER_TURN_LATER = No("the offer of a place says the details of that day")
NO_DATE = No("she waits for a date to open; this does not open one")
COUNTED = No("its own list shows it; nobody waits for an answer")

# ---------- sign-ups to an event or a workshop ----------

_TOLD_OFF = {
    "registered": ["registration_dropped"],
    "waitlisted": ["registration_dropped"],
}
_GONE: Quiet = {
    "interested": No("she was promised an email if a date opens, not by when")
}


def _signups(date_opens: list[str]) -> dict[str, Row]:
    """A workshop with a date tells whoever waited for one, at any edit."""
    opens = {"interested": date_opens}

    def edit(heard=None, **quiet) -> Row:
        heard = heard or {}
        rest: Quiet = {"registered": SAME, "waitlisted": HER_TURN_LATER}
        rest |= quiet
        return Row(
            "business",
            heard | opens,
            {who: why for who, why in rest.items() if who not in heard | opens},
        )

    moved = {"registered": ["registration_moved"]}
    updated = {"registered": ["registration_updated"]}
    freed = {"waitlisted": ["waitlist_offer"], "business": ["registration_cancelled"]}
    return {
        "the business cancels it": Row("business", _TOLD_OFF, _GONE),
        "the business deletes it": Row("business", _TOLD_OFF, _GONE),
        "another date": edit(moved),
        "another hour": edit(moved),
        "another town": edit(updated),
        "another price": edit(updated),
        "another title": Row(
            "business",
            {},
            {"registered": SAME, "waitlisted": SAME, "interested": NO_DATE},
        ),
        "another text": Row(
            "business",
            {},
            {"registered": SAME, "waitlisted": SAME, "interested": NO_DATE},
        ),
        "more places": edit({"waitlisted": ["waitlist_offer"]}),
        "fewer places than people": edit(),
        "sign-ups leave the site": edit(
            updated,
            waitlisted=Gap(
                "she was promised an email when a place frees; from now on "
                "nobody is offered one, and she is not told"
            ),
        ),
        "she cancels her place": Row("registered", freed, {"interested": NO_DATE}),
        "she leaves the waiting list": Row(
            "waitlisted",
            {},
            {"business": COUNTED, "registered": SAME, "interested": NO_DATE},
        ),
        "she stops the updates": Row(
            "interested",
            {},
            {"business": COUNTED, "registered": SAME, "waitlisted": SAME},
        ),
        "she deletes her account, holding a place": Row(
            "registered",
            {},
            {
                "business": No(
                    "the sign-up stands for its date (user_deletion.py, «Kept on purpose»)"
                ),
                "waitlisted": No("no place was freed, for the same reason"),
                "interested": NO_DATE,
            },
        ),
        "the site blocks her, holding a place": Row(
            SITE,
            freed | {"registered": ["blocked_orders_customer"]},
            {"interested": NO_DATE},
        ),
        "the evening before": Row(
            CLOCK,
            {"registered": ["registration_reminder"]},
            {
                "business": Gap(
                    "«מחר אצלכם» (owner_tomorrow_email.py) lists product orders alone, not who comes tomorrow"
                ),
                "waitlisted": No("a place that frees is offered until it begins"),
                "interested": NO_DATE,
            },
        ),
        "the day after": Row(
            CLOCK,
            {},
            {
                "registered": Gap("a request for a review, the evening after: PR 8404"),
                "business": COUNTED,
                "waitlisted": Gap("nobody says the list is over; its page does"),
                "interested": NO_DATE,
            },
        ),
        "the site takes the business off": Row(
            SITE, _TOLD_OFF | {"business": ["page_hidden"]}, _GONE
        ),
        "the site rejects the business": Row(
            SITE, _TOLD_OFF | {"business": ["producer_rejected"]}, _GONE
        ),
        "the site deletes the business": Row(
            SITE, _TOLD_OFF | {"business": ["page_hidden"]}, _GONE
        ),
        "the owner deletes her account": Row("business", _TOLD_OFF, _GONE),
    }


# ---------- surprise bags ----------

_BAG_OFF = {"reserved": ["rescue_cancelled"]}
_BAG_FREED = Gap(
    "it got an email that a bag is kept, with the code, and none that it is not"
)

BAG = {
    "the business cancels the offer": Row("business", _BAG_OFF),
    "another list of allergens": Row("business", {"reserved": ["pickup_updated"]}),
    "she cancels": Row("reserved", _BAG_OFF, {"business": _BAG_FREED}),
    "she cancels a bag she paid for ahead": Row(
        "reserved", _BAG_OFF | {"business": ["prepay_refund"]}
    ),
    "the business hands it over": Row(
        "business", {}, {"reserved": No("she is holding it")}
    ),
    "the business marks it paid": Row(
        "business", {}, {"reserved": No("her page says the payment was received")}
    ),
    "the business marks that she did not come": Row(
        "business", {"reserved": ["rescue_no_show"]}
    ),
    "the morning of the pickup": Row(
        CLOCK,
        {"reserved": ["rescue_reminder"]},
        {
            "business": No(
                "each reservation was mailed as it was made; the day's list is on its screen"
            )
        },
    ),
    "the evening before a pickup at six in the morning": Row(
        CLOCK,
        {"reserved": ["rescue_reminder_eve"]},
        {"business": No("the same as in the morning")},
    ),
    "the pickup ended and nobody marked anything": Row(
        CLOCK,
        {},
        {
            "reserved": No("she knows if she came"),
            "business": No(
                "billing_unmarked_orders.py reminds it once charging starts"
            ),
        },
    ),
    "she deletes her account": Row("reserved", {}, {"business": _BAG_FREED}),
    "the site blocks her": Row(
        SITE,
        {
            "reserved": ["blocked_orders_customer"],
            "business": ["blocked_orders_business"],
        },
    ),
    "the site takes the business off": Row(
        SITE, _BAG_OFF | {"business": ["page_hidden"]}
    ),
    "the site rejects the business": Row(
        SITE, _BAG_OFF | {"business": ["producer_rejected"]}
    ),
    "the site deletes the business": Row(
        SITE, _BAG_OFF | {"business": ["page_hidden"]}
    ),
    "the owner deletes her account": Row("business", _BAG_OFF),
}

# ---------- group buys ----------

_STILL_WAITS = {
    "waiting": Gap("she waits for a place in a group that is over, and is not told")
}
_NOT_IN = {"waiting": No("she is not in the group; its page says it")}


def _both(kind: str) -> dict[str, list[str]]:
    return {"joined": [kind], "joined too": [kind]}


_OFF = _both("group_buy_cancelled")
_GROUP_ENDS = {
    "the business cancels it": Row("business", _OFF, _STILL_WAITS),
    "the site takes the business off": Row(
        SITE, _OFF | {"business": ["page_hidden"]}, _STILL_WAITS
    ),
    "the site rejects the business": Row(
        SITE, _OFF | {"business": ["producer_rejected"]}, _STILL_WAITS
    ),
    "the site deletes the business": Row(
        SITE, _OFF | {"business": ["page_hidden"]}, _STILL_WAITS
    ),
    "the owner deletes her account": Row("business", _OFF, _STILL_WAITS),
}
_PLACE = {"waiting": ["group_buy_waitlist_place"]}
_DROPPED = _PLACE | {
    "business": ["group_buy_below_goal_business"],
    "joined too": ["group_buy_below_goal"],
}
_LESS_TO_MAKE = Gap(
    "after the goal it is mailed each new join and its new total, and not a "
    "leave or a changed quantity: the last number it read is wrong"
)

GROUP = {
    "she leaves": Row("joined", _DROPPED),
    "she changes how many": Row(
        "joined", {}, {"business": _LESS_TO_MAKE, "joined too": SAME, "waiting": SAME}
    ),
    "she leaves the waiting list": Row(
        "waiting", {}, {"business": COUNTED, "joined": SAME, "joined too": SAME}
    ),
    "more places": Row("business", _PLACE, {"joined": SAME, "joined too": SAME}),
    "another pickup time": Row("business", _both("group_buy_pickup_changed"), _NOT_IN),
    "another list of allergens": Row(
        "business", _both("group_buy_allergens_changed"), _NOT_IN
    ),
    "the business closes it as done": Row(
        "business",
        {},
        {
            "joined": No("she has it already"),
            "joined too": No("she has it already"),
            **_STILL_WAITS,
        },
    ),
    "the deadline passes": Row(
        CLOCK,
        {},
        {
            "joined": No(
                "the goal email told her it is on; only a price that moved is news (final_price)"
            ),
            "joined too": No("the same"),
            "business": No("the goal email, and one for each later join"),
            **_STILL_WAITS,
        },
    ),
    "the evening before the pickup": Row(
        CLOCK,
        _both("group_buy_pickup_reminder"),
        {
            "business": Gap(
                "«מחר אצלכם» (owner_tomorrow_email.py) lists product orders alone, not who comes tomorrow"
            ),
            **_NOT_IN,
        },
    ),
    "the business hands one over": Row(
        "business",
        {},
        {"joined": No("she is holding it"), "joined too": SAME, **_NOT_IN},
    ),
    "the business marks that she did not come": Row(
        "business", {"joined": ["group_buy_no_show"]}, {"joined too": SAME, **_NOT_IN}
    ),
    "she deletes her account": Row("joined", _DROPPED),
    "the site blocks her": Row(
        SITE,
        _DROPPED
        | {
            "joined": ["blocked_orders_customer"],
            "business": ["blocked_orders_business", "group_buy_below_goal_business"],
        },
    ),
    **_GROUP_ENDS,
}

BIG_GROUP = {
    "she leaves": Row(
        "joined", _PLACE, {"business": _LESS_TO_MAKE, "joined too": SAME}
    ),
    "she changes how many": GROUP["she changes how many"],
}

OPEN_GROUP = {
    "somebody joins and it reaches its goal": Row(
        "left",
        _both("group_buy_goal_reached")
        | {"left": ["group_buy_goal_reached"], "business": ["group_buy_funded"]},
        {"waiting": SAME},
    ),
    "she leaves": Row(
        "joined",
        _PLACE,
        {"business": No("nothing to prepare before the goal"), "joined too": SAME},
    ),
    "the deadline passes": Row(
        CLOCK,
        _both("group_buy_expired") | {"business": ["group_buy_closed_business"]},
        _STILL_WAITS,
    ),
    **_GROUP_ENDS,
}

# ---------- «tell me when you deliver to my town» ----------

_NO_PROMISE = No("she was promised an email if it happens, not by when")
_NOBODY_COMES = {"waiting": _NO_PROMISE, "waiting elsewhere": _NO_PROMISE}

DELIVERY = {
    "the business delivers to her town": Row(
        "business",
        {"waiting": ["delivery_city_opened"]},
        {"waiting elsewhere": No("it is not her town")},
    ),
    "the site takes the business off": Row(
        SITE, {"business": ["page_hidden"]}, _NOBODY_COMES
    ),
    "the site rejects the business": Row(
        SITE, {"business": ["producer_rejected"]}, _NOBODY_COMES
    ),
    "the site deletes the business": Row(
        SITE, {"business": ["page_hidden"]}, _NOBODY_COMES
    ),
    "the owner deletes her account": Row("business", {}, _NOBODY_COMES),
}

WORKSHOP = _signups(["interest_date_opened"]) | {
    "the site rejects the workshop": Row(
        SITE,
        {"business": ["experience_rejected"]},
        {
            "registered": Gap(
                "its page is gone and her place with it, and nobody tells her"
            ),
            "waitlisted": Gap("the same, for a place that will never free"),
            **_GONE,
        },
    ),
}


def _without_interest(rows: dict[str, Row]) -> dict[str, Row]:
    """An event always has a date, so nobody waits for one to open."""

    def rest(answers):
        return {who: a for who, a in answers.items() if who != "interested"}

    return {
        what: Row(row.by, rest(row.heard), rest(row.quiet))
        for what, row in rows.items()
        if row.by != "interested"
    }


HEARD: dict[str, dict[str, Row]] = {
    "event": _without_interest(_signups([])),
    "workshop": WORKSHOP,
    "bag": BAG,
    "group": GROUP,
    "big_group": BIG_GROUP,
    "open_group": OPEN_GROUP,
    "delivery": DELIVERY,
}
