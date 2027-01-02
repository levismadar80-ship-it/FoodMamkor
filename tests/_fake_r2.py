"""A bucket in memory, for the photos of people (MEH-4837): what was put is
what a head or a get answers, and a delete takes it away."""

import io
from datetime import UTC, datetime

import pytest

from app.services import image_mirror


class _NotFound(Exception):
    response = {"ResponseMetadata": {"HTTPStatusCode": 404}}


class FakeBucket:
    def __init__(self):
        self.objects: dict[str, dict] = {}
        self.deleted: list[str] = []
        self.written: dict[str, datetime] = {}

    def put_object(self, **kw):
        self.objects[kw["Key"]] = kw
        self.written[kw["Key"]] = datetime.now(UTC)

    def head_object(self, **kw):
        if kw["Key"] not in self.objects:
            raise _NotFound
        return {
            "Metadata": self.objects[kw["Key"]]["Metadata"],
            "LastModified": self.written[kw["Key"]],
        }

    def get_object(self, **kw):
        if kw["Key"] not in self.objects:
            raise _NotFound
        return {"Body": io.BytesIO(self.objects[kw["Key"]]["Body"])}

    def list_objects_v2(self, **kw):
        """One key a page, so the caller's paging is exercised."""
        keys = sorted(k for k in self.objects if k.startswith(kw["Prefix"]))
        at = int(kw.get("ContinuationToken", 0))
        return {
            "Contents": [
                {"Key": k, "LastModified": self.written[k]} for k in keys[at : at + 1]
            ],
            "IsTruncated": at + 1 < len(keys),
            "NextContinuationToken": str(at + 1),
        }

    def copy_object(self, **kw):
        source = self.objects[kw["CopySource"]["Key"]]
        self.put_object(**{**source, "Key": kw["Key"]})

    def delete_object(self, **kw):
        self.delete_objects(Delete={"Objects": [kw]})

    def delete_objects(self, **kw):
        for key in [o["Key"] for o in kw["Delete"]["Objects"]]:
            self.objects.pop(key, None)
            self.deleted.append(key)
        return {}


@pytest.fixture
def people_r2(monkeypatch):
    bucket = FakeBucket()
    monkeypatch.setattr(image_mirror, "r2_configured", lambda: True)
    monkeypatch.setattr("app.services.image_upload.r2_configured", lambda: True)
    monkeypatch.setattr("app.services.oauth_verifiers.r2_configured", lambda: True)
    monkeypatch.setattr(image_mirror, "_client", lambda: bucket)
    return bucket
