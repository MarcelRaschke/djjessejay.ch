"""Tests for the v9 release-policy evidence producers.

These use an injected fetcher, so they neither reach the network nor depend on
the live site. The point of each case is the fail-closed boundary: PASS needs
positive evidence, BLOCKED needs a completed contradictory measurement, and
UNVERIFIED must never be reachable by a passing probe.
"""
import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import v9_evidence  # noqa: E402


class Headers(dict):
    """Case-insensitive stand-in for the header mapping urllib returns."""

    def get(self, key, default=None):
        for name, value in self.items():
            if name.lower() == key.lower():
                return value
        return default


def responder(routes):
    def fetch(url, timeout=20):
        if url not in routes:
            raise OSError(f"unexpected url {url}")
        return routes[url]
    return fetch


def ok(body=b"", headers=None):
    return (200, Headers(headers or {}), body)


def make(**overrides):
    routes = {
        "https://djjessejay.ch/": ok(b"<html>"),
        "https://djjessejay.ch/__wdjjj/health": ok(b'{"ok": true}'),
        "https://djjessejay.ch/ivdj-supreme.html": ok(b"<html>"),
        "https://djjessejay.ch/v9-evidence-missing-path": (
            404, Headers({}), b"not found",
        ),
        "https://djjessejay.ch/api/health": ok(
            b'{"status": "healthy", "jjAi": false, "aiEnabled": false}'
        ),
        "https://djjessejay.ch/api/ai/generate": (404, Headers({}), b"{}"),
        "https://origin.djjessejay.ch/": (
            403, Headers({"cf-access-domain": "origin.djjessejay.ch"}),
            b"denied",
        ),
    }
    routes.update(overrides)
    return responder(routes)


class Http404RootCauseTest(unittest.TestCase):
    def test_canonical_paths_and_clean_404_pass(self):
        value, reason = v9_evidence.http_404_root_cause(make())
        self.assertEqual(value, v9_evidence.PASS, reason)

    def test_apex_failure_blocks(self):
        value, reason = v9_evidence.http_404_root_cause(
            make(**{"https://djjessejay.ch/": (503, Headers({}), b"")}),
        )
        self.assertEqual(value, v9_evidence.BLOCKED)
        self.assertIn("503", reason)

    def test_unknown_path_that_is_not_404_blocks(self):
        value, _ = v9_evidence.http_404_root_cause(
            make(**{"https://djjessejay.ch/v9-evidence-missing-path": ok()}),
        )
        self.assertEqual(value, v9_evidence.BLOCKED)

    def test_unreachable_is_unverified_not_blocked(self):
        value, reason = v9_evidence.http_404_root_cause(responder({}))
        self.assertEqual(value, v9_evidence.UNVERIFIED)
        self.assertIn("probe failed", reason)


class Http503RootCauseTest(unittest.TestCase):
    def test_ai_endpoint_404_is_fine(self):
        value, reason = v9_evidence.http_503_root_cause(make())
        self.assertEqual(value, v9_evidence.PASS, reason)

    def test_ai_503_with_ai_switched_off_is_documented_cause(self):
        value, reason = v9_evidence.http_503_root_cause(
            make(**{
                "https://djjessejay.ch/api/ai/generate": (
                    503, Headers({}), b'{"error": "ai off"}'
                ),
            }),
        )
        self.assertEqual(value, v9_evidence.PASS, reason)

    def test_ai_503_without_documented_cause_blocks(self):
        value, reason = v9_evidence.http_503_root_cause(
            make(**{
                "https://djjessejay.ch/api/health": ok(
                    b'{"status": "healthy", "jjAi": true}'
                ),
                "https://djjessejay.ch/api/ai/generate": (
                    503, Headers({}), b'{"error": "upstream"}'
                ),
            }),
        )
        self.assertEqual(value, v9_evidence.BLOCKED)
        self.assertIn("switched off", reason)

    def test_health_down_blocks(self):
        value, _ = v9_evidence.http_503_root_cause(
            make(**{
                "https://djjessejay.ch/api/health": (503, Headers({}), b""),
            }),
        )
        self.assertEqual(value, v9_evidence.BLOCKED)

    def test_unreachable_is_unverified(self):
        value, _ = v9_evidence.http_503_root_cause(responder({}))
        self.assertEqual(value, v9_evidence.UNVERIFIED)


class AuthenticatedOriginTest(unittest.TestCase):
    def test_access_denial_with_public_host_up_passes(self):
        value, reason = v9_evidence.authenticated_origin(make())
        self.assertEqual(value, v9_evidence.PASS, reason)

    def test_redirect_to_access_portal_passes(self):
        value, reason = v9_evidence.authenticated_origin(
            make(**{
                "https://origin.djjessejay.ch/": (
                    302,
                    Headers({
                        "location": "https://cy8erspace."
                                    "cloudflareaccess.com/cdn-cgi/access/login"
                    }),
                    b"",
                ),
            }),
        )
        self.assertEqual(value, v9_evidence.PASS, reason)

    def test_origin_serving_200_blocks(self):
        value, reason = v9_evidence.authenticated_origin(
            make(**{"https://origin.djjessejay.ch/": ok(b"<html>")}),
        )
        self.assertEqual(value, v9_evidence.BLOCKED)
        self.assertIn("unauthenticated", reason)

    def test_non_access_denial_is_unverified(self):
        value, reason = v9_evidence.authenticated_origin(
            make(**{
                "https://origin.djjessejay.ch/": (
                    403, Headers({"server": "nginx"}), b"forbidden",
                ),
            }),
        )
        self.assertEqual(value, v9_evidence.UNVERIFIED)
        self.assertIn("Access marker", reason)

    def test_public_host_down_while_origin_gated_blocks(self):
        value, _ = v9_evidence.authenticated_origin(
            make(**{"https://djjessejay.ch/": (500, Headers({}), b"")}),
        )
        self.assertEqual(value, v9_evidence.BLOCKED)

    def test_unreachable_is_unverified(self):
        value, _ = v9_evidence.authenticated_origin(responder({}))
        self.assertEqual(value, v9_evidence.UNVERIFIED)


class ReleaseAttestationTest(unittest.TestCase):
    def test_attestation_present_passes(self):
        value, reason = v9_evidence.release_attestation(
            "v9.0.1",
            lambda path: {"attestations": [{"bundle": {}}]},
            digest_fn=lambda tag: "a" * 40,
        )
        self.assertEqual(value, v9_evidence.PASS, reason)
        self.assertIn("v9.0.1", reason)

    def test_no_attestation_blocks(self):
        value, reason = v9_evidence.release_attestation(
            "v9.0.1",
            lambda path: {"attestations": []},
            digest_fn=lambda tag: "a" * 40,
        )
        self.assertEqual(value, v9_evidence.BLOCKED)
        self.assertIn("no attestation", reason)

    def test_missing_tag_is_unverified(self):
        def digest(tag):
            raise OSError("Not a valid object name v9.0.1")

        value, reason = v9_evidence.release_attestation(
            "v9.0.1", lambda path: {"attestations": []}, digest_fn=digest,
        )
        self.assertEqual(value, v9_evidence.UNVERIFIED)
        self.assertIn("unavailable", reason)

    def test_absent_tag_reason_is_readable(self):
        def digest(tag):
            raise LookupError(f"tag {tag} does not exist in this repository")

        value, reason = v9_evidence.release_attestation(
            "v9.0.1", lambda path: {"attestations": []}, digest_fn=digest,
        )
        self.assertEqual(value, v9_evidence.UNVERIFIED)
        self.assertIn("v9.0.1 does not exist", reason)

    def test_api_failure_is_unverified(self):
        def api(path):
            raise OSError("gh: Not Found")

        value, _ = v9_evidence.release_attestation(
            "v9.0.1", api, digest_fn=lambda tag: "a" * 40,
        )
        self.assertEqual(value, v9_evidence.UNVERIFIED)


class TagDigestTest(unittest.TestCase):
    DOCUMENTED_V7_DIGEST = "7670724a806910fcdc2c9ffb6401e6f2c65a5ff6"

    def test_digest_of_a_known_body(self):
        self.assertEqual(
            v9_evidence.tag_digest_of("hello"),
            "b24f716b99f1270b22f04a83a4c4b267f74ba129",
        )

    def test_matches_the_documented_v7_tag_digest(self):
        try:
            digest = v9_evidence.tag_object_digest("v7.0.0")
        except (OSError, ValueError,
                __import__("subprocess").SubprocessError) as error:
            self.skipTest(f"v7.0.0 tag not available: {error}")
        self.assertEqual(digest, self.DOCUMENTED_V7_DIGEST)


if __name__ == "__main__":
    unittest.main()
