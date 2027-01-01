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


def download_zip(repo, artifact_id, attempts=10, delay=3):
    """Download the artifact ZIP; retry only while GitHub answers 404.

    The ZIP endpoint can lag behind the metadata of the same artifact. Any
    other failure is final, and the caller still checks size and digest.
    """
    # Use gh for the authenticated redirect to blob storage. It does not
    # forward the API bearer token to the signed download host.
    command = [
        'gh', 'api', f'repos/{repo}/actions/artifacts/{artifact_id}/zip',
    ]
    for attempt in range(1, attempts + 1):
        result = subprocess.run(command, capture_output=True)
        if result.returncode == 0:
            return result.stdout
        error = result.stderr.decode(errors='replace').strip()
        print(f'artifact ZIP attempt {attempt}/{attempts}: {error}')
        if '(HTTP 404)' not in error:
            raise subprocess.CalledProcessError(
                result.returncode, command, stderr=result.stderr,
            )
        if attempt < attempts:
            time.sleep(delay)
    raise ValueError('current-run Pages artifact ZIP unavailable')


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

    checkout = subprocess.check_output(
        ['git', 'rev-parse', 'HEAD'], text=True,
    ).strip()
    if checkout != os.environ['GITHUB_SHA']:
        raise ValueError('checkout commit mismatch')
    with open(os.environ['GITHUB_EVENT_PATH']) as event_file:
        event = json.load(event_file)
    expected_head = checkout
    if os.environ['GITHUB_EVENT_NAME'] == 'pull_request':
        expected_head = event['pull_request']['head']['sha']
        parents = subprocess.check_output(
            ['git', 'show', '-s', '--format=%P', checkout], text=True,
        ).split()
        if len(parents) != 2 or parents[1] != expected_head:
            raise ValueError('PR merge commit parent mismatch')

    # REST listing may lag finalization: the artifact's run association can
    # settle before its own and the run's head_sha are consistent with it, so
    # retry the whole bundle together rather than only the existence check.
    meta = None
    failure = 'current-run Pages artifact unavailable'
    for attempt in range(20):
        try:
            candidate = api(f'/actions/artifacts/{artifact_id}')
        except HTTPError as error:
            if error.code != 404:
                raise
        else:
            if (not candidate['expired']
                    and candidate['workflow_run']['id'] == int(run)):
                run_meta = api(f'/actions/runs/{run}')
                run_head = candidate['workflow_run']['head_sha']
                if (run_meta['head_sha'] == expected_head
                        and run_head == expected_head):
                    meta = candidate
                    break
                failure = 'artifact source commit mismatch'
        time.sleep(3)
    else:
        raise ValueError(failure)
    if meta['name'] != 'github-pages':
        raise ValueError('unexpected artifact name')
    data = download_zip(repo, artifact_id)
    digest = hashlib.sha256(data).hexdigest()
    if len(data) != meta['size_in_bytes']:
        raise ValueError('artifact download size mismatch')
    if meta.get('digest') != 'sha256:' + digest:
        raise ValueError('artifact download digest mismatch or absent')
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
