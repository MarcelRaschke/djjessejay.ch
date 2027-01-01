#!/usr/bin/env python3
# flake8: noqa: E501
"""Validator fuer website/provenance.json (Schema 1.3.x). Nur Standardbibliothek.

Aufruf: python3 -I scripts/validate_provenance.py [pfad] [--strict] [--public]
Exit 0 = keine Fehler. Warnungen brechen nur mit --strict ab.
--public: zusaetzlich Datenschutz-Regeln (civil-name braucht publication.approved).
"""

import json
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import v9_reviews  # noqa: E402

CLASSES = ["P0", "P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"]
# Konfidenz-Obergrenze je Quellklasse (strengste beste Quelle des Claims)
CAP = {
    "P0": 1.0,
    "P1": 0.98,
    "P2": 0.95,
    "P3": 0.9,
    "P4": 0.9,
    "P5": 0.8,
    "P6": 0.75,
    "P7": 0.4,
    "P8": 0.2,
}
STATUSES = {
    "unreviewed",
    "probable",
    "supported",
    "verified",
    "disputed",
    "retracted",
}
REVIEW = {"human_review_required", "human_review_recommended", "reviewed"}
RES = {"resolved", "partial", "unresolved"}
SHA = re.compile(r"/blob/([0-9a-f]{40})/")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
SECRET = re.compile(
    r"(?i)(api[_-]?key|secret|password|token)\"\s*:\s*\"[^\"]{8,}"
)


def main(argv):
    path = next(
        (a for a in argv if not a.startswith("--")), "website/provenance.json"
    )
    strict, public = "--strict" in argv, "--public" in argv
    raw = open(path, encoding="utf-8").read()
    d = json.loads(raw)
    err, warn = [], []
    E, W = err.append, warn.append

    for k in (
        "schemaVersion",
        "subject",
        "generatedAt",
        "policy",
        "claims",
        "sources",
        "releaseTarget",
        "knownConflicts",
        "identity",
    ):
        if k not in d:
            E(f"top-level: Feld {k} fehlt")
    if err:
        return report(err, warn, strict)
    if SECRET.search(raw):
        E("moegliches Secret im JSON")
    if set(d["policy"]["classes"]) != set(CLASSES):
        E("policy.classes != P0..P8")

    sids = [s["id"] for s in d["sources"]]
    cids = [c["id"] for c in d["claims"]]
    for name, ids in (("source", sids), ("claim", cids)):
        for i in {x for x in ids if ids.count(x) > 1}:
            E(f"doppelte {name}-ID {i}")
    src = {s["id"]: s for s in d["sources"]}

    for s in d["sources"]:
        i = s["id"]
        if s["sourceClass"] not in CLASSES:
            E(f"{i}: unbekannte Klasse")
        if s["resolution"] not in RES:
            E(f"{i}: resolution ungueltig")
        if s["resolution"] == "resolved" and not s.get("url"):
            E(f"{i}: resolved ohne url")
        if s["resolution"] == "unresolved" and s.get("url"):
            W(f"{i}: unresolved, aber url gesetzt")
        if not DATE.match(str(s.get("reviewedAt", ""))):
            E(f"{i}: reviewedAt kein ISO-Datum")
        if (
            s["sourceClass"] == "P6"
            and s.get("url")
            and not SHA.search(s["url"])
        ):
            E(f"{i}: P6 ohne Commit-SHA in URL")
        for r in s.get("archiveReceipts", []):
            if "captureUrl" not in r and "archiveUrl" not in r:
                E(f"{i}: archiveReceipt ohne captureUrl")
            for f in ("capturedAt", "sha256"):
                if f not in r:
                    E(f"{i}: archiveReceipt ohne {f}")
        if s["sourceClass"] in ("P0",) and not s.get("archiveReceipts"):
            E(f"{i}: P0 ohne archiveReceipts")
        if not s.get("archiveReceipts") and s["sourceClass"] != "P6":
            W(f"{i}: kein Archiv-Snapshot")

    for c in d["claims"]:
        i = c["id"]
        if c["status"] not in STATUSES:
            E(f"{i}: status ungueltig")
        if c["review_state"] not in REVIEW:
            E(f"{i}: review_state ungueltig")
        if c["sourceClass"] not in CLASSES:
            E(f"{i}: Klasse ungueltig")
            continue
        if not 0 <= c["confidence"] <= 1:
            E(f"{i}: confidence ausserhalb 0..1")
        for t in ("observed_time",):
            if not DATE.match(str(c[t])):
                E(f"{i}: {t} kein ISO-Datum")
        vt = c["valid_time"]
        if vt["precision"] == "unknown" and (vt["start"] or vt["end"]):
            E(f"{i}: valid_time precision unknown aber Datum gesetzt")
        if c["observed_time"] > d["generatedAt"]:
            E(f"{i}: observed_time nach generatedAt")
        missing = [s for s in c["sources"] if s not in src]
        for s in missing:
            E(f"{i}: unbekannte Quelle {s}")
        if missing or not c["sources"]:
            continue
        if (
            c["review_state"] != "human_review_recommended"
            or "humanReview" in c or c["status"] == "verified"
        ):
            try:
                v9_reviews.check_review(c, src, d["generatedAt"])
            except (KeyError, TypeError, ValueError) as exc:
                E(f"{i}: {exc}")
        best = min(
            (src[s]["sourceClass"] for s in c["sources"]), key=CLASSES.index
        )
        if CLASSES.index(c["sourceClass"]) < CLASSES.index(best):
            E(
                f"{i}: Claim-Klasse {c['sourceClass']} besser als beste Quelle {best}"
            )
        if c["sourceClass"] != best:
            W(
                f"{i}: Claim-Klasse {c['sourceClass']} != beste Quelle {best} (Begruendung fehlt)"
            )
        if c["confidence"] > CAP[c["sourceClass"]]:
            E(
                f"{i}: confidence {c['confidence']} > Obergrenze {CAP[c['sourceClass']]} fuer {c['sourceClass']}"
            )
        if (
            c["status"] in ("supported", "verified")
            and c["sourceResolution"] != "resolved"
        ):
            n_unres = [
                s for s in c["sources"] if src[s]["resolution"] == "unresolved"
            ]
            if n_unres:
                W(
                    f"{i}: {c['status']} trotz unaufgeloester Quelle(n) {n_unres}; confidence {c['confidence']}"
                )
        if c["status"] == "verified" and not any(
            src[s].get("archiveReceipts") for s in c["sources"]
        ):
            E(f"{i}: verified ohne Archiv-Snapshot")
        if c["status"] == "unreviewed" and c["confidence"] != 0:
            E(f"{i}: unreviewed mit confidence > 0")
        if (
            d["subject"]["id"]
            and any(s == "repo:website/provenance.json" for s in c["sources"])
            and len(c["sources"]) == 1
        ):
            E(f"{i}: belegt sich nur ueber provenance.json (zirkulaer)")
        elif "repo:website/provenance.json" in c["sources"]:
            W(f"{i}: Selbstreferenz auf provenance.json (zirkulaer)")
        if "assessmentHistory" not in c and c["status"] != "unreviewed":
            W(f"{i}: keine assessmentHistory")
        if (
            c["predicate"] == "HAS_CURRENT_PUBLIC_SCHEDULE"
            and c.get("value") is None
            and c["sourceClass"] == "P8"
        ):
            W(f"{i}: Negativbefund als Claim modelliert")

    for k, ref in d["identity"]["claimRefs"].items():
        if ref not in cids:
            E(f"identity.claimRefs.{k}: {ref} existiert nicht")
    rt = d["releaseTarget"]
    if not re.fullmatch(r"[0-9a-f]{40}", rt["baselineCommit"]):
        E("releaseTarget.baselineCommit kein SHA-1")
    if rt["status"] != "NOT_READY":
        blockers = [
            c["id"]
            for c in d["claims"]
            if c["review_state"] == "human_review_required"
        ]
        if blockers:
            E(f"releaseTarget {rt['status']}, aber Review offen: {blockers}")
        if any(
            not s.get("archiveReceipts")
            for s in d["sources"]
            if s["sourceClass"] != "P6"
        ):
            E("releaseTarget READY, aber Quellen ohne Archiv-Snapshot")
    for k in d["knownConflicts"]:
        if k["status"] == "open":
            W(f"knownConflict offen: {k['id']}")

    pub = d.get("publication", {}).get("claims", {})
    for c in d["claims"]:
        if c["predicate"] == "HAS_PUBLIC_CIVIL_NAME_REFERENCE":
            ok = pub.get(c["id"], {}).get("approved") is True
            (
                (E if public else W)(
                    f"{c['id']}: personenbezogen (revDSG), publication.claims.{c['id']}.approved fehlt"
                )
                if not ok
                else None
            )
    return report(err, warn, strict)


def report(err, warn, strict):
    for m in err:
        print("FEHLER ", m)
    for m in warn:
        print("WARNUNG", m)
    print(f"{len(err)} Fehler, {len(warn)} Warnungen")
    return 1 if err or (strict and warn) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
