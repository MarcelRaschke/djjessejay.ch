#!/usr/bin/env python3
# flake8: noqa: E501
"""Erzeugt den belegten Archiv-Block in blue-dimension.html.

Der Block steht zwischen den Markern
`<!-- archive:recordings:begin -->` und `<!-- archive:recordings:end -->`
und wird aus `archive/sets/*.json` (Aufzeichnungen) und
`archive/lora/ausgaben-snapshot.json` (Programm-Ausgaben) generiert.

Aufruf:

  python3 scripts/archive-render-bd-page.py --write
  python3 scripts/archive-render-bd-page.py --check

`--check` schlaegt fehl, wenn Seite und Registry auseinanderlaufen.
"""

import argparse
import html
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / "blue-dimension.html"
SETS = ROOT / "archive/sets"
SNAPSHOT = ROOT / "archive/lora/ausgaben-snapshot.json"
COVERAGE = ROOT / "archive/coverage.json"
BEGIN = "<!-- archive:recordings:begin -->"
END = "<!-- archive:recordings:end -->"
SERIES = "Blue Dimension"
LORA_LISTING = "https://www.lora.ch/radio/sendungen/blue-dimension"
SOUNDCLOUD_PROFILE = "https://soundcloud.com/jessejay"


def load_sets():
    records = []
    for path in sorted(SETS.glob("*.json")):
        if path.name == "index.json":
            continue
        records.append(json.loads(path.read_text(encoding="utf-8")))
    return records


def load_snapshot():
    return json.loads(SNAPSHOT.read_text(encoding="utf-8"))


def recordings(records):
    """Neueste Sendung zuerst; Records ohne Sendetermin stehen am Ende."""
    selected = [r for r in records if r["series"] == SERIES]
    return sorted(
        selected,
        key=lambda r: (r["airdate"] or "", r["published_at"], r["id"]),
        reverse=True,
    )


def row(cells, head=False):
    css = "log__row log__row--head mono" if head else "log__row mono"
    body = "".join(cells)
    return '<div class="{}">{}</div>'.format(css, body)


def cell(value, css=None):
    if css:
        return '<span class="{}">{}</span>'.format(css, value)
    return "<span>{}</span>".format(value)


def anchor(href, label):
    return '<a href="{}" rel="noopener noreferrer">{}</a>'.format(
        html.escape(href), html.escape(label)
    )


def render(limit):
    records = load_sets()
    snapshot = load_snapshot()
    shows = recordings(records)
    ausgaben = [
        item
        for item in sorted(
            snapshot["ausgaben"], key=lambda i: i["date"], reverse=True
        )
        if item["programmeDocumented"]
    ]
    coverage = json.loads(COVERAGE.read_text(encoding="utf-8"))
    summary = snapshot["summary"]
    checked = snapshot["checkedAt"][:10]

    out = [
        BEGIN,
        '    <div class="archdoc reveal">',
        '      <p class="sechead__note">',
        "        The rows above are reference data for the visual system. The",
        "        rows below are documented: each one links to the published",
        "        recording or to the station\u2019s own programme entry. None of",
        "        them asserts audio content, a tracklist or a future schedule.",
        "      </p>",
        "",
        '      <p class="archdoc__title mono">Documented recordings · SoundCloud</p>',
        '      <div class="log">',
        "        "
        + row(
            [
                cell("Airdate"),
                cell("Freq"),
                cell("Programme"),
                cell("Duration"),
                cell("Source"),
            ],
            head=True,
        ),
    ]
    for record in shows:
        # Ein Upload-Datum ist kein Sendetermin: nie als Datum ausgeben.
        programme = anchor(record["canonical_url"], record["title"])
        if not record["airdate"]:
            programme += " · uploaded " + html.escape(record["published_at"])
        out.append(
            "        "
            + row(
                [
                    cell(html.escape(record["airdate"] or "unknown")),
                    cell("97.5"),
                    cell(programme, "log__t"),
                    cell(html.escape(record["duration"])),
                    cell("SC " + html.escape(record["platform_track_id"]), "log__hash"),
                ]
            )
        )
    out += [
        "      </div>",
        "",
        '      <p class="archdoc__title mono">Station archive · Radio LoRa</p>',
        '      <div class="log">',
        "        "
        + row(
            [
                cell("Ausgabe"),
                cell("Freq"),
                cell("Programme entry"),
                cell("Registry match"),
                cell("Source"),
            ],
            head=True,
        ),
    ]
    for item in ausgaben[:limit]:
        out.append(
            "        "
            + row(
                [
                    cell(html.escape(item["date"])),
                    cell("97.5"),
                    cell(anchor(item["url"], "blue-dimension " + item["date"])),
                    cell("date match" if item["setIds"] else "Pending"),
                    cell("LoRa", "log__hash"),
                ]
            )
        )
    note = (
        "        {} programme entries documented on lora.ch ({} \u2013 {}),"
        " {} of\n        them have date-matched registry sets. Checked {}."
        " Full listing:"
    ).format(
        summary["documented"],
        snapshot["range"]["from"],
        snapshot["range"]["to"],
        summary["withRecording"],
        checked,
    )
    out += [
        "      </div>",
        "",
        '      <p class="sechead__note">',
        note,
        '        <a href="{}" rel="noopener noreferrer">Radio LoRa \u2014 Blue '
        'Dimension</a>. Records: <a href="{}" rel="noopener noreferrer">'
        "SoundCloud \u2014 DJ Jesse Jay</a>.".format(
            LORA_LISTING, SOUNDCLOUD_PROFILE
        ),
        "      </p>",
    ]
    out += render_coverage(coverage)
    out += ["    </div>", END]
    return "\n".join(out)


def render_coverage(coverage):
    sets = coverage["bySetYear"]
    total = coverage["registryCount"]
    pending = len(coverage["evidenceGaps"])
    rights = len(coverage["rightsReview"]["records"])
    out = [
        "",
        '      <p class="archdoc__title mono">Archive coverage · evidence gaps</p>',
        '      <p class="sechead__note">',
        f"        Platform registry: {total} sets across all series; "
        f"{pending} with pending date or platform evidence;",
        f"        {rights} require separate rights review before new media publication.",
        "        A public link is not a licence.",
        "      </p>",
        '      <p class="sechead__note">',
        "        Blue Dimension sets by stated airdate: "
        + (", ".join(f"{html.escape(y)}: {n}" for y, n in sets["withAirdate"].items()) or "none"),
        f"        · undated (Pending): {sets['withoutAirdate']}.",
        "      </p>",
        '      <p class="sechead__note">',
        "        Checked dates: {} – {} (observed {}).".format(
            html.escape(coverage["crosscheckRange"]["from"]),
            html.escape(coverage["crosscheckRange"]["to"]),
            html.escape(coverage["crosscheckObservedAt"][:10]),
        ),
    ]
    for year, counts in coverage["byCrosscheckYear"].items():
        out.append(
            "        {}: {} checked · {} programme entries · {} URL gaps · "
            "{} date-matched · {} unmatched (Pending).".format(
                html.escape(year), counts["checked"], counts["documented"],
                counts["notFound"], counts["withRecording"], counts["withoutRecording"],
            )
        )
    gap = coverage["historicalGap"]
    if gap:
        out.append(
            "        {}–{}: station-edition crosscheck not yet verified; "
            "this is not a zero-broadcast finding.".format(gap["from"], gap["to"])
        )
    out += [
        "        Date matches link metadata, not verified airtime or audio.",
        "        URL gaps are not proof of no broadcast. Unmatched entries do not prove missing audio.",
        "      </p>",
    ]
    return out


def splice(page, block):
    start = page.find(BEGIN)
    end = page.find(END)
    if start < 0 or end < 0 or end < start:
        raise SystemExit("Marker {} / {} fehlen in blue-dimension.html".format(BEGIN, END))
    return page[:start] + block + page[end + len(END) :]


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--limit", type=int, default=12)
    args = parser.parse_args(argv)
    if args.write == args.check:
        parser.error("genau eines von --write oder --check angeben")
    page = PAGE.read_text(encoding="utf-8")
    expected = splice(page, render(args.limit))
    if args.check:
        if expected != page:
            print("FEHLER  blue-dimension.html weicht von der Registry ab")
            return 1
        print("Archiv-Block in blue-dimension.html ist aktuell")
        return 0
    PAGE.write_text(expected, encoding="utf-8")
    print("Archiv-Block geschrieben: blue-dimension.html")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
