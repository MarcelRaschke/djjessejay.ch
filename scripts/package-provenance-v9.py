#!/usr/bin/env python3
"""Draft-only v9 packager. No network, uploads, tags or release mutations."""
import argparse
import hashlib
from html.parser import HTMLParser
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
import v9_reviews as reviews  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
PAYLOAD = [
    "AI_SYSTEM_PROMPT.md",
    "DJ_JESSE_JAY_CANONICAL_PROFILE.md",
    "archive/MANIFEST.json",
    "artist-profile.json",
    "assets/provenance-status.svg",
    "graph/neo4j/v9-assertions.cypher",
    "graph/neo4j/v9-assertions.json",
    "jj-ai/knowledge-context.json",
    "pressekit/README.md",
    "presskit/ARCHIVE_CITATION_APPENDIX.html",
    "presskit/ARCHIVE_CITATION_APPENDIX.md",
    "presskit/README.md",
    "release/PROVENANCE_V9_SCOPE.md",
    "release/V9_ACCEPTANCE_REVIEW_2026-12-03.md",
    "website/archive-status.json",
    "website/provenance.json",
    "website/schema.org.jsonld"
]
REQUIRED = {
    "id", "subject", "predicate", "value", "valid_time", "observed_time",
    "confidence", "status", "sourceClass", "sources", "review_state",
}
STATUSES = {
    "unreviewed", "possible", "probable", "supported", "verified",
    "contradicted", "deprecated",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_json(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


def validate():
    ledger = read_json("website/provenance.json")
    status = read_json("website/archive-status.json")
    graph = read_json("graph/neo4j/v9-assertions.json")
    claims = ledger["claims"]
    sources = {s["id"]: s for s in ledger["sources"]}
    require(len(sources) == len(ledger["sources"]), "duplicate source IDs")
    require(
        len({c["id"] for c in claims}) == len(claims),
        "duplicate claim IDs",
    )
    for c in claims:
        require(REQUIRED <= c.keys(), "missing claim fields: " + c["id"])
        require(c["status"] in STATUSES, "invalid status")
        require(0 <= c["confidence"] <= 1, "invalid confidence")
        require(
            c["sourceClass"] in ledger["policy"]["classes"],
            "invalid source class",
        )
        require(
            c["sources"] and all(s in sources for s in c["sources"]),
            "unresolved reference ID",
        )
        require(
            {"start", "end", "precision"} <= c["valid_time"].keys(),
            "missing valid time",
        )
        reviews.check_review(c, sources, ledger["generatedAt"])
        # Keep the ledger compatible with its existing SQLite consumer.
        require(
            c["value"] is None or isinstance(c["value"], (str, int, float)),
            "claim value must be a SQLite-compatible scalar",
        )
        for sid in c["sources"]:
            s = sources[sid]
            require(
                s["url"] is None or s["url"].startswith("https://"),
                "unsafe source URL",
            )
            require(
                s["resolution"] != "resolved" or s["url"],
                "resolved reference without URL",
            )
    require(status["claimCount"] == len(claims), "status count mismatch")
    require(
        status["readiness"] == "NOT_READY"
        and ledger["releaseTarget"]["status"] == "NOT_READY",
        "draft must not claim readiness",
    )
    require(
        status["reviewSummary"] == reviews.review_summary(claims)
        and status["ledgerGeneratedAt"] == ledger["generatedAt"],
        "archive review summary drift",
    )
    # Offline pin of the four reviewed raw LoRa replays. Never infer
    # claim-level verification from a programme listing.
    receipts = status["archiveReceipts"]
    inventory = read_json("archive/MANIFEST.json")
    pinned = (
        "d09e4b461dee4243d11e7419e5bace71c3ccaf9ddbb70bbd7c2f4b01664b3d73"
    )
    encoded = json.dumps(receipts, sort_keys=True).encode()
    require(
        status["verifiedArchiveReceiptCount"] == len(receipts) == 4
        and hashlib.sha256(encoded).hexdigest() == pinned
        and inventory["archiveReceipts"] == receipts
        and [r for src in sources.values()
             for r in src["archiveReceipts"]] == receipts
        and all(r["sourceId"] == src["id"]
                and r["originalUrl"] == src["url"]
                for src in sources.values() for r in src["archiveReceipts"]),
        "archive receipt inventory or source mismatch",
    )
    expected = [
        {
            "id": c["id"], "status": c["status"],
            "review_state": c["review_state"], "sources": c["sources"],
            "artistConfirmedAt": c.get("artistConfirmation", {}).get("date"),
            "sourceResolution": c["sourceResolution"],
            "archiveStatus": "PARTIAL" if any(
                sources[sid]["archiveReceipts"] for sid in c["sources"]
            ) else "MISSING",
        }
        for c in claims
    ]
    require(status["claims"] == expected, "archive status drift")
    expected_nodes = [
        {"id": s["id"], "label": "Source", "properties": s}
        for s in ledger["sources"]
    ] + [
        {"id": c["id"], "label": "Claim", "properties": c}
        for c in claims
    ]
    expected_edges = [
        {"from": c["id"], "to": s, "type": "CITES"}
        for c in claims for s in c["sources"]
    ]
    require(
        graph["nodes"] == expected_nodes and graph["edges"] == expected_edges,
        "graph drift",
    )
    require(
        graph["nodeCount"] == len(expected_nodes)
        and graph["edgeCount"] == len(expected_edges),
        "graph count drift",
    )
    require(
        graph["notIndependentEvidence"] is True,
        "derived graph evidence boundary missing",
    )
    cypher = (ROOT / "graph/neo4j/v9-assertions.cypher").read_text(
        encoding="utf-8",
    )
    require(cypher == render_cypher(graph), "Cypher snapshot drift")
    for path in [
        "presskit/ARCHIVE_CITATION_APPENDIX.md",
        "presskit/ARCHIVE_CITATION_APPENDIX.html",
    ]:
        text = (ROOT / path).read_text(encoding="utf-8")
        require(
            all(c["id"] in text for c in claims),
            "appendix claim coverage drift",
        )
        require("NOT READY" in text, "appendix readiness hold missing")
    # Neo4j execution is a separate gate, not claimed by this validator.
    validate_public(ledger, expected)
    return ledger


def render_cypher(graph):
    """Match the offline export. CI also imports it twice into Neo4j."""
    def quote(value):
        return value.replace("\\", "\\\\").replace("'", "\\'")

    lines = [
        "// Derived assertion graph; run in an empty review database. "
        "No factual artist relationships inferred.",
    ]
    for node in graph["nodes"]:
        data = json.dumps(
            node["properties"], ensure_ascii=False, separators=(",", ":"),
        )
        lines.append(
            f"MERGE (n:Provenance{node['label']} "
            f"{{id: '{quote(node['id'])}'}}) SET n.record_json = "
            f"'{quote(data)}';"
        )
    for edge in graph["edges"]:
        lines.append(
            f"MATCH (c:ProvenanceClaim {{id: '{quote(edge['from'])}'}}), "
            f"(s:ProvenanceSource {{id: '{quote(edge['to'])}'}}) "
            "MERGE (c)-[:CITES]->(s);"
        )
    return "\n".join(lines) + "\n"


class PublicAppendix(HTMLParser):
    """Validate the deployable HTML without executing it."""

    def __init__(self):
        super().__init__()
        self.links = []
        self.rows = []
        self.row = None
        self.cell = None

    def handle_starttag(self, tag, attrs):
        require(tag not in {"script", "style", "iframe"}, "active HTML")
        for name, value in attrs:
            require(
                not name.startswith("on") and name != "style",
                "inline behavior or style",
            )
            if name in {"href", "src"}:
                require(bool(value), "empty link")
                self.links.append(value)
        if tag == "tr":
            self.row = []
        if tag == "td":
            self.cell = ""

    def handle_data(self, data):
        if self.cell is not None:
            self.cell += data

    def handle_endtag(self, tag):
        if tag == "td":
            self.row.append(self.cell)
            self.cell = None
        if tag == "tr":
            if self.row:
                self.rows.append(self.row)
            self.row = None


def validate_public(ledger, expected):
    path = ROOT / "presskit/ARCHIVE_CITATION_APPENDIX.html"
    parser = PublicAppendix()
    parser.feed(path.read_text(encoding="utf-8"))
    rows = {r[0]: r for r in parser.rows}
    require(
        len(rows) == len(parser.rows) == len(ledger["claims"])
        and set(rows) == {c["id"] for c in ledger["claims"]},
        "public appendix claim inventory mismatch",
    )
    markdown = (ROOT / "presskit/ARCHIVE_CITATION_APPENDIX.md").read_text(
        encoding="utf-8",
    )
    md_rows = [
        line for line in markdown.splitlines() if line.startswith("| claim:")
    ]
    require(len(md_rows) == len(rows), "Markdown appendix inventory drift")
    sources = {s["id"]: s for s in ledger["sources"]}
    for claim, entry in zip(ledger["claims"], expected):
        label = claim["status"] + " / " + claim["sourceClass"]
        row = rows[claim["id"]]
        review = reviews.review_label(claim, entry["archiveStatus"])
        require(
            row == [claim["id"], label, "; ".join(claim["sources"]), review],
            "public appendix row drift: " + claim["id"],
        )
        links = "; ".join(
            f"[{sid}]({sources[sid]['url']})" if sources[sid]["url"] else sid
            for sid in claim["sources"]
        )
        require(
            f"| {claim['id']} | {label} | {links} | {review} |" in md_rows,
            "Markdown appendix row drift: " + claim["id"],
        )
    for source in ledger["sources"]:
        if source["url"]:
            require(
                source["url"] in parser.links
                and source["url"] in markdown,
                "appendix source URL drift",
            )
    for link in parser.links:
        url = urlsplit(link)
        if url.scheme:
            require(url.scheme == "https", "unsafe public link")
        else:
            require(not url.netloc, "scheme-relative public link")
            target = (path.parent / url.path).resolve()
            require(
                target.is_relative_to(ROOT) and target.is_file(),
                "missing or unsafe local appendix target: " + link,
            )
    for name in [
        "website/archive-status.json", "website/provenance.json",
        "website/schema.org.jsonld",
    ]:
        read_json(name)
    print("PASS: public appendix, source/status parity and JSON targets.")


def git(*args):
    return subprocess.check_output(
        ["git", *args], cwd=ROOT, text=True,
    ).strip()


def archive_bytes(entries):
    result = io.BytesIO()
    with zipfile.ZipFile(
        result, "w", compression=zipfile.ZIP_STORED,
    ) as archive:
        for name, data in sorted(entries.items()):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data)
    return result.getvalue()


def verify_zip(data, manifest):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        expected = {f["path"] for f in manifest["files"]} | {"MANIFEST.json"}
        require(
            set(archive.namelist()) == expected
            and len(archive.namelist()) == len(expected),
            "ZIP inventory mismatch",
        )
        require(
            json.loads(archive.read("MANIFEST.json")) == manifest,
            "embedded manifest mismatch",
        )
        for f in manifest["files"]:
            content = archive.read(f["path"])
            require(len(content) == f["size"], "size mismatch: " + f["path"])
            require(
                hashlib.sha256(content).hexdigest() == f["sha256"],
                "digest mismatch: " + f["path"],
            )


def build(output):
    validate()
    commit = git("rev-parse", "HEAD")
    tracked = set(git("ls-files").splitlines())
    require(set(PAYLOAD) <= tracked, "payload contains untracked files")
    require(
        not git("diff", "HEAD", "--", *PAYLOAD),
        "payload differs from committed source",
    )
    entries = {}
    for path in PAYLOAD:
        local = ROOT / path
        require(
            not local.is_symlink() and local.is_file(),
            "not a regular payload file: " + path,
        )
        entries[path] = local.read_bytes()
    manifest = {
        "format": "djjj-release-manifest-v1", "target": "v9",
        "status": "DRAFT_NOT_READY", "sourceCommit": commit,
        "notIndependentEvidence": True,
        "files": [
            {
                "path": p, "size": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
            }
            for p, data in sorted(entries.items())
        ],
    }
    manifest_bytes = (
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
    ).encode("utf-8")
    entries["MANIFEST.json"] = manifest_bytes
    data = archive_bytes(entries)
    verify_zip(data, manifest)
    require(data == archive_bytes(entries), "non-deterministic ZIP")
    # A changed payload must fail against the unchanged manifest.
    changed = dict(entries)
    changed[PAYLOAD[0]] += b"\nTAMPER"
    try:
        verify_zip(archive_bytes(changed), manifest)
    except ValueError:
        pass
    else:
        raise ValueError("tampering negative control did not fail")
    output.mkdir(parents=True, exist_ok=True)
    archive_path = output / "djjj-v9-provenance-DRAFT.zip"
    archive_path.write_bytes(data)
    (output / "MANIFEST.json").write_bytes(manifest_bytes)
    (output / "SHA256SUMS").write_text(
        hashlib.sha256(data).hexdigest() + "  " + archive_path.name + "\n"
        + hashlib.sha256(manifest_bytes).hexdigest() + "  MANIFEST.json\n",
        encoding="utf-8",
    )
    print("ZIP bytes:", len(data))
    print("ZIP SHA-256:", hashlib.sha256(data).hexdigest())
    print(
        "PASS: references, status, graph, appendix coverage, deterministic "
        "ZIP, SHA-256, sizes and tamper rejection."
    )
    print(
        "NOT READY: archive coverage, source review, Neo4j "
        "import, human approval and public-content checks remain required."
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--site-check", action="store_true")
    mode.add_argument("--output", type=Path)
    parser.add_argument("--rc", action="store_true")
    args = parser.parse_args()
    if args.rc:
        parser.error(
            "RC publication is held: archive coverage and human release "
            "gates are incomplete. Draft packaging cannot authorize a release."
        )
    if args.site_check:
        validate()
    elif args.check:
        with tempfile.TemporaryDirectory(prefix="djjj-v9-check-") as directory:
            build(Path(directory))
    elif args.output:
        build(args.output.resolve())
    else:
        parser.error("choose --check, --site-check or --output DIRECTORY")


if __name__ == "__main__":
    main()
