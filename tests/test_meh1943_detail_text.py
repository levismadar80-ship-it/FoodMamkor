"""MEH-1943: code that passes an HTTPException on as text (the MCP servers)
gets the sentence, never the repr of the `{code, message, params}` dict."""

from app.api_errors import api_error_detail, detail_text


def test_object_detail_gives_its_message() -> None:
    detail = api_error_detail("business_not_found", "בית העסק לא נמצא")
    assert detail_text(detail) == "בית העסק לא נמצא"


def test_string_detail_is_unchanged() -> None:
    assert detail_text("לא נמצא") == "לא נמצא"


def test_object_without_message_falls_back_to_code() -> None:
    assert detail_text({"code": "x"}) == "x"
