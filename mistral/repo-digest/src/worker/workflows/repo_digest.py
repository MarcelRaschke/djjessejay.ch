import json
import re
from datetime import date, timedelta
from typing import Any

from pydantic import BaseModel, Field, field_validator

import mistralai.workflows as workflows
from mistralai.workflows import Depends
from mistralai.workflows.client import get_mistral_client
from mistralai.workflows.plugins.mistralai.connectors import (
    ConnectorToolCallError,
    ToolCallClient,
    connector,
    uses_connectors,
)

github_connector = connector("github_app")
slack_connector = connector("slack")

MAX_PRS_PER_SECTION = 30
MAX_SHOWN_PER_SECTION = 20
SLACK_MESSAGE_LIMIT = 4900
SUMMARY_MAX_CHARS = 140
TITLE_MAX_CHARS = 200

# GitHub logins: alphanumerics and single hyphens, max 39 chars.
# Repository names: alphanumerics, ".", "_", "-", max 100 chars.
REPO_HANDLE_RE = re.compile(
    r"^(?P<owner>[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)"
    r"/(?P<name>[A-Za-z0-9._-]{1,100})$"
)
ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
PR_URL_RE = re.compile(
    r"^https://github\.com/[A-Za-z0-9-]+/[A-Za-z0-9._-]+/pull/\d+$"
)
SLACK_PERMALINK_RE = re.compile(
    r"https://[A-Za-z0-9.-]+\.slack\.com/archives/[A-Za-z0-9]+/p\d+"
    r"(?:\?[A-Za-z0-9_.=&-]*)?"
)

# Characters that carry link, mention or formatting meaning in Slack mrkdwn
# or standard Markdown are mapped to visually similar, inert code points.
# Escaping with backslashes or HTML entities is not portable across both
# renderers (mrkdwn shows the backslash, Markdown may double-escape "&lt;").
_INERT_CHARS = str.maketrans(
    {
        "<": "\u2039",  # ‹
        ">": "\u203a",  # ›
        "[": "\uff3b",  # ［
        "]": "\uff3d",  # ］
        "`": "\u02cb",  # ˋ
        "*": "\u2217",  # ∗
        "~": "\u223c",  # ∼
        "|": "\u2223",  # ∣
    }
)

PR_FIELDS = [
    "number",
    "title",
    "body",
    "html_url",
    "user",
    "closed_at",
    "created_at",
]
PR_FIELDS_MINIMAL = ["number", "title", "html_url", "user", "created_at"]


def _validate_since(since: str) -> str:
    if not isinstance(since, str) or not ISO_DATE_RE.fullmatch(since):
        raise ValueError(
            f'Invalid date "{since}", expected ISO date "YYYY-MM-DD".'
        )
    try:
        date.fromisoformat(since)
    except ValueError as exc:
        raise ValueError(f'Invalid calendar date "{since}".') from exc
    return since


class RepoDigestInput(BaseModel):
    repo: str = Field(
        description='GitHub repository handle, e.g. "owner/repo".',
        pattern=REPO_HANDLE_RE.pattern,
    )
    since: str = Field(
        description=(
            "ISO date (YYYY-MM-DD); PRs merged on/after this date are "
            "included."
        ),
        pattern=ISO_DATE_RE.pattern,
    )

    @field_validator("repo")
    @classmethod
    def _check_repo(cls, value: str) -> str:
        _split_repo(value)
        return value

    @field_validator("since")
    @classmethod
    def _check_since(cls, value: str) -> str:
        return _validate_since(value)


class PrSummary(BaseModel):
    number: int
    title: str
    url: str
    author: str
    summary: str


class RepoDigestResult(BaseModel):
    repo: str
    since: str
    merged: list[PrSummary]
    awaiting_review: list[PrSummary]
    slack_message_link: str


def _payload(result: Any) -> Any:
    content = getattr(result, "content", None)
    if content is None and isinstance(result, dict):
        content = result.get("content")
    if content:
        texts = []
        for item in content:
            text = getattr(item, "text", None)
            if text is None and isinstance(item, dict):
                text = item.get("text")
            if isinstance(text, str):
                texts.append(text)
        if texts:
            return json.loads("".join(texts))
    if isinstance(result, str):
        return json.loads(result)
    return result


def _text_of(payload: Any) -> str:
    if isinstance(payload, str):
        return payload
    if isinstance(payload, dict):
        for key in ("result", "text", "message"):
            value = payload.get(key)
            if isinstance(value, str):
                return value
    return json.dumps(payload, ensure_ascii=False)


def _all_text(value: Any) -> str:
    parts: list[str] = []

    def walk(node: Any) -> None:
        if isinstance(node, str):
            parts.append(node)
            try:
                walk(json.loads(node))
            except (ValueError, TypeError):
                pass
        elif isinstance(node, dict):
            for child in node.values():
                walk(child)
        elif isinstance(node, (list, tuple)):
            for child in node:
                walk(child)

    walk(value)
    return "\n".join(parts)


def _split_repo(repo: str) -> tuple[str, str]:
    match = REPO_HANDLE_RE.fullmatch(repo) if isinstance(repo, str) else None
    if not match or match.group("name") in {".", ".."}:
        raise ValueError(
            f'Invalid repo handle "{repo}", expected "owner/repo".'
        )
    return match.group("owner"), match.group("name")


def _one_line(text: Any) -> str:
    """Collapse all whitespace (including newlines) to single spaces."""
    return " ".join(str(text or "").split())


def _clip(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    return text[: limit - 1].rstrip() + "\u2026"


def _clean_summary(summary: Any, fallback: str) -> str:
    """Enforce the single-line, length-capped summary contract."""
    text = _one_line(summary) or _one_line(fallback) or "\u2014"
    return _clip(text, SUMMARY_MAX_CHARS)


def _inert(text: Any, limit: int | None = None) -> str:
    """Render untrusted text as literal, single-line message text."""
    value = _one_line(text)
    if limit is not None:
        value = _clip(value, limit)
    return value.translate(_INERT_CHARS)


def _safe_pr_url(url: Any) -> str | None:
    return url if isinstance(url, str) and PR_URL_RE.fullmatch(url) else None


async def _search_prs(
    github: ToolCallClient, owner: str, name: str, query: str
) -> list[dict[str, Any]]:
    arguments = {
        "query": f"{query} sort:updated-desc",
        "owner": owner,
        "repo": name,
        "fields": PR_FIELDS,
        "perPage": MAX_PRS_PER_SECTION,
        "sort": "updated",
        "order": "desc",
    }
    try:
        result = await github.call_tool("search_pull_requests", arguments)
    except ConnectorToolCallError:
        # The connectors gateway can block responses whose PR bodies match a
        # prompt-injection pattern; retry without bodies.
        result = await github.call_tool(
            "search_pull_requests", {**arguments, "fields": PR_FIELDS_MINIMAL}
        )
    payload = _payload(result)
    items = payload.get("items", []) if isinstance(payload, dict) else []
    prs = []
    for item in items:
        if not isinstance(item, dict) or "number" not in item:
            continue
        user = item.get("user") or {}
        prs.append(
            {
                "number": item["number"],
                "title": item.get("title") or "",
                "url": item.get("html_url") or "",
                "author": (
                    user.get("login", "") if isinstance(user, dict) else ""
                ),
                "body": (item.get("body") or "")[:800],
            }
        )
    return prs


@workflows.activity(start_to_close_timeout=timedelta(seconds=60))
async def fetch_merged_prs(
    repo: str,
    since: str,
    github: ToolCallClient = Depends(github_connector),
) -> list[dict[str, Any]]:
    owner, name = _split_repo(repo)
    since = _validate_since(since)
    return await _search_prs(
        github, owner, name, f"is:merged merged:>={since}"
    )


@workflows.activity(start_to_close_timeout=timedelta(seconds=60))
async def fetch_open_prs(
    repo: str,
    github: ToolCallClient = Depends(github_connector),
) -> list[dict[str, Any]]:
    owner, name = _split_repo(repo)
    return await _search_prs(github, owner, name, "is:open -is:draft")


class _OneLine(BaseModel):
    number: int
    summary: str


class _SummaryBatch(BaseModel):
    items: list[_OneLine]


@workflows.activity(start_to_close_timeout=timedelta(seconds=180))
async def summarize_prs(
    prs: list[dict[str, Any]],
    client: Any = Depends(get_mistral_client),
) -> list[PrSummary]:
    if not prs:
        return []
    listing = "\n\n".join(
        f"#{p['number']} | {p['title']} | by {p['author']} | {p['url']}"
        f"\n{p['body']}"
        for p in prs
    )
    response = await client.chat.parse_async(
        model="mistral-small-latest",
        messages=[
            {
                "role": "system",
                "content": (
                    "You write one-line summaries (max 140 characters, in "
                    "German) for GitHub pull requests. For every PR in the "
                    "user message, return its number and one concise line "
                    "describing what it changes and why. Do not add anything "
                    "else."
                ),
            },
            {"role": "user", "content": listing},
        ],
        response_format=_SummaryBatch,
    )
    parsed = response.choices[0].message.parsed
    by_number = (
        {item.number: item.summary for item in parsed.items} if parsed else {}
    )
    return [
        PrSummary(
            number=p["number"],
            title=p["title"],
            url=p["url"],
            author=p["author"],
            summary=_clean_summary(by_number.get(p["number"]), p["title"]),
        )
        for p in prs
    ]


def _render_item(item: PrSummary) -> str:
    title = _inert(item.title, TITLE_MAX_CHARS)
    summary = _inert(item.summary, SUMMARY_MAX_CHARS)
    url = _safe_pr_url(item.url)
    # Only the fixed "#<number>" label is ever link text; the URL must be a
    # canonical GitHub PR URL. Untrusted title/summary stay outside the link.
    ref = f"[#{item.number}]({url})" if url else f"#{item.number}"
    return f"- {ref} {title} \u2014 {summary}"


def _omitted_line(count: int) -> str:
    return f"_\u2026 {count} weitere_"


def _render_section(
    title: str, items: list[PrSummary], budget: int | None = None
) -> list[str]:
    """Render a section that fits into ``budget`` characters.

    The title and the omitted-items counter are always kept; items are
    dropped from the end until the section fits. ``budget`` counts the
    joined lines including their trailing newlines.
    """
    if not items:
        return [title, "_\u2014 keine \u2014_", ""]
    candidates = [_render_item(item) for item in items[:MAX_SHOWN_PER_SECTION]]
    total = len(items)
    # Space for the title line, the trailing blank line and a worst-case
    # omitted counter, so the counter can always be added afterwards.
    used = len(title) + 1 + 1 + len(_omitted_line(total)) + 1
    shown: list[str] = []
    for line in candidates:
        cost = len(line) + 1
        if budget is not None and used + cost > budget:
            break
        shown.append(line)
        used += cost
    lines = [title, *shown]
    hidden = total - len(shown)
    if hidden > 0:
        lines.append(_omitted_line(hidden))
    lines.append("")
    return lines


def _section_size(lines: list[str]) -> int:
    return sum(len(line) + 1 for line in lines)


def render_message(
    repo: str,
    since: str,
    merged: list[PrSummary],
    awaiting_review: list[PrSummary],
) -> str:
    header = [
        f"*Repo-Digest f\u00fcr* `{_inert(repo)}` *seit* `{_inert(since)}`",
        "",
    ]
    merged_title = f"*Gemerged ({len(merged)})*"
    open_title = f"*Offen / wartet auf Review ({len(awaiting_review)})*"

    available = SLACK_MESSAGE_LIMIT - _section_size(header)
    merged_full = _render_section(merged_title, merged)
    open_full = _render_section(open_title, awaiting_review)
    merged_need = _section_size(merged_full)
    open_need = _section_size(open_full)

    # Both sections get a guaranteed share of the budget, so a long merged
    # list can never push the open-PR section (header, links, counter) out.
    if merged_need + open_need <= available:
        merged_lines, open_lines = merged_full, open_full
    else:
        half = available // 2
        if merged_need <= half:
            merged_lines = merged_full
            open_lines = _render_section(
                open_title, awaiting_review, available - merged_need
            )
        elif open_need <= half:
            open_lines = open_full
            merged_lines = _render_section(
                merged_title, merged, available - open_need
            )
        else:
            merged_lines = _render_section(merged_title, merged, half)
            open_lines = _render_section(
                open_title, awaiting_review, available - half
            )

    return "\n".join([*header, *merged_lines, *open_lines]).strip()


def _tool_error_text(response: Any) -> str | None:
    """Return an error description if a connector response signals failure.

    ``ToolCallClient.call_tool`` already raises on MCP ``isError``; this also
    covers responses that report the failure in their payload instead.
    """
    if isinstance(response, dict):
        for key in ("isError", "is_error"):
            if response.get(key) is True:
                return _all_text(response.get("content")) or "isError"
        meta = (response.get("metadata") or {}).get("mcp_meta") or {}
        if isinstance(meta, dict) and meta.get("is_error") is True:
            return _all_text(response.get("content")) or "is_error"
    elif getattr(response, "isError", None) is True:
        return _all_text(getattr(response, "content", None)) or "isError"
    try:
        payload = _payload(response)
    except (ValueError, TypeError):
        return None
    if isinstance(payload, dict):
        if payload.get("ok") is False:
            return str(payload.get("error") or "ok=false")
        error = payload.get("error")
        if error:
            return str(error)
    return None


async def _checked_call(
    slack: ToolCallClient, tool: str, arguments: dict[str, Any]
) -> Any:
    response = await slack.call_tool(tool, arguments)
    error = _tool_error_text(response)
    if error:
        raise RuntimeError(f"Slack tool {tool} failed: {error[:300]}")
    return response


@workflows.activity(
    start_to_close_timeout=timedelta(seconds=60), retry_policy_max_attempts=1
)
async def post_digest_to_slack(
    message: str,
    slack: ToolCallClient = Depends(slack_connector),
) -> str:
    profile_text = _all_text(
        await _checked_call(
            slack, "slack_read_user_profile", {"response_format": "detailed"}
        )
    )
    match = re.search(r"User ID:\s*([A-Z0-9]+)", profile_text) or re.search(
        r"\b(U[0-9A-Z]{8,})\b", profile_text
    )
    if not match:
        raise RuntimeError(
            "Could not resolve the Slack user id of the triggering user. "
            f"Profile response: {profile_text[:300]}"
        )
    sent_text = _all_text(
        await _checked_call(
            slack,
            "slack_send_message",
            {
                "channel_id": match.group(1),
                "message": message,
                "unfurl_app_links": True,
            },
        )
    )
    link = SLACK_PERMALINK_RE.search(sent_text)
    if not link:
        raise RuntimeError(
            "Slack send response contains no message permalink; delivery "
            f"cannot be confirmed. Response: {sent_text[:300]}"
        )
    return link.group(0)


@workflows.workflow.define(
    name="repo-digest",
    workflow_display_name="Repo Digest",
    workflow_description=(
        "Given a GitHub repo handle and a date, lists the PRs merged since "
        "that date and the open PRs awaiting review, summarizes each in one "
        "line with a link, and posts the digest to the triggering user's "
        "Slack self-DM."
    ),
    on_behalf_of=True,
)
@uses_connectors(github_connector, slack_connector)
class RepoDigestWorkflow:
    @workflows.workflow.entrypoint
    async def run(self, input: RepoDigestInput) -> RepoDigestResult:
        merged_raw = await fetch_merged_prs(input.repo, input.since)
        open_raw = await fetch_open_prs(input.repo)
        merged = await summarize_prs(merged_raw)
        awaiting_review = await summarize_prs(open_raw)
        message = render_message(
            input.repo, input.since, merged, awaiting_review
        )
        link = await post_digest_to_slack(message)
        return RepoDigestResult(
            repo=input.repo,
            since=input.since,
            merged=merged,
            awaiting_review=awaiting_review,
            slack_message_link=link,
        )
