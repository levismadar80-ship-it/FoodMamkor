"""
Module:   phone
Purpose:  The one place that takes a phone number apart. `split_number` parses
          any notation (local, +972, 972, 00972, spaces, dashes, direction
          marks) with Google's libphonenumber against the market's country
          (app/market.py), and the helpers below build the forms the rest of
          the backend compares or sends.
Does NOT: decide whether a number is "valid". libphonenumber's validity
          check rejects numbers this site uses every day (0501234567 measured
          invalid on 8/12/2026), so the length rules each caller had are
          kept in that caller (MEH-4449).
          The frontend twin is frontend/lib/phone.js (MEH-4465); both read
          tests/fixtures/phone-notations.json the same way.
Related:  app/routers/whatsapp_webhook.py (opt-out matching, MEH-1339),
          app/services/producer_duplicates.py (phone_key),
          app/services/google_profile.py (national_digits),
          app/services/auth_notifications.py (send form).
History:  MEH-1339 (creation — WhatsApp "הסר" opt-out phone matching);
          MEH-4449 (libphonenumber, the market's calling code, one parser
          for every helper).
"""

from __future__ import annotations

import phonenumbers

from app.market import MARKET

# A national number shorter than this is a short code («*2700») or noise, and
# is left to the caller's own fallback.
_MIN_NATIONAL_LEN = 6


def split_number(phone: str | None) -> tuple[str, str] | None:
    """(country calling code, national significant number) — both digit
    strings — or None when it does not parse as a phone number.

    A number with no country (local notation) is read as the market's:
    «050-123-4567», «+972501234567», «00972 50 123 4567» and «972501234567»
    all give ("972", "501234567"). An extension is dropped.
    """
    if not phone or not phone.strip():
        return None
    try:
        parsed = phonenumbers.parse(phone, MARKET.code)
    except phonenumbers.NumberParseException:
        return None
    national = str(parsed.national_number)
    if parsed.italian_leading_zero:
        national = "0" * (parsed.number_of_leading_zeros or 1) + national
    if len(national) < _MIN_NATIONAL_LEN:
        return None
    return str(parsed.country_code), national


def international_digits(phone: str | None) -> str | None:
    """Calling code + national number, digits only («972501234567»): the form
    WhatsApp's API sends and our outbound log keeps."""
    parts = split_number(phone)
    return parts[0] + parts[1] if parts else None


def e164(phone: str | None) -> str | None:
    """«+972501234567»: the form a message is sent to."""
    digits = international_digits(phone)
    return "+" + digits if digits else None


def whatsapp_destination(phone: str) -> str:
    """The «to» of a WhatsApp send: E.164 when the number parses; otherwise
    the pre-MEH-4449 form (hyphens and spaces off, the market's code in front
    of a local 0… number), so an odd stored value still reaches the sender's
    own validation instead of vanishing."""
    formatted = e164(phone)
    if formatted:
        return formatted
    phone = phone.replace("-", "").strip()
    if not phone.startswith("+"):
        phone = "+" + MARKET.phone_country_code + phone.lstrip("0")
    return phone


def local_digits(phone: str | None) -> str | None:
    """A number of the market as dialled at home, digits only («0501234567»,
    «048123456»); None for a foreign number or one that does not parse."""
    parts = split_number(phone)
    if parts is None or parts[0] != MARKET.phone_country_code:
        return None
    # For a number libphonenumber knows, its national format says where the
    # trunk prefix goes («1-800-123-456» has none). For the rest — and its
    # metadata does not know 050-123-xxxx — the trunk prefix goes in front.
    # split_number parsed it already, so this cannot raise.
    number = phonenumbers.parse(phone or "", MARKET.code)
    # The national format appends « ext. 5»; the home form never carries it.
    number.extension = None
    if phonenumbers.is_valid_number(number):
        national = phonenumbers.format_number(
            number, phonenumbers.PhoneNumberFormat.NATIONAL
        )
        return "".join(ch for ch in national if ch.isdigit())
    meta = phonenumbers.PhoneMetadata.metadata_for_region(MARKET.code)
    return ((meta.national_prefix if meta else None) or "") + parts[1]


# IL mobile numbers are a 9-digit national part (local "05X-XXXXXXX" without
# the trunk 0). Landlines are 8 national digits, so requiring exactly 9 keeps a
# landline out; split_number has already put every notation in one form.
_IL_NATIONAL_LEN = 9


def canonical_il_msisdn(phone: str | None) -> str | None:
    """Return the canonical IL MSISDN (``"972" + 9 national digits``) or None.

    Bidirectional — collapses every equivalent notation of one Israeli mobile
    number to the same string:

        "+972501234567" · "972501234567" · "0501234567" · "050-123-4567"
            → "972501234567"

    Non-deterministically-canonicalizable input (empty, too short/long,
    landline, foreign, non-numeric) returns ``None`` — the caller must treat
    None as "no match" and never guess before writing to the DB.
    """
    parts = split_number(phone)
    if parts is None:
        return None
    code, national = parts
    if code != MARKET.phone_country_code or len(national) != _IL_NATIONAL_LEN:
        return None
    return code + national
