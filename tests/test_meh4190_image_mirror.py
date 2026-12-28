"""MEH-4190: uploaded images are copied to Cloudflare R2 in the site's crops
and widths, and the copies are deleted when the original goes.

Runs the real `app.services.image_mirror` against a fake S3 client and a fake
Cloudinary download; asserts what lands in the bucket, not how it got there.
"""

import io
from datetime import UTC, datetime, timedelta

import pytest
from PIL import Image, ImageChops

from app.config import settings
from app.services import image_mirror
from app.services.image_mirror import (
    MIRROR_RATIOS,
    MIRROR_WIDTHS,
    mirror_image,
    mirror_path,
    render_variants,
)

# The WebP copies plus the og JPEG (MEH-4190, 14/12).
KEYS_PER_IMAGE = len(MIRROR_RATIOS) * len(MIRROR_WIDTHS) + 1
PATH = "v1733/mehamakor/u/ab/cd.jpg"
DONE = f"done/v3/{PATH}"
LEGACY_DONE = f"done/v1/{PATH}"
OG = f"og/w1200/{PATH}"

CLOUD = "dfzpscjks"
URL = f"https://res.cloudinary.com/{CLOUD}/image/upload/v1733/mehamakor/u/ab/cd.jpg"
URL2 = URL.replace("cd.jpg", "ef.jpg")


class S3Error(Exception):
    def __init__(self, status):
        super().__init__(status)
        self.response = {"ResponseMetadata": {"HTTPStatusCode": status}}


class FakeS3:
    def __init__(self, existing=(), head_status=404, put_fails_on=None):
        self.puts = {}
        self.order = []
        self.deleted = []
        self.existing = dict.fromkeys(existing, 10)
        self.head_status = head_status
        self.put_fails_on = put_fails_on

    def put_object(self, **kw):
        if self.put_fails_on and self.put_fails_on in kw["Key"]:
            raise S3Error(500)
        self.puts[kw["Key"]] = kw
        self.order.append(kw["Key"])

    def head_object(self, **kw):
        if kw["Key"] not in self.existing:
            raise S3Error(self.head_status)

    def get_object(self, **kw):
        body = self.bodies.get(kw["Key"]) if hasattr(self, "bodies") else None
        if body is None:
            raise S3Error(404)
        return {"Body": io.BytesIO(body)}

    def delete_objects(self, **kw):
        self.deleted += [o["Key"] for o in kw["Delete"]["Objects"]]

    def list_objects_v2(self, **_kw):
        keys = {**self.existing, **dict.fromkeys(self.puts, 10)}
        return {"Contents": [{"Key": k, "Size": v} for k, v in keys.items()]}


class FakeResp:
    def __init__(self, content):
        self.content = content

    def raise_for_status(self):
        return None


def _jpeg(width, height):
    buf = io.BytesIO()
    Image.new("RGB", (width, height), (40, 104, 83)).save(buf, "JPEG")
    return buf.getvalue()


def _serve(monkeypatch, body, fetched=None):
    def get(u, timeout):
        if fetched is not None:
            fetched.append(u)
        return FakeResp(body)

    monkeypatch.setattr(image_mirror.httpx, "get", get)


@pytest.fixture(autouse=True)
def cloudinary_faces(monkeypatch):
    """Cloudinary's answer about faces, on a 900x1200 asset. A test puts the
    boxes ([x, y, width, height]) or an exception in it."""
    import cloudinary.api

    answer = {"faces": [], "asked": []}

    def resource(public_id, **kwargs):
        assert kwargs == {"faces": True}
        answer["asked"].append(public_id)
        if isinstance(answer["faces"], Exception):
            raise answer["faces"]
        return {"width": 900, "height": 1200, "faces": answer["faces"]}

    monkeypatch.setattr(cloudinary.api, "resource", resource)
    return answer


@pytest.fixture
def r2(monkeypatch):
    monkeypatch.setattr(settings, "cloudinary_cloud_name", CLOUD)
    monkeypatch.setattr(settings, "r2_account_id", "acct")
    monkeypatch.setattr(settings, "r2_images_access_key_id", "key")
    monkeypatch.setattr(settings, "r2_images_secret_access_key", "secret")
    monkeypatch.setattr(settings, "r2_images_bucket", "mehamakor-images")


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
        # path characters that must never reach an R2 key
        (URL.replace("ab/cd", "ab/../cd"), None),
        (URL.replace("ab/cd", "ab/c%2fd"), None),
        (URL.replace("ab/cd", "ab/c d"), None),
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
    webp = {k: b for k, b in out.items() if k != ("og", 1200)}
    assert all(Image.open(io.BytesIO(b)).format == "WEBP" for b in webp.values())
    og = Image.open(io.BytesIO(out[("og", 1200)]))
    assert (og.format, og.size) == ("JPEG", (1200, 630))  # filled, as c_fill did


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
        [f"{r}/w{w}/{PATH}" for r in MIRROR_RATIOS for w in MIRROR_WIDTHS] + [OG, DONE]
    )
    assert s3.order[-1] == DONE  # the marker only after every copy
    put = s3.puts[f"4x3/w640/{PATH}"]
    assert put["ContentType"] == "image/webp"
    assert put["CacheControl"] == "public, max-age=31536000, immutable"
    assert put["Bucket"] == "mehamakor-images"
    assert s3.puts[OG]["ContentType"] == "image/jpeg"
    assert s3.puts[OG]["CacheControl"] == "public, max-age=31536000, immutable"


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


def test_unconfigured_server_copies_nothing(monkeypatch):
    monkeypatch.setattr(settings, "cloudinary_cloud_name", CLOUD)
    monkeypatch.setattr(settings, "r2_images_bucket", "")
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
    assert s3.puts == {}  # no done marker: the sweep retries it


@pytest.mark.usefixtures("r2")
def test_a_photo_sent_with_a_request_is_never_copied():
    assert image_mirror.mirror_path(URL) is not None
    asked = URL.replace("mehamakor/u/ab", "mehamakor/requests/ab")
    assert asked != URL and image_mirror.mirror_path(asked) is None


@pytest.mark.usefixtures("r2")
def test_kashrut_certificates_are_never_copied():
    cert = URL.replace("mehamakor/u/ab", "mehamakor/kashrut/u/ab")
    assert mirror_path(cert) is None


@pytest.mark.usefixtures("r2")
def test_a_failed_wide_copy_leaves_the_image_unfinished(monkeypatch):
    # The old marker was o/w1200, written before o/w1920: a failed 1920 left
    # the hero marked done forever.
    _serve(monkeypatch, _jpeg(2400, 1350))
    s3 = FakeS3(put_fails_on="o/w1920/")
    assert mirror_image(URL, client=s3) is False
    assert DONE not in s3.puts


def _png16(value):
    buf = io.BytesIO()
    Image.new("I;16", (40, 30), value).save(buf, "PNG")
    return buf.getvalue()


def test_16_bit_png_keeps_its_grey():
    out = render_variants(_png16(32768))
    pixel = Image.open(io.BytesIO(out[("o", 320)])).convert("RGB").getpixel((5, 5))
    assert 120 <= pixel[0] <= 135, pixel  # was (255, 255, 255) before the fix


def test_a_very_tall_image_is_copied_within_the_webp_limit():
    out = render_variants(_jpeg(1200, 17000))
    w, h = Image.open(io.BytesIO(out[("o", 1200)])).size
    assert h <= 16383 and w < 1200


@pytest.mark.parametrize("size", [(1, 400), (9000, 9000)])
def test_unrenderable_sources_are_rejected(size):
    with pytest.raises(image_mirror.Unrenderable):
        render_variants(_jpeg(*size))


@pytest.mark.usefixtures("r2")
def test_unrenderable_image_is_marked_done_so_it_is_not_retried(monkeypatch):
    _serve(monkeypatch, b"not an image at all")
    s3 = FakeS3()
    assert mirror_image(URL, client=s3) is False
    assert list(s3.puts) == [DONE]
    assert s3.puts[DONE]["Body"] == b"unrenderable"


@pytest.mark.usefixtures("r2")
def test_schedule_mirror_runs_the_copy_on_its_own_pool(monkeypatch):
    submitted = []

    class Pool:
        def submit(self, fn, *args):
            submitted.append((fn, args))

    monkeypatch.setattr(image_mirror, "_executor", Pool())
    image_mirror.schedule_mirror(URL)
    image_mirror.schedule_mirror(URL.replace(CLOUD, "demo"))  # not ours
    image_mirror.schedule_mirror(None)
    assert submitted == [(image_mirror.mirror_image, (URL,))]


@pytest.mark.usefixtures("r2")
def test_schedule_mirror_never_fails_the_upload(monkeypatch):
    class Broken:
        def submit(self, *_a):
            raise RuntimeError("can't start new thread")

    monkeypatch.setattr(image_mirror, "_executor", Broken())
    assert image_mirror.schedule_mirror(URL) is None  # no exception


@pytest.mark.usefixtures("r2")
def test_destroying_the_original_deletes_its_copies(monkeypatch):
    from app import cloudinary_utils

    s3 = FakeS3()
    monkeypatch.setattr(image_mirror, "_client", lambda: s3)

    class Now:
        def submit(self, fn, *args):
            fn(*args)

    monkeypatch.setattr(image_mirror, "_executor", Now())
    monkeypatch.setattr(settings, "cloudinary_api_key", "k")
    monkeypatch.setattr(settings, "cloudinary_api_secret", "s")
    import cloudinary.uploader

    monkeypatch.setattr(
        cloudinary.uploader, "destroy", lambda *a, **k: {"result": "ok"}
    )
    assert cloudinary_utils.destroy_image(URL) is True
    assert DONE in s3.deleted
    assert f"4x3/w640/{PATH}" in s3.deleted
    assert f"o/w1920/{PATH}" in s3.deleted


@pytest.fixture
def sweep(monkeypatch):
    monkeypatch.setattr(image_mirror, "check_bucket_size", lambda size: None)
    reports = []
    monkeypatch.setattr(image_mirror, "_report_sweep", reports.append)

    def run(stored, s3, **kwargs):
        monkeypatch.setattr(image_mirror, "_stored_image_urls", lambda: stored)
        monkeypatch.setattr(image_mirror, "_client", lambda: s3)
        return image_mirror.sweep_missing(**kwargs)

    run.reports = reports
    return run


@pytest.mark.usefixtures("r2")
def test_sweep_copies_only_what_is_missing(monkeypatch, sweep):
    stored = [URL, URL2, URL.replace("mehamakor/u/ab", "mehamakor/kashrut/u/ab")]
    s3 = FakeS3(existing={DONE})
    fetched = []
    _serve(monkeypatch, _jpeg(500, 500), fetched)
    assert sweep(stored, s3) == (1, 0)
    assert fetched == [URL2]
    assert len(s3.puts) == KEYS_PER_IMAGE + 1
    assert sweep.reports == []


@pytest.mark.usefixtures("r2")
def test_sweep_stops_when_r2_refuses_instead_of_downloading_everything(
    monkeypatch, sweep
):
    # A revoked token answers 403 to every HEAD. The old code read that as
    # "missing" and downloaded every image from Cloudinary each night.
    stored = [URL.replace("cd.jpg", f"img{i}.jpg") for i in range(10)]
    fetched = []
    _serve(monkeypatch, _jpeg(500, 500), fetched)
    copied, failed = sweep(stored, FakeS3(head_status=403))
    assert (copied, failed) == (0, image_mirror.SWEEP_MAX_CONSECUTIVE_FAILURES)
    assert fetched == []
    assert sweep.reports  # Sentry hears about it


@pytest.mark.usefixtures("r2")
def test_sweep_copies_at_most_the_nightly_cap(monkeypatch, sweep):
    monkeypatch.setattr(image_mirror, "SWEEP_MAX_COPIES", 2)
    stored = [URL.replace("cd.jpg", f"img{i}.jpg") for i in range(5)]
    _serve(monkeypatch, _jpeg(400, 300))
    assert sweep(stored, FakeS3()) == (2, 0)


@pytest.mark.usefixtures("r2")
def test_sweep_deletes_copies_whose_original_is_gone(monkeypatch, sweep):
    gone = PATH.replace("v1733", "v1000")  # an older avatar version
    s3 = FakeS3(
        existing={DONE, f"4x3/w320/{PATH}", f"done/v1/{gone}", f"o/w640/{gone}"}
    )
    assert sweep([URL], s3) == (0, 0)
    assert sorted(s3.deleted) == sorted([f"done/v1/{gone}", f"o/w640/{gone}"])


@pytest.mark.usefixtures("r2")
def test_sweep_deletes_only_keys_the_mirror_writes(sweep):
    # 25/12: the bucket also held the map's background (65 packs and
    # ready.txt). The sweep read them as orphans and deleted all 66.
    gone = PATH.replace("v1733", "v1000")
    not_ours = {
        "tiles/v1/ready.txt",
        "tiles/v1/he/9/1_2.bin",
        "some-new-folder/w640/photo.webp",
        f"some-new-folder/w640/{gone}",
        "one-file-at-the-top.txt",
        "o/w640/not-a-version/photo.jpg",
        "done/notes.txt",
    }
    ours = set(image_mirror.all_keys(gone)) | {f"4x3/w999/{gone}"}
    s3 = FakeS3(existing={DONE} | not_ours | ours)
    assert sweep([URL], s3) == (0, 0)
    assert set(s3.deleted) == ours


@pytest.mark.usefixtures("r2")
def test_sweep_never_prunes_on_an_empty_listing(sweep):
    s3 = FakeS3(existing={DONE, f"4x3/w320/{PATH}"})
    assert sweep([], s3) == (0, 0)
    assert s3.deleted == []


def _bucket_of(n_images):
    """n_images originals, each with its done marker and one copy: 2n keys."""
    paths = [PATH.replace("cd.jpg", f"img{i}.jpg") for i in range(n_images)]
    keys = {f"done/v3/{p}" for p in paths} | {f"4x3/w320/{p}" for p in paths}
    urls = [URL.replace("cd.jpg", f"img{i}.jpg") for i in range(n_images)]
    return urls, keys


@pytest.mark.usefixtures("r2")
def test_a_short_listing_deletes_nothing_and_is_reported(sweep):
    # Cloudinary lists 1 image of 300 (account disabled, a paging bug): 598 of
    # the 600 keys look like orphans. They are the backup; none is deleted.
    urls, keys = _bucket_of(300)
    s3 = FakeS3(existing=keys)
    sweep(urls[:1], s3)
    assert s3.deleted == []
    assert sweep.reports == [
        "refused to delete 598 of 600 copies (limit 100); nothing deleted"
    ]


@pytest.mark.usefixtures("r2")
def test_deletes_up_to_the_limit_and_not_one_more(monkeypatch, sweep):
    monkeypatch.setattr(image_mirror, "SWEEP_MAX_DELETE_KEYS", 4)
    urls, keys = _bucket_of(10)  # 20 keys: the limit is max(4, 2) = 4
    s3 = FakeS3(existing=keys)
    sweep(urls[2:], s3)  # 2 images gone = 4 keys: at the limit, deleted
    assert len(s3.deleted) == 4
    assert sweep.reports == []
    s3 = FakeS3(existing=keys)
    sweep(urls[3:], s3)  # 3 images gone = 6 keys: over it, nothing deleted
    assert s3.deleted == []
    assert len(sweep.reports) == 1


@pytest.mark.usefixtures("r2")
def test_a_dry_run_deletes_nothing(monkeypatch):
    monkeypatch.setattr(image_mirror, "check_bucket_size", lambda size: None)
    urls, keys = _bucket_of(10)
    s3 = FakeS3(existing=keys)
    monkeypatch.setattr(image_mirror, "_stored_image_urls", lambda: urls[1:])
    monkeypatch.setattr(image_mirror, "_client", lambda: s3)
    image_mirror.sweep_missing(dry_run=True)
    assert s3.deleted == []
    image_mirror.sweep_missing()
    assert len(s3.deleted) == 2  # the control: the same input deletes when not dry


@pytest.mark.usefixtures("r2")
def test_a_dry_run_over_the_limit_reports_nothing_and_deletes_nothing(sweep):
    urls, keys = _bucket_of(300)
    s3 = FakeS3(existing=keys)
    sweep(urls[:1], s3, dry_run=True)
    assert s3.deleted == []
    assert sweep.reports == []


@pytest.mark.usefixtures("r2")
def test_an_explicit_max_delete_is_the_way_out_of_a_refusal(sweep):
    # The nightly refusal repeats; one run with a checked number clears it.
    urls, keys = _bucket_of(300)
    s3 = FakeS3(existing=keys)
    sweep(urls[:100], s3, max_delete=400)
    assert len(s3.deleted) == 400
    assert sweep.reports == []
    s3 = FakeS3(existing=keys)
    sweep(urls[:100], s3, max_delete=399)  # one short: refused as before
    assert s3.deleted == []
    assert len(sweep.reports) == 1


def test_the_limit_grows_with_the_bucket():
    assert image_mirror.delete_limit(0) == image_mirror.SWEEP_MAX_DELETE_KEYS
    assert image_mirror.delete_limit(5_000) == 500
    assert image_mirror.delete_limit(1_009) == image_mirror.SWEEP_MAX_DELETE_KEYS
    assert image_mirror.delete_limit(1_019) == 101


@pytest.mark.usefixtures("r2")
def test_a_failed_listing_is_reported(monkeypatch, sweep):
    def down():
        raise OSError("cloudinary admin api down")

    monkeypatch.setattr(image_mirror, "_stored_image_urls", down)
    monkeypatch.setattr(image_mirror, "_client", FakeS3)
    assert image_mirror.sweep_missing() == (0, 0)
    assert sweep.reports == ["listing failed: OSError"]


@pytest.mark.usefixtures("r2")
@pytest.mark.parametrize(("gb", "emails"), [(7.9, 0), (8.0, 1), (12, 1)])
def test_bucket_over_8gb_emails_the_admin(monkeypatch, gb, emails):
    from app.services import email as email_mod

    sent = []
    monkeypatch.setattr(email_mod, "send_email", lambda *a, **k: sent.append(a))
    monkeypatch.setattr(settings, "admin_email", "admin@example.com")
    image_mirror.check_bucket_size(int(gb * 1024**3))
    assert len(sent) == emails


def test_list_bucket_reads_every_page():
    class Paged:
        def __init__(self):
            self.calls = []

        def list_objects_v2(self, **kw):
            self.calls.append(kw)
            if len(self.calls) == 1:
                return {
                    "Contents": [{"Key": "a", "Size": 1}],
                    "IsTruncated": True,
                    "NextContinuationToken": "t",
                }
            return {"Contents": [{"Key": "b", "Size": 2}], "IsTruncated": False}

    s3 = Paged()
    assert image_mirror.list_bucket(s3) == {"a": 1, "b": 2}
    assert s3.calls[1]["ContinuationToken"] == "t"


# MEH-4190 (14/12): the og JPEG. An image finished under done/v1 already has
# its WebP copies in R2; the sweep adds the og copy from the R2 copy and never
# downloads the image from Cloudinary again.


@pytest.mark.usefixtures("r2")
def test_a_v1_image_gets_its_og_copy_from_r2_not_cloudinary(monkeypatch, sweep):
    s3 = FakeS3(existing={LEGACY_DONE})
    s3.bodies = {f"o/w1200/{PATH}": _jpeg(900, 1200)}
    fetched = []
    _serve(monkeypatch, _jpeg(500, 500), fetched)
    assert sweep([URL], s3) == (1, 0)
    assert fetched == []  # nothing from Cloudinary
    assert s3.order == [OG, DONE]
    og = Image.open(io.BytesIO(s3.puts[OG]["Body"]))
    assert (og.format, og.size) == ("JPEG", (1200, 630))
    assert s3.puts[OG]["ContentType"] == "image/jpeg"
    assert sweep.reports == []


@pytest.mark.usefixtures("r2")
def test_a_v1_image_whose_r2_copy_is_gone_is_copied_in_full(monkeypatch, sweep):
    s3 = FakeS3(existing={LEGACY_DONE})
    fetched = []
    _serve(monkeypatch, _jpeg(800, 600), fetched)
    assert sweep([URL], s3) == (1, 0)
    assert fetched == [URL]
    assert len(s3.puts) == KEYS_PER_IMAGE + 1  # every copy, og and the marker
    assert s3.order[-1] == DONE


@pytest.mark.usefixtures("r2")
def test_a_v1_marker_is_not_an_orphan(sweep):
    s3 = FakeS3(existing={DONE, LEGACY_DONE, OG})
    sweep([URL], s3)
    assert s3.deleted == []


def test_deleting_an_image_drops_its_og_copy_and_both_markers():
    keys = image_mirror.all_keys(PATH)
    assert {OG, DONE, LEGACY_DONE} <= set(keys)


def test_a_transparent_logo_goes_on_white():
    buf = io.BytesIO()
    Image.new("RGBA", (600, 600), (0, 0, 0, 0)).save(buf, "PNG")
    og = Image.open(io.BytesIO(render_variants(buf.getvalue())[("og", 1200)]))
    assert og.mode == "RGB"
    assert og.getpixel((600, 315)) == (255, 255, 255)


def _save_jpeg(img, quality=None):
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=quality, optimize=True, progressive=True)
    return buf.getvalue()


def test_a_noisy_photo_still_gets_an_og_copy_under_300kb():
    # Seeded noise is JPEG's worst case: at the default q82 it is ~477 KB, and
    # WhatsApp drops a link-preview image above ~300 KB.
    import random

    noise = random.Random(4190).randbytes(1200 * 630 * 3)
    source = _save_jpeg(Image.frombytes("RGB", (1200, 630), noise), quality=95)
    og = render_variants(source)[("og", 1200)]
    assert len(og) <= 300 * 1024, f"{len(og) // 1024} KB"
    assert Image.open(io.BytesIO(og)).size == (1200, 630)


def test_an_ordinary_photo_keeps_the_full_og_quality():
    gradient = Image.linear_gradient("L").resize((1200, 630)).convert("RGB")
    og = render_variants(_save_jpeg(gradient, quality=95))[("og", 1200)]
    filled = Image.open(io.BytesIO(og))
    assert len(og) < 100 * 1024
    # Same quantisation tables as a q82 save: the ladder did not step down.
    assert (
        filled.quantization
        == Image.open(io.BytesIO(_save_jpeg(filled, 82))).quantization
    )


# MEH-4813: a crop keeps the faces in. The photo below is green with a red
# "face", so the red pixels in a copy say how much of the face it shows.


def _portrait(faces, size=(900, 1200)):
    img = Image.new("RGB", size, (40, 104, 83))
    for x, y, w, h in faces:
        img.paste((230, 20, 20), (x, y, x + w, y + h))
    return _save_jpeg(img, quality=95)


def _red_share(body, crop_scale):
    """Red pixels of a copy, in pixels of the source."""
    img = Image.open(io.BytesIO(body)).convert("RGB")
    r, g, b = img.split()
    is_red = [
        band.point(rule)
        for band, rule in (
            (r, lambda v: 255 * (v > 150)),
            (g, lambda v: 255 * (v < 110)),
            (b, lambda v: 255 * (v < 110)),
        )
    ]
    both = ImageChops.darker(ImageChops.darker(*is_red[:2]), is_red[2])
    red = both.histogram()[255]
    return red * (crop_scale / img.width) ** 2


ALL_CROPS = ["4x3", "16x10", "1x1", "16x9", "og"]


@pytest.mark.usefixtures("r2")
@pytest.mark.parametrize("crop", ALL_CROPS)
@pytest.mark.parametrize(
    "faces",
    [
        [[400, 60, 200, 260]],  # near the top: the centred crop cut it
        [[300, 900, 200, 260]],  # near the bottom
        [[100, 80, 150, 200], [600, 160, 150, 200]],  # two people
    ],
)
def test_faces_stay_whole_in_every_crop(monkeypatch, cloudinary_faces, crop, faces):
    cloudinary_faces["faces"] = faces
    _serve(monkeypatch, _portrait(faces))
    s3 = FakeS3()
    assert mirror_image(URL, s3) is True
    body = s3.puts[f"{crop}/w1200/{PATH}"]["Body"]
    whole = sum(w * h for _x, _y, w, h in faces)
    assert _red_share(body, 900) == pytest.approx(whole, rel=0.04)
    assert cloudinary_faces["asked"] == ["mehamakor/u/ab/cd"]


@pytest.mark.usefixtures("r2")
def test_a_face_already_in_the_centre_does_not_move_the_crop():
    keep = image_mirror.Box(0.4, 0.45, 0.6, 0.55)
    img = Image.open(io.BytesIO(_portrait([[0, 0, 900, 300]])))
    assert (
        image_mirror._crop_to(img, (4, 3), keep).tobytes()
        == image_mirror._crop_to(img, (4, 3)).tobytes()
    )


def test_a_face_too_tall_for_the_crop_keeps_the_forehead():
    assert image_mirror._window(1200, 500, (0.1, 0.9)) == 120


@pytest.mark.usefixtures("r2")
def test_a_wide_photo_is_not_asked_about(monkeypatch, cloudinary_faces):
    _serve(monkeypatch, _jpeg(1200, 800))
    mirror_image(URL, FakeS3())
    assert cloudinary_faces["asked"] == []


@pytest.mark.usefixtures("r2")
def test_no_answer_shows_the_photo_and_asks_again_at_night(
    monkeypatch, sweep, cloudinary_faces
):
    cloudinary_faces["faces"] = RuntimeError("rate limited")
    fetched = []
    _serve(monkeypatch, _jpeg(900, 1200), fetched)
    s3 = FakeS3()
    assert mirror_image(URL, s3) is True
    assert f"4x3/w640/{PATH}" in s3.puts
    assert DONE not in s3.puts
    # The night after, still no answer: reported, nothing downloaded again.
    s3.existing = dict.fromkeys(s3.puts, 10)
    s3.bodies = {f"o/w1200/{PATH}": s3.puts[f"o/w1200/{PATH}"]["Body"]}
    assert sweep([URL], s3) == (0, 0)
    assert sweep.reports == ["1 photos got no answer about faces tonight"]
    assert DONE not in s3.puts
    cloudinary_faces["faces"] = []
    assert sweep([URL], s3) == (1, 0)
    assert DONE in s3.puts
    assert fetched == [URL]


def _older_photos(n):
    paths = [PATH.replace("cd", f"cd{i}") for i in range(n)]
    s3 = FakeS3(existing={f"done/v2/{p}" for p in paths})
    s3.bodies = {f"o/w1200/{p}": _jpeg(900, 1200) for p in paths}
    return [URL.replace(PATH, p) for p in paths], s3


@pytest.mark.usefixtures("r2")
def test_photos_with_no_answer_do_not_block_a_new_photo(
    monkeypatch, sweep, cloudinary_faces
):
    cloudinary_faces["faces"] = RuntimeError("rate limited")
    older, s3 = _older_photos(5)
    _serve(monkeypatch, _jpeg(1200, 800))
    assert sweep([*older, URL], s3) == (1, 0)
    assert DONE in s3.puts
    assert len(cloudinary_faces["asked"]) == 3  # then it stops asking


@pytest.mark.usefixtures("r2")
def test_a_night_asks_about_a_limited_number_of_photos(
    monkeypatch, sweep, cloudinary_faces
):
    monkeypatch.setattr(image_mirror, "SWEEP_MAX_FACE_LOOKUPS", 2)
    older, s3 = _older_photos(4)
    assert sweep(older, s3) == (2, 0)
    assert len(cloudinary_faces["asked"]) == 2
    assert sweep.reports == []


@pytest.mark.usefixtures("r2")
def test_boxes_of_a_photo_stored_on_its_side_are_not_used(cloudinary_faces):
    cloudinary_faces["faces"] = [[400, 60, 200, 260]]  # on a 900x1200 asset
    assert image_mirror.faces_in(PATH, (900, 1200)) is not None
    assert image_mirror.faces_in(PATH, (1200, 900)) is None


def test_a_photo_with_a_rotate_tag_is_measured_upright():
    exif = Image.Exif()
    exif[0x0112] = 6
    buf = io.BytesIO()
    Image.new("RGB", (1200, 900)).save(buf, "JPEG", exif=exif)
    assert image_mirror._upright_size(buf.getvalue()) == (900, 1200)


@pytest.mark.usefixtures("r2")
@pytest.mark.parametrize("marker", ["done/v1", "done/v2"])
def test_the_sweep_copies_an_older_photo_again_only_when_it_has_a_face(
    monkeypatch, sweep, cloudinary_faces, marker
):
    faces = [[400, 60, 200, 260]]
    cloudinary_faces["faces"] = faces
    s3 = FakeS3(existing={f"{marker}/{PATH}"})
    s3.bodies = {f"o/w1200/{PATH}": _portrait(faces)}
    fetched = []
    _serve(monkeypatch, _portrait(faces), fetched)
    assert sweep([URL], s3) == (1, 0)
    assert fetched == [URL]
    assert _red_share(s3.puts[f"4x3/w1200/{PATH}"]["Body"], 900) == pytest.approx(
        200 * 260, rel=0.04
    )
    assert len(cloudinary_faces["asked"]) == 1
    assert s3.order[-1] == DONE


# ---- the hourly copy of new images (26/12/2026) ---------------------------


@pytest.fixture
def hourly(monkeypatch):
    """copy_new_images against a fake Cloudinary listing and a fake R2."""
    import cloudinary.api

    reports, asked = [], []
    monkeypatch.setattr(image_mirror, "_report_sweep", reports.append)

    def run(added, s3):
        def resources(**kwargs):
            asked.append(kwargs)
            if isinstance(added, Exception):
                raise added
            return {"resources": [{"secure_url": u} for u in added]}

        monkeypatch.setattr(cloudinary.api, "resources", resources)
        monkeypatch.setattr(image_mirror, "_client", lambda: s3)
        return image_mirror.copy_new_images()

    run.reports, run.asked = reports, asked
    return run


@pytest.mark.usefixtures("r2")
def test_a_photo_put_in_by_hand_is_copied_within_the_hour(monkeypatch, hourly):
    s3 = FakeS3(existing={DONE, "4x3/w640/v1/somebody/else.jpg"})
    fetched = []
    _serve(monkeypatch, _jpeg(500, 500), fetched)
    before = datetime.now(UTC)

    assert hourly([URL, URL2], s3) == (1, 0)

    assert fetched == [URL2]  # URL has its copy
    assert s3.deleted == []  # a short listing is never a reason to delete
    (call,) = hourly.asked
    assert call["direction"] == "asc"  # "desc" lists what is older than start_at
    since = datetime.strptime(call["start_at"], "%Y-%m-%dT%H:%M:%SZ").replace(
        tzinfo=UTC
    )
    assert timedelta(hours=2) < before - since < timedelta(hours=4)


@pytest.mark.usefixtures("r2")
def test_nothing_new_copies_nothing_and_says_nothing(hourly):
    assert hourly([], FakeS3()) == (0, 0)
    assert hourly.reports == []


@pytest.mark.usefixtures("r2")
def test_a_failed_hourly_listing_is_reported_and_does_not_raise(hourly):
    assert hourly(RuntimeError("limit"), FakeS3()) == (0, 0)
    assert hourly.reports == ["hourly copy failed: RuntimeError"]


@pytest.mark.usefixtures("r2")
def test_the_nightly_sweep_still_lists_everything(monkeypatch, hourly):
    hourly([], FakeS3())
    hourly.asked.clear()
    image_mirror._stored_image_urls()
    assert "start_at" not in hourly.asked[0]


@pytest.mark.parametrize("production", [True, False])
def test_both_copy_jobs_run_in_production_only(monkeypatch, production):
    from unittest.mock import MagicMock

    monkeypatch.setattr("app.services.outbound_guard.is_production", lambda: production)
    scheduler = MagicMock()
    assert image_mirror.register_image_mirror_sweep(scheduler) is production
    ids = {c.kwargs["id"] for c in scheduler.add_job.call_args_list}
    expected = {image_mirror.SWEEP_JOB_ID, image_mirror.NEW_IMAGES_JOB_ID}
    assert ids == (expected if production else set())
