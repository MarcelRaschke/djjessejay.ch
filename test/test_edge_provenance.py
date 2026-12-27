"""Edge-policy regressions: signatures, artifact membership and exact bytes."""
import base64
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import zipfile


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    'edge_provenance', ROOT / 'scripts/edge_provenance.py',
)
EDGE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(EDGE)
FETCH_SPEC = importlib.util.spec_from_file_location(
    'fetch_edge_artifact', ROOT / 'scripts/fetch_edge_artifact.py',
)
FETCH = importlib.util.module_from_spec(FETCH_SPEC)
FETCH_SPEC.loader.exec_module(FETCH)
COMMIT = 'a' * 40
RAY = '0123456789abcdef'
DATE = 'Fri, 18 Dec 2026 12:43:01 GMT'
STAMP = base64.b64encode(b'1797597781')
HEADERS = {'cf-ray': RAY + '-ZRH', 'date': DATE,
           'content-type': 'text/html; charset=utf-8'}
JSD = EDGE.JSD_TEMPLATE.replace(b'{{RAY}}', RAY.encode()).replace(
    b'{{TIME}}', STAMP).replace(b'{{U}}', b'a' * 32).replace(
        b'{{UT}}', b'b' * 194)


def fixture():
    files = {p: b'fixture data' for p in EDGE.FILES}
    files[EDGE.HTML[0]] = (
        b'<html><head><title>DJJJ</title><link rel="canonical"'
        b' href="/"></head><body>Start</body></html>'
    )
    files[EDGE.HTML[1]] = (
        b'<!DOCTYPE html><title>Appendix</title><body>Evidence</body>'
    )
    files[EDGE.HTML[2]] = (
        b'<html><head><title>iVDJ</title>'
        b'<link rel="icon" href="favicon.svg" type="image/svg+xml">'
        b'</head><body>Workstation</body></html>'
    )
    files[EDGE.MARKER] = json.dumps({
        'schemaVersion': 1, 'sourceCommit': COMMIT,
        'files': [{'path': p, 'size': len(files[p]),
                   'sha256': EDGE.sha(files[p])} for p in EDGE.FILES],
    }).encode()
    return files


def zip_fixture(files):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode='w') as archive:
        for path, data in files.items():
            member = tarfile.TarInfo(path)
            member.size = len(data)
            archive.addfile(member, io.BytesIO(data))
    result = io.BytesIO()
    with zipfile.ZipFile(result, 'w') as archive:
        archive.writestr('artifact.tar', buffer.getvalue())
    return result.getvalue()


def decorated(path, body, sfa=True, jsd=True):
    start, end = EDGE.offsets(path, body)
    if jsd:
        body = body[:end] + JSD + body[end:]
    if sfa:
        body = body[:start] + EDGE.SFA + body[start:]
    return body


class EdgePolicyTests(unittest.TestCase):
    def setUp(self):
        self.files = fixture()
        self.blob = zip_fixture(self.files)
        self.digest = EDGE.sha(self.blob)
        self.policy = EDGE.candidate(
            self.files, COMMIT, 111, 222, self.digest,
        )

    def test_artifact_binding(self):
        self.assertEqual(EDGE.artifact_files(
            self.blob, self.digest, COMMIT), self.files)
        with self.assertRaisesRegex(ValueError, 'digest'):
            EDGE.artifact_files(self.blob + b'x', self.digest, COMMIT)
        with self.assertRaisesRegex(ValueError, 'commit'):
            EDGE.artifact_files(self.blob, self.digest, 'b' * 40)

    def test_missing_and_modified_members(self):
        for path in EDGE.FILES:
            for missing in (True, False):
                files = dict(self.files)
                if missing:
                    del files[path]
                else:
                    files[path] += b'x'
                blob = zip_fixture(files)
                with self.subTest(path=path, missing=missing):
                    with self.assertRaises(ValueError):
                        EDGE.artifact_files(blob, EDGE.sha(blob), COMMIT)

    def test_download_metadata_binding(self):
        repo = 'MarcelRaschke/djjessejay.ch'
        run = {
            'id': 111, 'status': 'completed',
            'path': '.github/workflows/static.yml', 'head_branch': 'main',
            'head_sha': COMMIT, 'repository': {'full_name': repo},
            'head_repository': {'full_name': repo},
        }
        artifact = {
            'id': 222, 'name': 'github-pages', 'expired': False,
            'workflow_run': {'id': 111, 'head_sha': COMMIT},
            'size_in_bytes': len(self.blob),
            'digest': 'sha256:' + self.digest,
        }
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / 'pages.zip'
            argv = ['fetch_edge_artifact.py', '--run-id', '111',
                    '--artifact-id', '222', '--commit', COMMIT,
                    '--zip', str(output)]
            for label, r, a, blob, valid in (
                ('exact', run, artifact, self.blob, True),
                ('wrong branch', {**run, 'head_branch': 'other'},
                 artifact, self.blob, False),
                ('wrong workflow', {**run, 'path': 'other.yml'},
                 artifact, self.blob, False),
                ('expired', run, {**artifact, 'expired': True},
                 self.blob, False),
                ('wrong run', run, {**artifact, 'workflow_run':
                                    {'id': 333, 'head_sha': COMMIT}},
                 self.blob, False),
                ('bad digest', run, artifact, self.blob + b'x', False),
            ):
                output.unlink(missing_ok=True)
                with self.subTest(label=label), patch(
                        'sys.argv', argv), patch.dict(
                        'os.environ', {'GITHUB_REPOSITORY': repo}), patch(
                        'subprocess.check_output', side_effect=[
                            json.dumps(r).encode(), json.dumps(a).encode(),
                            blob,
                        ]), patch('builtins.print'):
                    if valid:
                        FETCH.main()
                        self.assertEqual(output.read_bytes(), self.blob)
                    else:
                        with self.assertRaises(ValueError):
                            FETCH.main()
                        self.assertFalse(output.exists())

    def test_tar_path_traversal(self):
        blob = zip_fixture({**self.files, '../private': b'x'})
        with self.assertRaisesRegex(ValueError, 'TAR path'):
            EDGE.artifact_files(blob, EDGE.sha(blob), COMMIT)

    def test_signature_and_scope(self):
        with tempfile.TemporaryDirectory() as tmp:
            key, pub, policy, sig = (
                Path(tmp) / n for n in ('key', 'pub', 'policy', 'sig')
            )
            subprocess.run(['openssl', 'genpkey', '-algorithm', 'ED25519',
                            '-out', str(key)], check=True, capture_output=True)
            subprocess.run(['openssl', 'pkey', '-in', str(key), '-pubout',
                            '-out', str(pub)], check=True, capture_output=True)
            der = subprocess.check_output([
                'openssl', 'pkey', '-pubin', '-in', str(pub),
                '-outform', 'DER',
            ])
            fingerprint = EDGE.sha(der)
            raw = EDGE.canonical(self.policy)
            policy.write_bytes(raw)
            subprocess.run([
                'openssl', 'pkeyutl', '-sign', '-rawin', '-inkey', str(key),
                '-in', str(policy), '-out', str(sig),
            ], check=True, capture_output=True)
            signature = sig.read_bytes()
            EDGE.authorize(raw, signature, self.policy, pub, fingerprint)
            for field, value in (
                ('sourceCommit', 'b' * 40), ('runId', 333),
                ('artifactId', 444), ('artifactSha256', 'c' * 64),
                ('manifestSha256', 'd' * 64), ('sfaSha256', 'e' * 64),
                ('files', []), ('files', self.policy['files'][:-1]),
            ):
                with self.subTest(field=field):
                    with self.assertRaisesRegex(ValueError, 'differs'):
                        EDGE.authorize(raw, signature,
                                       {**self.policy, field: value},
                                       pub, fingerprint)
            with self.assertRaisesRegex(ValueError, 'untrusted'):
                EDGE.authorize(raw, signature, self.policy, pub)
            with self.assertRaisesRegex(ValueError,
                                        'invalid policy signature'):
                EDGE.authorize(raw + b' ', signature, self.policy,
                               pub, fingerprint)

    def test_all_html_allowlist_and_tampering(self):
        for path in EDGE.HTML:
            original = self.files[path]
            good = decorated(path, original)
            cases = [
                ('exact', original, HEADERS, True),
                ('SFA only', decorated(path, original, jsd=False),
                 HEADERS, True),
                ('JSD only', decorated(path, original, sfa=False),
                 HEADERS, True),
                ('both', good, HEADERS, True),
                ('extra script', good + b'<script>x</script>',
                 HEADERS, False),
                ('wrong SFA', good.replace(b'/.well-known/search', b'/wrong'),
                 HEADERS, False),
                ('double SFA', good.replace(EDGE.SFA, EDGE.SFA * 2),
                 HEADERS, False),
                ('moved SFA', EDGE.SFA + good.replace(EDGE.SFA, b''),
                 HEADERS, False),
                ('modified JSD', good.replace(b'i:60', b'i:61'),
                 HEADERS, False),
                ('double JSD', good.replace(JSD, JSD * 2), HEADERS, False),
                ('moved JSD', good.replace(JSD, b'') + JSD, HEADERS, False),
                ('wrong ray header', good, {**HEADERS, 'cf-ray': 'x'}, False),
                ('stamp one second before Date', good,
                 {**HEADERS, 'date': 'Fri, 18 Dec 2026 12:43:02 GMT'}, True),
                ('stamp two seconds before Date', good,
                 {**HEADERS, 'date': 'Fri, 18 Dec 2026 12:43:03 GMT'}, False),
                ('stamp after Date', good,
                 {**HEADERS, 'date': 'Fri, 18 Dec 2026 12:43:00 GMT'}, False),
                ('truncated', good[:-1], HEADERS, False),
                ('changed content', good.replace(b'</body>', b'x</body>'),
                 HEADERS, False),
                ('wrong ray template', good.replace(RAY.encode(),
                                                    b'0' * 16, 1),
                 HEADERS, False),
                ('unknown meta', good.replace(EDGE.SFA, EDGE.SFA +
                                              b'<meta name="x">'),
                 HEADERS, False),
            ]
            for label, payload, headers, accept in cases:
                with self.subTest(path=path, label=label):
                    if accept:
                        _, restored = EDGE.reconstruct(
                            path, original, payload, headers,
                        )
                        self.assertEqual(restored, original)
                    else:
                        with self.assertRaises(ValueError):
                            EDGE.reconstruct(
                                path, original, payload, headers,
                            )

    def fetcher(self, url):
        path = url.split('?', 1)[0]
        origin = path.startswith(EDGE.ORIGIN + '/')
        base = EDGE.ORIGIN if origin else EDGE.EDGE
        path = path[len(base) + 1:] or 'index.html'
        data = self.files[path]
        if not origin and path in EDGE.HTML:
            data = decorated(path, data)
        return data, HEADERS

    def test_live_candidate_does_not_pass_without_signature(self):
        report = EDGE.check(self.files, self.policy, False, self.fetcher)
        self.assertEqual(report['status'],
                         'CANDIDATE_VALIDATED_NOT_AUTHORIZED')
        self.assertFalse(report['policySignatureVerified'])
        report = EDGE.check(self.files, self.policy, True, self.fetcher)
        self.assertEqual(report['status'], 'PASS_ALLOWLISTED')
        self.assertEqual(len(report['checks']), 11)
        ivdj = [c for c in report['checks'] if c['path'] == EDGE.HTML[2]]
        self.assertEqual(len(ivdj), 2)
        self.assertTrue(all(c['status'] == 'PASS_ALLOWLISTED' for c in ivdj))

    def test_live_marker_origin_root_and_static_fail_closed(self):
        for prefix, error in (
            (EDGE.EDGE + '/' + EDGE.MARKER, 'manifest not propagated'),
            (EDGE.ORIGIN + '/index.html', 'origin bytes differ'),
            (EDGE.EDGE + '/', 'public bytes differ'),
            (EDGE.EDGE + '/website/archive-status.json',
             'public bytes differ'),
            (EDGE.EDGE + '/' + EDGE.HTML[1] + '?rca=' + COMMIT + '-222',
             'public bytes differ'),
            (EDGE.ORIGIN + '/' + EDGE.HTML[2], 'origin bytes differ'),
            (EDGE.EDGE + '/' + EDGE.HTML[2], 'public bytes differ'),
            (EDGE.EDGE + '/' + EDGE.HTML[2] + '?rca=' + COMMIT + '-222',
             'public bytes differ'),
        ):
            def broken(url):
                data, headers = self.fetcher(url)
                return (data + b'x' if url == prefix else data), headers
            with self.subTest(url=prefix):
                with self.assertRaisesRegex(ValueError, error):
                    EDGE.check(self.files, self.policy, True, broken)


class BdsnScopeTests(unittest.TestCase):
    RELEASE = 'e' * 40

    def setup_bdsn(self):
        files = fixture()
        files[EDGE.BDSN_HTML] = (
            b'<html><head><title>BD</title>'
            b'<link rel="stylesheet" href="assets/site.css">'
            b'</head><body>Signal</body></html>'
        )
        files[EDGE.BDSN_MARKER] = (self.RELEASE + '\n').encode()
        manifest = json.loads(files[EDGE.MARKER])
        manifest['bdsnRelease'] = self.RELEASE
        for path in EDGE.BDSN_FILES:
            manifest['files'].append({'path': path, 'size': len(files[path]),
                                      'sha256': EDGE.sha(files[path])})
        files[EDGE.MARKER] = json.dumps(manifest).encode()
        return files

    def validate(self, files):
        blob = zip_fixture(files)
        return EDGE.artifact_files(blob, EDGE.sha(blob), COMMIT)

    def test_release_and_manifest_binding(self):
        files = self.setup_bdsn()
        self.assertEqual(self.validate(files), files)
        for path in EDGE.BDSN_FILES:
            with self.subTest(missing=path):
                altered = dict(files)
                del altered[path]
                with self.assertRaises(ValueError):
                    self.validate(altered)
            with self.subTest(tampered=path):
                altered = {**files, path: files[path] + b'x'}
                with self.assertRaises(ValueError):
                    self.validate(altered)
        for value in ('f' * 40, '', None):
            manifest = json.loads(files[EDGE.MARKER])
            manifest['bdsnRelease'] = value
            with self.assertRaises(ValueError):
                self.validate({**files, EDGE.MARKER:
                               json.dumps(manifest).encode()})
        with self.assertRaisesRegex(ValueError, 'BDSN release'):
            self.validate({**fixture(), EDGE.BDSN_HTML: files[EDGE.BDSN_HTML]})

    def test_stale_signed_scope_rejected(self):
        files = self.setup_bdsn()
        digest = EDGE.sha(zip_fixture(files))
        policy = EDGE.candidate(files, COMMIT, 111, 222, digest)
        self.assertEqual(policy['bdsnRelease'], self.RELEASE)
        self.assertEqual(policy['bdsnMarkerSha256'],
                         EDGE.sha(files[EDGE.BDSN_MARKER]))
        with tempfile.TemporaryDirectory() as tmp:
            key, pub, raw_path, sig = (
                Path(tmp) / name for name in ('key', 'pub', 'policy', 'sig')
            )
            subprocess.run(['openssl', 'genpkey', '-algorithm', 'ED25519',
                            '-out', str(key)], check=True, capture_output=True)
            subprocess.run(['openssl', 'pkey', '-in', str(key), '-pubout',
                            '-out', str(pub)], check=True, capture_output=True)
            fingerprint = EDGE.sha(subprocess.check_output(
                ['openssl', 'pkey', '-pubin', '-in', str(pub),
                 '-outform', 'DER']
            ))
            raw_path.write_bytes(EDGE.canonical(policy))
            subprocess.run(['openssl', 'pkeyutl', '-sign', '-rawin',
                            '-inkey', str(key), '-in', str(raw_path),
                            '-out', str(sig)], check=True, capture_output=True)
            EDGE.authorize(raw_path.read_bytes(), sig.read_bytes(), policy,
                           pub, fingerprint)
            for changed in ({**policy, 'bdsnRelease': 'f' * 40},
                            {**policy, 'files': policy['files'][:-1]},
                            {**policy, 'bdsnMarkerSha256': 'f' * 64}):
                with self.assertRaisesRegex(ValueError, 'differs'):
                    EDGE.authorize(raw_path.read_bytes(), sig.read_bytes(),
                                   changed, pub, fingerprint)

    def test_live_paths_and_negative_controls(self):
        files = self.setup_bdsn()
        policy = EDGE.candidate(files, COMMIT, 111, 222,
                                EDGE.sha(zip_fixture(files)))

        def fetcher(url):
            clean = url.split('?', 1)[0]
            origin = clean.startswith(EDGE.ORIGIN + '/')
            base = EDGE.ORIGIN if origin else EDGE.EDGE
            path = clean[len(base) + 1:] or 'index.html'
            if path == 'BDSN/':
                path = EDGE.BDSN_HTML
            data = files[path]
            if not origin and path in (*EDGE.HTML, EDGE.BDSN_HTML):
                data = decorated(path, data)
            return data, HEADERS

        report = EDGE.check(files, policy, True, fetcher)
        self.assertEqual(report['bdsnRelease'], self.RELEASE)
        self.assertEqual(report['status'], 'PASS_ALLOWLISTED')
        bdsn = [row for row in report['checks']
                if row['path'] == EDGE.BDSN_HTML]
        self.assertEqual(len(bdsn), 3)
        self.assertIn(EDGE.EDGE + '/BDSN/', [row['url'] for row in bdsn])
        self.assertEqual(EDGE.check(files, policy, False, fetcher)['status'],
                         'CANDIDATE_VALIDATED_NOT_AUTHORIZED')
        for url in (EDGE.ORIGIN + '/BDSN/', EDGE.ORIGIN + '/' + EDGE.BDSN_HTML,
                    EDGE.EDGE + '/BDSN/', EDGE.EDGE + '/' + EDGE.BDSN_HTML,
                    EDGE.EDGE + '/' + EDGE.BDSN_HTML + '?rca=' +
                    COMMIT + '-222',
                    EDGE.EDGE + '/' + EDGE.BDSN_MARKER):
            def broken(u):
                data, headers = fetcher(u)
                return (data + b'x' if u == url else data), headers
            with self.subTest(path=url), self.assertRaises(ValueError):
                EDGE.check(files, policy, True, broken)
        for value in (b'x', HEADERS['cf-ray'], 'stale'):
            def broken(u):
                data, headers = fetcher(u)
                if u == EDGE.EDGE + '/BDSN/':
                    if value == 'stale':
                        headers = {**headers, 'x-wdjjj-stale': '1'}
                    elif isinstance(value, str):
                        headers = {**headers, 'cf-ray': 'bad'}
                    else:
                        data = data.replace(EDGE.SFA, EDGE.SFA * 2)
                return data, headers
            with self.assertRaises(ValueError):
                EDGE.check(files, policy, True, broken)


if __name__ == '__main__':
    unittest.main()
