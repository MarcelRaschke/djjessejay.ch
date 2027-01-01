"""Offline, claim-specific checks. Human evidence is inspected separately."""
from datetime import date
import hashlib
import json
import re


# Only add a pin after independent inspection of the linked review, its
# author, the reviewed commit and its exact evidence. Never load pins from
# the submitted ledger or generate them as part of a normal build.
REVIEW_PINS = {}
REVIEW_URL = re.compile(
    r"https://github\.com/MarcelRaschke/djjessejay\.ch/pull/"
    r"[1-9][0-9]*#pullrequestreview-[1-9][0-9]*"
)


def review_digest(claim, sources):
    """Bind the receipt, assessment, history and cited source records."""
    data = {
        "claim": claim,
        "sources": [sources[sid] for sid in claim["sources"]],
    }
    raw = json.dumps(
        data, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
        allow_nan=False,
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def day(value):
    if not isinstance(value, str) or not re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value,
    ):
        raise ValueError("expected ISO calendar date")
    return date.fromisoformat(value)


def check_review(claim, sources, generated_at):
    """A self-report or an unpinned review cannot clear a review hold."""
    end = day(generated_at)
    dates = [day(claim["observed_time"]), day(claim["lastAssessment"]["date"])]
    if "artistConfirmation" in claim:
        artist = claim["artistConfirmation"]
        if not isinstance(artist, dict) or artist.get("scope") != (
            "First-party statement only; not independent approval"
        ) or artist.get("method") != (
            "Explicit artist confirmation in project conversation"
        ):
            raise ValueError("invalid artist confirmation")
        dates.append(day(artist.get("date")))
    if max(dates) > end:
        raise ValueError("assessment or confirmation after ledger date")

    state = claim["review_state"]
    if state == "human_review_required":
        if "humanReview" in claim or claim["status"] == "verified":
            raise ValueError("pending claim has review or verification")
        return
    review = claim.get("humanReview")
    if state != "reviewed" or not isinstance(review, dict):
        raise ValueError("reviewed requires independent human review")
    commit = review.get("commit")
    if (
        review.get("independent") is not True
        or review.get("decision") != "accepted_as_assessed"
        or not REVIEW_URL.fullmatch(str(review.get("url", "")))
        or not isinstance(commit, str)
        or not re.fullmatch("[0-9a-f]{40}", commit)
    ):
        raise ValueError("invalid independent review receipt")
    login = review.get("reviewer")
    if (
        not isinstance(login, str)
        or len(login) > 39
        or not re.fullmatch(r"[A-Za-z0-9](?:-?[A-Za-z0-9])*", login)
        or login.casefold() in {"marcelraschke", "djjessejay", "jessejay"}
    ):
        raise ValueError("independent reviewer required")
    dates.extend(day(sources[s]["reviewedAt"]) for s in claim["sources"])
    if not max(dates) <= day(review.get("reviewedAt")) <= end:
        raise ValueError("review outside evidence/ledger interval")
    if REVIEW_PINS.get(claim["id"]) != review_digest(claim, sources):
        raise ValueError("unconfirmed or stale human review")


def review_summary(claims):
    return {
        "artistConfirmed": sum("artistConfirmation" in c for c in claims),
        "humanReviewRequired": sum(
            c["review_state"] == "human_review_required" for c in claims
        ),
        "reviewed": sum(c["review_state"] == "reviewed" for c in claims),
    }


def review_label(claim, archive_status):
    parts = []
    if "artistConfirmation" in claim:
        parts.append("artist confirmed " + claim["artistConfirmation"]["date"])
    if claim["review_state"] == "reviewed":
        parts.append(
            "human review completed " + claim["humanReview"]["reviewedAt"]
        )
    else:
        parts.append("human review required")
    parts.append("archive " + archive_status)
    return "; ".join(parts)
