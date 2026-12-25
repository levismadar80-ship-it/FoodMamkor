"""A bucket in memory, for the photos of people (MEH-4837): what was put is
what a head or a get answers, and a delete takes it away."""

import io

import pytest

from app.services import image_mirror


class _NotFound(Exception):
    response = {"ResponseMetadata": {"HTTPStatusCode": 404}}


class FakeBucket:
    def __init__(self):
        self.objects: dict[str, dict] = {}
        self.deleted: list[str] = []

    def put_object(self, **kw):
        self.objects[kw["Key"]] = kw

    def head_object(self, **kw):
        if kw["Key"] not in self.objects:
            raise _NotFound
        return {"Metadata": self.objects[kw["Key"]]["Metadata"]}

    def get_object(self, **kw):
        if kw["Key"] not in self.objects:
            raise _NotFound
        return {"Body": io.BytesIO(self.objects[kw["Key"]]["Body"])}

    def delete_objects(self, **kw):
        for key in [o["Key"] for o in kw["Delete"]["Objects"]]:
            self.objects.pop(key, None)
            self.deleted.append(key)
        return {}


@pytest.fixture
def people_r2(monkeypatch):
    bucket = FakeBucket()
    monkeypatch.setattr(image_mirror, "r2_configured", lambda: True)
    monkeypatch.setattr("app.routers.upload.r2_configured", lambda: True)
    monkeypatch.setattr("app.services.oauth_verifiers.r2_configured", lambda: True)
    monkeypatch.setattr(image_mirror, "_client", lambda: bucket)
    return bucket
