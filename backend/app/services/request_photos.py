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
          backend/app/services/image_ownership.py strict_upload_pid.
History:  MEH-4399 (creation, Sapir 13/12: up to 3 photos, optional).
"""

from app.services.image_ownership import strict_upload_pid

# One folder for every request, apart from any account's folder: the sender
# has no account, and nothing here is shown on the site. Only the admin sees
# these URLs, in the lead's notes.
REQUEST_FOLDER = "mehamakor/requests"
MAX_REQUEST_PHOTOS = 3
NOT_OURS_DETAIL = "אפשר לצרף רק תמונות שהועלו בטופס הזה"


def is_request_photo(url: object) -> bool:
    """`url` is exactly an upload to our cloud, in the requests folder.

    Same strictness as image_ownership.is_own_upload (strict_upload_pid);
    only the folder differs.
    """
    pid = strict_upload_pid(url)
    return pid is not None and pid.startswith(REQUEST_FOLDER + "/")
