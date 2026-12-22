# Afteraua — Second Sleep · Set-Reinterpretation

> **Status: Kreatives Konzept-Artefakt (generiert).** Dies ist **keine Archiv-Evidenz**
> im Sinne von `AGENTS.md` / `ARCHIVE_CITATION_APPENDIX.md`. Es handelt sich um eine
> AI-gestützte Reinterpretation eines existierenden Sets und dient ausschließlich
> als Arbeits- und Präsentationsmaterial. Kein Anspruch auf historische Korrektheit.

## Referenz

- **Original-Set:** „Sleepless Budget Afteraua 11.01.20.MP3" von DJ Jesse Jay
  (Live Recording @ Club Schlaflos Budget Party, Afterhour, 12.01.2020)
- **Quelle:** https://soundcloud.com/jessejay (Track-ID 745850449)

## Inhalt

| Datei | Zweck |
|---|---|
| `artifact.html` | Interaktives Set-Artefakt: 3 Akte, Energiekurve, Tracklist mit Detail-Ansicht, BPM-Preview (Web Audio), optionaler SoundCloud-Embed + lokale Audio-Dateien (`audio/`-Ordner, Namensschema im Script dokumentiert) |
| `set_playlist.csv` | Tracklist (15 Tracks, 3 Akte) für DJ-Software-Import (Rekordbox/Traktor/Serato) |
| `nft-metadata.json` | ERC-721/1155-Metadaten-Entwurf — Platzhalter-CIDs müssen vor Mint durch echte IPFS-CIDs ersetzt werden |

## Provenanz-Hinweis

- Die Tracklist wurde gegen öffentliche Quellen (Discogs, Bandcamp, Beatport) verifiziert;
  einzelne Titel können je nach Plattform/Region dennoch nicht verfügbar sein.
- Dramaturgie, Übergänge und Cue-Punkte sind **kreative Entwürfe**, keine dokumentierten
  Fakten zum Original-Set.
- Änderungen an Künstlernamen, Titeln oder Set-Daten (z. B. über `DJ_JESSE_JAY_CANONICAL_PROFILE.md`)
  gehen vor diesen generierten Inhalten.

## Nutzung

```bash
# Direkt öffnen (Doppelklick) funktioniert; für SoundCloud-Embed empfohlen:
python3 -m http.server 8000
# → http://localhost:8000/afteraua-second-sleep/artifact.html
```
