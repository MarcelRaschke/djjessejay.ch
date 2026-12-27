#!/usr/bin/env python3
# flake8: noqa: E501
"""Abdeckungsbericht: Blue-Dimension-Evidenz je Jahr seit 1997.

Reine Aggregation bereits vorhandener Daten (archive/sets/*.json,
archive/lora/ausgaben-snapshot.json). Erzeugt oder prueft
archive/coverage.json. Kein Netzwerk, keine neue Aussage ueber Sets
oder Sendungen -- nur eine Zaehlung dessen, was die Registry bereits
enthaelt bzw. nicht enthaelt.

Zwei getrennte Zaehlungen:

  bySetYear       archive/sets/*.json mit series == "Blue Dimension",
                  gruppiert nach dem Jahr von airdate. Sets ohne airdate
                  zaehlen separat unter withoutAirdate -- ein Fehlen wird
                  gezaehlt, nie stillschweigend weggelassen.
  byCrosscheckYear archive/lora/ausgaben-snapshot.json, gruppiert nach
                  Jahr der geprueften Ausgaben. Deckt nur den Zeitraum
                  ab, den der Online-Crosscheck tatsaechlich geprueft hat.

historicalGap benennt den Zeitraum, fuer den noch kein Online-Crosscheck
existiert (vor dem ersten im Snapshot gefuehrten Jahr, zurueck bis
START_YEAR) -- als offene Luecke, nicht als Null-Befund.

  python3 scripts/archive-coverage-report.py --write
  python3 scripts/archive-coverage-report.py --check
"""

import argparse
import json
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
SETS = ROOT / "archive/sets"
SNAPSHOT = ROOT / "archive/lora/ausgaben-snapshot.json"
COVERAGE = ROOT / "archive/coverage.json"
SERIES = "Blue Dimension"
START_YEAR = 1997  # CLAUDE.md: DJ Jesse Jay aktiv seit 1997.


def load_sets():
    records = []
    for path in sorted(SETS.glob("*.json")):
        if path.name == "index.json":
            continue
        records.append(json.loads(path.read_text(encoding="utf-8")))
    return records


def load_snapshot():
    return json.loads(SNAPSHOT.read_text(encoding="utf-8"))


def by_set_year(records):
    years = Counter()
    without_airdate = 0
    for record in records:
        if record.get("series") != SERIES:
            continue
        airdate = record.get("airdate")
        if airdate:
            years[airdate[:4]] += 1
        else:
            without_airdate += 1
    return {
        "withAirdate": dict(sorted(years.items())),
        "withoutAirdate": without_airdate,
        "note": (
            "withoutAirdate zaehlt Sets der Reihe Blue Dimension ohne "
            "erkennbares Sendedatum in Titel oder Beschreibung "
            "(airdate_precision: unknown in archive/sets). Das sind keine "
            "verworfenen Sets, sondern offene Evidenzluecken."
        ),
    }


def by_crosscheck_year(snapshot):
    years = {}
    for item in snapshot["ausgaben"]:
        year = item["date"][:4]
        bucket = years.setdefault(
            year,
            {"checked": 0, "documented": 0, "notFound": 0,
             "withRecording": 0, "withoutRecording": 0},
        )
        bucket["checked"] += 1
        if item["programmeDocumented"]:
            bucket["documented"] += 1
            if item["setIds"]:
                bucket["withRecording"] += 1
            else:
                bucket["withoutRecording"] += 1
        else:
            bucket["notFound"] += 1
    return dict(sorted(years.items()))


def historical_gap(crosscheck_years):
    checked_years = [int(y) for y in crosscheck_years]
    earliest_checked = min(checked_years) if checked_years else None
    end = (earliest_checked - 1) if earliest_checked else None
    if end is None or end < START_YEAR:
        return None
    return {
        "from": START_YEAR,
        "to": end,
        "status": "not_yet_verified",
        "note": (
            "Fuer diesen Zeitraum existiert noch kein Online-Crosscheck "
            "gegen lora.ch (das Stations-Archiv reicht nicht beliebig "
            "weit zurueck, der SoundCloud-Feed auch nicht bis 1997). "
            "Methodik fuer eine historische Rekonstruktion: Skill "
            "sendungs-archaeologie (Wayback-Mining, Metadaten-Abgleich, "
            "akustische Restauration)."
        ),
    }


def evidence_gaps(records):
    """Derived review queue; never updates a source record's claim status."""
    gaps = []
    for record in sorted(records, key=lambda r: r["id"]):
        reasons = []
        if not record.get("airdate"):
            reasons.append("airdate_missing")
        url = urlsplit(record.get("canonical_url") or "")
        if (
            record.get("platform") != "soundcloud"
            or url.scheme != "https"
            or url.netloc != "soundcloud.com"
            or not url.path.strip("/")
            or "soundcloud:jessejay" not in (record.get("sources") or [])
            or not record.get("guid")
            or not record.get("observed_time")
        ):
            reasons.append("platform_evidence_missing")
        if reasons:
            gaps.append({
                "id": record["id"],
                "status": "Pending",
                "reasons": reasons,
            })
    return gaps


def rights_review(records):
    """No license is inferred from publication or link accessibility."""
    return {
        "records": [
            {
                "id": record["id"],
                "copyrightStatus": record.get("copyright_status") or "unknown",
                # This registry currently has no license-clearance evidence
                # schema. A human must evaluate any new publication separately.
                "publicationReview": "Pending",
            }
            for record in sorted(records, key=lambda r: r["id"])
        ],
        "note": (
            "Public platform links do not establish CC or GEMA clearance. "
            "No additional audio, artwork, or tracklist is published by this report."
        ),
    }


def build(generated_at):
    records = load_sets()
    snapshot = load_snapshot()
    crosscheck_years = by_crosscheck_year(snapshot)
    return {
        "schemaVersion": "1.1.0",
        "generatedAt": generated_at,
        "startYear": START_YEAR,
        "method": (
            "Aggregation von archive/sets/*.json und "
            "archive/lora/ausgaben-snapshot.json. Keine neue Aussage "
            "ueber Sets, Tracklists oder Sendungen; reine Zaehlung."
        ),
        "registryCount": len(records),
        "bySetYear": by_set_year(records),
        "evidenceGaps": evidence_gaps(records),
        "rightsReview": rights_review(records),
        "byCrosscheckYear": crosscheck_years,
        "crosscheckRange": snapshot["range"],
        "crosscheckObservedAt": snapshot["checkedAt"],
        "crosscheckNote": (
            "withRecording means a documented programme entry matched "
            "to a registry set by date, not verified broadcast or station audio. "
            "withoutRecording means no registry match, not proof of missing audio. "
            "notFound is URL HTTP 404, not proof of no broadcast."
        ),
        "historicalGap": historical_gap(crosscheck_years),
    }


def write(generated_at):
    payload = build(generated_at)
    COVERAGE.write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print("Geschrieben: " + str(COVERAGE.relative_to(ROOT)))


def check():
    if not COVERAGE.exists():
        print("FEHLER  archive/coverage.json fehlt")
        return 1
    stored = json.loads(COVERAGE.read_text(encoding="utf-8"))
    generated_at = stored.get("generatedAt")
    if not generated_at:
        print("FEHLER  archive/coverage.json ohne generatedAt")
        return 1
    expected = build(generated_at)
    if expected != stored:
        print("FEHLER  archive/coverage.json ist nicht aktuell")
        return 1
    print("archive/coverage.json ist aktuell")
    return 0


def main(argv):
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--check", action="store_true")
    parser.add_argument(
        "--generated-at",
        help="Datum (YYYY-MM-DD) fuer --write, Standard: Snapshot-Datum",
    )
    args = parser.parse_args(argv)
    if args.write == args.check:
        parser.error("genau eines von --write oder --check angeben")
    if args.check:
        return check()
    generated_at = args.generated_at or load_snapshot()["checkedAt"][:10]
    write(generated_at)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
