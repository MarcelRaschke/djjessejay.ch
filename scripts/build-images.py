#!/usr/bin/env python3
"""Erzeugt die Web-Varianten der Motive aus img/source/ nach assets/img/.

  python3 scripts/build-images.py
  (benötigt Pillow >= 11.3 mit AVIF und WebP, numpy)

Die Originale bleiben unverändert (inkl. C2PA-Daten) in img/source/,
ausserhalb des öffentlichen Bereichs. Die Varianten tragen die IPTC-Angabe
DigitalSourceType, weil das Umrechnen die C2PA-Signatur nicht übernimmt.
"""
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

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
    "zurich-night": ("zurich-signal.png", None, (640, 960, 1280, 1672)),
    "studio-motif": ("studio-motif.png", None, (640, 960, 1280, 1672)),
}


def night(image):
    """Nachtfassung des Zürich-Motivs: dunkler Himmel, warme Fenster."""
    a = np.asarray(image, dtype=np.float32) / 255
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    h, w = r.shape
    yy, xx = np.mgrid[0:h, 0:w]

    # Himmel: helle offene Flächen. 17 px ohne Unterbrechung gibt es an
    # Fassaden nicht, von dort aus wird geflutet.
    bright = np.where((r > 0.75) & (g > 0.85), 255, 0).astype(np.uint8)
    light = Image.fromarray(bright).copy()
    solid = np.asarray(light.filter(ImageFilter.BoxBlur(8))) == 255
    for y0, x0 in zip(*np.nonzero(solid[::6, ::6])):
        seed = (int(x0) * 6, int(y0) * 6)
        if light.getpixel(seed) == 255:
            ImageDraw.floodfill(light, seed, 128)
    value = np.asarray(light)
    towers = (xx > 0.818 * w) & (yy > 0.52 * h)
    shores = ((xx < 0.34 * w) | (xx > 0.53 * w)) & (yy > 0.66 * h)
    pockets = (value == 255) & ~(towers | shores) & (yy < 0.84 * h)
    sky = (value == 128) | pockets

    top, horizon = np.array([2, 6, 20]), np.array([14, 36, 86])
    depth = np.linspace(0, 1, h)[:, None, None]
    sky_rgb = top + (horizon - top) * np.clip(depth / 0.82, 0, 1) ** 1.6

    white = np.clip(r, 0, 1)[..., None]
    cyan = np.clip(g - r, 0, 1)[..., None]
    deep = np.clip(b - g, 0, 1)[..., None]
    land = (np.array([1, 3, 16]) + white * np.array([52, 72, 128])
            + cyan * np.array([0, 190, 225]) + deep * np.array([6, 16, 92]))
    out = np.where(sky[..., None], sky_rgb / 255, land / 255)

    # Fenster: kleine dunkle Flecken inmitten weisser Fassaden.
    facade = ((r > 0.8) & (g > 0.8) & ~sky).astype(np.uint8) * 255
    blurred = Image.fromarray(facade).filter(ImageFilter.BoxBlur(5))
    near = np.asarray(blurred) / 255
    town = (yy > 0.64 * h) & (yy < 0.83 * h)
    spires = (xx > 0.80 * w) & (yy > 0.53 * h) & (yy < 0.83 * h)
    window = (town | spires) & (r < 0.3) & (g < 0.6) & (near > 0.42)
    # Nicht jedes Fenster brennt: feste, reproduzierbare Auswahl.
    lit = ((xx // 7) * 73 + (yy // 9) * 151) % 10 < 7
    out[window & lit] = np.array([255, 196, 72]) / 255
    return Image.fromarray((np.clip(out, 0, 1) * 255).round().astype(np.uint8))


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
        if name == "zurich-night":
            image = night(image)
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
