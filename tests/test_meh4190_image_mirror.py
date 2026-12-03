"""MEH-4190: uploaded images are copied to Cloudflare R2 in three widths.

Runs the real `app.services.image_mirror` against a fake S3 client and a fake
Cloudinary download; asserts what lands in the bucket, not how it got there.
"""

import io

import pytest
from PIL import Image

from app.config import settings
from app.services import image_mirror
from app.services.image_mirror import (
    MIRROR_RATIOS,
    MIRROR_WIDTHS,
    mirror_image,
    mirror_path,
    render_variants,
)

KEYS_PER_IMAGE = len(MIRROR_RATIOS) * len(MIRROR_WIDTHS)
PATH = "v1733/mehamakor/u/ab/cd.jpg"

CLOUD = "dfzpscjks"
URL = f"https://res.cloudinary.com/{CLOUD}/image/upload/v1733/mehamakor/u/ab/cd.jpg"


class FakeS3:
    def __init__(self, existing=()):
        self.puts = {}
        self.existing = set(existing)

    def put_object(self, **kw):
        self.puts[kw["Key"]] = kw

    def head_object(self, **kw):
        if kw["Key"] not in self.existing:
            raise RuntimeError("404")


class FakeResp:
    def __init__(self, content):
        self.content = content

    def raise_for_status(self):
        return None


def _jpeg(width, height):
    buf = io.BytesIO()
    Image.new("RGB", (width, height), (40, 104, 83)).save(buf, "JPEG")
    return buf.getvalue()


@pytest.fixture
def r2(monkeypatch):
    monkeypatch.setattr(settings, "cloudinary_cloud_name", CLOUD)
    monkeypatch.setattr(settings, "r2_account_id", "acct")
    monkeypatch.setattr(settings, "r2_access_key_id", "key")
    monkeypatch.setattr(settings, "r2_secret_access_key", "secret")
    monkeypatch.setattr(settings, "r2_bucket", "mehamakor-images")


@pytest.mark.usefixtures("r2")
@pytest.mark.parametrize(
    ("url", "expected"),
    [
        (URL, "v1733/mehamakor/u/ab/cd.jpg"),
        (URL.replace(".jpg", ".HEIC"), "v1733/mehamakor/u/ab/cd.HEIC"),
        # a transformation already in the path: not a stored original
        (URL.replace("/upload/", "/upload/f_auto,q_auto/"), None),
        # another cloud: never ours to copy
        (URL.replace(CLOUD, "demo"), None),
        # query strings are not part of a stored image
        (URL + "?x=1", None),
        (URL.replace("/image/", "/video/"), None),
        ("https://evil.example/res.cloudinary.com/" + CLOUD, None),
        (None, None),
    ],
)
def test_mirror_path_only_plain_images_of_our_cloud(url, expected):
    assert mirror_path(url) == expected


def test_render_variants_crops_centred_caps_width_and_never_upscales():
    out = render_variants(_jpeg(1000, 500))
    sizes = {k: Image.open(io.BytesIO(b)).size for k, b in out.items()}
    assert sizes[("o", 320)] == (320, 160)
    assert sizes[("o", 1200)] == (1000, 500)  # never upscaled
    assert sizes[("1x1", 320)] == (320, 320)
    assert sizes[("1x1", 1200)] == (500, 500)  # the crop of a 1000x500
    assert sizes[("4x3", 640)] == (640, 480)
    assert sizes[("16x9", 640)] == (640, 360)
    assert sizes[("16x10", 320)] == (320, 200)
    assert len(out) == KEYS_PER_IMAGE  # no 1920 for a 1000px source
    assert list(out)[-1] == ("o", 1200)  # the done-marker is written last
    assert all(Image.open(io.BytesIO(b)).format == "WEBP" for b in out.values())


def test_a_wide_source_also_gets_1920_for_the_wide_shapes_only():
    out = render_variants(_jpeg(2400, 1350))
    wide = sorted(k for k in out if k[1] == 1920)
    assert wide == [("16x9", 1920), ("o", 1920)]
    assert Image.open(io.BytesIO(out[("16x9", 1920)])).size == (1920, 1080)


@pytest.mark.usefixtures("r2")
def test_mirror_image_writes_every_width_with_immutable_cache(monkeypatch):
    fetched = []
    monkeypatch.setattr(
        image_mirror.httpx,
        "get",
        lambda u, timeout: fetched.append(u) or FakeResp(_jpeg(800, 600)),
    )
    s3 = FakeS3()
    assert mirror_image(URL, client=s3) is True
    assert fetched == [URL]
    assert sorted(s3.puts) == sorted(
        f"{r}/w{w}/{PATH}" for r in MIRROR_RATIOS for w in MIRROR_WIDTHS
    )
    put = s3.puts[f"4x3/w640/{PATH}"]
    assert put["ContentType"] == "image/webp"
    assert put["CacheControl"] == "public, max-age=31536000, immutable"
    assert put["Bucket"] == "mehamakor-images"


@pytest.mark.usefixtures("r2")
def test_heic_is_fetched_as_jpeg_from_cloudinary(monkeypatch):
    fetched = []
    monkeypatch.setattr(
        image_mirror.httpx,
        "get",
        lambda u, timeout: fetched.append(u) or FakeResp(_jpeg(400, 300)),
    )
    heic = URL.replace(".jpg", ".heic")
    assert mirror_image(heic, client=FakeS3()) is True
    assert fetched == [heic.replace("/image/upload/", "/image/upload/f_jpg,q_95/")]


@pytest.mark.usefixtures("r2")
def test_skip_existing_does_not_download(monkeypatch):
    def boom(*_a, **_k):
        raise AssertionError("downloaded an image already in R2")

    monkeypatch.setattr(image_mirror.httpx, "get", boom)
    s3 = FakeS3(existing={f"o/w1200/{PATH}"})
    assert mirror_image(URL, client=s3, skip_existing=True) is True
    assert s3.puts == {}


def test_unconfigured_server_copies_nothing(monkeypatch):
    monkeypatch.setattr(settings, "cloudinary_cloud_name", CLOUD)
    monkeypatch.setattr(settings, "r2_bucket", "")
    s3 = FakeS3()
    assert mirror_image(URL, client=s3) is False
    assert s3.puts == {}


@pytest.mark.usefixtures("r2")
def test_failed_download_is_fail_open(monkeypatch):
    def down(*_a, **_k):
        raise OSError("cloudinary unreachable")

    monkeypatch.setattr(image_mirror.httpx, "get", down)
    s3 = FakeS3()
    assert mirror_image(URL, client=s3) is False
    assert s3.puts == {}


@pytest.mark.usefixtures("r2")
def test_kashrut_certificates_are_never_copied():
    cert = URL.replace("mehamakor/u/ab", "mehamakor/kashrut/u/ab")
    assert mirror_path(cert) is None


@pytest.mark.usefixtures("r2")
def test_sweep_copies_only_what_is_missing(monkeypatch):
    stored = [
        URL,
        URL.replace("cd.jpg", "ef.jpg"),
        URL.replace("mehamakor/u/ab", "mehamakor/kashrut/u/ab"),
    ]
    monkeypatch.setattr(image_mirror, "_stored_image_urls", lambda: stored)
    s3 = FakeS3(existing={f"o/w1200/{PATH}"})
    monkeypatch.setattr(image_mirror, "_client", lambda: s3)
    monkeypatch.setattr(image_mirror, "check_bucket_size", lambda c: 0)
    fetched = []
    monkeypatch.setattr(
        image_mirror.httpx,
        "get",
        lambda u, timeout: fetched.append(u) or FakeResp(_jpeg(500, 500)),
    )
    assert image_mirror.sweep_missing() == (2, 0)
    assert fetched == [URL.replace("cd.jpg", "ef.jpg")]
    assert len(s3.puts) == KEYS_PER_IMAGE


class ListingS3:
    def __init__(self, pages):
        self.pages = pages
        self.calls = []

    def list_objects_v2(self, **kw):
        self.calls.append(kw)
        return self.pages[len(self.calls) - 1]


@pytest.mark.usefixtures("r2")
@pytest.mark.parametrize(
    ("gb", "emails"),
    [(7.9, 0), (8.0, 1), (12, 1)],
)
def test_bucket_over_8gb_emails_the_admin(monkeypatch, gb, emails):
    from app.services import email as email_mod

    sent = []
    monkeypatch.setattr(email_mod, "send_email", lambda *a, **k: sent.append(a))
    monkeypatch.setattr(settings, "admin_email", "admin@example.com")
    half = int(gb * 1024**3 / 2)
    s3 = ListingS3(
        [
            {
                "Contents": [{"Size": half}],
                "IsTruncated": True,
                "NextContinuationToken": "t",
            },
            {"Contents": [{"Size": half}], "IsTruncated": False},
        ]
    )
    assert image_mirror.check_bucket_size(s3) == 2 * half
    assert s3.calls[1]["ContinuationToken"] == "t"  # the second page was read
    assert len(sent) == emails
