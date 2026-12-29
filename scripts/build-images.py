#!/usr/bin/env python3
"""Erzeugt die Web-Varianten der Motive aus img/source/ nach assets/img/.

  python3 scripts/build-images.py
  (benötigt Pillow >= 11.3 mit AVIF und WebP)

Die Originale bleiben unverändert (inkl. C2PA-Daten) in img/source/,
ausserhalb des öffentlichen Bereichs. Die Varianten tragen die IPTC-Angabe
DigitalSourceType, weil das Umrechnen die C2PA-Signatur nicht übernimmt.
"""
import hashlib
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "img" / "source"
OUT = ROOT / "assets" / "img"

IPTC_NS = "http://iptc.org/std/Iptc4xmpExt/2008-02-29/"
SOURCE_TYPE = (
    "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"
)
XMP = (
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">'
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
    f'<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="{IPTC_NS}" '
    f'Iptc4xmpExt:DigitalSourceType="{SOURCE_TYPE}"/>'
    "</rdf:RDF></x:xmpmeta>"
).encode()

FORMATS = {
    "avif": {"quality": 62, "subsampling": "4:4:4"},
    "webp": {"quality": 84, "method": 6},
    "jpg": {
        "quality": 86,
        "optimize": True,
        "progressive": True,
        "subsampling": 0,
    },
}

# name -> (Quelle, Zuschnitt (links, oben, rechts, unten) oder None, Breiten)
VARIANTS = {
    "hero": ("hero-chrome.jpg", None, (800, 1200, 1600, 2576)),
    # Quadrat um den Schriftzug: er belegt x = 860..1740 von 2576.
    "hero-mobile": ("hero-chrome.jpg", (748, 0, 1852, 1104), (480, 780, 1104)),
    "zurich-signal": ("zurich-signal.png", None, (640, 960, 1280, 1672)),
    "studio-motif": ("studio-motif.png", None, (640, 960, 1280, 1672)),
}


def save(image, path, fmt):
    options = dict(FORMATS[fmt], xmp=XMP)
    if fmt == "jpg":
        icc = image.info.get("icc_profile")
        if icc:
            options["icc_profile"] = icc
    image.save(path, **options)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (source, box, widths) in VARIANTS.items():
        image = Image.open(SRC / source).convert("RGB")
        if box:
            image = image.crop(box)
        for width in widths:
            height = round(image.height * width / image.width)
            scaled = image.resize((width, height), Image.Resampling.LANCZOS)
            for fmt in FORMATS:
                save(scaled, OUT / f"{name}-{width}.{fmt}", fmt)

    # Social-Preview 1200x630: mittig auf 1.905:1 beschneiden,
    # der Schriftzug bleibt ganz.
    hero = Image.open(SRC / "hero-chrome.jpg").convert("RGB")
    crop_width = round(hero.height * 1200 / 630)
    left = (hero.width - crop_width) // 2
    social = hero.crop((left, 0, left + crop_width, hero.height))
    social = social.resize((1200, 630), Image.Resampling.LANCZOS)
    save(social, OUT / "social-1200x630.jpg", "jpg")

    manifest = {
        "digitalSourceType": "trainedAlgorithmicMedia",
        "sources": [
            {
                "file": f"img/source/{path.name}",
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "c2paPresent": b"c2pa" in path.read_bytes(),
            }
            for path in sorted(SRC.iterdir())
        ],
        "note": (
            "hero-chrome.jpg wurde ohne C2PA-Daten geliefert und ist "
            "vorsorglich als KI-generiert gekennzeichnet."
        ),
    }
    text = json.dumps(manifest, indent=2, ensure_ascii=False)
    (OUT / "provenance.json").write_text(text + "\n")


if __name__ == "__main__":
    main()
