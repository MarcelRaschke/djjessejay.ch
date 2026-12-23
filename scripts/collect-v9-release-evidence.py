#!/usr/bin/env python3
"""Collect GitHub CI evidence; deny release until all gates are verified.

The release hold is enforced on every event except `pull_request`. A pull
request reports the same evidence but exits 0, because a pull request cannot
authorize a release; the gate exists to stop a release, not a merge. Any other
event keeps the fail-closed behaviour: exit 1 unless every gate is PASS.
"""
import json
import importlib.util
from pathlib import Path
import tempfile
import os
import subprocess
import sys
import time


def api(path):
    return json.loads(subprocess.check_output(
        ["gh", "api", path], text=True, timeout=30,
        stderr=subprocess.PIPE,
    ))


def collect():
    repo = os.environ["GITHUB_REPOSITORY"]
    with open(os.environ["GITHUB_EVENT_PATH"]) as event_file:
        event = json.load(event_file)
    sha = event.get("pull_request", {}).get("head", {}).get(
        "sha", os.environ["GITHUB_SHA"],
    )
    base = f"repos/{repo}"
    evidence = {}
    reasons = {}
    required = {
        "CI": {
            "Python Lint": "python_lint",
            "Python Test": "python_tests",
            "v9 Draft Package and Pages Bundle": "artifact_commit_binding",
        },
        "Dual-origin regression": {
            "dual-origin-regression": "dual_origin_regression",
        },
    }
    for jobs in required.values():
        for gate in jobs.values():
            evidence[gate] = "UNVERIFIED"
    try:
        runs = api(
            f"{base}/actions/runs?head_sha={sha}&per_page=100"
        )["workflow_runs"]
        for workflow, expected in required.items():
            matches = [
                r for r in runs if r["name"] == workflow
                and r["head_sha"] == sha
                and r["event"] == os.environ["GITHUB_EVENT_NAME"]
            ]
            if not matches:
                continue
            run = max(matches, key=lambda r: r["id"])
            jobs = api(
                f"{base}/actions/runs/{run['id']}/jobs?per_page=100"
            )["jobs"]
            for name, gate in expected.items():
                found = [j for j in jobs if j["name"] == name]
                if len(found) == 1:
                    job = found[0]
                    evidence[gate] = (
                        "PASS" if job["conclusion"] == "success"
                        and job["status"] == "completed" else "BLOCKED"
                    )
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        evidence["ci_api"] = "BLOCKED"
    for gate in (
        "branch_protection", "http_404_root_cause",
        "http_503_root_cause", "authenticated_origin",
        "release_attestation",
    ):
        evidence[gate] = "UNVERIFIED"
        reasons[gate] = "no evidence producer in this repository"
    try:
        protection = api(f"{base}/branches/main/protection")
        checks = protection["required_status_checks"]
        contexts = set(checks.get("contexts", []))
        contexts.update(x["context"] for x in checks.get("checks", []))
        if (checks["strict"] and "v9 Release Policy Gate" in contexts
                and protection["enforce_admins"]["enabled"]
                and not protection["allow_force_pushes"]["enabled"]
                and not protection["allow_deletions"]["enabled"]):
            evidence["branch_protection"] = "PASS"
        else:
            evidence["branch_protection"] = "BLOCKED"
        reasons.pop("branch_protection", None)
    except subprocess.CalledProcessError as error:
        detail = (error.stderr or "").strip().splitlines()
        reasons["branch_protection"] = (
            detail[-1] if detail
            else "gh api reported no reason; branch protection needs an "
                 "admin-scoped token, which GITHUB_TOKEN cannot hold"
        )
    except (OSError, ValueError, KeyError, TypeError,
            subprocess.TimeoutExpired):
        reasons["branch_protection"] = "branch protection response unusable"
    # Run the existing byte-level verifier against the checked-out candidate.
    # No credentials are supplied to untrusted pull-request code.
    if os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch":
        try:
            spec = importlib.util.spec_from_file_location(
                "provenance", "scripts/check-public-provenance.py",
            )
            verifier = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(verifier)
            with tempfile.TemporaryDirectory() as tmp:
                site = Path(tmp)
                for name in verifier.FILES:
                    target = site / name
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(Path(name).read_bytes())
                manifest = verifier.check_site(site, write=True)
                verifier.check_live(manifest, verifier.EDGE)
            evidence["live_byte_readback"] = "PASS"
            # Byte equality alone cannot prove Access enforcement.
        except (OSError, ValueError, KeyError,
                subprocess.SubprocessError):
            evidence["live_byte_readback"] = "BLOCKED"
    authorized = all(value == "PASS" for value in evidence.values())
    return {"source_commit": sha, "gates": evidence,
            "unverified_reasons": reasons,
            "production_integrity": "AUTHORIZED" if authorized else "BLOCKED"}


if __name__ == "__main__":
    for attempt in range(12):
        report = collect()
        gates = report["gates"]
        ci_gates = ("python_lint", "python_tests",
                    "artifact_commit_binding", "dual_origin_regression")
        if all(gates.get(gate) == "PASS" for gate in ci_gates):
            break
        if attempt < 11:
            time.sleep(10)
    print(json.dumps(report, indent=2, sort_keys=True))
    if os.environ.get("GITHUB_EVENT_NAME") == "pull_request":
        print(
            "Pull request run: evidence reported, release hold not enforced "
            f"(production_integrity={report['production_integrity']}).",
            file=sys.stderr,
        )
        sys.exit(0)
    sys.exit(0 if report["production_integrity"] == "AUTHORIZED" else 1)
