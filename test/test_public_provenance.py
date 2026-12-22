"""Reject absent, stale or altered deployment evidence."""
import contextlib
import http.server
import importlib.util
import io
import json
from pathlib import Path
import shutil
import tarfile
import tempfile
import threading
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def load(name):
    spec = importlib.util.spec_from_file_location(
        name, ROOT / 'scripts' / (name + '.py'),
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


CHECK = load('check-public-provenance')
UPLOAD = load('check-pages-upload')


class PublicProvenanceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.site = Path(self.temp.name)
        for name in CHECK.FILES:
            target = self.site / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, target)
        self.manifest = CHECK.check_site(self.site, write=True)

    def test_edge_exact_templates_only(self):
        ray = b'a' * 16
        script = (
            b"<script>window.__CF$cv$params={r:'" + ray
            + b"',t:'MTc5NzU3MzUwMg==',u:'" + b'b' * 32
            + b"',ut:'" + b'_' * 194 + b"'" + CHECK.TAIL + ray + CHECK.END
        )
        for path in ('', 'index.html', CHECK.FILES[4]):
            original = (self.site / (path or 'index.html')).read_bytes()
            anchor = (b'<body>' if path == CHECK.FILES[4]
                      else b'<link rel="canonical"')
            page = original.replace(anchor, CHECK.SEARCH + anchor, 1)
            page = page.replace(b'</body>', script + b'</body>', 1)
            self.assertEqual(len(page) - len(original), 1127)
            self.assertEqual(CHECK.edge_payload(path, page), original)
            for bad in (
                page.replace(b'main.js?', b'other.js?'),
                page.replace(b'?ray=' + ray, b'?ray=' + b'c' * 16),
                page.replace(script, script * 2),
                page.replace(CHECK.SEARCH, CHECK.SEARCH * 2),
                page.replace(b'agent:method', b'agent:other'),
                page.replace(b'</body>', b'<script>x()</script></body>'),
                page.replace(b'DJ Jesse Jay', b'Changed claim'),
            ):
                self.assertNotEqual(CHECK.edge_payload(path, bad), original)
            for name in CHECK.FILES[1:4] + (CHECK.FILES[5],):
                self.assertEqual(CHECK.edge_payload(name, page), page)

    def test_receipt_tampering(self):
        package = load('package-provenance-v9')
        status = json.loads((self.site / CHECK.FILES[1]).read_text())
        status['archiveReceipts'][0]['sha256'] = '0' * 64
        read = package.read_json

        def altered(p):
            return status if p == CHECK.FILES[1] else read(p)

        package.read_json = altered
        with self.assertRaisesRegex(ValueError, 'archive receipt'):
            package.validate()

    def test_staged_bytes_and_commit(self):
        self.assertEqual(CHECK.check_site(self.site), self.manifest)

    def test_missing_appendix_rejected(self):
        (self.site / CHECK.FILES[4]).unlink()
        with self.assertRaises(FileNotFoundError):
            CHECK.check_site(self.site)

    def test_altered_badge_rejected(self):
        (self.site / CHECK.FILES[5]).write_text('COMPLETE')
        with self.assertRaisesRegex(ValueError, 'staged/source drift'):
            CHECK.check_site(self.site)

    def test_stale_commit_rejected(self):
        manifest = dict(self.manifest, sourceCommit='0' * 40)
        (self.site / CHECK.MARKER).write_text(json.dumps(manifest))
        with self.assertRaisesRegex(ValueError, 'manifest mismatch'):
            CHECK.check_site(self.site)

    @contextlib.contextmanager
    def server(self, stale_root=False):
        site = self.site

        class Handler(http.server.SimpleHTTPRequestHandler):
            def __init__(self, *args, **kwargs):
                super().__init__(*args, directory=str(site), **kwargs)

            def do_GET(self):
                if stale_root and self.path == '/':
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(b'old homepage')
                    return
                super().do_GET()

            def log_message(self, *args):
                pass

        server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            base = f'http://127.0.0.1:{server.server_port}'
            with patch.object(CHECK, 'ORIGIN', base):
                yield base
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

    def test_live_readback_and_corruption(self):
        with self.server() as base:
            CHECK.check_live(self.manifest, base)
            (self.site / CHECK.FILES[1]).write_text('{}')
            with self.assertRaisesRegex(ValueError, 'public bytes differ'):
                CHECK.check_live(self.manifest, base)

    def test_live_stale_root_with_current_index_rejected(self):
        with self.server(stale_root=True) as base:
            with self.assertRaisesRegex(ValueError, 'public bytes differ: /'):
                CHECK.check_live(self.manifest, base)

    def test_live_stale_manifest(self):
        (self.site / CHECK.MARKER).write_text('{}')
        with self.server() as base:
            with self.assertRaisesRegex(ValueError, 'public deploy commit'):
                CHECK.check_live(self.manifest, base)

    def package(self, extra=False):
        buffer = io.BytesIO()
        with tarfile.open(fileobj=buffer, mode='w') as archive:
            for path in sorted(self.site.rglob('*')):
                if path.is_file():
                    archive.add(path, arcname=path.relative_to(self.site))
            if extra:
                member = tarfile.TarInfo('../secret')
                member.size = 4
                archive.addfile(member, io.BytesIO(b'leak'))
        result = io.BytesIO()
        with zipfile.ZipFile(result, 'w') as archive:
            archive.writestr('artifact.tar', buffer.getvalue())
        return result.getvalue()

    def test_uploaded_archive_readback_and_tamper(self):
        data = self.package()
        self.assertEqual(UPLOAD.verify(data, self.site), len(CHECK.FILES) + 1)
        (self.site / CHECK.FILES[1]).write_text('{}')
        with self.assertRaisesRegex(ValueError, 'bytes/inventory'):
            UPLOAD.verify(data, self.site)

    def test_unexpected_tar_member_rejected(self):
        with self.assertRaisesRegex(ValueError, 'unexpected Pages tar'):
            UPLOAD.verify(self.package(extra=True), self.site)

    def test_push_head_is_the_checkout(self):
        self.assertEqual(
            UPLOAD.allowed_heads('push', {}, 'a' * 40, []), {'a' * 40},
        )

    def test_pull_request_merge_commit_keeps_head(self):
        head, base = 'b' * 40, 'c' * 40
        event = {'pull_request': {'head': {'sha': head}}}
        self.assertEqual(
            UPLOAD.allowed_heads('pull_request', event, 'd' * 40,
                                 [base, head]),
            {'d' * 40, head},
        )

    def test_pull_request_up_to_date_merge_ref_is_the_head(self):
        head = 'b' * 40
        event = {'pull_request': {'head': {'sha': head}}}
        self.assertEqual(
            UPLOAD.allowed_heads('pull_request', event, head, [head]),
            {head},
        )

    def test_pull_request_merge_commit_must_end_in_head(self):
        event = {'pull_request': {'head': {'sha': 'b' * 40}}}
        for parents in (['c' * 40, 'e' * 40], ['c' * 40], []):
            with self.assertRaisesRegex(ValueError, 'merge commit parent'):
                UPLOAD.allowed_heads('pull_request', event, 'd' * 40, parents)


if __name__ == '__main__':
    unittest.main()
