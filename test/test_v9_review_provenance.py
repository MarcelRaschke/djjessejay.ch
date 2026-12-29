"""Offline controls. Review data here is synthetic and never packaged."""
import importlib.util
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "v9_package", ROOT / "scripts/package-provenance-v9.py",
)
pkg = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pkg)
reviews = pkg.reviews


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.c = {
            "id": "claim:synthetic", "value": "synthetic assertion",
            "status": "probable", "sources": ["fixture"],
            "observed_time": "2025-03-01",
            "lastAssessment": {"date": "2025-03-02"},
            "review_state": "reviewed",
            "humanReview": {
                "independent": True, "reviewer": "fixture-reviewer",
                "decision": "accepted_as_assessed", "reviewedAt": "2025-03-04",
                "url": "https://github.com/MarcelRaschke/djjessejay.ch/"
                       "pull/999999999#pullrequestreview-999999999",
                "commit": "a" * 40,
            },
        }
        self.sources = {"fixture": {"reviewedAt": "2025-03-03"}}
        self.when = "2025-03-05"
        self.pins = {}
        patcher = patch.object(reviews, "REVIEW_PINS", self.pins)
        patcher.start()
        self.addCleanup(patcher.stop)

    def pin(self):
        self.pins[self.c["id"]] = reviews.review_digest(self.c, self.sources)

    def check(self):
        reviews.check_review(self.c, self.sources, self.when)

    def test_explicit_review_can_coexist_with_pending(self):
        self.pin()
        self.check()
        other = dict(
            self.c, id="claim:other", review_state="human_review_required",
        )
        del other["humanReview"]
        reviews.check_review(other, self.sources, self.when)
        self.assertEqual(reviews.review_summary([self.c, other]), {
            "artistConfirmed": 0, "reviewed": 1, "humanReviewRequired": 1,
        })
        self.assertEqual(
            reviews.review_label(self.c, "MISSING"),
            "human review completed 2025-03-04; archive MISSING",
        )

    def test_packager_accepts_pinned_fixture_among_pending_claims(self):
        # Append only a synthetic claim to disposable copies of the payload.
        self.c.update(
            subject="fixture", predicate="TEST", confidence=0.1,
            sourceClass="P8", sourceResolution="resolved",
            valid_time={"start": None, "end": None, "precision": "unknown"},
        )
        source = self.sources["fixture"]
        source.update(
            id="fixture", url="https://example.org/", archiveReceipts=[],
            sourceClass="P8", resolution="resolved",
        )
        self.pin()
        ledger = pkg.read_json("website/provenance.json")
        ledger["claims"].append(self.c)
        ledger["sources"].append(source)
        status = pkg.read_json("website/archive-status.json")
        status["claimCount"] += 1
        status["reviewSummary"]["reviewed"] += 1
        status["claims"].append({
            "id": self.c["id"], "review_state": "reviewed",
            "artistConfirmedAt": None, "archiveStatus": "MISSING",
            "sources": ["fixture"], "sourceResolution": "resolved",
            "status": "probable",
        })
        graph = pkg.read_json("graph/neo4j/v9-assertions.json")
        graph["nodes"].insert(len(ledger["sources"]) - 1, {
            "id": "fixture", "label": "Source", "properties": source,
        })
        graph["nodes"].append({
            "id": self.c["id"], "label": "Claim", "properties": self.c,
        })
        graph["nodeCount"] += 2
        graph["edges"].append({
            "from": self.c["id"], "to": "fixture", "type": "CITES",
        })
        graph["edgeCount"] += 1
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name in pkg.PAYLOAD:
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, root / name)
            for name, data in (
                ("website/provenance.json", ledger),
                ("website/archive-status.json", status),
                ("graph/neo4j/v9-assertions.json", graph),
            ):
                (root / name).write_text(json.dumps(data))
            (root / "graph/neo4j/v9-assertions.cypher").write_text(
                pkg.render_cypher(graph),
            )
            label = "human review completed 2025-03-04; archive MISSING"
            path = root / "presskit/ARCHIVE_CITATION_APPENDIX.md"
            path.write_text(path.read_text().replace(
                "| claim:artist-name |",
                "| claim:synthetic | probable / P8 | "
                f"[fixture](https://example.org/) | {label} |\n"
                "| claim:artist-name |",
            ))
            html = path.with_suffix(".html")
            html.write_text(html.read_text().replace(
                "<tbody>", "<tbody><tr><td>claim:synthetic</td>"
                '<td>probable / P8</td><td><a href="https://example.org/">'
                f"fixture</a></td><td>{label}</td></tr>",
            ))
            with patch.object(pkg, "ROOT", root):
                self.assertEqual(pkg.validate(), ledger)

    def test_no_trust_from_submitted_receipt_or_state(self):
        with self.assertRaisesRegex(ValueError, "unconfirmed"):
            self.check()
        del self.c["humanReview"]
        for state in ("reviewed", "approved", "human_review_recommended"):
            with self.subTest(state=state), self.assertRaises(ValueError):
                self.c["review_state"] = state
                self.check()

    def test_pin_is_claim_and_evidence_specific(self):
        self.pin()
        for target, key, value in (
            (self.c, "id", "claim:other"),
            (self.c, "value", "different"),
            (self.c, "status", "verified"),
            (self.c["humanReview"], "reviewer", "changed"),
            (self.sources["fixture"], "reviewedAt", "2025-03-02"),
        ):
            with self.subTest(key=key), patch.dict(target, {key: value}):
                with self.assertRaisesRegex(ValueError, "stale"):
                    self.check()

    def test_invalid_receipt_rejected_even_if_pinned(self):
        for key, value in (
            ("reviewer", "MarcelRaschke"), ("reviewer", "DJJesseJay"),
            ("reviewer", "bot[bot]"), ("reviewer", ""),
            ("independent", 1), ("decision", "changes_requested"),
            ("commit", "bad"), ("url", "https://example.org"),
            ("reviewedAt", "2025-03-02"), ("reviewedAt", "2025-03-06"),
            ("reviewedAt", "2025-02-30"),
        ):
            with self.subTest(key=key, value=value), patch.dict(
                self.c["humanReview"], {key: value},
            ):
                self.pin()
                with self.assertRaises(ValueError):
                    self.check()

    def test_pending_cannot_claim_review_or_verification(self):
        self.c["review_state"] = "human_review_required"
        with self.assertRaises(ValueError):
            self.check()
        del self.c["humanReview"]
        self.c["status"] = "verified"
        with self.assertRaises(ValueError):
            self.check()


class PackageTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for name in pkg.PAYLOAD:
            out = self.root / name
            out.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, out)
        patcher = patch.object(pkg, "ROOT", self.root)
        patcher.start()
        self.addCleanup(patcher.stop)

    def store(self, name, data):
        (self.root / name).write_text(json.dumps(data), encoding="utf-8")

    def test_artist_alone_never_approves(self):
        ledger = pkg.validate()
        c = next(c for c in ledger["claims"] if "artistConfirmation" in c)
        c["review_state"] = "reviewed"
        self.store("website/provenance.json", ledger)
        with self.assertRaisesRegex(ValueError, "independent human review"):
            pkg.validate()
        proc = subprocess.run([
            sys.executable, "-I", str(ROOT / "scripts/validate_provenance.py"),
            str(self.root / "website/provenance.json"),
        ], text=True, capture_output=True)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("independent human review", proc.stdout)

    def test_summary_drift(self):
        status = pkg.read_json("website/archive-status.json")
        status["reviewSummary"]["reviewed"] += 1
        self.store("website/archive-status.json", status)
        with self.assertRaisesRegex(ValueError, "summary drift"):
            pkg.validate()

    def test_cypher_drift(self):
        path = self.root / "graph/neo4j/v9-assertions.cypher"
        path.write_text(path.read_text().replace("artistConfirmation", "x", 1))
        with self.assertRaisesRegex(ValueError, "Cypher snapshot drift"):
            pkg.validate()

    def test_both_appendices_reject_stale_artist_or_review_label(self):
        for ext in ("md", "html"):
            path = self.root / ("presskit/ARCHIVE_CITATION_APPENDIX." + ext)
            text = path.read_text()
            for label in ("artist confirmed 20", "human review required"):
                with self.subTest(ext=ext, label=label):
                    path.write_text(text.replace(label, "incorrect", 1))
                    with self.assertRaisesRegex(ValueError, "row drift"):
                        pkg.validate()
                    path.write_text(text)

    def test_rc_held(self):
        with patch.object(sys, "argv", ["packager", "--rc"]):
            with patch("sys.stderr", new_callable=io.StringIO) as message:
                with self.assertRaises(SystemExit) as exit_info:
                    pkg.main()
            self.assertEqual(exit_info.exception.code, 2)
            self.assertIn("RC publication is held", message.getvalue())
