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
            yield f'http://127.0.0.1:{server.server_port}'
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


if __name__ == '__main__':
    unittest.main()
