"""Reject absent, stale or altered deployment evidence."""
import contextlib
import http.server
import importlib.util
import io
import json
from pathlib import Path
import shutil
import subprocess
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
        for path in ('', 'index.html', CHECK.FILES[4], CHECK.FILES[6]):
            original = (self.site / (path or 'index.html')).read_bytes()
            anchor = (b'<body>' if path == CHECK.FILES[4]
                      else b'<link rel="canonical"')
            if path == CHECK.FILES[6]:
                anchor = (b'<link rel="icon" href="favicon.svg" '
                          b'type="image/svg+xml">')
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
                page.replace(b'4-DECK BROWSER WORKSTATION', b'Changed title')
                if path == CHECK.FILES[6] else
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

    def test_missing_ivdj_rejected(self):
        (self.site / CHECK.FILES[6]).unlink()
        with self.assertRaises(FileNotFoundError):
            CHECK.check_site(self.site)

    def test_bdsn_requires_actual_source_commit_and_exact_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp)
            (source / 'public').mkdir()
            (source / 'public/index.html').write_text('<html>fixture</html>')
            subprocess.run(['git', 'init', '-q', str(source)], check=True)
            subprocess.run(['git', '-C', str(source), 'add', '.'], check=True)
            subprocess.run(['git', '-C', str(source), '-c', 'user.name=Test',
                            '-c', 'user.email=test@example.invalid',
                            'commit', '-qm', 'fixture'], check=True)
            commit = subprocess.check_output(
                ['git', '-C', str(source), 'rev-parse', 'HEAD'], text=True,
            ).strip()
            (self.site / 'BDSN').mkdir()
            shutil.copyfile(source / 'public/index.html',
                            self.site / CHECK.BDSN_FILES[0])
            marker = self.site / CHECK.BDSN_FILES[1]
            marker.write_text(commit + '\n')
            with self.assertRaisesRegex(ValueError, 'without bound'):
                CHECK.check_site(self.site, True)
            result = CHECK.check_site(self.site, True, commit, source)
            self.assertEqual(result['bdsnRelease'], commit)
            self.assertEqual({x['path'] for x in result['files']},
                             set((*CHECK.FILES, *CHECK.BDSN_FILES)))
            self.assertEqual(
                CHECK.check_site(self.site, False, commit, source), result,
            )
            with self.assertRaisesRegex(ValueError, 'checkout commit'):
                CHECK.check_site(self.site, True, 'f' * 40, source)
            marker.write_text('f' * 40 + '\n')
            with self.assertRaisesRegex(ValueError, 'version marker'):
                CHECK.check_site(self.site, True, commit, source)
            marker.write_text(commit + '\n')
            (self.site / CHECK.BDSN_FILES[0]).write_text('tampered')
            with self.assertRaisesRegex(ValueError, 'staged/source drift'):
                CHECK.check_site(self.site, True, commit, source)
            (source / 'public/index.html').write_text('tampered')
            with self.assertRaisesRegex(ValueError, 'staged/source drift'):
                CHECK.check_site(self.site, True, commit, source)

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


class DownloadZipTests(unittest.TestCase):
    MISSING = subprocess.CompletedProcess(
        [], 1, b'{"message":"Not Found"}', b'gh: Not Found (HTTP 404)\n',
    )
    READY = subprocess.CompletedProcess([], 0, b'zip-bytes', b'')

    def download(self, results):
        with patch.object(
            UPLOAD.subprocess, 'run', side_effect=results,
        ) as run, patch.object(
            UPLOAD.time, 'sleep',
        ) as sleep, contextlib.redirect_stdout(io.StringIO()):
            try:
                return UPLOAD.download_zip('owner/repo', 7, attempts=3)
            finally:
                self.calls = run.call_count
                self.sleeps = sleep.call_count

    def test_retries_until_zip_is_available(self):
        data = self.download([self.MISSING, self.MISSING, self.READY])
        self.assertEqual(data, b'zip-bytes')
        self.assertEqual((self.calls, self.sleeps), (3, 2))

    def test_persistent_404_fails(self):
        with self.assertRaisesRegex(ValueError, 'ZIP unavailable'):
            self.download([self.MISSING] * 3)
        self.assertEqual((self.calls, self.sleeps), (3, 2))

    def test_other_errors_are_not_retried(self):
        for message in (b'gh: Forbidden (HTTP 403)', b'connection reset'):
            failed = subprocess.CompletedProcess([], 1, b'', message)
            with self.assertRaises(subprocess.CalledProcessError):
                self.download([failed, self.READY])
            self.assertEqual((self.calls, self.sleeps), (1, 0))


if __name__ == '__main__':
    unittest.main()
