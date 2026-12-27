"""Tests fuer den LoRa-Ausgaben-Abgleich und den versionierten Snapshot."""
import contextlib
import datetime
import importlib.util
import io
import json
from pathlib import Path
import unittest
from unittest import mock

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

    def test_other_series_never_counts_as_recording(self):
        mapping = LORA.sets_by_airdate([
            {"id": "set:bd", "series": "Blue Dimension",
             "airdate": "2026-10-02"},
            {"id": "set:club", "series": "Groove Box",
             "airdate": "2026-10-02"},
            {"id": "set:none", "series": None, "airdate": "2026-10-02"},
        ])
        self.assertEqual(mapping, {"2026-10-02": ["set:bd"]})


class FetchTests(unittest.TestCase):
    def run_fetch(self, status, *extra):
        written = []
        with mock.patch.object(
            LORA, "probe", lambda day: (status, "https://example.invalid")
        ), mock.patch.object(
            LORA, "write_snapshot", written.append
        ), contextlib.redirect_stdout(io.StringIO()):
            code = LORA.main(["--fetch", "--write", *extra])
        return code, written

    def test_default_range_runs_until_today(self):
        before = datetime.datetime.now(datetime.timezone.utc).date()
        _, written = self.run_fetch(200)
        after = datetime.datetime.now(datetime.timezone.utc).date()
        end = datetime.date.fromisoformat(written[0]["range"]["to"])
        self.assertTrue(before <= end <= after)
        last = datetime.date.fromisoformat(written[0]["ausgaben"][-1]["date"])
        self.assertLess((end - last).days, 7)

    def test_explicit_end_is_kept(self):
        _, written = self.run_fetch(200, "--end", "2026-02-06")
        self.assertEqual(written[0]["range"]["to"], "2026-02-06")
        self.assertEqual(written[0]["ausgaben"][-1]["date"], "2026-02-06")

    def test_drift_fails_but_still_writes_snapshot(self):
        code, written = self.run_fetch(404, "--fail-on-drift")
        self.assertEqual(code, 1)
        self.assertEqual(len(written), 1)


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


class GapReportTests(unittest.TestCase):
    def test_newly_unmatched_delta_excludes_unchanged_and_404(self):
        before = {"ausgaben": [
            {"date": "2026-01-02", "programmeDocumented": False, "setIds": []},
            {"date": "2026-01-09", "programmeDocumented": True, "setIds": []},
            {"date": "2026-01-16", "programmeDocumented": True,
             "setIds": ["set:sc-1"]},
        ]}
        now = [
            {"date": "2026-01-02", "programmeDocumented": True, "setIds": []},
            {"date": "2026-01-09", "programmeDocumented": True, "setIds": []},
            {"date": "2026-01-16", "programmeDocumented": True, "setIds": []},
            {"date": "2026-01-23", "programmeDocumented": False, "setIds": []},
            {"date": "2026-01-30", "programmeDocumented": True, "setIds": []},
        ]
        expected = ["2026-01-02", "2026-01-16", "2026-01-30"]
        self.assertEqual(LORA.new_unmatched_entries(now, before), expected)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            LORA.report(now, LORA.summarise(now), None, before)
        heading = "### Neue offene Set-Zuordnungen (Pending)"
        delta = out.getvalue().split(heading)[1]
        self.assertEqual(
            delta.strip().splitlines(), ["- " + day for day in expected]
        )


class SnapshotTests(unittest.TestCase):
    def test_offline_check_passes(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = LORA.offline_check()
        self.assertEqual(code, 0, out.getvalue())

    def test_snapshot_rejects_missing_duplicate_dates_bad_status_url(self):
        for variant in ("duplicate", "omitted", "status", "url"):
            with self.subTest(variant=variant):
                data = snapshot()
                if variant == "duplicate":
                    data["ausgaben"].append(data["ausgaben"][0])
                elif variant == "omitted":
                    data["ausgaben"].pop()
                elif variant == "status":
                    item = data["ausgaben"][0]
                    documented = item["programmeDocumented"]
                    item["status"] = 404 if documented else 200
                else:
                    data["ausgaben"][0]["url"] = "https://example.invalid/"
                data["summary"] = LORA.summarise(data["ausgaben"])
                with mock.patch.object(
                    LORA, "read_snapshot", return_value=data
                ), contextlib.redirect_stdout(io.StringIO()):
                    self.assertEqual(LORA.offline_check(), 1)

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
