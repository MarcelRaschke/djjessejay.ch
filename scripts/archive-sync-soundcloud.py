#!/usr/bin/env python3
# flake8: noqa: E501
"""Set-Registry aus dem SoundCloud-Feed; nur Standardbibliothek.

Schreibt je Track eine Datei `archive/sets/<track-id>.json` und die
Uebersicht `archive/sets/index.json`.

Regeln (siehe docs/ARCHIVE_REGISTRY.md):

* Primaerschluessel ist die Feed-GUID, gespiegelt als
  `platform_track_id` = Dateiname ohne Endung.
* `published_at` (Upload-Zeitpunkt) und `airdate` (Sendetermin) bleiben
  getrennte Felder. `airdate` wird nur aus einem expliziten Datum in
  Titel oder Beschreibung abgeleitet; sonst bleibt es `null`.
* `observed_time` ist der Zeitpunkt dieses Abrufs, `valid_time` das
  Archivintervall. Beide werden nie zusammengelegt.
* Kuratierte Felder (title, series, airdate, status, review_state,
  confidence, valid_time) werden bei einem erneuten Sync nie
  ueberschrieben; nur beobachtete Plattformfelder werden aktualisiert.

Aufruf:

  python3 scripts/archive-sync-soundcloud.py --feed feed.xml
  python3 scripts/archive-sync-soundcloud.py --fetch
  python3 scripts/archive-sync-soundcloud.py --check
"""

import argparse
import datetime
import json
import re
import sys
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SETS = ROOT / "archive/sets"
INDEX = SETS / "index.json"
FEED_URL = (
    "https://feeds.soundcloud.com/users/soundcloud:users:932184/sounds.rss"
)
USER_AGENT = "djjessejay.ch archive sync (set registry; +https://djjessejay.ch)"
ID_PREFIX = "set:sc-"
GUID_PREFIX = "tag:soundcloud,2010:tracks/"
ITUNES = "{http://www.itunes.com/dtds/podcast-1.0.dtd}"
STATUSES = {
    "unreviewed",
    "possible",
    "probable",
    "supported",
    "verified",
    "contradicted",
    "deprecated",
}
REQUIRED = (
    "id",
    "type",
    "title",
    "artist",
    "platform",
    "guid",
    "platform_track_id",
    "canonical_url",
    "published_at",
    "published_at_precision",
    "airdate",
    "airdate_precision",
    "duration",
    "valid_time",
    "observed_time",
    "sourceClass",
    "sources",
    "status",
    "confidence",
    "review_state",
)

# Nur beobachtete Plattformfelder werden bei einem Re-Sync erneuert.
PLATFORM_FIELDS = (
    "canonical_url",
    "media_url",
    "byte_length",
    "duration",
    "duration_seconds",
    "description",
    "last_seen_at",
)

# Programme, die im Titel oder in der Beschreibung ausdruecklich genannt
# werden. Reihenfolge = Prioritaet. Kein Treffer bedeutet `series: null`.
SERIES_RULES = (
    ("blue dimension", "Blue Dimension"),
    ("galaxy space night", "Galaxy Space Night"),
    ("springspace", "Galaxy Space Night"),
    ("sleepless downbeats", "Sleepless Downbeats"),
    ("onkel gollum", "Onkel Gollum"),
    ("groove box", "Groove Box"),
)

AIRDATE_PATTERNS = (
    (re.compile(r"\b(\d{2})\.(\d{2})\.(\d{4})\b"), "dmy4"),
    (re.compile(r"\b(\d{2})\.(\d{2})\.(\d{2})\b"), "dmy2"),
    (re.compile(r"\b(20\d{2})-(\d{2})-(\d{2})\b"), "ymd"),
    (re.compile(r"\b(20\d{2})_(\d{2})_(\d{2})\b"), "ymd"),
    (re.compile(r"\b(20\d{2})\s*-\s*(\d{2})\s*-\s*(\d{2})\b"), "ymd"),
)


def text(node, path):
    found = node.find(path)
    if found is None or found.text is None:
        return ""
    return " ".join(found.text.split())


def parse_duration(value):
    parts = [int(p) for p in value.split(":")] if value else []
    while len(parts) < 3:
        parts.insert(0, 0)
    return parts[0] * 3600 + parts[1] * 60 + parts[2]


def absolut_date(day, month, year):
    try:
        return datetime.date(int(year), int(month), int(day))
    except ValueError:
        return None


def plausible(value, observed_year):
    if value is None:
        return None
    if 1997 <= value.year <= observed_year + 1:
        return value
    return None


def find_airdate(title, description, observed_year):
    """Explizites Datum aus Titel, dann Beschreibung; sonst None."""
    for source, value in (("title", title), ("description", description)):
        if not value:
            continue
        for pattern, kind in AIRDATE_PATTERNS:
            match = pattern.search(value)
            if not match:
                continue
            first, second, third = match.groups()
            if kind == "dmy4":
                date = absolut_date(first, second, third)
            elif kind == "dmy2":
                year = int(third)
                year += 2000 if year <= observed_year % 100 else 1900
                date = absolut_date(first, second, year)
            else:
                date = absolut_date(third, second, first)
            date = plausible(date, observed_year)
            if date:
                return date, source
    return None, None


def find_series(title, description):
    haystacks = (("title", title), ("description", description))
    for field, value in haystacks:
        low = (value or "").lower()
        if not low:
            continue
        for needle, series in SERIES_RULES:
            if needle in low:
                return series, field
        if field == "title" and re.match(r"^bd\s", low):
            return "Blue Dimension", field
    return None, None


def slug(value):
    normalized = unicodedata.normalize("NFKD", value)
    ascii_value = normalized.encode("ascii", "ignore").decode()
    ascii_value = ascii_value.lower()
    ascii_value = re.sub(r"[^a-z0-9]+", "-", ascii_value)
    return ascii_value.strip("-")[:80] or "set"


def parse_feed(raw, observed):
    channel = ET.fromstring(raw).find("channel")
    if channel is None:
        raise ValueError("Feed ohne <channel>")
    items = []
    for item in channel.findall("item"):
        guid = text(item, "guid")
        track_id = guid.rsplit("/", 1)[-1].strip()
        if not track_id.isdigit():
            raise ValueError("GUID ohne numerische Track-ID: " + guid)
        enclosure = item.find("enclosure")
        duration = text(item, ITUNES + "duration")
        items.append(
            {
                "guid": guid,
                "track_id": track_id,
                "title": text(item, "title"),
                "link": text(item, "link"),
                "pub_date": text(item, "pubDate"),
                "duration": duration,
                "duration_seconds": parse_duration(duration),
                "description": text(item, "description"),
                "media_url": enclosure.get("url") if enclosure is not None else "",
                "byte_length": int(enclosure.get("length", "0") or 0)
                if enclosure is not None
                else 0,
                "observed": observed,
            }
        )
    return items


def published_at(item):
    try:
        stamp = datetime.datetime.strptime(
            item["pub_date"], "%a, %d %b %Y %H:%M:%S %z"
        )
    except ValueError:
        return None, "unknown"
    return stamp.date(), "day"


def build_record(item):
    observed = item["observed"]
    pub_date, pub_precision = published_at(item)
    if pub_date is None:
        raise ValueError("unlesbares pubDate: " + item["guid"])
    series, series_evidence = find_series(item["title"], item["description"])
    airdate, airdate_evidence = find_airdate(
        item["title"], item["description"], observed.year
    )
    return {
        "id": ID_PREFIX + item["track_id"],
        "type": "Set",
        "title": item["title"],
        "artist": "artist:dj-jesse-jay",
        "series": series,
        "platform": "soundcloud",
        "guid": item["guid"],
        "platform_track_id": item["track_id"],
        "canonical_url": item["link"],
        "media_url": item["media_url"],
        "published_at": pub_date.isoformat(),
        "published_at_precision": pub_precision,
        "airdate": airdate.isoformat() if airdate else None,
        "airdate_precision": "day" if airdate else "unknown",
        "duration": item["duration"],
        "duration_seconds": item["duration_seconds"],
        "byte_length": item["byte_length"],
        "valid_time": {
            "start": airdate.isoformat() if airdate else None,
            "end": None,
            "precision": "day" if airdate else "unknown",
        },
        "observed_time": observed.isoformat(),
        "last_seen_at": observed.isoformat(),
        "sourceClass": "P5",
        "sources": ["soundcloud:jessejay"],
        "status": "unreviewed",
        "confidence": 0.0,
        "review_state": "human_review_required",
        "archive_type": "longform_dj_set",
        "cue_grid_verified": False,
        "tracklist_verified": False,
        "artwork_verified": False,
        "copyright_status": "unknown",
        "ai_generated_material": "unknown",
        "description": item["description"],
        "derived": {
            "slug": slug(item["title"]),
            "series_evidence": series_evidence,
            "airdate_evidence": airdate_evidence,
            "bitrate_kbps": round(
                item["byte_length"] * 8 / 1000 / item["duration_seconds"], 1
            )
            if item["duration_seconds"]
            else None,
        },
    }


def merge(existing, incoming):
    """Kuratierte Felder bleiben, beobachtete Plattformfelder folgen."""
    merged = dict(existing)
    for key in PLATFORM_FIELDS:
        merged[key] = incoming[key]
    return merged


def write_json(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


def load_records():
    records = []
    for path in sorted(SETS.glob("*.json")):
        if path.name == "index.json":
            continue
        records.append(json.loads(path.read_text(encoding="utf-8")))
    return records


def build_index(records, observed):
    ordered = sorted(
        records, key=lambda r: (r["published_at"], r["id"]), reverse=True
    )
    return {
        "schemaVersion": "1.0.0",
        "generatedAt": observed.isoformat(),
        "feed": FEED_URL,
        "primaryKey": "guid",
        "note": "Abgeleitete Uebersicht ueber archive/sets/*.json. Die Einzeldateien sind die Quelle; Datum der Sendung (airdate) und Upload-Datum (published_at) sind getrennt.",
        "count": len(ordered),
        "sets": [
            {
                "id": r["id"],
                "guid": r["guid"],
                "trackId": r["platform_track_id"],
                "title": r["title"],
                "series": r["series"],
                "airdate": r["airdate"],
                "published_at": r["published_at"],
                "duration": r["duration"],
                "canonical_url": r["canonical_url"],
                "status": r["status"],
            }
            for r in ordered
        ],
    }


def sync(feed_path, observed):
    if feed_path:
        raw = Path(feed_path).read_bytes()
    else:
        request = urllib.request.Request(
            FEED_URL, headers={"User-Agent": USER_AGENT}
        )
        with urllib.request.urlopen(request, timeout=60) as response:
            raw = response.read()
    items = parse_feed(raw, observed)
    created = updated = 0
    for item in items:
        path = SETS / (item["track_id"] + ".json")
        incoming = build_record(item)
        if path.exists():
            existing = json.loads(path.read_text(encoding="utf-8"))
            if existing.get("guid") != incoming["guid"]:
                raise ValueError("GUID-Konflikt in " + path.name)
            record = merge(existing, incoming)
            updated += 1
        else:
            record = incoming
            created += 1
        write_json(path, record)
    records = load_records()
    write_json(INDEX, build_index(records, observed))
    print(
        f"{len(items)} Items im Feed: {created} neu, {updated} aktualisiert, "
        f"{len(records)} Datensaetze in archive/sets"
    )
    return 0


def check():
    errors = []
    records = load_records()
    if not records:
        return ["archive/sets enthaelt keine Datensaetze"]
    seen_guid = {}
    seen_track = {}
    for record in records:
        rid = record.get("id", "?")
        missing = [f for f in REQUIRED if f not in record]
        if missing:
            errors.append(f"{rid}: Feld(er) fehlen: {', '.join(missing)}")
            continue
        track = record["platform_track_id"]
        if record["id"] != ID_PREFIX + track:
            errors.append(f"{rid}: id passt nicht zur Track-ID {track}")
        if record["guid"] != GUID_PREFIX + track:
            errors.append(f"{rid}: guid passt nicht zur Track-ID {track}")
        path = SETS / (track + ".json")
        if not path.exists():
            errors.append(f"{rid}: Datei {path.name} fehlt")
        if record["guid"] in seen_guid:
            errors.append(f"{rid}: doppelte guid")
        if track in seen_track:
            errors.append(f"{rid}: doppelte Track-ID")
        seen_guid[record["guid"]] = rid
        seen_track[track] = rid
        if record["status"] not in STATUSES:
            errors.append(f"{rid}: unbekannter status {record['status']}")
        if record["status"] == "unreviewed" and record["confidence"] != 0:
            errors.append(f"{rid}: unreviewed mit confidence > 0")
        if not 0 <= record["confidence"] <= 1:
            errors.append(f"{rid}: confidence ausserhalb 0..1")
        if record["review_state"] != "human_review_required":
            if record["review_state"] not in {"human_review_required", "reviewed"}:
                errors.append(f"{rid}: review_state {record['review_state']}")
        valid = record["valid_time"]
        if valid["precision"] == "unknown" and valid["start"]:
            errors.append(f"{rid}: valid_time unknown mit Datum")
        if valid["precision"] == "day" and not valid["start"]:
            errors.append(f"{rid}: valid_time day ohne Datum")
        if (valid["start"] or None) != record["airdate"]:
            errors.append(f"{rid}: valid_time und airdate laufen auseinander")
        for field in ("published_at", "observed_time", "last_seen_at"):
            try:
                datetime.date.fromisoformat(record[field])
            except (TypeError, ValueError):
                errors.append(f"{rid}: {field} kein ISO-Datum")
        if record["published_at_precision"] not in {"day", "unknown"}:
            errors.append(f"{rid}: published_at_precision ungueltig")
        if record["airdate_precision"] not in {"day", "unknown"}:
            errors.append(f"{rid}: airdate_precision ungueltig")
        if record["airdate"]:
            published = datetime.date.fromisoformat(record["published_at"])
            broadcast = datetime.date.fromisoformat(record["airdate"])
            if broadcast > published + datetime.timedelta(days=2):
                errors.append(
                    f"{rid}: airdate {broadcast} liegt mehr als zwei Tage "
                    f"nach published_at {published}"
                )
        if not record["canonical_url"].startswith("https://soundcloud.com/"):
            errors.append(f"{rid}: canonical_url zeigt nicht auf SoundCloud")
        if len(record["sources"]) != 1 or record["sources"][0] != "soundcloud:jessejay":
            errors.append(f"{rid}: sources muss soundcloud:jessejay sein")
        if record["sourceClass"] != "P5":
            errors.append(f"{rid}: sourceClass muss P5 sein")
    if INDEX.exists():
        stored = json.loads(INDEX.read_text(encoding="utf-8"))
        observed = datetime.date.fromisoformat(stored["generatedAt"])
        if stored != build_index(records, observed):
            errors.append("archive/sets/index.json ist nicht aktuell")
    else:
        errors.append("archive/sets/index.json fehlt")
    return errors


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--feed", help="lokale Feed-Datei (XML)")
    parser.add_argument(
        "--fetch", action="store_true", help="Feed von SoundCloud laden"
    )
    parser.add_argument(
        "--check", action="store_true", help="Registry pruefen, keine Aenderung"
    )
    parser.add_argument(
        "--observed",
        help="Beobachtungsdatum (YYYY-MM-DD), Standard: heute",
    )
    args = parser.parse_args(argv)
    if args.check:
        errors = check()
        for message in errors:
            print("FEHLER  " + message)
        print(f"{len(errors)} Fehler")
        return 1 if errors else 0
    observed = (
        datetime.date.fromisoformat(args.observed)
        if args.observed
        else datetime.date.today()
    )
    return sync(args.feed, observed)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
