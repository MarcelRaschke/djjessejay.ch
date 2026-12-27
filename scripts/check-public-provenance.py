#!/usr/bin/env python3
"""Bind the staged v9 public files to a commit; verify bytes after deploy."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import os
from xml.etree import ElementTree
import subprocess
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener, HTTPRedirectHandler

ROOT = Path(__file__).resolve().parents[1]
FILES = (
    'index.html', 'website/archive-status.json', 'website/provenance.json',
    'website/schema.org.jsonld', 'presskit/ARCHIVE_CITATION_APPENDIX.html',
    'assets/provenance-status.svg', 'ivdj-supreme.html',
)
MARKER = 'website/deploy-provenance.json'
BDSN_FILES = ('BDSN/index.html', 'BDSN/bdsn-version.txt')


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check_site(site, write=False, bdsn_commit=None, bdsn_source=None):
    sha = subprocess.check_output(
        ['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True,
    ).strip()
    entries = []
    for name in FILES:
        data = (site / name).read_bytes()
        if data != (ROOT / name).read_bytes():
            raise ValueError('staged/source drift: ' + name)
        entries.append({
            'path': name, 'size': len(data), 'sha256': digest(data),
        })
    status = json.loads((site / FILES[1]).read_text())
    ledger = json.loads((site / FILES[2]).read_text())
    if status['readiness'] != 'NOT_READY':
        raise ValueError('badge needs review for changed readiness')
    badge = ElementTree.fromstring((site / FILES[5]).read_bytes())
    labels = [x.text for x in badge.iter('{http://www.w3.org/2000/svg}text')]
    if status['readiness'] not in labels:
        raise ValueError('badge/status drift')
    if status['claimCount'] != len(ledger['claims']):
        raise ValueError('claim count drift')
    html = (site / 'index.html').read_text()
    if 'assets/provenance-status.svg' not in html:
        raise ValueError('badge integration missing')
    if 'presskit/ARCHIVE_CITATION_APPENDIX.html' not in html:
        raise ValueError('badge evidence target missing')
    inline = re.findall(
        r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>',
        html, re.S,
    )
    schema = json.loads((site / FILES[3]).read_text())
    if schema not in [json.loads(x) for x in inline]:
        raise ValueError('inline schema drift')
    manifest = {'schemaVersion': 1, 'sourceCommit': sha, 'files': entries}
    if bdsn_commit is not None:
        if not re.fullmatch('[a-f0-9]{40}', bdsn_commit) or not bdsn_source:
            raise ValueError('invalid or missing BDSN source commit')
        actual = subprocess.check_output(
            ['git', '-C', str(bdsn_source), 'rev-parse', 'HEAD'], text=True,
        ).strip()
        if actual != bdsn_commit:
            raise ValueError('BDSN checkout commit mismatch')
        html = (site / BDSN_FILES[0]).read_bytes()
        original = subprocess.check_output(
            ['git', '-C', str(bdsn_source), 'show',
             bdsn_commit + ':public/index.html'],
        )
        worktree = (bdsn_source / 'public/index.html').read_bytes()
        if not html or html != original or worktree != original:
            raise ValueError('BDSN staged/source drift')
        version = (site / BDSN_FILES[1]).read_bytes()
        if version != (bdsn_commit + '\n').encode():
            raise ValueError('BDSN version marker mismatch')
        for name, data in zip(BDSN_FILES, (html, version)):
            entries.append({'path': name, 'size': len(data),
                            'sha256': digest(data)})
        manifest['bdsnRelease'] = bdsn_commit
    elif (site / 'BDSN').exists() or bdsn_source is not None:
        raise ValueError('BDSN content without bound source commit')
    path = site / MARKER
    if write:
        path.write_text(json.dumps(manifest, indent=2) + '\n')
    elif json.loads(path.read_text()) != manifest:
        raise ValueError('deployment manifest mismatch')
    return manifest


# Static markup is pinned. Only the observed opaque challenge fields vary.
EDGE = 'https://djjessejay.ch'
ORIGIN = 'https://marcelraschke.github.io/djjessejay.ch'
PAGES = 'https://djjj-4z6.pages.dev'


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


SEARCH = (
    b'<meta name="agent:instructions" content="Use this search API to find '
    b'relevant content across this site with keywords or natural-language '
    b'queries, instead of crawling individual pages. Results are returned '
    b'in Markdown."><meta name="agent:endpoint" '
    b'content="https://djjessejay.ch/.well-known/search?q={query}">'
    b'<meta name="agent:method" content="GET">'
    b'<meta name="agent:documentation" content="https://developers.'
    b'cloudflare.com/ai-search/how-to/search-for-agents/">'
)
TAIL = (
    b",i:60};(function(){if(!document.body)return;var l=window.location,o;"
    b"try{o=new URL(l.origin).origin}catch(e){try{o=new URL(new URL("
    b"l.href).origin).origin}catch(e){o=''}}var u='/cdn-cgi/"
    b"challenge-platform/scripts/precursor/main.js?ray="
)
END = (
    b"',s=document.createElement('script');s.src=o?new URL(u,o).href:u;"
    b"document.head.appendChild(s);})();</script>"
)
CHALLENGE = re.compile(
    re.escape(b"<script>window.__CF$cv$params={r:'")
    + rb"(?P<ray>[a-f0-9]{16})',t:'[A-Za-z0-9+/]{14}==',"
    + rb"u:'[a-f0-9]{32}',ut:'[A-Za-z0-9_-]{194}'"
    + re.escape(TAIL) + rb"(?P=ray)" + re.escape(END)
    + rb"(?=</body>)"
)


def edge_payload(path, data):
    """Remove at most one exact insertion per known HTML anchor."""
    anchors = {
        '': b'<link rel="canonical"',
        'index.html': b'<link rel="canonical"',
        FILES[4]: b'<body>',
        FILES[6]: b'<link rel="icon" href="favicon.svg" type="image/svg+xml">',
    }
    if path not in anchors:
        return data
    anchor = anchors[path]
    data = data.replace(SEARCH + anchor, anchor, 1)
    return CHALLENGE.sub(b'', data, count=1)


def check_live(manifest, base):
    if base not in (EDGE, ORIGIN, PAGES):
        raise ValueError('unapproved origin')
    if base == EDGE:
        check_live(manifest, ORIGIN)
        check_live(manifest, PAGES)
    headers = {
        'User-Agent': 'djjj-provenance-check',
        'Accept-Encoding': 'identity',
    }
    if base == PAGES:
        for env, header in [('CF_ACCESS_CLIENT_ID', 'CF-Access-Client-Id'),
                            ('CF_ACCESS_CLIENT_SECRET',
                             'CF-Access-Client-Secret')]:
            if not os.environ.get(env):
                raise ValueError('missing Access credential: ' + env)
            headers[header] = os.environ[env]

    def fetch(path):
        url = base.rstrip('/') + '/' + path
        request = Request(url, headers=headers)
        try:
            opener = build_opener(NoRedirect())
            with opener.open(request, timeout=30) as response:
                if response.status != 200 or response.url != url:
                    raise ValueError('unexpected status/redirect: ' + url)
                if response.headers.get('x-wdjjj-stale') == '1':
                    raise ValueError('stale upstream response: ' + url)
                return response.read()
        except HTTPError as exc:
            raise ValueError(f'HTTP {exc.code}: {url}') from None
        except URLError:
            raise ValueError('transport failure: ' + url) from None
    marker = (json.dumps(manifest, indent=2) + '\n').encode()
    if fetch(MARKER) != marker:
        raise ValueError('public deploy commit/manifest mismatch')
    for entry in manifest['files']:
        paths = [entry['path']]
        if entry['path'] == 'index.html':
            paths.append('')  # Worker caches / separately from /index.html.
        for path in paths:
            data = fetch(path)
            if base == EDGE:
                data = edge_payload(path, data)
            if len(data) != entry['size'] or digest(data) != entry['sha256']:
                raise ValueError('public bytes differ: ' + (path or '/'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', type=Path)
    parser.add_argument('--write', action='store_true')
    parser.add_argument('--live-url')
    parser.add_argument('--bdsn-commit')
    parser.add_argument('--bdsn-source', type=Path)
    args = parser.parse_args()
    manifest = check_site(args.site, args.write, args.bdsn_commit,
                          args.bdsn_source)
    if args.live_url:
        check_live(manifest, args.live_url)
    label = 'local artifact'
    if args.live_url == EDGE:
        label = 'dual-origin and edge bytes'
    elif args.live_url:
        label = 'single endpoint bytes'
    print('PASS: ' + label + ' and commit', manifest['sourceCommit'])


if __name__ == '__main__':
    main()
