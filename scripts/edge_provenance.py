#!/usr/bin/env python3
"""Verify exact Pages bytes, or a narrowly signed Cloudflare HTML exception."""
import argparse
import base64
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener
import zipfile


HTML = ('index.html', 'presskit/ARCHIVE_CITATION_APPENDIX.html',
        'ivdj-supreme.html')
FILES = (
    HTML[0], 'website/archive-status.json', 'website/provenance.json',
    'website/schema.org.jsonld', HTML[1], 'assets/provenance-status.svg',
    HTML[2],
)
MARKER = 'website/deploy-provenance.json'
BDSN_HTML = 'BDSN/index.html'
BDSN_MARKER = 'BDSN/bdsn-version.txt'
BDSN_FILES = (BDSN_HTML, BDSN_MARKER)
ORIGIN = 'https://marcelraschke.github.io/djjessejay.ch'
EDGE = 'https://djjessejay.ch'
TRUSTED_KEY = Path(__file__).resolve().parents[1] / (
    'provenance/edge/trusted-signer.pem'
)
TRUSTED_FINGERPRINT = (
    'c25c4ea20cb1706dde2f1c0f98b667d00687497a3756627a8d4af9826df43648'
)
# Exact templates from the previously pinned local policy SHA-256
# 7686f48ad39029076195362bc7a4b0e35ff016c9f8313bb4550503528e68f5c0.
SFA = (
    b'<meta name="agent:instructions" content="Use this search API to find '
    b'relevant content across this site with keywords or natural-language '
    b'queries, instead of crawling individual pages. Results are returned '
    b'in Markdown."><meta name="agent:endpoint" content="https://'
    b'djjessejay.ch/.well-known/search?q={query}"><meta name="agent:method" '
    b'content="GET"><meta name="agent:documentation" content="https://'
    b'developers.cloudflare.com/ai-search/how-to/search-for-agents/">'
)
JSD_TEMPLATE = (
    b"<script>window.__CF$cv$params={r:'{{RAY}}',t:'{{TIME}}',u:'{{U}}',"
    b"ut:'{{UT}}',i:60};(function(){if(!document.body)return;var l="
    b"window.location,o;try{o=new URL(l.origin).origin}catch(e){try{o="
    b"new URL(new URL(l.href).origin).origin}catch(e){o=''}}var u="
    b"'/cdn-cgi/challenge-platform/scripts/precursor/main.js?ray={{RAY}}',"
    b"s=document.createElement('script');s.src=o?new URL(u,o).href:u;"
    b"document.head.appendChild(s);})();</script>"
)
JSD_PATTERN = re.escape(JSD_TEMPLATE)
for field, pattern in (
    ('RAY', rb'(?P<ray>[a-f0-9]{16})'),
    ('TIME', rb'(?P<stamp>[A-Za-z0-9+/]{14}==)'),
    ('U', rb'[a-f0-9]{32}'),
    ('UT', rb'[A-Za-z0-9_-]{32,512}'),
):
    marker = re.escape(('{{' + field + '}}').encode())
    JSD_PATTERN = JSD_PATTERN.replace(marker, pattern, 1)
    if field == 'RAY':
        JSD_PATTERN = JSD_PATTERN.replace(marker, rb'(?P=ray)')
JSD = re.compile(JSD_PATTERN)
MAX_FILE = 8 * 1024 * 1024
MAX_ARCHIVE = 128 * 1024 * 1024


class RetryableError(ValueError):
    """Transport failure or manifest not yet propagated."""


def need(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def canonical(value):
    return json.dumps(
        value, sort_keys=True, separators=(',', ':'), allow_nan=False,
    ).encode()


def parse(data):
    def pairs(items):
        result = {}
        for key, value in items:
            need(key not in result, 'duplicate JSON key: ' + key)
            result[key] = value
        return result
    return json.loads(data, object_pairs_hook=pairs)


def artifact_files(blob, digest, commit):
    need(re.fullmatch('[a-f0-9]{64}', digest) is not None,
         'invalid artifact digest')
    need(len(blob) <= MAX_ARCHIVE and sha(blob) == digest,
         'artifact ZIP digest mismatch')
    need(re.fullmatch('[a-f0-9]{40}', commit) is not None, 'invalid commit')
    with zipfile.ZipFile(io.BytesIO(blob)) as archive:
        need(archive.namelist() == ['artifact.tar'], 'Pages ZIP inventory')
        need(archive.getinfo('artifact.tar').file_size <= MAX_ARCHIVE,
             'Pages TAR too large')
        payload = archive.read('artifact.tar')
    selected = {}
    seen = set()
    with tarfile.open(fileobj=io.BytesIO(payload), mode='r:') as archive:
        for member in archive:
            name = member.name.removeprefix('./')
            need(not member.name.startswith('/') and
                 '..' not in Path(name).parts and '\\' not in name,
                 'invalid TAR path')
            if member.isdir():
                continue
            need(member.isfile() and name not in seen, 'invalid TAR member')
            seen.add(name)
            if name in (*FILES, *BDSN_FILES, MARKER):
                need(member.size <= MAX_FILE, 'provenance file too large')
                selected[name] = archive.extractfile(member).read()
    need(set((*FILES, MARKER)) <= set(selected), 'artifact membership')
    manifest = parse(selected[MARKER])
    need(manifest.get('schemaVersion') == 1 and
         manifest.get('sourceCommit') == commit, 'manifest commit mismatch')
    entries = manifest['files']
    paths = FILES
    if (any(name.startswith('BDSN/') for name in seen) or
            'bdsnRelease' in manifest):
        release = manifest.get('bdsnRelease', '')
        need(isinstance(release, str) and
             re.fullmatch('[a-f0-9]{40}', release) is not None,
             'missing or invalid BDSN release')
        paths = (*FILES, *BDSN_FILES)
        need(set(BDSN_FILES) <= set(selected), 'BDSN artifact membership')
        need(selected[BDSN_MARKER] == (release + '\n').encode(),
             'BDSN release marker mismatch')
    need(set(selected) == set((*paths, MARKER)), 'artifact membership')
    need(len(entries) == len(paths) and
         {e['path'] for e in entries} == set(paths), 'manifest inventory')
    for row in entries:
        data = selected[row['path']]
        need(row['size'] == len(data) and row['sha256'] == sha(data),
             'artifact member mismatch: ' + row['path'])
    return selected


def offsets(path, data):
    anchors = {
        HTML[0]: b'<link rel="canonical"',
        HTML[1]: b'<body>',
        HTML[2]: b'<link rel="icon" href="favicon.svg" type="image/svg+xml">',
        BDSN_HTML: b'<link rel="stylesheet" href="assets/site.css">',
    }
    need(path in anchors, 'unsupported HTML path: ' + path)
    anchor = anchors[path]
    need(path in (*HTML, BDSN_HTML) and data.count(anchor) == 1 and
         data.count(b'</body>') == 1, 'HTML anchors: ' + path)
    sfa = data.index(anchor)
    jsd = data.index(b'</body>')
    if path in (HTML[0], HTML[2], BDSN_HTML):
        need(data.count(b'<head>') == data.count(b'</head>') == 1,
             'head anchors: ' + path)
        need(data.index(b'<head>') < sfa < data.index(b'</head>'),
             'SFA outside head')
    else:
        need(data[:sfa].endswith(b'</title>'), 'implicit head anchor')
    return sfa, jsd


def candidate(files, commit, run_id, artifact_id, digest):
    need(type(run_id) is int and run_id > 0 and
         type(artifact_id) is int and artifact_id > 0, 'invalid GitHub IDs')
    rules = []
    html_paths = (*HTML, BDSN_HTML) if BDSN_HTML in files else HTML
    for path in html_paths:
        sfa, jsd = offsets(path, files[path])
        rules.append({
            'path': path, 'sha256': sha(files[path]),
            'size': len(files[path]), 'sfa_offset': sfa, 'jsd_offset': jsd,
        })
    policy = {
        'schema': 'djjj.edge-policy/1', 'scope': 'PUBLIC_EDGE_INTEGRITY',
        'sourceCommit': commit, 'runId': run_id, 'artifactId': artifact_id,
        'artifactSha256': digest, 'manifestSha256': sha(files[MARKER]),
        'sfaSha256': sha(SFA), 'jsdTemplateSha256': sha(JSD_TEMPLATE),
        'files': rules,
    }
    if BDSN_HTML in files:
        policy['bdsnRelease'] = parse(files[MARKER])['bdsnRelease']
        policy['bdsnMarkerSha256'] = sha(files[BDSN_MARKER])
    return policy


def verify_signature(raw, signature, public_key=TRUSTED_KEY,
                     fingerprint=TRUSTED_FINGERPRINT):
    # The default key and its DER fingerprint are independently pinned.
    der = subprocess.check_output([
        'openssl', 'pkey', '-pubin', '-in', str(public_key), '-outform', 'DER',
    ], stderr=subprocess.PIPE, timeout=15)
    need(sha(der) == fingerprint, 'untrusted policy signer')
    need(len(signature) == 64, 'invalid Ed25519 signature size')
    with tempfile.TemporaryDirectory() as tmp:
        policy = Path(tmp) / 'policy.json'
        sig = Path(tmp) / 'policy.sig'
        policy.write_bytes(raw)
        sig.write_bytes(signature)
        result = subprocess.run([
            'openssl', 'pkeyutl', '-verify', '-rawin', '-pubin',
            '-inkey', str(public_key), '-in', str(policy),
            '-sigfile', str(sig),
        ], capture_output=True, timeout=15)
    need(result.returncode == 0, 'invalid policy signature')


def authorize(raw, signature, expected, public_key=TRUSTED_KEY,
              fingerprint=TRUSTED_FINGERPRINT):
    verify_signature(raw, signature, public_key, fingerprint)
    need(raw == canonical(expected) and parse(raw) == expected,
         'signed policy differs from current artifact/commit')


def reconstruct(path, original, data, headers):
    if data == original:
        return 'PASS_EXACT', data
    sfa, jsd = offsets(path, original)
    if data[sfa:sfa + len(SFA)] == SFA:
        need(data.count(SFA) == 1, 'duplicate SFA')
        data = data[:sfa] + data[sfa + len(SFA):]
    match = JSD.match(data, jsd)
    if match:
        need(len(list(JSD.finditer(data))) == 1, 'duplicate JSD')
        ray = headers.get('cf-ray', '')
        need(re.fullmatch('[a-f0-9]{16}-[A-Za-z0-9]+', ray) is not None and
             match['ray'].decode() == ray.split('-')[0], 'JSD Ray mismatch')
        date = parsedate_to_datetime(headers.get('date', ''))
        need(date.tzinfo is not None, 'invalid HTTP date')
        stamp = int(date.astimezone(timezone.utc).timestamp())
        # Live responses carry a stamp equal to Date or exactly one second
        # older. Never accept a later stamp or a larger gap.
        need(base64.b64decode(match['stamp'], validate=True) in
             (str(stamp).encode(), str(stamp - 1).encode()),
             'JSD timestamp mismatch')
        data = data[:jsd] + data[match.end():]
    need(data == original, 'public bytes differ: ' + path)
    return 'PASS_ALLOWLISTED', data


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(url):
    # urllib uses the default TLS trust store; redirects are never followed.
    try:
        request = Request(url, headers={
            'User-Agent': 'djjj-provenance-check',
            'Accept-Encoding': 'identity',
        })
        with build_opener(NoRedirect).open(request, timeout=10) as response:
            need(response.status == 200 and response.url == url,
                 'unexpected status/redirect: ' + url)
            data = response.read(MAX_FILE + 1)
            need(len(data) <= MAX_FILE, 'response too large: ' + url)
            return data, {k.lower(): v for k, v in response.headers.items()}
    except HTTPError as error:
        if error.code in (408, 429, 500, 502, 503, 504):
            raise RetryableError(f'HTTP {error.code}: {url}') from error
        raise
    except (URLError, TimeoutError) as error:
        raise RetryableError('network error: ' + url) from error


def check(files, policy, signed, fetcher=fetch):
    records = []
    for base in (ORIGIN, EDGE):
        data, _ = fetcher(base + '/' + MARKER)
        if data != files[MARKER]:
            raise RetryableError('deployment manifest not propagated: ' + base)
    has_bdsn = BDSN_HTML in files
    paths = (*FILES, BDSN_MARKER, BDSN_HTML) if has_bdsn else FILES
    html_paths = (*HTML, BDSN_HTML) if has_bdsn else HTML
    if has_bdsn:
        for base in (ORIGIN, EDGE):
            data, headers = fetcher(base + '/' + BDSN_MARKER)
            if (data != files[BDSN_MARKER] or
                    headers.get('x-wdjjj-stale') == '1'):
                raise RetryableError('BDSN release not propagated: ' + base)
        alias, headers = fetcher(ORIGIN + '/BDSN/')
        need(alias == files[BDSN_HTML] and
             headers.get('content-type', '').split(';')[0] == 'text/html',
             'origin BDSN directory bytes differ')
    for path in paths:
        origin, headers = fetcher(ORIGIN + '/' + path)
        need(origin == files[path], 'origin bytes differ: ' + path)
        if path in html_paths:
            need(headers.get('content-type', '').split(';')[0] == 'text/html',
                 'unexpected origin content type: ' + path)
        urls = [EDGE + '/' + path]
        if path == HTML[0]:
            urls.append(EDGE + '/')
        if path == BDSN_HTML:
            urls.append(EDGE + '/BDSN/')
        if path in html_paths:
            query = policy['sourceCommit'] + '-' + str(policy['artifactId'])
            urls.append(EDGE + '/' + path + '?rca=' + query)
        for url in urls:
            data, headers = fetcher(url)
            if path in BDSN_FILES:
                need(headers.get('x-wdjjj-stale') != '1',
                     'stale BDSN upstream response: ' + url)
            if path in html_paths:
                need(headers.get('content-type', '').split(';')[0] ==
                     'text/html', 'unexpected edge content type: ' + path)
                result, restored = reconstruct(path, origin, data, headers)
            else:
                need(data == origin, 'public bytes differ: ' + path)
                result, restored = 'PASS_EXACT', data
            records.append({
                'url': url, 'path': path, 'status': result,
                'originSha256': sha(origin), 'rawSha256': sha(data),
                'reconstructedSha256': sha(restored), 'rawSize': len(data),
                'originSize': len(origin),
                'cfRay': headers.get('cf-ray'),
                'httpDate': headers.get('date'),
            })
    changed = any(r['status'] == 'PASS_ALLOWLISTED' for r in records)
    if changed and not signed:
        status = 'CANDIDATE_VALIDATED_NOT_AUTHORIZED'
    else:
        status = 'PASS_ALLOWLISTED' if changed else 'PASS_EXACT'
    return {'status': status, 'policySignatureVerified': signed,
            'sourceCommit': policy['sourceCommit'],
            'artifactId': policy['artifactId'],
            'runId': policy['runId'],
            'artifactSha256': policy['artifactSha256'],
            'policySha256': sha(canonical(policy)),
            'manifestSha256': policy['manifestSha256'],
            'verifiedAt': datetime.now(timezone.utc).isoformat(),
            'checks': records,
            **({'bdsnRelease': policy['bdsnRelease']} if has_bdsn else {})}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--zip', type=Path, required=True)
    parser.add_argument('--digest', required=True)
    parser.add_argument('--commit', required=True)
    parser.add_argument('--run-id', type=int, required=True)
    parser.add_argument('--artifact-id', type=int, required=True)
    parser.add_argument('--candidate', type=Path, required=True)
    parser.add_argument('--report', type=Path, required=True)
    parser.add_argument('--policy', type=Path)
    parser.add_argument('--signature', type=Path)
    parser.add_argument('--prepare-only', action='store_true')
    args = parser.parse_args()
    report = {'status': 'BLOCKED'}
    try:
        files = artifact_files(args.zip.read_bytes(), args.digest, args.commit)
        expected = candidate(files, args.commit, args.run_id,
                             args.artifact_id, args.digest)
        if args.policy:
            need(args.policy.resolve() != args.candidate.resolve(),
                 'candidate must not overwrite signed policy')
        args.candidate.write_bytes(canonical(expected))
        need(bool(args.policy) == bool(args.signature),
             'policy/signature pair')
        if args.policy:
            authorize(args.policy.read_bytes(), args.signature.read_bytes(),
                      expected)
        if args.prepare_only:
            report = {'status': 'CANDIDATE_PREPARED',
                      'sourceCommit': args.commit,
                      'artifactId': args.artifact_id}
            return 0
        report = check(files, expected, bool(args.policy))
        print(report['status'])
        return 0 if report['status'].startswith('PASS_') else 3
    except RetryableError as error:
        report['error'] = str(error)
        print(report['error'])
        return 75
    except (ValueError, KeyError, OSError,
            subprocess.SubprocessError) as error:
        report['error'] = str(error)
        print(report['error'])
        return 1
    finally:
        args.report.write_text(json.dumps(report, indent=2) + '\n')


if __name__ == '__main__':
    raise SystemExit(main())
