#!/usr/bin/env python3
# flake8: noqa: E501
"""Abgleich: dokumentierte Blue-Dimension-Sendungen gegen LoRa-Ausgaben.

Jede Freitags-Ausgabe unter
`https://www.lora.ch/radio/ausgaben/blue-dimension-<datum>` wird auf
HTTP 200 (Ausgabe existiert) oder 404 (keine Ausgabe) geprueft und mit
den Set-Records aus `archive/sets/` verknuepft.

Eine Set-Zuordnung erfolgt, wenn ein Set-Record der Reihe Blue Dimension
ein `airdate` am Ausgabetag oder am Vortag traegt (Do/Fr-Nachtformat).
Das ist ein Datumsabgleich, kein Ausstrahlungsnachweis. Sets anderer Reihen zaehlen nicht.

Modi:

  --offline   Snapshot gegen Registry pruefen, kein Netzwerk (CI auf PR)
  --fetch     LoRa abfragen, Bericht schreiben (Schedule/Dispatch)
  --write     mit --fetch: Snapshot aktualisieren
  --fail-on-gap  Exit 1, wenn belegte Ausgaben ohne Aufzeichnung sind
  --fail-on-drift Exit 1, wenn eine frueher belegte Ausgabe 404 liefert
"""

import argparse
import datetime
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SETS = ROOT / "archive/sets"
SNAPSHOT = ROOT / "archive/lora/ausgaben-snapshot.json"
URL_TEMPLATE = "https://www.lora.ch/radio/ausgaben/blue-dimension-{}"
USER_AGENT = "djjessejay.ch archive crosscheck (+https://djjessejay.ch)"
PROGRAMME = "Blue Dimension"


def fridays(start, end):
    day = start + datetime.timedelta(days=(4 - start.weekday()) % 7)
    while day <= end:
        yield day
        day += datetime.timedelta(days=7)


def load_sets():
    records = []
    for path in sorted(SETS.glob("*.json")):
        if path.name == "index.json":
            continue
        records.append(json.loads(path.read_text(encoding="utf-8")))
    return records


def sets_by_airdate(records):
    mapping = {}
    for record in records:
        if record.get("airdate") and record.get("series") == PROGRAMME:
            mapping.setdefault(record["airdate"], []).append(record["id"])
    return mapping


def links_for(day, mapping):
    """Sendung startet in der Nacht Do/Fr um 00:00."""
    ids = list(mapping.get(day.isoformat(), []))
    ids += mapping.get((day - datetime.timedelta(days=1)).isoformat(), [])
    return sorted(set(ids))


def probe(day):
    url = URL_TEMPLATE.format(day.isoformat())
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, url
    except urllib.error.HTTPError as error:
        return error.code, url
    except urllib.error.URLError as error:
        raise SystemExit("Netzwerkfehler bei {}: {}".format(url, error.reason))


def build_ausgaben(days, mapping):
    ausgaben = []
    for day in days:
        status, url = probe(day)
        if status not in (200, 404):
            raise SystemExit("Unerwarteter Status {} bei {}".format(status, url))
        ausgaben.append(
            {
                "date": day.isoformat(),
                "status": status,
                "programmeDocumented": status == 200,
                "url": url,
                "setIds": links_for(day, mapping),
            }
        )
    return ausgaben


def summarise(ausgaben):
    documented = [a for a in ausgaben if a["programmeDocumented"]]
    return {
        "checked": len(ausgaben),
        "documented": len(documented),
        "notFound": len(ausgaben) - len(documented),
        "withRecording": len([a for a in documented if a["setIds"]]),
        "withoutRecording": len([a for a in documented if not a["setIds"]]),
    }


def write_snapshot(payload):
    SNAPSHOT.parent.mkdir(parents=True, exist_ok=True)
    SNAPSHOT.write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


def read_snapshot():
    if not SNAPSHOT.exists():
        raise SystemExit("Snapshot fehlt: " + str(SNAPSHOT))
    return json.loads(SNAPSHOT.read_text(encoding="utf-8"))


def new_unmatched_entries(ausgaben, previous):
    """New pending programme-to-registry links, not a new broadcast claim."""
    before = {item["date"]: item for item in (previous or {}).get("ausgaben", [])}
    return [
        item["date"] for item in ausgaben
        if item["programmeDocumented"] and not item["setIds"]
        and (
            item["date"] not in before
            or not before[item["date"]]["programmeDocumented"]
            or before[item["date"]]["setIds"]
        )
    ]


def report(ausgaben, summary, out, previous=None):
    lines = [
        "| Ausgabe | HTTP-Status | Registry-Datumsabgleich | Set-Record |",
        "| --- | --- | --- | --- |",
    ]
    for item in ausgaben:
        sets = ", ".join(item["setIds"]) if item["setIds"] else "—"
        lines.append(
            "| {} | {} | {} | {} |".format(
                item["date"],
                "200" if item["programmeDocumented"] else "404",
                "Datumsabgleich" if item["setIds"] else "Pending",
                sets,
            )
        )
    lines.append("")
    lines.append(
        "Geprueft: {checked} · Ausgabe belegt: {documented} · davon mit "
        "Registry-Datumsabgleich: {withRecording} · ohne Set-Zuordnung: "
        "{withoutRecording} · keine Ausgabe unter der URL: {notFound}".format(
            **summary
        )
    )
    lines += [
        "",
        "HTTP 200 dokumentiert eine Programm-Ausgabe, nicht Audio oder Ausstrahlung. "
        "HTTP 404 ist kein Nachweis einer ausgefallenen Sendung. Ein Set-Match beruht auf Datumsmetadaten.",
        "",
        "### Neue offene Set-Zuordnungen (Pending)",
    ]
    newly_unmatched = new_unmatched_entries(ausgaben, previous)
    if newly_unmatched:
        lines.extend("- " + day for day in newly_unmatched)
    else:
        lines.append("Keine neuen offenen Set-Zuordnungen im Vergleich zum Snapshot.")
    text = "\n".join(lines)
    if out:
        Path(out).write_text(text + "\n", encoding="utf-8")
    else:
        print(text)


def offline_check():
    snapshot = read_snapshot()
    records = load_sets()
    ids = {record["id"] for record in records}
    errors = []
    start = datetime.date.fromisoformat(snapshot["range"]["from"])
    end = datetime.date.fromisoformat(snapshot["range"]["to"])
    expected_dates = [day.isoformat() for day in fridays(start, end)]
    if start > end or [item["date"] for item in snapshot["ausgaben"]] != expected_dates:
        errors.append("Snapshot-Daten entsprechen nicht lueckenlos dem geprueften Zeitraum")
    for item in snapshot["ausgaben"]:
        if item["status"] not in (200, 404) or item["programmeDocumented"] is not (item["status"] == 200):
            errors.append(f'{item["date"]}: HTTP-Status und Programmevidenz widersprechen sich')
        if item["url"] != URL_TEMPLATE.format(item["date"]):
            errors.append(f'{item["date"]}: URL entspricht nicht der offiziellen LoRa-Ausgabe')
        for set_id in item["setIds"]:
            if set_id not in ids:
                errors.append(
                    "{}: Set-Record {} fehlt in archive/sets".format(
                        item["date"], set_id
                    )
                )
    recomputed = summarise(snapshot["ausgaben"])
    if recomputed != snapshot["summary"]:
        errors.append(
            "Snapshot-Summary passt nicht zu den Eintraegen: {} != {}".format(
                recomputed, snapshot["summary"]
            )
        )
    mapping = sets_by_airdate(records)
    for item in snapshot["ausgaben"]:
        expected = links_for(
            datetime.date.fromisoformat(item["date"]), mapping
        )
        if item["setIds"] != expected:
            errors.append(
                "{}: setIds {} != Registry {}".format(
                    item["date"], item["setIds"], expected
                )
            )
    for message in errors:
        print("FEHLER  " + message)
    print(
        "Offline-Pruefung: {} Ausgaben, {} Fehler".format(
            len(snapshot["ausgaben"]), len(errors)
        )
    )
    return 1 if errors else 0


def fetch(args):
    start = datetime.date.fromisoformat(args.start)
    end = (
        datetime.date.fromisoformat(args.end)
        if args.end
        else datetime.datetime.now(datetime.timezone.utc).date()
    )
    if end < start:
        raise SystemExit("--to liegt vor --from")
    records = load_sets()
    mapping = sets_by_airdate(records)
    previous = read_snapshot() if SNAPSHOT.exists() else None
    ausgaben = build_ausgaben(list(fridays(start, end)), mapping)
    summary = summarise(ausgaben)
    drift = []
    if previous:
        before = {
            item["date"]: item["status"] for item in previous["ausgaben"]
        }
        for item in ausgaben:
            if before.get(item["date"]) == 200 and item["status"] != 200:
                drift.append(
                    "{}: frueher belegt, jetzt HTTP {}".format(
                        item["date"], item["status"]
                    )
                )
    payload = {
        "schemaVersion": "1.0.0",
        "checkedAt": datetime.datetime.now(datetime.timezone.utc)
        .replace(microsecond=0)
        .isoformat()
        .replace("+00:00", "Z"),
        "urlTemplate": URL_TEMPLATE,
        "userAgent": USER_AGENT,
        "programme": PROGRAMME,
        "range": {"from": start.isoformat(), "to": end.isoformat()},
        "note": "HTTP 200 belegt eine Programm-Ausgabe der Station, nicht Audio-Inhalt, Tracklist oder Verlauf. HTTP 404 bedeutet: unter dieser URL keine Ausgabe auffindbar (Sommerpause oder nicht archiviert).",
        "ausgaben": ausgaben,
        "summary": summary,
    }
    report(ausgaben, summary, args.report, previous)
    if args.write:
        write_snapshot(payload)
        print("Snapshot geschrieben: " + str(SNAPSHOT.relative_to(ROOT)))
    for item in drift:
        print("DRIFT   " + item)
    print(json.dumps(summary, ensure_ascii=False))
    print("Neue offene Set-Zuordnungen (Pending): "
          + (", ".join(new_unmatched_entries(ausgaben, previous)) or "keine"))
    if drift and args.fail_on_drift:
        return 1
    if summary["withoutRecording"] and args.fail_on_gap:
        return 1
    return 0


def main(argv):
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--offline", action="store_true")
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--fail-on-gap", action="store_true")
    parser.add_argument("--fail-on-drift", action="store_true")
    parser.add_argument("--start", default="2026-01-02")
    parser.add_argument("--end", help="letzter Tag (YYYY-MM-DD), Standard: heute")
    parser.add_argument("--report", help="Markdown-Bericht in diese Datei")
    args = parser.parse_args(argv)
    if args.offline == args.fetch:
        parser.error("genau eines von --offline oder --fetch angeben")
    return offline_check() if args.offline else fetch(args)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
