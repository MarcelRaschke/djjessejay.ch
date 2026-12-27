# Feed-Befunde 2026-12-22

Vier offene Punkte aus der Feed-Inventur vom 22. Dezember 2026, mit Belegen
und der Entscheidung, die daraus folgt. Alle Prüfungen sind read-only gegen
`feeds.soundcloud.com` und `soundcloud.com/jessejay` gelaufen.

Quelle: `https://feeds.soundcloud.com/users/soundcloud:users:932184/sounds.rss`
(73 Items, ältestes 2010-12-05; `?before=7719485` liefert 0 Items, die
Pagination endet dort).

## 1. „Sleepless Downbeats Part 1/3“ und „Pt. 2 / 3“ — identische Dateilänge

**Befund.** Beide Items melden `length="119247560"` und `02:04:12`.

**Prüfung.** Ein Range-Request über die ersten 1 MiB beider Streams liefert
unterschiedliche Digests (`6f522771…` vs. `0276c3a4…`). Die Dateien sind also
nicht identisch. Die gleiche Länge folgt aus konstanter Bitrate:
`7452 s × 16000 B/s = 119232000 B` plus Container-Overhead ergibt rund
119,25 MB bei 128 kbit/s. Der Feed liefert für fast alle übrigen Sets
320 kbit/s (≈ 40000 B/s); die beiden Sleepless-Teile sind mit 128 kbit/s
kodiert.

**Entscheidung.** Kein Dublettenverdacht. Die gleiche Länge ist bei gleicher
Dauer und gleicher Bitrate zu erwarten. Die Registry speichert
`byte_length`, `duration_seconds` und die abgeleitete `bitrate_kbps`, damit
der Zusammenhang prüfbar bleibt. Eine frühere Vermutung „versehentlich
dieselbe Datei“ ist damit widerlegt.

## 2. „Part 1/3“ — Teil 3/3 fehlt

**Befund.** Der Titel nennt drei Teile, der Feed enthält zwei.

**Prüfung.** Das öffentliche Profil `soundcloud.com/jessejay` (HTTP 200,
22.12.2026) listet im ausgelieferten HTML genau zwei Titel mit „Sleepless
Downbeats“. Die SoundCloud-API (`api-v2.soundcloud.com`) antwortet ohne
Token mit 401 und wurde nicht umgangen.

**Entscheidung.** Teil 3/3 ist nicht veröffentlicht (Stand 22.12.2026).
Keine Ergänzung, keine Annahme. Die Titel bleiben unverändert im Record;
`status: unreviewed`.

## 3. Doppelter Titel „DJ Upspace“

**Befund.** Zwei Items heißen „DJ Upspace“, mit unterschiedlichen IDs und
Laufzeiten: `2224050473` (54:07) und `2224050467` (59:59). Beide wurden am
04.12.2025 veröffentlicht, beide aus derselben Beschreibung („Special Psy
Night @ Blue Dimension … 12.09.02025“).

**Prüfung.** Sechs Uploads derselben Nacht tragen Titel wie „Tripple J“,
„DJ Tripple Jay“, „DJ Upspace - Tripple J“, „DJ Upspace 30min - DJ Tripple
Jay“. Es handelt sich um Set-Teile ohne eindeutige Benennung, nicht um
Dubletten: IDs, Laufzeiten und Byte-Längen unterscheiden sich.

**Entscheidung.** Keine automatische Umbenennung. Die Registry hält GUID,
Track-ID und Dauer fest, sodass die Teile unterscheidbar bleiben; die
Titelkorrektur ist eine kuratierte Änderung (SoundCloud-seitig oder als
`title` im Record) und braucht Review.

## 4. Tippfehler „12.09.02025“

**Befund.** Die Beschreibung der sechs Psy-Night-Uploads nennt
„12.09.02025“.

**Prüfung.** Der Parser akzeptiert bewusst nur vierstellige Jahre; `02025`
wird nicht zu `2025` korrigiert.

**Entscheidung.** `airdate` bleibt für diese sechs Records leer
(`precision: unknown`), obwohl die LoRa-Ausgabe
`blue-dimension-2025-09-12` mit HTTP 200 existiert. Der Zusammenhang ist
plausibel, aber nicht belegt; eine Übernahme des Sendetermins wäre eine
Ableitung aus einer fehlerhaften Quelle. Vorschlag für die Review:
Beschreibung auf SoundCloud korrigieren, dann neu synchronisieren.

## Zusätzlich: warum 44 Sendungen ohne Aufzeichnung sind

Der LoRa-Abgleich (`archive/lora/ausgaben-snapshot.json`) prüft jede
Freitags-Ausgabe. Für 2026 sind 45 Ausgaben belegt, davon hat eine eine
veröffentlichte Aufzeichnung (`set:sc-2293448324`). Die Lücke ist keine
Parserfrage, sondern der tatsächliche Stand der Veröffentlichung: zwischen
dem 30.03.2026 und dem 08.12.2026 liegt kein Blue-Dimension-Upload im Feed.

Belegt ist damit nur die Existenz der Programm-Ausgabe, nicht die Sendung,
deren Inhalt oder eine Tracklist. Siehe `docs/ARCHIVE_REGISTRY.md`.
