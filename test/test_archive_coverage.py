"""Tests fuer den Abdeckungsbericht archive/coverage.json."""
import importlib.util
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "archive_coverage", ROOT / "scripts/archive-coverage-report.py",
)
COVERAGE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(COVERAGE)


class BySetYearTests(unittest.TestCase):
    def test_counts_only_blue_dimension_series(self):
        records = [
            {"series": "Blue Dimension", "airdate": "2025-03-14"},
            {"series": "Blue Dimension", "airdate": "2025-11-07"},
            {"series": "Blue Dimension", "airdate": None},
            {"series": "Sleepless Downbeats", "airdate": None},
        ]
        result = COVERAGE.by_set_year(records)
        self.assertEqual(result["withAirdate"], {"2025": 2})
        self.assertEqual(result["withoutAirdate"], 1)

    def test_empty_registry_yields_empty_counts(self):
        result = COVERAGE.by_set_year([])
        self.assertEqual(result["withAirdate"], {})
        self.assertEqual(result["withoutAirdate"], 0)


class ByCrosscheckYearTests(unittest.TestCase):
    def test_groups_ausgaben_by_year_and_recording(self):
        snapshot = {
            "ausgaben": [
                {"date": "2026-01-09", "programmeDocumented": True,
                 "setIds": []},
                {"date": "2026-01-16", "programmeDocumented": True,
                 "setIds": ["set:sc-1"]},
                {"date": "2026-01-02", "programmeDocumented": False,
                 "setIds": []},
                {"date": "2025-12-26", "programmeDocumented": True,
                 "setIds": []},
            ]
        }
        result = COVERAGE.by_crosscheck_year(snapshot)
        self.assertEqual(
            result["2026"],
            {"checked": 3, "documented": 2, "notFound": 1,
             "withRecording": 1, "withoutRecording": 1},
        )
        self.assertEqual(
            result["2025"],
            {"checked": 1, "documented": 1, "notFound": 0,
             "withRecording": 0, "withoutRecording": 1},
        )


class HistoricalGapTests(unittest.TestCase):
    def test_gap_runs_from_start_year_to_before_earliest_checked(self):
        gap = COVERAGE.historical_gap({"2026": {}})
        self.assertEqual(gap["from"], COVERAGE.START_YEAR)
        self.assertEqual(gap["to"], 2025)
        self.assertEqual(gap["status"], "not_yet_verified")

    def test_no_gap_when_crosscheck_already_reaches_start_year(self):
        gap = COVERAGE.historical_gap({str(COVERAGE.START_YEAR): {}})
        self.assertIsNone(gap)

    def test_no_gap_when_nothing_checked_yet(self):
        self.assertIsNone(COVERAGE.historical_gap({}))


class BuildDeterminismTests(unittest.TestCase):
    def test_build_is_deterministic_for_a_fixed_date(self):
        first = COVERAGE.build("2026-01-01")
        second = COVERAGE.build("2026-01-01")
        self.assertEqual(first, second)
        self.assertEqual(first["generatedAt"], "2026-01-01")


class CheckAgainstRepositoryTests(unittest.TestCase):
    """Das Repository selbst muss --check bestehen (verhindert Drift)."""

    def test_committed_coverage_json_matches_the_registry(self):
        if not COVERAGE.COVERAGE.exists():
            self.skipTest("archive/coverage.json noch nicht erzeugt")
        stored = json.loads(COVERAGE.COVERAGE.read_text(encoding="utf-8"))
        expected = COVERAGE.build(stored["generatedAt"])
        self.assertEqual(expected, stored)


if __name__ == "__main__":
    unittest.main()
