# img/visual-upgrade/ — Visual-Upgrade-Assets (Dezember 2026)

![J•Ր Emblem — Main Seal (Variante 05)](vu-2026-12-jՐ-emblem-seal.png)

Visuelle Verankerung gegen die "J R"-Lesart: Das zweite Glyph ist geometrisch das erste J, um 180 Grad um den Pivot-Punkt gedreht — keine R-Form. Das Bild erscheint nach einmaliger Ausführung von `./scripts/decode-visual-upgrade.sh`.

Namenskonvention: `vu-YYYY-MM-<slug>.<ext>`

Rename 09.12.2026: vu-2026-12-jr-emblem-seal → vu-2026-12-jՐ-emblem-seal — der Asset-Name trägt jetzt die J•Ր-Konsistenz statt der JR-Lesart.

Binärassets werden als `.b64.txt` (base64) committet, weil Binär-Pushes über die
GitHub-MCP den Bytestream versalben (nachgewiesen an spacer.gif). Nach dem Checkout
einmalig dekodieren:

    ./scripts/decode-visual-upgrade.sh

oder pro Datei:

    base64 -d img/visual-upgrade/vu-2026-12-jՐ-emblem-seal.b64.txt > img/visual-upgrade/vu-2026-12-jՐ-emblem-seal.png

## Emblem-Referenz J•Ր (bindende Regeln)

- Exakte Zeichenfolge: J•Ր (U+004A, U+2022, U+0550) — kein Ersatz durch J·r, J·ɿ oder andere Varianten.
- Geometrie und Proportionen unverändert; nicht verzerren, spiegeln oder typografisch neu interpretieren.
- Golden Yellow als exklusiver Identitätsakzent.
- Cyan/Blau reserviert für das 97.5-MHz-Signal, Radiowellen und audiovisuelle Energie.
- Verwendung als Main Seal / Signal-Emblem.
- Transformationskette: 97.5 MHz → Signal → J•Ր → Awakening → Blue Dimension → Transmission.
- Vektor-Source-of-Truth der Markengeometrie: assets/j-main-seal.svg (zweite Glyphe = erstes J um 180 Grad um den Pivot-Punkt gedreht); U+0550 ist die textuelle Approximation der gedrehten J-Geometrie.

## vu-2026-12-jՐ-emblem-seal.png

- 160x160 px PNG, MD5 1d2afdff843b8131a39979a97da725de.
- Variante 05 der Logo-Exploration (20 Varianten, Auswahl als Main Seal am 09.12.2026):
  goldenes J•Ր-Monogramm, cyan-blauer leuchtender Ring, weisse Vinyl-Linien.
- Einsatz: Signal-Sektion (index.html), Presskit, Social-Teaser. Auf der Website gilt
  weiterhin assets/j-main-seal.svg als Vektor-Referenz.

## Palette-Mapping (Exploration-Sheet → Site-Tokens)

| Sheet | Bedeutung | Site-Token |
| --- | --- | --- |
| #061321 | Navy | --bg:#020812, --panel2:#071827 |
| #0868FF | Signal-Blau | --blue:#087cff |
| #19D9FF | Cyan | --cyan:#00d9ff |
| #D7E0EA | Hellgrau | --silver:#d8e4eb |
| #FFC400 | Golden Yellow (Sheet) | --gold:#FFD400 (site-kanonisch) |
