import importlib.util
import os
from pathlib import Path
import unittest
from unittest.mock import patch, MagicMock
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location(
    "validator", Path(__file__).resolve().parents[1]
    / "scripts/check-public-provenance.py",
)
v = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v)


class DualOriginTests(unittest.TestCase):
    def setUp(self):
        self.data = b"original"
        self.manifest = {
            "sourceCommit": "a" * 40,
            "files": [{
                "path": "index.html", "size": len(self.data),
                "sha256": v.digest(self.data),
            }],
        }
        self.marker = (v.json.dumps(self.manifest, indent=2) + "\n").encode()

    def run_live(self, base, status=200, corrupt=False):
        seen = []

        def fetch(req, timeout):
            seen.append(req)
            if status != 200:
                raise HTTPError(req.full_url, status, "error", {}, None)
            r = MagicMock()
            r.status = 200
            r.url = req.full_url
            r.read.return_value = (
                self.marker if req.full_url.endswith(v.MARKER)
                else b"wrong" if corrupt else self.data
            )
            r.__enter__.return_value = r
            return r
        with patch.object(v, "build_opener") as opener:
            opener.return_value.open.side_effect = fetch
            v.check_live(self.manifest, base)
        return seen

    def test_dual_origin(self):
        credentials = {
            "CF_ACCESS_CLIENT_ID": "test-id",
            "CF_ACCESS_CLIENT_SECRET": "test-secret",
        }
        with patch.dict(os.environ, credentials, clear=True):
            seen = self.run_live(v.EDGE)
        self.assertEqual(len(seen), 9)
        for req in seen:
            self.assertEqual(
                req.has_header("Cf-access-client-secret"),
                req.full_url.startswith(v.PAGES),
            )

    def test_missing_credentials(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(ValueError, "missing Access"):
                self.run_live(v.PAGES)

    def test_http_errors(self):
        for status in (302, 403, 404, 503):
            with self.subTest(status=status), self.assertRaisesRegex(
                ValueError, f"HTTP {status}",
            ):
                self.run_live(v.ORIGIN, status=status)

    def test_wrong_bytes(self):
        with self.assertRaisesRegex(ValueError, "bytes differ"):
            self.run_live(v.ORIGIN, corrupt=True)

    def test_unknown_origin(self):
        with self.assertRaisesRegex(ValueError, "unapproved origin"):
            self.run_live("https://example.invalid")

    def test_redirect_handler(self):
        self.assertIsNone(v.NoRedirect().redirect_request(
            None, None, 302, "", {}, "https://example.invalid",
        ))


if __name__ == "__main__":
    unittest.main()
