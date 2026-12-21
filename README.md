# leifplanner-cockpit

Eine Mod für die Leifplanner-Entwicklung in Claude Code. Sie vereint Cockpit, Belegung, Prüflauf, LeifUI-Messung, Plugin-Werkstatt und Git-Wächter. Alles, auch der Wächter, ist nur in einem Ordner mit `werkzeuge/testzentrale.mjs` aktiv (Leifplanner-Checkout oder -Worktree); anderswo tut die Mod nichts.

Speicherort: `C:\Users\User\.claude\mods\leifplanner-cockpit`. Geladen wird sie in jedem Claude-Code-Prozess über die Benutzer-Umgebungsvariable `CLAUDE_CODE_PLUGIN_DIRS`; das gilt nach einem Neustart der App oder des Terminals.

- **Seitenleiste „Leifplanner-Cockpit“**: oben eine Ampel mit einer Zeile je Bereich (Git, Tests, Chats, Prüflauf), jeweils mit der passenden Aktion daneben (Fetch, ↻ Rote, ▶ Passende, Prüflauf öffnen), darunter nur Hinweise, die die Ampel nicht schon zeigt. Rote Tests werden eingeordnet: **wackelig** (zuletzt mal grün, mal rot, aus `nutzung.jsonl`), **wiederkehrend** (derselbe Fehler mehrfach, aus `bekannte-fehler.json`), **neu seit heute** oder rot, mit Verlauf ✓✗, seit wann, welche KIs und gekürzter Fehlerzeile. Ein laufender oder fehlgeschlagener Testlauf zeigt seine letzten Fehlerzeilen.
- **Chats**: aktive Chats, der eigene zuerst („du“), dann nach letzter Aktivität („vor 5 min“), mit KI, Konto, Branch und Dateizahl; 🧪 markiert den Chat, der gerade prüft. Überschneidungen mit den eigenen Dateien stehen beim jeweiligen Chat: rot im selben Ordner (Überschreiben droht), gelb in anderem Worktree (Merge-Konflikt möglich). ✉ öffnet ein Eingabefeld; Enter stellt die Nachricht dem Chat zu (`$.session.send` an seine `local_…`-Kennung) und protokolliert sie in der Belegung. Ruhende Chats und der Nachrichtenverlauf sind zugeklappt.
- **Automatik**: Nach jeder Antwort prüft das Cockpit, ob seit dem letzten automatischen Lauf Dateien geändert wurden und passende Tests ohne frischen grünen Lauf fehlen. Dann startet es sie selbst (`testzentrale.mjs lauf --schnell`, UI nur 390 px). Ein roter Test, der zuletzt mal grün, mal rot war (wackelig), wird einmal automatisch wiederholt. Läuft gerade der Prüflauf, wartet die Automatik. Schalter „Auto-Tests: an/aus“ im Cockpit.
- **Edit-Schutz**: Vor `Edit`, `Write` und `NotebookEdit` fragt das Cockpit nach, wenn ein anderer aktiver Chat dieselbe Datei im selben Ordner bearbeitet (Belegung `dateien`) oder den Pfad als `--bereich` angemeldet hat. Je Datei und Sitzung nur einmal; Chats, die seit 6 Stunden ruhen, zählen nicht.
- **Grafik** (Desktop, VS Code, Handy; im Terminal bleibt der Text): vier Ampelkacheln, Prüflauf als Ring mit einem Segment je Pflichtprüfung (die laufende pulsiert, Fortschritt nach üblicher Dauer), Testverlauf als Kästchenreihen je Prüfung und eine Chat-Karte, in der Linien gemeinsam geänderte Dateien zeigen (rot selber Ordner, gelb anderer Worktree). Farben passen sich hellem und dunklem Schema an; jede Grafik hat einen Alternativtext.
- **Plugin-Werkstatt**: startet und beendet die lokale Werkstatt für App-Plugins (`werkzeuge/plugin-werkstatt-server.mjs`, `http://127.0.0.1:4328`) und ihre Tests.
- **LeifUI**: misst die Bedienbarkeit der Kernaufgaben. „Vorher messen“ hält den Stand fest; nach einer Änderung prüft „Verbesserung prüfen“, ob etwas belastbar schlechter wurde (Urteil Freigabe/Gesperrt mit den ersten Rückschritten). „Vergleich“ misst Leifplanner gegen die Vergleichs-Apps. Bericht in `werkzeuge/berichte/verbesserung/` bzw. `werkzeuge/berichte/vergleich/`.
- **Knöpfe**: Aktualisieren, Tests auto, Schnell, Node geändert, CSS-Lint, Werkstatt starten/beenden, Werkstatt-Tests. Läufe gehen im Hintergrund; Fortschritt im Cockpit, Ergebnis als Toast.
- **Leiste über der Eingabe**: erster offener Hinweis (Dateiüberschneidung zwischen Chats, Branch hinter origin, rote Tests, passende Tests ohne frischen Lauf, Dateien ohne Oberflächentest, `anwendung/` ohne `sw.js` oder `changelog.json`, seit der letzten Änderung nicht getestet) mit Knöpfen Cockpit, Passende Tests, Ausblenden. Ausgeblendet bleibt nur dieser Hinweis; ein neuer zeigt sich wieder.
- **Statuszeile**: `🧪 ok · 15 geändert`, `🧪 2 zu testen …` oder Anzahl roter Tests.
- **Prüflauf** (`/prueflauf`): findet einen laufenden Prüfzentrale-Runner in jedem Worktree (über `runner.lock`) und öffnet sich dann selbst. Zeigt Fortschrittsbalken, alle Android-Pflichtprüfungen mit ✓/✗/▶/·, Dauer und Testzahlen, rote Zeilen fehlgeschlagener Prüfungen und die Live-Ausgabe der laufenden Prüfung (alle 2 s). Leiste über der Eingabe und Statuszeile zeigen den Fortschritt; am Ende ein Toast. Lebt der Prozess aus `runner.lock` nicht mehr, heißt es „Prüflauf abgebrochen“ mit der Prüfung, die gerade lief, statt endlos „läuft“. Ohne neue Ausgabe seit 10 Minuten warnt er „Hängt die Prüfung?“. Fehlerzeilen der Ausgabe stehen oben in der Karte. Die Leiste über der Eingabe nennt, welcher Chat prüft („dein Lauf“, sonst der Chat-Titel aus der Belegung; „≈“ heißt geschätzt), und misst die laufende Prüfung an ihrer üblichen Dauer (Median der letzten Läufe aus `nutzung.jsonl`): „1:24 / ~4:20“, „länger als sonst“. Rote Pflichtprüfungen stehen mit Namen dabei. Den Chat kennt sie sicher, seit `testzentrale.mjs` die Sitzungskennung in `runner.lock` schreibt.
- **Befehle**: `/cockpit`, `/belegung`, `/tests [empfohlen|rote|auto|schnell|node|css|werkstatt]` (ohne Angabe: empfohlen), `/werkstatt [start|stopp|tests]`, `/leifui [vorher|pruefen|vergleich]` (ohne Angabe: pruefen), `/prueflauf`.
- **Wächter** (Bash und PowerShell): fragt vor Push auf `main`, Force-Push, `reset --hard`, `checkout -- .` nach; sperrt `git stash`, `stash pop|drop|clear`. Ein Verbot aus den Einstellungen bleibt bestehen.
- **Last**: Belegung alle 15 s nur bei sichtbarem Cockpit, sonst jede Minute. Ohne laufenden Prüflauf nur alle 20 s ein Blick auf `runner.lock`; die Worktree-Liste höchstens alle 2 Minuten.

## Installieren

In einer Terminal-Sitzung von Claude Code:

```
/plugin install leifplanner-cockpit --marketplace leifsterman/claude-mods
```

Aus einer Shell:

```
claude plugin install leifplanner-cockpit --marketplace leifsterman/claude-mods
```

In der Desktop-App, wo `/plugin` nicht läuft: neben dem Eingabefeld auf + klicken, dann Plugins, „Add marketplace“ mit `leifsterman/claude-mods`, dann „Add plugin“.

Nach der Frage `Add marketplace?` mit `y` antworten und einen Geltungsbereich wählen; danach ist die Mod aktiv.

## Daten

Liest: `git status`, `git worktree list`, `testzentrale.mjs status --json`, `belegung.mjs liste --json`, `werkzeuge/berichte/letzter-lauf.json`, Prüfzentrale-Berichte, `werkzeuge/berichte/verbesserung/` (Vorher-Messung, Bericht). Startet nur auf Knopfdruck oder Befehl: Testläufe, LeifUI-Messungen und die lokale Plugin-Werkstatt. Sendet nichts ins Netz.

Lizenz: MIT.
