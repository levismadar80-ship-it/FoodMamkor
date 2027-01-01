"""
Module:   image_ownership
Purpose:  A user may store only Cloudinary photos SHE uploaded. Uploads land in
          a per-uploader folder (`mehamakor/u/<owner_key>/`); every write that
          stores an image URL refuses a NEW URL in our namespace that is not in
          the caller's own folder, so business A cannot show business B's photo.
Touches:  nothing (pure checks; raises HTTPException 403).
Does NOT: destroy anything (cloudinary_utils.destroy_image, which also skips an
          asset another row still uses — MEH-3247 part 1), or check URLs that
          were already on the row (grandfathered, so old rows still save).
Related:  backend/app/routers/upload.py (folder_for), services/image_refs.py
          (the column registry), tests/test_meh3247_own_uploads_only.py.
History:  MEH-4837 (photos of people in our own R2 bucket).
          MEH-4254 (is_own_upload, strict, for the package-stamp photo).
          MEH-3247 part 2 (grill B2 follow-up). Folder ownership instead of an
          upload ledger: no migration, and the URL path IS the asset, so a URL
          in your own folder can only point at your own upload.
"""

import hashlib
import hmac
import re
import unicodedata
from collections.abc import Iterable
from typing import Any
from urllib.parse import unquote

from fastapi import HTTPException

from app.cloudinary_utils import UPLOADS_NAMESPACE, extract_public_id
from app.config import settings
from app.market import MARKET
from app.services import business_photos  # MEH-4225
from app.services import people_photos  # MEH-4837

# Every upload lives under this namespace.
OUR_NAMESPACE = UPLOADS_NAMESPACE

OWN_IMAGE_DETAIL = "אפשר להוסיף רק תמונה שהעליתם בעצמכם. העלו את התמונה מחדש."

# MEH-3247: the ONLY accepted shape for a URL that mentions Cloudinary. No
# query, no fragment, no transformation segment, no `..`: each of those let a
# URL that "looks" like your folder render someone else's asset (reviewer
# findings: `?x=/placeholder`, `/u/me/../../B.jpg`, `l_<overlay>`). The upload
# endpoint returns exactly this `secure_url`; transforms are added at render.
_CANONICAL = re.compile(
    r"^https://res\.cloudinary\.com/[A-Za-z0-9_-]+/image/upload/"
    r"(?:v\d+/)?(?P<pid>[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*)"
    r"\.(?:jpg|jpeg|png|webp|gif|heic)$"
)


def _not_hers() -> HTTPException:
    # One owner of the 403 copy for both checks below.
    return HTTPException(status_code=403, detail=OWN_IMAGE_DETAIL)


def owner_key(user_id: object) -> str:
    """Opaque, stable folder key for a user (her id is not exposed in URLs)."""
    digest = hmac.new(
        settings.secret_key.encode(), f"img-owner:{user_id}".encode(), hashlib.sha256
    ).hexdigest()
    return digest[:20]


# An avatar and an owner photo keep one address: a new upload changes the picture
# behind it (routers/upload.py), so nothing a person approved may rest on one.
REPLACED_IN_PLACE = ("mehamakor/avatars/user_", "mehamakor/owner/owner_")


def _upload_folders(user: Any) -> tuple[str, ...]:
    """Her folders of one-time uploads: each file has a random id of its own."""
    key = owner_key(user.id)
    return (
        f"mehamakor/u/{key}/",
        f"mehamakor/kashrut/u/{key}/",
        business_photos.folder_of(key),
    )


def own_prefixes(user: Any) -> tuple[str, ...]:
    """public_id prefixes (trailing slash included) and fixed ids she owns."""
    owned: list[str] = list(_upload_folders(user))
    # Fixed server-side public_ids (upload.py avatar / owner-photo endpoints).
    owned.append(f"mehamakor/avatars/user_{user.id}")
    producer_id = getattr(user, "producer_id", None)
    if producer_id:
        owned.append(f"mehamakor/owner/owner_{producer_id}")
    return tuple(owned)


def _is_owned(pid: str, owned: tuple[str, ...]) -> bool:
    for prefix in owned:
        if prefix.endswith("/"):
            if pid.startswith(prefix):
                return True
        elif pid == prefix:
            return True
    return False


def _folded(url: str) -> str:
    """The address as a browser may read it. Reviewer (rule 5a):
    `res.cloudinar%79.com` and a full-width `ｃ` both resolve to
    res.cloudinary.com, and a browser drops tabs, newlines and invisible
    characters from a host name (MEH-4837), so only visible ASCII is left."""
    text = unicodedata.normalize("NFKC", unquote(unquote(url))).casefold()
    text = text.replace("\u3002", ".")
    return "".join(c for c in text if "!" <= c <= "~")


def _mentions_cloudinary(url: str) -> bool:
    return "cloudinary" in _folded(url)


def _mentions_people_photo(url: str) -> bool:
    folded = _folded(url)
    return f"img.{MARKET.site_domain}" in folded and "people" in folded


def _mentions_business_photo(url: str) -> bool:
    folded = _folded(url)
    return f"img.{MARKET.site_domain}" in folded and "photos" in folded


def is_own_person_photo(user: Any, url: object, kind: str) -> bool:
    """MEH-4837: exactly a photo she uploaded, of this kind
    (people_photos.KINDS), in our R2 bucket."""
    pid = people_photos.photo_id(url)
    folder = f"{people_photos.PREFIX}{kind}/{owner_key(user.id)}/"
    return pid is not None and pid.startswith(folder)


def _allowed_from_our_bucket(user: Any, url: str, kind: str | None) -> bool | None:
    """None: the address is not in our own bucket."""
    if _mentions_people_photo(url):
        # Only hers, and only in the field of its kind: a photo of a person
        # never moves to a gallery or a product.
        return kind is not None and is_own_person_photo(user, url, kind)
    if _mentions_business_photo(url):  # MEH-4225
        folder = business_photos.folder_of(owner_key(user.id))
        pid = business_photos.business_photo_id(url)
        return kind is None and pid is not None and pid.startswith(folder)
    return None


def is_allowed_new_url(user: Any, url: object, kind: str | None = None) -> bool:
    if isinstance(url, str):
        ours = _allowed_from_our_bucket(user, url, kind)
        if ours is not None:
            return ours
    if not isinstance(url, str) or not _mentions_cloudinary(url):
        return True  # not a Cloudinary asset: today's behaviour
    match = _CANONICAL.match(url)
    # MEH-4839: a new photo of a person (`kind`) is never on Cloudinary.
    if kind is not None or match is None:
        return False
    pid = match.group("pid")
    # Reviewer (rule 5a): a leading transformation (`q_auto/`, `t_thumb/`)
    # passes the character class but is not part of the asset id. The id must
    # be exactly what the destroy path would parse, so no segment is skipped.
    if extract_public_id(url, bypass_reserved=True) != pid:
        return False
    if not pid.startswith(OUR_NAMESPACE):
        # MEH-4899: on our own cloud, what is outside the uploads is the
        # site's own pictures. Another cloud holds none of ours.
        return not _on_our_cloud(url)
    return _is_owned(pid, own_prefixes(user))


def _on_our_cloud(url: str) -> bool:
    cloud = settings.cloudinary_cloud_name
    return bool(cloud) and url.startswith(f"https://res.cloudinary.com/{cloud}/")


def strict_upload_pid(url: object) -> str | None:
    """The asset id when `url` is exactly an upload to OUR cloud, else None.

    The canonical URL shape, the asset id the destroy path would parse, and
    our cloud name when it is configured. Shared by is_own_upload and
    request_photos.is_request_photo (MEH-4399), which differ only in the
    folder they accept.
    """
    if not isinstance(url, str):
        return None
    ours = business_photos.business_photo_id(
        url
    )  # MEH-4225: our bucket, one exact shape
    if ours is not None:
        return ours
    match = _CANONICAL.match(url)
    if match is None:
        return None
    pid = match.group("pid")
    if extract_public_id(url, bypass_reserved=True) != pid:
        return None
    if settings.cloudinary_cloud_name and not _on_our_cloud(url):
        return None
    return pid


def fixed_upload_pid(url: object) -> str | None:
    """strict_upload_pid, and the photo behind the address can never change.
    What a person approves rests only on such a photo (MEH-4899)."""
    pid = strict_upload_pid(url)
    return None if pid is None or pid.startswith(REPLACED_IN_PLACE) else pid


def is_own_upload(user: Any, url: object) -> bool:
    """Strict: `url` is exactly an upload of hers to OUR cloud, nothing else.

    MEH-4254 (rule-5a finding): the package-stamp photo is shown as evidence
    of what is printed on a package, so it must be bytes we hold. A URL on any
    other host could be swapped after admin approved it, and next/image throws
    on a host outside next.config's list. No grandfathering, no external host,
    no other cloud (when the cloud name is configured). Her avatar and owner
    photo do not count (MEH-4899): a new upload replaces them in place, under
    the same address.
    """
    pid = strict_upload_pid(url)
    return pid is not None and pid.startswith(_upload_folders(user))


def assert_own_certificate(user: Any, url: str) -> None:
    """A certificate is evidence and stays off the public path (MEH-3247), so a
    photo uploaded for the page does not count as one."""
    if business_photos.photo_shown_by(url) is not None:
        raise _not_hers()
    assert_own_upload(user, url)


def assert_own_upload(user: Any, new: object, old: object = None) -> None:
    """403 unless `new` is None, unchanged from `old`, or her own upload.

    Admins pass (they correct, they do not upload for the owner here)."""
    if new is None or new == old or getattr(user, "role", None) == "admin":
        return
    if not is_own_upload(user, new):
        raise _not_hers()


def assert_own_person_photo(user: Any, url: object, kind: str) -> None:
    """403 unless `url` is None or a photo of this kind she uploaded to us: an
    address of another site is refused too, unlike assert_own_new_images."""
    if url is not None and not is_own_person_photo(user, url, kind):
        raise _not_hers()


def _as_list(value: object) -> list[object]:
    if value is None:
        return []
    if isinstance(value, (list, tuple)):
        return list(value)
    return [value]


def assert_own_new_images(
    user: Any, new: object, old: object = None, *, kind: str | None = None
) -> None:
    """403 if `new` adds a Cloudinary URL the caller did not upload.

    `new` / `old` are a URL, a list of URLs, or None. URLs already in `old`
    pass unchecked (grandfathered). Admins may store any URL. `kind`: the field
    holds photos of people of this kind (people_photos.KINDS).
    """
    if getattr(user, "role", None) == "admin":
        return
    previous = set(_as_list(old))
    added: Iterable[object] = (u for u in _as_list(new) if u not in previous)
    if not all(is_allowed_new_url(user, url, kind) for url in added):
        raise _not_hers()
