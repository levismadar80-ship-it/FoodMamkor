"""
Module:   request_photos
Purpose:  Photos a business attaches when it asks for a sample page
          (/recommend?mine=1): where they are stored, how many, and the one
          check that a URL in the request body came through our upload route.
Touches:  Nothing by itself (the upload is in routers/upload.py).
Does NOT: clean or store the file (routers/upload.py upload_request_photo, the
          same cleaning as a review photo), or write the lead
          (routers/business_suggestions.py).
Related:  backend/app/services/review_photos.py strip_metadata ·
          backend/app/services/image_ownership.py _CANONICAL.
History:  MEH-4399 (creation, Sapir 13/12: up to 3 photos, optional).
"""

from app.cloudinary_utils import extract_public_id
from app.config import settings
from app.services.image_ownership import _CANONICAL

# One folder for every request, apart from any account's folder: the sender
# has no account, and nothing here is shown on the site. Only the admin sees
# these URLs, in the lead's notes.
REQUEST_FOLDER = "mehamakor/requests"
MAX_REQUEST_PHOTOS = 3
NOT_OURS_DETAIL = "אפשר לצרף רק תמונות שהועלו בטופס הזה"


def is_request_photo(url: object) -> bool:
    """`url` is exactly an upload to our cloud, in the requests folder.

    Same strictness as image_ownership.is_own_upload: the canonical URL shape,
    the asset id the destroy path would parse, our cloud name when it is set.
    """
    if not isinstance(url, str):
        return False
    match = _CANONICAL.match(url)
    if match is None:
        return False
    pid = match.group("pid")
    if extract_public_id(url, bypass_reserved=True) != pid:
        return False
    cloud = settings.cloudinary_cloud_name
    if cloud and not url.startswith(f"https://res.cloudinary.com/{cloud}/"):
        return False
    return pid.startswith(REQUEST_FOLDER + "/")
