#!/usr/bin/env python3
"""Bind the staged v9 public files to a commit; verify bytes after deploy."""
import argparse
import hashlib
import json
from pathlib import Path
import re
from xml.etree import ElementTree
import subprocess
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
FILES = (
    'index.html', 'website/archive-status.json', 'website/provenance.json',
    'website/schema.org.jsonld', 'presskit/ARCHIVE_CITATION_APPENDIX.html',
    'assets/provenance-status.svg',
)
MARKER = 'website/deploy-provenance.json'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check_site(site, write=False):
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
    path = site / MARKER
    if write:
        path.write_text(json.dumps(manifest, indent=2) + '\n')
    elif json.loads(path.read_text()) != manifest:
        raise ValueError('deployment manifest mismatch')
    return manifest


def check_live(manifest, base):
    def fetch(path):
        url = base.rstrip('/') + '/' + path
        request = Request(url, headers={'User-Agent': 'djjj-provenance-check'})
        with urlopen(request, timeout=30) as response:
            if response.status != 200 or response.url != url:
                raise ValueError('unexpected status/redirect: ' + url)
            return response.read()
    if json.loads(fetch(MARKER)) != manifest:
        raise ValueError('public deploy commit/manifest mismatch')
    for entry in manifest['files']:
        paths = [entry['path']]
        if entry['path'] == 'index.html':
            paths.append('')  # The Worker caches / separately from /index.html.
        for path in paths:
            data = fetch(path)
            if len(data) != entry['size'] or digest(data) != entry['sha256']:
                raise ValueError('public bytes differ: ' + (path or '/'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', type=Path)
    parser.add_argument('--write', action='store_true')
    parser.add_argument('--live-url')
    args = parser.parse_args()
    manifest = check_site(args.site, args.write)
    if args.live_url:
        check_live(manifest, args.live_url)
    print('PASS: public bytes and commit', manifest['sourceCommit'])


if __name__ == '__main__':
    main()
