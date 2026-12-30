"""MEH-375: pytest for cloudinary_utils helpers (extract_public_id + destroy_image).

These are pure unit tests — no DB, no FastAPI test client. The Cloudinary
HTTP API is mocked via monkeypatch on `cloudinary.uploader.destroy`,
which `destroy_image` lazy-imports inside its try block. Because the
import is real (cloudinary package is a project dependency), patching
the attribute on the live module is enough.
"""

import logging
import re
from pathlib import Path

import pytest

from app import cloudinary_utils
from app.cloudinary_utils import (
    CLOUDINARY_TIMEOUT_S,
    destroy_image,
    destroy_removed_images,
    extract_public_id,
)


# An address with a version (v123…/folder/name.jpg), as the site's code writes it.
_SITE_PICTURE = re.compile(r"/v\d{6,}/([\w./-]+?)\.(?:jpe?g|png|webp|avif)")

# ---------- extract_public_id ----------


class TestExtractPublicId:
    def test_plain_url_no_transforms_no_version(self):
        url = "https://res.cloudinary.com/mehamakor/image/upload/mehamakor/abc123.jpg"
        assert extract_public_id(url) == "mehamakor/abc123"

    def test_single_transform_group(self):
        url = "https://res.cloudinary.com/mehamakor/image/upload/w_400,h_400/mehamakor/avatars/abc123.jpg"
        assert extract_public_id(url) == "mehamakor/avatars/abc123"

    def test_chained_transform_groups(self):
        url = (
            "https://res.cloudinary.com/mehamakor/image/upload/"
            "w_400,h_400/c_fill/f_auto/mehamakor/avatars/abc123.jpg"
        )
        assert extract_public_id(url) == "mehamakor/avatars/abc123"

    def test_version_segment_only(self):
        url = "https://res.cloudinary.com/mehamakor/image/upload/v1234567890/mehamakor/abc123.jpg"
        assert extract_public_id(url) == "mehamakor/abc123"

    def test_transforms_and_version_combined(self):
        url = (
            "https://res.cloudinary.com/mehamakor/image/upload/"
            "w_400,h_400,c_fill,g_face/v1234567890/mehamakor/avatars/abc123.jpg"
        )
        assert extract_public_id(url) == "mehamakor/avatars/abc123"

    def test_dots_in_mid_path_extension_stripped_from_leaf_only(self):
        url = "https://res.cloudinary.com/mehamakor/image/upload/v1/mehamakor/avatars/foo.bar.jpg"
        assert extract_public_id(url) == "mehamakor/avatars/foo.bar"

    def test_user_prefixed_public_id_at_leaf_not_treated_as_transform(self):
        # Chunk B will switch /upload/avatar to public_id=f"user_{user.id}".
        # The `user_` leaf must not be confused with a transformation segment
        # (transformation regex matches segment[0], leaf is segment[-1]).
        url = "https://res.cloudinary.com/mehamakor/image/upload/v1/mehamakor/avatars/user_abc123.jpg"
        assert extract_public_id(url) == "mehamakor/avatars/user_abc123"

    def test_reserved_story_card_namespace_returns_none(self):
        url = "https://res.cloudinary.com/mehamakor/image/upload/v1/mehamakor/producers/some-uuid/story-card.jpg"
        assert extract_public_id(url) is None

    def test_placeholder_url_returns_none(self):
        assert extract_public_id("/placeholder-image.png") is None
        assert extract_public_id("/placeholder-image.png?avatar=abc123") is None

    def test_non_cloudinary_url_returns_none(self):
        assert (
            extract_public_id("https://lh3.googleusercontent.com/a/ACg8ocAbc123")
            is None
        )
        assert extract_public_id("https://example.com/foo.jpg") is None

    def test_none_empty_and_non_string_input_returns_none(self):
        assert extract_public_id(None) is None
        assert extract_public_id("") is None
        assert extract_public_id(12345) is None  # type: ignore[arg-type]
        assert extract_public_id([]) is None  # type: ignore[arg-type]

    def test_cloudinary_host_without_upload_marker_returns_none(self):
        url = "https://res.cloudinary.com/mehamakor/image/fetch/mehamakor/abc123.jpg"
        assert extract_public_id(url) is None

    def test_upload_marker_with_empty_tail_returns_none(self):
        url = "https://res.cloudinary.com/mehamakor/image/upload/"
        assert extract_public_id(url) is None

    def test_query_string_stripped_before_parsing(self):
        url = "https://res.cloudinary.com/mehamakor/image/upload/v1/mehamakor/abc.jpg?_a=ATAB"
        assert extract_public_id(url) == "mehamakor/abc"

    def test_signed_url_parsing(self):
        """MEH-3319: the signature segment Cloudinary puts straight after
        `upload/` is dropped like a transformation or a version segment.

        This case was held as `xfail(strict=True)` with no card number until
        MEH-3319 — the marker is gone, not re-worded, because with the fix in
        place a strict xfail reads as XPASS and fails."""
        url = (
            "https://res.cloudinary.com/mehamakor/image/upload/"
            "s--abc123def--/v1/mehamakor/avatars/user_abc.jpg"
        )
        assert extract_public_id(url) == "mehamakor/avatars/user_abc"

    def test_signed_url_with_transformations_and_no_version(self):
        """MEH-3319: signature first, then chained transforms, no version —
        the other shape Cloudinary emits. The `w_400,h_400` and `c_fill`
        groups were already dropped; only the signature was not."""
        url = (
            "https://res.cloudinary.com/mehamakor/image/upload/"
            "s--Ab9_x-Z1--/w_400,h_400/c_fill/mehamakor/avatars/user_abc.webp"
        )
        assert extract_public_id(url) == "mehamakor/avatars/user_abc"

    def test_signed_url_in_the_reserved_namespace_is_still_rejected(self):
        """MEH-3319 must not open a hole in the MEH-375 reject list: once the
        signature is parsed away, the reserved prefix has to still match.

        The `bypass_reserved=True` half is the half that discriminates, and the
        independent reviewer (rule 5a) was right to say so: the first assertion
        also passes against the OLD code, but for the wrong reason — the junk
        id it used to return (`s--abc123def--/v1/mehamakor/producers/...`) did
        not match the reserved prefix either, so it fell through to None by
        accident. The second assertion is what pins the parse."""
        url = (
            "https://res.cloudinary.com/mehamakor/image/upload/"
            "s--abc123def--/v1/mehamakor/producers/42/story-card.jpg"
        )
        assert extract_public_id(url) is None
        assert (
            extract_public_id(url, bypass_reserved=True)
            == "mehamakor/producers/42/story-card"
        )

    def test_a_public_id_that_merely_starts_with_s_is_not_a_signature(self):
        """MEH-3319: the signature pattern is anchored on both ends and needs
        BOTH `s--` and the trailing `--`, so a real folder is never eaten."""
        url = (
            "https://res.cloudinary.com/mehamakor/image/upload/"
            "v1/s--not-a-signature/leaf.jpg"
        )
        assert extract_public_id(url) == "s--not-a-signature/leaf"


# ---------- destroy_image ----------


@pytest.fixture
def cloudinary_configured(monkeypatch):
    """Pretend Cloudinary is wired up so destroy_image doesn't short-circuit
    on the dev-fallback path. Individual tests still control whether the
    actual destroy call is recorded or raises."""
    from app import cloudinary_utils

    monkeypatch.setattr(
        cloudinary_utils.settings, "cloudinary_cloud_name", "test-cloud"
    )
    monkeypatch.setattr(cloudinary_utils.settings, "cloudinary_api_key", "key")
    monkeypatch.setattr(cloudinary_utils.settings, "cloudinary_api_secret", "secret")


def _install_destroy_recorder(monkeypatch, return_value=None, raises=None):
    """Patch cloudinary.uploader.destroy with a recorder. Returns the
    `calls` list so tests can assert call count + kwargs."""
    import cloudinary.uploader

    calls: list[dict] = []

    def fake_destroy(*args, **kwargs):
        calls.append({"args": args, "kwargs": kwargs})
        if raises is not None:
            raise raises
        return return_value

    monkeypatch.setattr(cloudinary.uploader, "destroy", fake_destroy)
    return calls


class TestDestroyImage:
    def test_non_cloudinary_url_returns_true_and_skips_call(
        self, monkeypatch, cloudinary_configured
    ):
        calls = _install_destroy_recorder(monkeypatch)
        assert destroy_image("https://lh3.googleusercontent.com/a/ACg8ocAbc") is True
        assert calls == []

    def test_reserved_namespace_returns_true_and_skips_call(
        self, monkeypatch, cloudinary_configured
    ):
        calls = _install_destroy_recorder(monkeypatch)
        url = "https://res.cloudinary.com/mehamakor/image/upload/v1/mehamakor/producers/abc/story-card.jpg"
        assert destroy_image(url) is True
        assert calls == []

    def test_placeholder_url_returns_true_and_skips_call(
        self, monkeypatch, cloudinary_configured
    ):
        calls = _install_destroy_recorder(monkeypatch)
        assert destroy_image("/placeholder-image.png?avatar=abc") is True
        assert calls == []

    def test_none_input_returns_true_and_skips_call(
        self, monkeypatch, cloudinary_configured
    ):
        calls = _install_destroy_recorder(monkeypatch)
        assert destroy_image(None) is True
        assert destroy_image("") is True
        assert calls == []

    def test_cloudinary_unconfigured_returns_true_and_skips_call(self, monkeypatch):
        from app import cloudinary_utils

        monkeypatch.setattr(cloudinary_utils.settings, "cloudinary_cloud_name", None)
        calls = _install_destroy_recorder(monkeypatch)
        url = "https://res.cloudinary.com/mehamakor/image/upload/v1/mehamakor/abc.jpg"
        assert destroy_image(url) is True
        assert calls == []

    def test_every_picture_the_site_names_is_protected(self):
        """Reads the source: a picture's address is data, nothing runs it."""
        frontend = Path(__file__).resolve().parent.parent / "frontend"
        sources = [
            path.read_text(encoding="utf-8")
            for folder in ("app", "components", "lib", "messages")
            for path in (frontend / folder).rglob("*")
            if path.is_file() and path.suffix in {".js", ".jsx", ".ts", ".tsx", ".json"}
        ]
        named = {m.group(1) for s in sources for m in _SITE_PICTURE.finditer(s)}
        # An uploaded photo only the code shows is taken down after 30 days (MEH-4225).
        assert not [s for s in sources if re.search(r"/photos/[0-9a-f]{8,}/", s)]
        assert "home/hero-produce" in named  # control: the search finds pictures
        assert [
            p for p in sorted(named) if not p.startswith(cloudinary_utils.SITE_PICTURES)
        ] == []

    def test_a_photo_in_an_import_folder_is_destroyed(
        self, monkeypatch, cloudinary_configured
    ):
        """Photos the team brought in for a business are the business's."""
        calls = _install_destroy_recorder(monkeypatch, return_value={"result": "ok"})
        url = "https://res.cloudinary.com/mehamakor/image/upload/v1/business-fill/a.jpg"
        assert destroy_image(url) is True
        assert len(calls) == 1

    @pytest.mark.parametrize("bypass", [False, True])
    def test_a_site_picture_is_never_destroyed(
        self, monkeypatch, cloudinary_configured, bypass
    ):
        """MEH-4899: the site's own pictures are named only in frontend code."""
        calls = _install_destroy_recorder(monkeypatch)
        url = "https://res.cloudinary.com/mehamakor/image/upload/v1/home/picture.jpg"
        assert destroy_image(url, bypass_reserved=bypass) is True
        assert calls == []

    def test_destroy_returns_ok_yields_true_with_correct_kwargs(
        self, monkeypatch, cloudinary_configured
    ):
        calls = _install_destroy_recorder(monkeypatch, return_value={"result": "ok"})
        url = "https://res.cloudinary.com/mehamakor/image/upload/v1/mehamakor/avatars/user_abc.jpg"
        assert destroy_image(url) is True
        assert len(calls) == 1
        assert calls[0]["args"] == ("mehamakor/avatars/user_abc",)
        assert calls[0]["kwargs"] == {
            "invalidate": True,
            "resource_type": "image",
            "timeout": CLOUDINARY_TIMEOUT_S,  # MEH-4443
        }

    def test_destroy_returns_not_found_yields_true_idempotent(
        self, monkeypatch, cloudinary_configured
    ):
        # Asset was already deleted by a previous run / sweep — `not found`
        # is the success signal that the orphan is gone, not an error.
        _install_destroy_recorder(monkeypatch, return_value={"result": "not found"})
        url = "https://res.cloudinary.com/mehamakor/image/upload/v1/mehamakor/avatars/abc.jpg"
        assert destroy_image(url) is True

    def test_destroy_raises_yields_false_and_logs_error(
        self, monkeypatch, cloudinary_configured, caplog
    ):
        _install_destroy_recorder(monkeypatch, raises=RuntimeError("network down"))
        url = "https://res.cloudinary.com/mehamakor/image/upload/v1/mehamakor/avatars/abc.jpg"
        with caplog.at_level(logging.ERROR, logger="app.upload"):
            assert destroy_image(url) is False
        assert any("Cloudinary destroy failed" in r.message for r in caplog.records)

    def test_destroy_unexpected_result_yields_false_and_logs(
        self, monkeypatch, cloudinary_configured, caplog
    ):
        # Documents YF behavior: any result string we don't recognize
        # ("existing", "pending", anything else) is treated as a real
        # error so the cleanup script can re-attempt later.
        _install_destroy_recorder(monkeypatch, return_value={"result": "existing"})
        url = "https://res.cloudinary.com/mehamakor/image/upload/v1/mehamakor/avatars/abc.jpg"
        with caplog.at_level(logging.ERROR, logger="app.upload"):
            assert destroy_image(url) is False
        assert any("returned unexpected" in r.message for r in caplog.records)


# ---------- destroy_removed_images ----------


class TestDestroyRemovedImages:
    """Helper extracted from update_my_producer + admin_update_producer to
    keep both handlers under the C901 max-complexity threshold. Tests
    here lock the dedup contract (set diff, not list iteration) and the
    no-op path so the call-site complexity stays at +1 branch."""

    def test_empty_inputs_no_destroy_called(self, monkeypatch):
        from app import cloudinary_utils

        calls: list[str | None] = []
        monkeypatch.setattr(
            cloudinary_utils, "destroy_image", lambda url, **_: calls.append(url)
        )
        destroy_removed_images(None, None)
        destroy_removed_images([], [])
        assert calls == []

    def test_all_old_urls_removed_destroys_each(self, monkeypatch):
        from app import cloudinary_utils

        calls: list[str | None] = []
        monkeypatch.setattr(
            cloudinary_utils, "destroy_image", lambda url, **_: calls.append(url)
        )
        destroy_removed_images(["a", "b", "c"], [])
        # Order is unspecified (set iteration); compare as sets.
        assert set(calls) == {"a", "b", "c"}
        assert len(calls) == 3

    def test_partial_overlap_destroys_only_removed(self, monkeypatch):
        from app import cloudinary_utils

        calls: list[str | None] = []
        monkeypatch.setattr(
            cloudinary_utils, "destroy_image", lambda url, **_: calls.append(url)
        )
        destroy_removed_images(["a", "b", "c"], ["a", "c", "d"])
        assert calls == ["b"]

    def test_duplicate_in_old_destroyed_once(self, monkeypatch):
        # Dedup contract: set(old) - new_set, not list iteration. A
        # duplicate URL in `old` (possible after a buggy upstream merge)
        # must not produce two Cloudinary API calls.
        from app import cloudinary_utils

        calls: list[str | None] = []
        monkeypatch.setattr(
            cloudinary_utils, "destroy_image", lambda url, **_: calls.append(url)
        )
        destroy_removed_images(["a", "a", "b"], [])
        assert set(calls) == {"a", "b"}
        assert len(calls) == 2


# ---------- MEH-510: bypass_reserved opt-out ----------


class TestBypassReserved:
    """The producer-delete cascade is the one legitimate caller that needs
    to delete a `mehamakor/producers/*` asset (the producer is gone, the
    story-card slot is now an orphan). `bypass_reserved=True` opts out of
    the default reject — default False keeps the cleanup script + 8 MEH-375
    cascade hooks unchanged.
    """

    _STORY_CARD_URL = (
        "https://res.cloudinary.com/mehamakor/image/upload/v1/"
        "mehamakor/producers/abc-uuid/story-card.jpg"
    )
    _STORY_CARD_PUBLIC_ID = "mehamakor/producers/abc-uuid/story-card"

    def test_extract_public_id_default_still_rejects_reserved_namespace(self):
        # Regression guard — default behavior unchanged for the cleanup
        # script and the existing 8 MEH-375 cascade hooks.
        assert extract_public_id(self._STORY_CARD_URL) is None

    def test_extract_public_id_bypass_reserved_returns_public_id(self):
        assert (
            extract_public_id(self._STORY_CARD_URL, bypass_reserved=True)
            == self._STORY_CARD_PUBLIC_ID
        )

    def test_destroy_image_bypass_reserved_actually_calls_cloudinary(
        self, monkeypatch, cloudinary_configured
    ):
        # The whole point of MEH-510: with bypass_reserved=True, destroy_image
        # must reach cloudinary.uploader.destroy(public_id, ...) instead of
        # short-circuiting on the reject list. Mirror of
        # `test_reserved_namespace_returns_true_and_skips_call` at line 143
        # (which proves default behavior still skips).
        calls = _install_destroy_recorder(monkeypatch, return_value={"result": "ok"})
        assert destroy_image(self._STORY_CARD_URL, bypass_reserved=True) is True
        assert len(calls) == 1
        assert calls[0]["args"] == (self._STORY_CARD_PUBLIC_ID,)
        assert calls[0]["kwargs"] == {
            "invalidate": True,
            "resource_type": "image",
            "timeout": CLOUDINARY_TIMEOUT_S,  # MEH-4443
        }


# ---------- MEH-512: context= observability ----------


class TestDestroyImageContext:
    """The helper logs failures at ERROR level (existing behavior — preserved
    by MEH-512). The new `context: str = ""` keyword tags those log lines so
    a post-incident grep can pinpoint which cascade hook dropped a destroy.
    Default empty string keeps existing log shape minimally — the bracketed
    slot just appears empty.
    """

    _NORMAL_URL = "https://res.cloudinary.com/x/image/upload/v1/mehamakor/abc.jpg"

    def test_destroy_failure_logs_with_context(
        self, monkeypatch, cloudinary_configured, caplog
    ):
        # Cloudinary call raises → log.error path includes the context tag.
        _install_destroy_recorder(monkeypatch, raises=RuntimeError("network down"))
        with caplog.at_level(logging.ERROR, logger="app.upload"):
            assert (
                destroy_image(self._NORMAL_URL, context="auth.delete_account") is False
            )
        messages = [r.message for r in caplog.records]
        assert any("[auth.delete_account]" in m for m in messages), messages

    def test_destroy_failure_logs_with_default_empty_context(
        self, monkeypatch, cloudinary_configured, caplog
    ):
        # Default context — log line still emitted, bracketed slot just empty.
        _install_destroy_recorder(monkeypatch, raises=RuntimeError("network down"))
        with caplog.at_level(logging.ERROR, logger="app.upload"):
            assert destroy_image(self._NORMAL_URL) is False
        messages = [r.message for r in caplog.records]
        assert any("Cloudinary destroy failed" in m for m in messages), messages

    def test_destroy_unexpected_result_logs_with_context(
        self, monkeypatch, cloudinary_configured, caplog
    ):
        # Unexpected result string is also a failure path — must carry context.
        _install_destroy_recorder(monkeypatch, return_value={"result": "blocked"})
        with caplog.at_level(logging.ERROR, logger="app.upload"):
            assert (
                destroy_image(self._NORMAL_URL, context="admin.delete_listing photo")
                is False
            )
        messages = [r.message for r in caplog.records]
        assert any("[admin.delete_listing photo]" in m for m in messages), messages

    def test_destroy_removed_images_propagates_context(
        self, monkeypatch, cloudinary_configured, caplog
    ):
        # Wrapper passes context through to each inner destroy_image call.
        _install_destroy_recorder(monkeypatch, raises=RuntimeError("api blip"))
        with caplog.at_level(logging.ERROR, logger="app.upload"):
            destroy_removed_images(
                [self._NORMAL_URL],
                [],
                context="producer_me.update_my_producer images",
            )
        messages = [r.message for r in caplog.records]
        assert any("[producer_me.update_my_producer images]" in m for m in messages), (
            messages
        )
