"""Tests fuer die Set-Registry (archive/sets) und ihren Feed-Sync."""
import datetime
import importlib.util
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "test/fixtures/soundcloud-feed-sample.xml"
SPEC = importlib.util.spec_from_file_location(
    "archive_sync", ROOT / "scripts/archive-sync-soundcloud.py",
)
SYNC = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SYNC)

OBSERVED = datetime.date(2026, 12, 22)


def records():
    return [
        json.loads(path.read_text(encoding="utf-8"))
        for path in sorted((ROOT / "archive/sets").glob("*.json"))
        if path.name != "index.json"
    ]


class FeedParsingTests(unittest.TestCase):
    def setUp(self):
        self.items = SYNC.parse_feed(FIXTURE.read_bytes(), OBSERVED)

    def test_reads_every_item_and_keeps_guid(self):
        self.assertEqual(len(self.items), 3)
        self.assertEqual(
            [item["track_id"] for item in self.items],
            ["2293448324", "2452834083", "2224050473"],
        )
        self.assertEqual(
            self.items[0]["guid"], "tag:soundcloud,2010:tracks/2293448324"
        )

    def test_duration_becomes_seconds(self):
        self.assertEqual(self.items[1]["duration_seconds"], 7452)
        self.assertEqual(self.items[0]["duration_seconds"], 21164)


class RecordTests(unittest.TestCase):
    def setUp(self):
        self.items = SYNC.parse_feed(FIXTURE.read_bytes(), OBSERVED)
        self.records = [SYNC.build_record(item) for item in self.items]

    def test_primary_key_is_platform_identity(self):
        record = self.records[0]
        self.assertEqual(record["id"], "set:sc-2293448324")
        self.assertEqual(record["platform_track_id"], "2293448324")
        self.assertEqual(
            record["guid"], "tag:soundcloud,2010:tracks/2293448324"
        )

    def test_airdate_and_published_at_stay_separate(self):
        record = self.records[0]
        self.assertEqual(record["published_at"], "2026-03-30")
        self.assertEqual(record["airdate"], "2026-03-26")
        self.assertEqual(record["valid_time"]["start"], "2026-03-26")
        self.assertEqual(record["derived"]["airdate_evidence"], "title")

    def test_missing_date_stays_unknown(self):
        record = self.records[1]
        self.assertEqual(record["published_at"], "2026-12-08")
        self.assertIsNone(record["airdate"])
        self.assertEqual(record["airdate_precision"], "unknown")
        self.assertEqual(record["valid_time"]["precision"], "unknown")
        self.assertIsNone(record["valid_time"]["start"])

    def test_typo_date_is_not_parsed(self):
        self.assertEqual(
            SYNC.find_airdate("x", "12.09.02025", 2026), (None, None)
        )
        self.assertEqual(SYNC.find_airdate("x", "16.11.2018", 2026)[0],
                         datetime.date(2018, 11, 16))

    def test_series_from_title_and_description(self):
        self.assertEqual(self.records[1]["series"], "Sleepless Downbeats")
        self.assertEqual(
            self.records[1]["derived"]["series_evidence"], "title"
        )
        self.assertEqual(self.records[2]["series"], "Blue Dimension")
        self.assertEqual(
            self.records[2]["derived"]["series_evidence"], "description"
        )

    def test_new_records_start_unreviewed(self):
        for record in self.records:
            self.assertEqual(record["status"], "unreviewed")
            self.assertEqual(record["confidence"], 0.0)
            self.assertEqual(record["review_state"], "human_review_required")

    def test_merge_keeps_curated_fields(self):
        curated = dict(self.records[0])
        curated["title"] = "kuratierter Titel"
        curated["series"] = None
        curated["airdate"] = "2026-03-27"
        curated["valid_time"] = {
            "start": "2026-03-27", "end": None, "precision": "day",
        }
        curated["status"] = "supported"
        curated["review_state"] = "reviewed"
        incoming = dict(self.records[0])
        incoming["duration"] = "06:00:00"
        merged = SYNC.merge(curated, incoming)
        self.assertEqual(merged["title"], "kuratierter Titel")
        self.assertEqual(merged["airdate"], "2026-03-27")
        self.assertEqual(merged["status"], "supported")
        self.assertEqual(merged["duration"], "06:00:00")


class RegistryTests(unittest.TestCase):
    def test_committed_registry_is_consistent(self):
        self.assertEqual(SYNC.check(), [])

    def test_every_record_has_a_feed_identity(self):
        for record in records():
            self.assertTrue(
                record["guid"].startswith("tag:soundcloud,2010:tracks/")
            )
            self.assertEqual(
                record["guid"].rsplit("/", 1)[-1], record["platform_track_id"]
            )
            path = ROOT / "archive/sets" / (
                record["platform_track_id"] + ".json"
            )
            self.assertTrue(path.exists(), path)

    def test_index_matches_records(self):
        index = json.loads(
            (ROOT / "archive/sets/index.json").read_text(encoding="utf-8")
        )
        self.assertEqual(index["count"], len(records()))
        self.assertEqual(index["primaryKey"], "guid")


if __name__ == "__main__":
    unittest.main()
