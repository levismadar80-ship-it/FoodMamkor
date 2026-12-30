#!/usr/bin/env python3
"""visual_review_api.py: ask the visual reviewer over the Claude API (MEH-3816).

Purpose:  the reviewer ran through claude-code-action with a subscription
          token, so it shared one person's usage limit and stopped answering
          when that ran out (21/12/2026: every run read in the logs ended at cost 0,
          and no UI PR could merge). A Console API key has its own budget. This
          is one Messages request with no tools, because that is what the
          plan's API credit covers; the credit does not cover Claude Code
          (platform.claude.com/docs/en/about-claude/api-credits-for-subscribers).
Usage:    visual_review_api.py <capture dir> <brief file> <out json>
          visual_review_api.py --self-test
          Reads ANTHROPIC_API_KEY (the SDK's own name). Exit 0 only when the
          answer file was written.
Notes:    a full-page shot is up to 15,000 px tall and the API shrinks any
          image to 2,576 px on its long side, which makes the text unreadable.
          So each shot is cut into slices the API does not shrink.
          On an error the reason goes to $RUNNER_TEMP/claude-execution-output.json,
          the file the status step and visual-review.py already read.
          The verdict stays in visual-review.py: no answer is a failure.
"""
import base64
import io
import json
import os
import sys

MODEL = "claude-sonnet-5-5"  # the same model the claude-code-action step names
SLICE = 1600  # under 2,000 px, the per-image limit once a request has over 20 images
OVERLAP = 80  # a row cut at a slice edge is whole in the next slice
PRICE_IN, PRICE_OUT = 2.0, 10.0  # $ per million tokens, pricing page 22/12/2026

SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["findings", "read", "page_read", "one_screen", "summary"],
    "properties": {
        "findings": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["shot", "kind", "caused_by_pr", "why_old", "clear_in", "text", "answered"],
                "properties": {
                    "shot": {"type": "string"},
                    "kind": {"type": "string", "enum": ["bug", "not-captured"]},
                    # visual-review.py lets a finding pass as «old» only on "no" plus a reason
                    "caused_by_pr": {"type": "string", "enum": ["yes", "no", "unsure"]},
                    "why_old": {"type": "string"},  # empty unless caused_by_pr is "no"
                    "clear_in": {"type": "string"},  # item 19: another shot, or empty
                    "text": {"type": "string"},
                    "answered": {"type": "boolean"},
                },
            },
        },
        "read": {"type": "array", "items": {"type": "string"}},
        # item 16 of the brief: a note, never a finding; [] when it was not asked
        "page_read": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["route", "swap", "shown", "boxes", "lead", "shape", "why"],
                "properties": {
                    "route": {"type": "string"},
                    "swap": {"type": "boolean"},
                    "shown": {"type": "boolean"},
                    "boxes": {"type": "boolean"},
                    "lead": {"type": "boolean"},
                    "shape": {"type": "boolean"},
                    "why": {"type": "string"},
                },
            },
        },
        # item 17: a note, never a finding
        "one_screen": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["shot", "together", "family", "way_on", "finished", "why"],
                "properties": {
                    "shot": {"type": "string"},
                    "together": {"type": "boolean"},
                    "family": {"type": "boolean"},
                    "way_on": {"type": "boolean"},
                    "finished": {"type": "boolean"},
                    "why": {"type": "string"},
                },
            },
        },
        "summary": {"type": "string"},
    },
}


def slices(height):
    """(top, bottom) pairs that cover the whole height, each at most SLICE tall."""
    out, top = [], 0
    while True:
        bottom = min(top + SLICE, height)
        out.append((top, bottom))
        if bottom >= height:
            return out
        top = bottom - OVERLAP


def shot_blocks(folder, name):
    from PIL import Image

    blocks = []
    with Image.open(os.path.join(folder, name)) as im:
        im = im.convert("RGB")
        parts = slices(im.height)
        for i, (top, bottom) in enumerate(parts, 1):
            buf = io.BytesIO()
            im.crop((0, top, im.width, bottom)).save(buf, "JPEG", quality=85)
            blocks.append({"type": "text", "text": f"{name}, part {i} of {len(parts)} (pixels {top} to {bottom} from the top)"})
            blocks.append({"type": "image", "source": {
                "type": "base64", "media_type": "image/jpeg",
                "data": base64.standard_b64encode(buf.getvalue()).decode("ascii")}})
    return blocks


def shot_names(folder):
    with open(os.path.join(folder, "manifest.json"), encoding="utf-8") as f:
        return [s["file"] for s in json.load(f) if s.get("file")]


def fail(reason):
    """Leave the reason where the status step looks for it, and stop."""
    path = os.path.join(os.environ.get("RUNNER_TEMP", "/tmp"), "claude-execution-output.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump([{"type": "result", "is_error": True, "result": reason}], f)
    print(f"visual review over the API failed: {reason}", file=sys.stderr)
    return 1


def answer_of(response):
    """The answer dict, or a ValueError that says why there is none."""
    if response.stop_reason != "end_turn":
        raise ValueError(f"the reviewer stopped early ({response.stop_reason})")
    text = next((b.text for b in reversed(response.content) if b.type == "text"), "")
    data = json.loads(text)
    if not isinstance(data, dict) or not isinstance(data.get("findings"), list):
        raise ValueError("the answer has no findings list")
    return data


def run(folder, brief_path, out_path):
    import anthropic

    content = []
    try:
        for name in shot_names(folder):
            content += shot_blocks(folder, name)
        with open(brief_path, encoding="utf-8") as f:
            content.append({"type": "text", "text": f.read()})
    except (OSError, ValueError) as e:
        return fail(f"a screenshot could not be read: {e}")
    try:
        with anthropic.Anthropic().messages.stream(
            model=MODEL,
            max_tokens=32000,
            output_config={"effort": "medium", "format": {"type": "json_schema", "schema": SCHEMA}},
            messages=[{"role": "user", "content": content}],
        ) as stream:
            response = stream.get_final_message()
        data = answer_of(response)
    except anthropic.AuthenticationError:
        return fail("authentication: the API key was refused")
    except anthropic.RateLimitError:
        return fail("rate limit on the API key")
    except anthropic.APIStatusError as e:
        # no request id in the reason: its digits could match a status code
        detail = e.body.get("error", {}).get("message", "") if isinstance(e.body, dict) else ""
        kind = "service unavailable" if e.status_code >= 500 else "API error"
        return fail(f"{kind} {e.status_code}: {detail}")
    except anthropic.APIConnectionError:
        return fail("API service unavailable: no connection")
    except ValueError as e:  # includes a JSON or schema error
        return fail(str(e))
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    u = response.usage
    cost = (u.input_tokens * PRICE_IN + u.output_tokens * PRICE_OUT) / 1_000_000
    print(f"visual review over the API: {u.input_tokens} tokens in, {u.output_tokens} out, about ${cost:.2f}")
    return 0


def self_test():
    from types import SimpleNamespace as NS

    bad = []

    def check(name, ok):
        print(f"  [{'ok' if ok else 'XX'}] {name}")
        if not ok:
            bad.append(name)

    print("visual_review_api --self-test")
    check("a short shot is one slice", slices(900) == [(0, 900)])
    for h in (1600, 1601, 3200, 15804):
        s = slices(h)
        check(f"{h} px is covered with no gap", s[0][0] == 0 and s[-1][1] == h
              and all(b - a <= SLICE for a, b in s) and all(n[0] < p[1] for p, n in zip(s, s[1:])))

    fields = SCHEMA["properties"]["findings"]["items"]
    # the brief asks for each field by name; one the schema omits can never be answered
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "visual-review.py"), encoding="utf-8") as f:
        asked = f.read()
    check("the schema asks for every field the verdict reads", set(fields["required"]) == set(fields["properties"])
          and all(f'"{k}": ' in asked for k in fields["properties"])
          and {"caused_by_pr", "why_old", "clear_in"} <= set(fields["properties"]))

    for note in ("page_read", "one_screen"):
        keys = SCHEMA["properties"][note]["items"]["properties"]
        check(f"the brief asks for every {note} field", all(f'"{k}": ' in asked for k in keys))

    def reply(stop, text):
        return NS(stop_reason=stop, content=[NS(type="thinking"), NS(type="text", text=text)])

    good = '{"findings": [], "read": ["a.jpg"], "summary": "ok"}'
    check("a full answer is read", answer_of(reply("end_turn", good))["read"] == ["a.jpg"])
    for name, r in (("a refusal", reply("refusal", good)), ("a cut answer", reply("max_tokens", good)),
                    ("not JSON", reply("end_turn", "nothing wrong here")), ("no findings list", reply("end_turn", "{}")),
                    ("an empty answer", NS(stop_reason="end_turn", content=[]))):
        try:
            answer_of(r)
            check(f"{name} is never an answer", False)
        except ValueError:
            check(f"{name} is never an answer", True)
    return 1 if bad else 0


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        sys.exit(self_test())
    if len(sys.argv) == 4:
        sys.exit(run(*sys.argv[1:]))
    print(__doc__)
    sys.exit(2)
