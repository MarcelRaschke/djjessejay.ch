#!/usr/bin/env python3
"""Read back the uploaded Pages ZIP and compare every tar member to _site."""
import argparse
import hashlib
import io
import json
import os
import subprocess
from pathlib import Path
import tarfile
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError
import zipfile


def allowed_heads(event_name, event, checkout, parents):
    """SHAs a run and its Pages artifact may report as their head commit.

    A pull_request run checks out refs/pull/N/merge: that ref is the PR head
    commit itself while the branch is up to date with the base branch, and a
    merge commit whose second parent is the PR head once both diverge. The PR
    head stays the authoritative source commit in both shapes.
    """
    if event_name != 'pull_request':
        return {checkout}
    head = event['pull_request']['head']['sha']
    if checkout != head and (len(parents) != 2 or parents[1] != head):
        raise ValueError('PR merge commit parent mismatch')
    return {checkout, head}


def verify(data, site):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        if archive.namelist() != ['artifact.tar']:
            raise ValueError('unexpected Pages ZIP inventory')
        payload = archive.read('artifact.tar')
    expected = {
        p.relative_to(site).as_posix(): p.read_bytes()
        for p in site.rglob('*') if p.is_file()
    }
    actual = {}
    with tarfile.open(fileobj=io.BytesIO(payload)) as archive:
        for member in archive:
            if member.isdir():
                continue
            name = member.name.removeprefix('./')
            if not member.isfile() or name in actual or name not in expected:
                raise ValueError('unexpected Pages tar member: ' + name)
            actual[name] = archive.extractfile(member).read()
    if actual != expected:
        raise ValueError('uploaded Pages bytes/inventory differ from site')
    return len(actual)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', type=Path)
    parser.add_argument('--save-zip', type=Path)
    args = parser.parse_args()
    repo = os.environ['GITHUB_REPOSITORY']
    run = os.environ['GITHUB_RUN_ID']
    artifact_id = int(os.environ['PAGES_ARTIFACT_ID'])
    base = f'https://api.github.com/repos/{repo}'
    headers = {
        'Authorization': 'Bearer ' + os.environ['GH_TOKEN'],
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
    }

    def api(path):
        with urlopen(Request(base + path, headers=headers), timeout=30) as r:
            return json.load(r)

    # REST listing may lag finalization; do not accept a different run's ZIP.
    for attempt in range(20):
        try:
            meta = api(f'/actions/artifacts/{artifact_id}')
        except HTTPError as error:
            if error.code != 404:
                raise
        else:
            if (not meta['expired']
                    and meta['workflow_run']['id'] == int(run)):
                break
        time.sleep(3)
    else:
        raise ValueError('current-run Pages artifact unavailable')
    if meta['name'] != 'github-pages':
        raise ValueError('unexpected artifact name')
    # Use gh for the authenticated redirect to blob storage. It does not
    # forward the API bearer token to the signed download host.
    data = subprocess.check_output([
        'gh', 'api', f'repos/{repo}/actions/artifacts/{artifact_id}/zip',
    ])
    digest = hashlib.sha256(data).hexdigest()
    if len(data) != meta['size_in_bytes']:
        raise ValueError('artifact download size mismatch')
    if meta.get('digest') != 'sha256:' + digest:
        raise ValueError('artifact download digest mismatch or absent')
    checkout = subprocess.check_output(
        ['git', 'rev-parse', 'HEAD'], text=True,
    ).strip()
    if checkout != os.environ['GITHUB_SHA']:
        raise ValueError('checkout commit mismatch')
    with open(os.environ['GITHUB_EVENT_PATH']) as event_file:
        event = json.load(event_file)
    parents = []
    if os.environ['GITHUB_EVENT_NAME'] == 'pull_request':
        parents = subprocess.check_output(
            ['git', 'show', '-s', '--format=%P', checkout], text=True,
        ).split()
    heads = allowed_heads(
        os.environ['GITHUB_EVENT_NAME'], event, checkout, parents,
    )
    run_meta = api(f'/actions/runs/{run}')
    if (run_meta['head_sha'] not in heads
            or meta['workflow_run']['head_sha'] not in heads):
        raise ValueError('artifact source commit mismatch')
    marker = json.loads(
        (args.site / 'website/deploy-provenance.json').read_text()
    )
    if marker['sourceCommit'] != checkout:
        raise ValueError('artifact manifest checkout mismatch')
    count = verify(data, args.site)
    if args.save_zip:
        args.save_zip.write_bytes(data)
    output = os.environ.get('GITHUB_OUTPUT')
    if output:
        with open(output, 'a') as result:
            result.write(f'artifact_digest={digest}\n')
    print(f'PASS: artifact {artifact_id}; {count} files; SHA256 {digest}')
    summary = os.environ.get('GITHUB_STEP_SUMMARY')
    if summary:
        with open(summary, 'a') as report:
            report.write(
                f'Pages artifact `{artifact_id}`: {count} files read back; '
                f'{len(data)} bytes; SHA-256 `{digest}`.\n'
            )


if __name__ == '__main__':
    main()
