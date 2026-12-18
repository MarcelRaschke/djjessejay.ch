#!/usr/bin/env python3
"""Fetch a completed main Pages build's original artifact read-only."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess


def need(condition, message):
    if not condition:
        raise ValueError(message)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run-id', type=int, required=True)
    parser.add_argument('--artifact-id', type=int, required=True)
    parser.add_argument('--commit', required=True)
    parser.add_argument('--zip', type=Path, required=True)
    args = parser.parse_args()
    repo = os.environ['GITHUB_REPOSITORY']
    need(args.run_id > 0 and args.artifact_id > 0 and
         re.fullmatch('[a-f0-9]{40}', args.commit), 'invalid build identity')

    def api(path):
        return subprocess.check_output([
            'gh', 'api', f'repos/{repo}/actions/{path}',
        ], timeout=60)

    run = json.loads(api(f'runs/{args.run_id}'))
    need(run['id'] == args.run_id and run['status'] == 'completed' and
         run['path'] == '.github/workflows/static.yml' and
         run['head_branch'] == 'main' and run['head_sha'] == args.commit and
         run['head_repository']['full_name'] == repo and
         run['repository']['full_name'] == repo, 'unexpected build run')
    # A failed post-deploy gate is allowed; publication must be tested live.
    identity = f'artifacts/{args.artifact_id}'
    artifact = json.loads(api(identity))
    need(artifact['id'] == args.artifact_id and
         artifact['name'] == 'github-pages' and not artifact['expired'] and
         artifact['workflow_run']['id'] == args.run_id and
         artifact['workflow_run']['head_sha'] == args.commit,
         'unexpected or expired build artifact')
    need(0 < artifact['size_in_bytes'] <= 128 * 1024 * 1024,
         'invalid artifact size')
    blob = api(identity + '/zip')
    digest = hashlib.sha256(blob).hexdigest()
    need(len(blob) == artifact['size_in_bytes'] and
         artifact['digest'] == 'sha256:' + digest,
         'artifact digest mismatch')
    args.zip.write_bytes(blob)
    print(digest)


if __name__ == '__main__':
    main()
