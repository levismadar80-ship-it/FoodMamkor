# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   image_type
Purpose:  Tell what kind of image a file is from its first bytes, never from its name.
Does NOT: hold a route; routers/upload.py does.
Related:  backend/app/routers/upload.py.
History:  Moved out of routers/upload.py, unchanged, because other files use it too (MEH-4467).
"""

# Magic-byte signatures for the image formats we allow. Much cheaper and
# less dependency-heavy than python-magic (which requires libmagic on the
# host). Covers the formats the frontend lets users upload; Cloudinary
# (resource_type="image") does the heavy transcode server-side.
#
# MEH-1152: HEIC/HEIF is the iPhone default (since iOS 11). It's an
# ISO-BMFF container — bytes 4-8 are b"ftyp" and bytes 8-12 carry the
# brand code. We accept the common still-image brands; Cloudinary ingests
# HEIC natively so no client/server transcode is needed here (the sniff
# gate was the only thing rejecting it).
_HEIF_BRANDS = frozenset(
    {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1"}
)


def _sniff_image_type(header: bytes) -> str | None:
    if len(header) < 12:
        return None
    if header.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return "webp"
    if header[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    # MEH-1152: HEIC/HEIF (iPhone default) — ISO-BMFF `ftyp` box + brand.
    # Single trailing return keeps the function under PLR0911 (max 6).
    is_heif = header[4:8] == b"ftyp" and header[8:12] in _HEIF_BRANDS
    return "heic" if is_heif else None
