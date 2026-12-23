#!/usr/bin/env python3
"""Evidence producers for the v9 release-policy gates.

Every producer returns ``(value, reason)`` where ``value`` is one of ``PASS``,
``BLOCKED`` or ``UNVERIFIED``.

- ``PASS`` requires positive evidence of the property being claimed.
- ``BLOCKED`` means a measurement ran to completion and contradicts the claim.
- ``UNVERIFIED`` means the measurement could not be taken at all.

The distinction matters: a probe that never reached the network must never
read as ``BLOCKED``, and an unreachable host must never read as ``PASS``.
"""
import hashlib
import json
import subprocess
import urllib.error
import urllib.request

PASS = "PASS"
BLOCKED = "BLOCKED"
UNVERIFIED = "UNVERIFIED"

APEX = "https://djjessejay.ch"
ORIGIN = "https://origin.djjessejay.ch"
ORIGIN_HOST = "origin.djjessejay.ch"
ACCESS_HOST_MARKER = "cloudflareaccess.com"
ACCESS_BODY_MARKER = b"Cloudflare Access"

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Surface a redirect as its own status instead of following it."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def fetch(url, timeout=20):
    """Return ``(status, headers, body)`` for a GET, without following 3xx."""
    opener = urllib.request.build_opener(NoRedirect)
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with opener.open(request, timeout=timeout) as response:
            return response.status, response.headers, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.headers, error.read()


def _json(body):
    try:
        return json.loads(body.decode("utf-8", "replace"))
    except (ValueError, AttributeError):
        return None


def _header(headers, name):
    try:
        return headers.get(name) or ""
    except AttributeError:
        return ""


def http_404_root_cause(fetch_fn=fetch):
    """Canonical entry points resolve and an unknown path returns a real 404.

    The recorded root cause is the Worker ``ORIGIN_PREFIX`` targeting
    ``/djjessejay/`` instead of ``/djjessejay.ch/``; see
    ``docs/LIVE_SITE_REPAIR.md``. A 404 gate passes only when that class of
    404 is gone from the canonical paths and unknown paths still 404 cleanly.
    """
    checks = (
        (f"{APEX}/", "apex"),
        (f"{APEX}/__wdjjj/health", "worker health"),
        (f"{APEX}/ivdj-supreme.html", "a known public page"),
    )
    try:
        for url, label in checks:
            status, _, _ = fetch_fn(url)
            if status != 200:
                return BLOCKED, f"{label} answered {status}, expected 200"
        status, _, _ = fetch_fn(f"{APEX}/v9-evidence-missing-path")
        if status != 404:
            return BLOCKED, f"an unknown path answered {status}, expected 404"
    except Exception as error:
        return UNVERIFIED, f"probe failed: {error}"
    return PASS, "canonical paths 200, unknown path 404"


def http_503_root_cause(fetch_fn=fetch):
    """No unexplained 503: the API is up and a 503 only reflects a known cause.

    The recorded cause of an AI-endpoint 503 is JJ-AI being switched off, which
    ``/api/health`` reports as ``jjAi``/``aiEnabled`` false.
    """
    try:
        status, _, body = fetch_fn(f"{APEX}/api/health")
        if status != 200:
            return BLOCKED, f"/api/health answered {status}, expected 200"
        health = _json(body) or {}
        status_home, _, _ = fetch_fn(f"{APEX}/")
        if status_home != 200:
            return BLOCKED, f"apex answered {status_home}, expected 200"
        status_ai, _, _ = fetch_fn(f"{APEX}/api/ai/generate")
        ai_off = (
            health.get("jjAi") is False
            or health.get("aiEnabled") is False
        )
        if status_ai == 503 and not ai_off:
            return BLOCKED, (
                "the AI endpoint answered 503 while /api/health does not "
                "report JJ-AI as switched off"
            )
    except Exception as error:
        return UNVERIFIED, f"probe failed: {error}"
    return PASS, (
        f"no unexplained 503 (health 200, jjAi={health.get('jjAi')}, "
        f"ai endpoint {status_ai})"
    )


def authenticated_origin(fetch_fn=fetch):
    """The origin refuses unauthenticated clients while the public host serves.

    ``origin.djjessejay.ch`` is the tunnel hostname. Cloudflare Access answers
    it with ``403`` and a ``cf-access-domain`` header, so enforcement is
    observable without any credential.
    """
    try:
        status, headers, body = fetch_fn(f"{ORIGIN}/")
    except Exception as error:
        return UNVERIFIED, f"origin probe failed: {error}"
    if status == 200:
        return BLOCKED, "the origin served 200 to an unauthenticated client"
    access_marker = (
        _header(headers, "cf-access-domain") == ORIGIN_HOST
        or ACCESS_HOST_MARKER in _header(headers, "location")
        or ACCESS_BODY_MARKER in (body or b"")
    )
    denied = status in (401, 403) or 300 <= status < 400
    if not (denied and access_marker):
        return UNVERIFIED, (
            f"the origin answered {status} without a Cloudflare Access marker"
        )
    try:
        status_apex, _, _ = fetch_fn(f"{APEX}/")
    except Exception as error:
        return UNVERIFIED, f"public host probe failed: {error}"
    if status_apex != 200:
        return BLOCKED, (
            f"the public host answered {status_apex} while the origin is gated"
        )
    return PASS, (
        f"the origin denies unauthenticated access ({status}, Access) and "
        f"the public host answers 200"
    )


def tag_digest_of(body):
    """SHA-1 of a git tag object, i.e. ``sha1("tag <len>\\0" + body)``."""
    raw = body.encode()
    return hashlib.sha1(b"tag %d\0" % len(raw) + raw).hexdigest()


def _cat_tag(tag):
    return subprocess.check_output(
        ["git", "cat-file", "tag", tag],
        text=True, timeout=30, stderr=subprocess.DEVNULL,
    )


def tag_object_digest(tag):
    """Return the attesting SHA-1 of a tag object, fetching it if needed."""
    try:
        body = _cat_tag(tag)
    except (OSError, subprocess.SubprocessError):
        try:
            subprocess.check_output(
                ["git", "fetch", "--no-tags", "origin",
                 f"refs/tags/{tag}:refs/tags/{tag}"],
                text=True, timeout=90, stderr=subprocess.DEVNULL,
            )
        except (OSError, subprocess.SubprocessError):
            raise LookupError(f"tag {tag} does not exist in this repository")
        body = _cat_tag(tag)
    return tag_digest_of(body)


def release_attestation(tag, api_fn, digest_fn=tag_object_digest):
    """A GitHub attestation exists for this release's tag object.

    The lookup mirrors ``docs/PROVENANCE-SIGSTORE.md``: GitHub returns the
    attestation for ``sha1:<tag object digest>``. A release whose tag or
    attestation does not exist yet cannot be authorized, and says so.
    """
    try:
        digest = digest_fn(tag)
    except (OSError, ValueError, LookupError,
            subprocess.SubprocessError) as error:
        detail = str(error).strip().splitlines()
        reason = detail[-1] if detail else "git could not read the tag object"
        return UNVERIFIED, f"release tag {tag} unavailable: {reason}"
    try:
        payload = api_fn(f"attestations/sha1:{digest}")
    except Exception as error:
        return UNVERIFIED, f"attestation lookup failed: {error}"
    count = len((payload or {}).get("attestations") or [])
    if count == 0:
        return BLOCKED, (
            f"release tag {tag} ({digest}) has no attestation; the release "
            "was never attested"
        )
    return PASS, f"{count} attestation(s) for {tag} ({digest})"
