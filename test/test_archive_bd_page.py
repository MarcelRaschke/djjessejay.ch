"""Der generierte Archiv-Block auf blue-dimension.html bleibt synchron."""
import importlib.util
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "archive_render", ROOT / "scripts/archive-render-bd-page.py",
)
RENDER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(RENDER)


def block():
    page = (ROOT / "blue-dimension.html").read_text(encoding="utf-8")
    start = page.index(RENDER.BEGIN) + len(RENDER.BEGIN)
    end = page.index(RENDER.END)
    return page[start:end]


class PageBlockTests(unittest.TestCase):
    def test_block_matches_registry_and_snapshot(self):
        page = (ROOT / "blue-dimension.html").read_text(encoding="utf-8")
        self.assertEqual(RENDER.splice(page, RENDER.render(12)), page)

    def test_markers_are_present_exactly_once(self):
        page = (ROOT / "blue-dimension.html").read_text(encoding="utf-8")
        self.assertEqual(page.count(RENDER.BEGIN), 1)
        self.assertEqual(page.count(RENDER.END), 1)

    def test_documented_recordings_are_linked(self):
        content = block()
        records = [
            json.loads(path.read_text(encoding="utf-8"))
            for path in sorted((ROOT / "archive/sets").glob("*.json"))
            if path.name != "index.json"
        ]
        for record in records:
            if record["series"] != RENDER.SERIES:
                continue
            self.assertIn(record["canonical_url"], content)
            self.assertIn("SC " + record["platform_track_id"], content)

    def test_upload_date_is_never_shown_as_airdate(self):
        rows = block().splitlines()
        undated = 0
        for record in RENDER.recordings(RENDER.load_sets()):
            row = next(
                r for r in rows if "SC " + record["platform_track_id"] in r
            )
            if record["airdate"]:
                self.assertIn("<span>" + record["airdate"] + "</span>", row)
                self.assertNotIn("uploaded", row)
                continue
            undated += 1
            self.assertIn("<span>unknown</span>", row)
            self.assertIn("uploaded " + record["published_at"], row)
            self.assertNotIn(
                "<span>" + record["published_at"] + "</span>", row
            )
        self.assertGreater(undated, 0)

    def test_links_are_safe_and_claims_stay_bounded(self):
        content = block()
        self.assertNotIn("<script", content)
        self.assertNotIn("style=", content)
        self.assertNotIn("http://", content)
        self.assertIn('rel="noopener noreferrer"', content)
        self.assertIn("None of", content)
        self.assertIn("tracklist", content)
        self.assertIn("future schedule", content)

    def test_page_coverage_matches_every_year_and_gaps(self):
        coverage = json.loads(RENDER.COVERAGE.read_text(encoding="utf-8"))
        content = block()
        self.assertIn(
            f'{coverage["registryCount"]} sets across all series', content
        )
        self.assertIn(f'{len(coverage["evidenceGaps"])} with pending', content)
        rights = len(coverage["rightsReview"]["records"])
        self.assertIn(f'{rights} require separate rights review', content)
        for year, counts in coverage["byCrosscheckYear"].items():
            self.assertIn(
                f'{year}: {counts["checked"]} checked · '
                f'{counts["documented"]} programme entries · '
                f'{counts["notFound"]} URL gaps · '
                f'{counts["withRecording"]} date-matched · '
                f'{counts["withoutRecording"]} unmatched (Pending).', content
            )
        for year, count in coverage["bySetYear"]["withAirdate"].items():
            self.assertIn(f'{year}: {count}', content)
        undated = coverage["bySetYear"]["withoutAirdate"]
        self.assertIn(f'undated (Pending): {undated}', content)
        gap = coverage["historicalGap"]
        self.assertIn(
            f'{gap["from"]}–{gap["to"]}: station-edition crosscheck '
            "not yet verified", content
        )
        self.assertIn("not verified airtime or audio", content)
        self.assertIn("not proof of no broadcast", content)

    def test_stale_page_counts_detected(self):
        old_text = RENDER.PAGE.read_text(encoding="utf-8")
        changed = old_text.replace("Platform registry:", "Incorrect:")
        self.assertNotEqual(RENDER.splice(changed, RENDER.render(12)), changed)

    def test_station_archive_lists_only_documented_ausgaben(self):
        snapshot = json.loads(
            (ROOT / RENDER.SNAPSHOT.relative_to(ROOT)).read_text(
                encoding="utf-8"
            )
        )
        documented = {
            item["date"] for item in snapshot["ausgaben"]
            if item["programmeDocumented"]
        }
        content = block()
        for item in snapshot["ausgaben"]:
            if item["date"] in documented:
                continue
            self.assertNotIn(
                "lora.ch/radio/ausgaben/blue-dimension-" + item["date"],
                content,
            )


if __name__ == "__main__":
    unittest.main()
