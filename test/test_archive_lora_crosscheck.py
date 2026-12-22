"""Tests fuer den LoRa-Ausgaben-Abgleich und den versionierten Snapshot."""
import contextlib
import datetime
import importlib.util
import io
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "archive_lora", ROOT / "scripts/archive-lora-crosscheck.py",
)
LORA = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(LORA)


def snapshot():
    return json.loads((ROOT / LORA.SNAPSHOT.relative_to(ROOT)).read_text(
        encoding="utf-8"
    ))


class FridayTests(unittest.TestCase):
    def test_only_fridays_in_range(self):
        days = list(
            LORA.fridays(
                datetime.date(2026, 3, 25), datetime.date(2026, 4, 17)
            )
        )
        self.assertEqual(
            [day.isoformat() for day in days],
            ["2026-03-27", "2026-04-03", "2026-04-10", "2026-04-17"],
        )

    def test_range_without_friday_is_empty(self):
        self.assertEqual(
            list(LORA.fridays(datetime.date(2026, 3, 24),
                              datetime.date(2026, 3, 26))),
            [],
        )


class LinkTests(unittest.TestCase):
    def setUp(self):
        self.mapping = {
            "2026-03-26": ["set:sc-a"],
            "2026-03-27": ["set:sc-b"],
            "2026-03-28": ["set:sc-c"],
        }

    def test_broadcast_starting_thursday_links_friday_ausgabe(self):
        links = LORA.links_for(datetime.date(2026, 3, 27), self.mapping)
        self.assertEqual(links, ["set:sc-a", "set:sc-b"])

    def test_unrelated_day_has_no_link(self):
        self.assertEqual(
            LORA.links_for(datetime.date(2026, 4, 3), self.mapping), []
        )


class SummaryTests(unittest.TestCase):
    def test_counts_documented_and_recorded(self):
        ausgaben = [
            {"date": "2026-03-27", "status": 200,
             "programmeDocumented": True, "setIds": ["set:sc-a"]},
            {"date": "2026-04-03", "status": 200,
             "programmeDocumented": True, "setIds": []},
            {"date": "2026-07-17", "status": 404,
             "programmeDocumented": False, "setIds": []},
        ]
        self.assertEqual(
            LORA.summarise(ausgaben),
            {
                "checked": 3,
                "documented": 2,
                "notFound": 1,
                "withRecording": 1,
                "withoutRecording": 1,
            },
        )


class SnapshotTests(unittest.TestCase):
    def test_offline_check_passes(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = LORA.offline_check()
        self.assertEqual(code, 0, out.getvalue())

    def test_snapshot_names_its_boundary(self):
        data = snapshot()
        self.assertEqual(data["programme"], "Blue Dimension")
        self.assertIn("nicht audio-inhalt", data["note"].lower())
        self.assertIn("HTTP 404", data["note"])
        self.assertEqual(data["summary"]["checked"], len(data["ausgaben"]))

    def test_documented_ausgabe_flags_missing_recording(self):
        data = snapshot()
        documented = [a for a in data["ausgaben"] if a["programmeDocumented"]]
        self.assertTrue(documented)
        gap = data["summary"]["withoutRecording"]
        self.assertEqual(gap, len([a for a in documented if not a["setIds"]]))


if __name__ == "__main__":
    unittest.main()
