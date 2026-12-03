"""Regression tests for issue #291 (review findings on PR #256)."""

import asyncio
import inspect
import json
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from worker.workflows import repo_digest as rd


def pr(number: int, title: str = "Title", summary: str = "Summary", **kw):
    return rd.PrSummary(
        number=number,
        title=title,
        url=kw.get(
            "url",
            f"https://github.com/MarcelRaschke/djjessejay.ch/pull/{number}",
        ),
        author="octo",
        summary=summary,
    )


class FakeSlack:
    def __init__(self, *responses):
        self.responses = list(responses)
        self.calls = []

    async def call_tool(self, tool, arguments=None):
        self.calls.append((tool, arguments))
        return self.responses.pop(0)


def text_response(text: str) -> dict:
    return {"content": [{"type": "text", "text": text}]}


PROFILE = text_response("User ID: U0123456789\nName: Jesse")


# --- Input validation ------------------------------------------------------


@pytest.mark.parametrize(
    "repo",
    ["MarcelRaschke/djjessejay.ch", "a/b", "owner-1/repo_name.x"],
)
def test_valid_repo_handles(repo):
    assert rd.RepoDigestInput(repo=repo, since="2026-11-08").repo == repo


@pytest.mark.parametrize(
    "repo",
    [
        "owner",
        "owner/repo/extra",
        "owner/",
        "/repo",
        "-owner/repo",
        "owner/repo is:open",
        "owner/..",
        "o" * 40 + "/repo",
    ],
)
def test_invalid_repo_handles_rejected(repo):
    with pytest.raises(ValidationError):
        rd.RepoDigestInput(repo=repo, since="2026-11-08")
    with pytest.raises(ValueError):
        rd._split_repo(repo)


@pytest.mark.parametrize(
    "since",
    [
        "2026-11-08 author:dependabot",
        "2026-11-08T00:00",
        "2026-13-01",
        "2026-02-30",
        "08.11.2026",
        "",
    ],
)
def test_invalid_since_rejected(since):
    with pytest.raises(ValidationError):
        rd.RepoDigestInput(repo="a/b", since=since)
    with pytest.raises(ValueError):
        rd._validate_since(since)


# --- Summary normalization ------------------------------------------------


def test_summary_is_single_line_and_capped():
    out = rd._clean_summary("line one\nline two\t\t" + "x" * 300, "fallback")
    assert "\n" not in out
    assert len(out) <= rd.SUMMARY_MAX_CHARS
    assert out.startswith("line one line two")


def test_summary_falls_back_to_normalized_title():
    title = "Title\nwith  newline " + "y" * 300
    out = rd._clean_summary(None, title)
    assert "\n" not in out and len(out) <= rd.SUMMARY_MAX_CHARS
    assert rd._clean_summary("   ", "") == "—"


def test_summarize_prs_enforces_contract():
    parsed = rd._SummaryBatch(
        items=[rd._OneLine(number=1, summary="a\nb" + "z" * 500)]
    )
    response = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(parsed=parsed))]
    )

    class Chat:
        async def parse_async(self, **_):
            return response

    client = SimpleNamespace(chat=Chat())
    prs = [
        {"number": 1, "title": "T1", "url": "u", "author": "a", "body": ""},
        {"number": 2, "title": "T2\nx", "url": "u", "author": "a", "body": ""},
    ]
    fn = inspect.unwrap(rd.summarize_prs)
    result = asyncio.run(fn(prs, client=client))
    assert result[0].summary.startswith("a b")
    assert len(result[0].summary) <= rd.SUMMARY_MAX_CHARS
    assert result[1].summary == "T2 x"


# --- Escaping of untrusted text -------------------------------------------


def test_title_cannot_hijack_pr_link():
    item = pr(7, title="fix](https://attacker.example)")
    line = rd._render_item(item)
    assert line.startswith(
        "- [#7](https://github.com/MarcelRaschke/djjessejay.ch/pull/7) "
    )
    assert "](https://attacker.example)" not in line
    assert line.count("](") == 1


def test_slack_control_sequences_neutralized():
    item = pr(
        8,
        title="<https://attacker.example|View PR>",
        summary="ping <@U0123456789> and <!channel>\n*bold* `code`",
    )
    line = rd._render_item(item)
    assert "<" not in line and ">" not in line
    assert "`" not in line and "*" not in line
    assert "\n" not in line


def test_non_github_pr_url_is_not_linked():
    line = rd._render_item(pr(9, url="javascript:alert(1)"))
    assert "javascript:" not in line
    assert line.startswith("- #9 ")


# --- Budgeted rendering ---------------------------------------------------


def test_open_section_survives_large_merged_section():
    long = "m" * rd.TITLE_MAX_CHARS
    merged = [pr(i, title=long, summary="s" * 140) for i in range(1, 31)]
    awaiting = [pr(i, title=long, summary="o" * 140) for i in range(100, 130)]
    msg = rd.render_message("a/b", "2026-11-08", merged, awaiting)
    assert len(msg) <= rd.SLACK_MESSAGE_LIMIT
    assert "*Offen / wartet auf Review (30)*" in msg
    assert "/pull/100)" in msg
    merged_part, open_part = msg.split("*Offen / wartet auf Review (30)*")
    assert "weitere_" in merged_part
    assert "weitere_" in open_part


def test_small_open_section_kept_complete():
    long = "m" * rd.TITLE_MAX_CHARS
    merged = [pr(i, title=long, summary="s" * 140) for i in range(1, 31)]
    awaiting = [pr(200), pr(201)]
    msg = rd.render_message("a/b", "2026-11-08", merged, awaiting)
    assert len(msg) <= rd.SLACK_MESSAGE_LIMIT
    assert "/pull/200)" in msg and "/pull/201)" in msg
    open_part = msg.split("*Offen / wartet auf Review (2)*")[1]
    assert "weitere" not in open_part


def test_hidden_count_includes_section_cap():
    lines = rd._render_section("*T*", [pr(i) for i in range(25)])
    assert lines[-2] == "_… 5 weitere_"


def test_empty_sections_render():
    msg = rd.render_message("a/b", "2026-11-08", [], [])
    assert msg.count("keine") == 2


# --- Slack error handling -------------------------------------------------


def run_post(slack):
    # Bypass the activity/dependency-injection wrappers.
    fn = inspect.unwrap(rd.post_digest_to_slack)
    return asyncio.run(fn("msg", slack=slack))


def test_returns_permalink_on_success():
    link = "https://team.slack.com/archives/D012345/p1733250000123456"
    slack = FakeSlack(PROFILE, text_response(f"Message sent. Link: {link}"))
    assert run_post(slack) == link
    assert slack.calls[1][1]["channel_id"] == "U0123456789"


@pytest.mark.parametrize(
    "response",
    [
        text_response(json.dumps({"ok": False, "error": "channel_not_found"})),
        text_response(json.dumps({"error": "not_authed"})),
        {"isError": True, "content": [{"type": "text", "text": "boom"}]},
        {
            "metadata": {"mcp_meta": {"is_error": True}},
            "content": [{"type": "text", "text": "boom"}],
        },
    ],
)
def test_send_errors_raise(response):
    with pytest.raises(RuntimeError, match="slack_send_message failed"):
        run_post(FakeSlack(PROFILE, response))


def test_missing_permalink_raises_instead_of_returning_text():
    slack = FakeSlack(
        PROFILE, text_response("Something went wrong, see https://x.example")
    )
    with pytest.raises(RuntimeError, match="no message permalink"):
        run_post(slack)


def test_profile_error_raises():
    slack = FakeSlack(text_response(json.dumps({"ok": False, "error": "x"})))
    with pytest.raises(RuntimeError, match="slack_read_user_profile failed"):
        run_post(slack)
