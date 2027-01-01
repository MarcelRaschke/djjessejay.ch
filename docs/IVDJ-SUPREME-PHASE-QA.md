# Supreme / JJ-80 – Beat-Phase und Messung

## Bedienung

1. Zwei eigene Audiodateien laden, auf beiden Decks Wiedergabe starten.
2. SYNC auf dem Follower gleicht nur BPM an (±15 %). PHASE korrigiert danach bewusst den Playhead relativ zum ersten erkannten Beat des Masters; keine automatische, kontinuierliche Korrektur und keine Downbeat-Erkennung.
3. Bei niedrigem Rastervertrauen, BPM-Abweichung >0,05 oder einer Korrektur ausserhalb des Tracks/Loops wird nichts verschoben. Bei hörbarer Fehlzuordnung bleibt manuelles Cueing nötig.
4. In der Diagnostik Master/Follower wählen und **30 MIN MESSEN** starten. Für einen durchgehenden Test passende beatgenaue Loops oder ausreichend lange eigene Testsignale verwenden. Währenddessen nicht neu laden, pausieren oder die Seite verlassen. Die Screen Wake Lock API hält den Bildschirm wach, sofern der Browser sie unterstützt und die Seite über HTTPS läuft; die Statuszeile unter der Diagnostik zeigt, ob die Sperre aktiv ist. Ein Tab im Hintergrund beendet die Messung trotzdem. Nach Ende JSON exportieren. STOP beendet den Versuch unvollständig.

Der Bericht enthält absolute Rasterphasendifferenzen (p95/max), Abtastzahl, fehlende Messungen, Timer-Lücken, maximale Tempoabweichung und Laufzeit der AudioContext-Uhr. Er wird alle fünf Sekunden lokal als Zusammenfassung gespeichert; eine nach Reload wiedergefundene unbeendete Messung wird ausdrücklich als unterbrochen gekennzeichnet. Keine Audiodaten oder Tracknamen im Bericht, keine Netzwerkübertragung. Ein vollständiger Messzeitraum ist allein kein Qualitäts-PASS und kein Nachweis physischer Audioausgabe oder Hardware-Underruns.

## Abnahme

- `node --test test/jj80.test.mjs`: positive Phase, Fehltempo, unsicheres Raster, Pause, Loopgrenze, 30-Minuten-Logik mit kontrollierter Uhr, Unterbrechung, Pitch-Playhead-Kontinuität und Bestandstests.
- Lokaler Browser: zwei eigene/benigne synthetische Testsignale mit unterschiedlichen BPM und Beat-Offsets; Tempo-Sync, PHASE, JSON-Export und Unterbrechung prüfen. Ein kurzer Browser-Smoke ersetzt die 30-Minuten-Geräteabnahme nicht.
- Wake Lock: Im Browser prüfen, dass die Statuszeile nach „30 MIN MESSEN“ auf „aktiv“ wechselt, nach STOP „freigegeben“ meldet und bei Tab-Wechsel die Messung unvollständig beendet. In headless Chromium wird die Anforderung abgelehnt; dieser Pfad ist nur mit echtem Browser-Fenster prüfbar.
- Geräteabnahme separat: stabiler Host mit realem Audioausgang, 30 min Wiedergabe und extern dokumentierte Messung von Hardware-Aussetzern; erst dann freigeben.
- Rollback per Revert des Feature-PR; keine neuen Abhängigkeiten im Client, keine Änderung an Access, Gateway, Dashboard oder Deployment-Regeln.

### Lokaler Browser-Vorbeleg (27.12.2026)

Zwei synthetische Messsignale (122/126 BPM, 137/291 ms erster Beat),
Chromium Headless auf Loopback. Mit den üblichen Bedienelementen beide
Decks gestartet, SYNC und PHASE betätigt, 8-Beat-Loops gesetzt und
Diagnostik nach 6,5 s bewusst gestoppt. Vorhersage des Rasterfehlers vor
Korrektur 59,51 ms, nach Korrektur 0,00 ms; 27/27 Rastermessungen,
keine fehlenden Samples oder Timer-Lücken. Reload bot das unvollständige
JSON wieder an. **Kein 30-Minuten-/Hardware-PASS.** Die nahezu null
berechnete Rasterdifferenz ist keine gemessene physische Audiolatenz.
