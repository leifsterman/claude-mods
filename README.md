# leifplanner-cockpit

Eine Mod für die Leifplanner-Entwicklung in Claude Code. Sie vereint Cockpit, Belegung, Prüflauf, Plugin-Werkstatt und Git-Wächter. Alles, auch der Wächter, ist nur in einem Ordner mit `werkzeuge/testzentrale.mjs` aktiv (Leifplanner-Checkout oder -Worktree); anderswo tut die Mod nichts.

Speicherort: `C:\Users\User\.claude\mods\leifplanner-cockpit`. Geladen wird sie in jedem Claude-Code-Prozess über die Benutzer-Umgebungsvariable `CLAUDE_CODE_PLUGIN_DIRS`; das gilt nach einem Neustart der App oder des Terminals.

- **Seitenleiste „Leifplanner-Cockpit“**: oben eine Statuskarte (grün, offen oder rot) mit Branch und allen Hinweisen. Darunter **Tests**: welche Tests der Testzentrale zu den geänderten Dateien passen (`vorschlag --alle`), welche davon keinen frischen grünen Lauf haben (○) und ein Knopf, genau diese zu starten. Dazu laufender Testlauf, Katalogstand und letzter Node-Lauf.
- **Belegung**: aktive KI-Instanzen mit KI, Konto, Branch, Thema und Dateien; Dateien, die mehrere Chats geändert haben, stehen zuerst und rot mit ⚠. Ruhende Chats und Nachrichten zwischen Chats sind zugeklappt.
- **Plugin-Werkstatt**: startet und beendet die lokale Werkstatt für App-Plugins (`werkzeuge/plugin-werkstatt-server.mjs`, `http://127.0.0.1:4328`) und ihre Tests.
- **Knöpfe**: Aktualisieren, Tests auto, Schnell, Node geändert, CSS-Lint, Werkstatt starten/beenden, Werkstatt-Tests. Läufe gehen im Hintergrund; Fortschritt im Cockpit, Ergebnis als Toast.
- **Leiste über der Eingabe**: erster offener Hinweis (Dateiüberschneidung zwischen Chats, Branch hinter origin, rote Tests, passende Tests ohne frischen Lauf, Dateien ohne Oberflächentest, `anwendung/` ohne `sw.js` oder `changelog.json`, seit der letzten Änderung nicht getestet) mit Knöpfen Cockpit, Passende Tests, Ausblenden. Ausgeblendet bleibt nur dieser Hinweis; ein neuer zeigt sich wieder.
- **Statuszeile**: `🧪 ok · 15 geändert`, `🧪 2 zu testen …` oder Anzahl roter Tests.
- **Prüflauf** (`/prueflauf`): findet einen laufenden Prüfzentrale-Runner in jedem Worktree (über `runner.lock`) und öffnet sich dann selbst. Zeigt Fortschrittsbalken, alle Android-Pflichtprüfungen mit ✓/✗/▶/·, Dauer und Testzahlen, rote Zeilen fehlgeschlagener Prüfungen und die Live-Ausgabe der laufenden Prüfung (alle 2 s). Leiste über der Eingabe und Statuszeile zeigen den Fortschritt; am Ende ein Toast. Lebt der Prozess aus `runner.lock` nicht mehr, heißt es „Prüflauf abgebrochen“ mit der Prüfung, die gerade lief, statt endlos „läuft“. Ohne neue Ausgabe seit 10 Minuten warnt er „Hängt die Prüfung?“. Fehlerzeilen der Ausgabe stehen oben in der Karte. Die Leiste über der Eingabe nennt, welcher Chat prüft („dein Lauf“, sonst der Chat-Titel aus der Belegung; „≈“ heißt geschätzt), und misst die laufende Prüfung an ihrer üblichen Dauer (Median der letzten Läufe aus `nutzung.jsonl`): „1:24 / ~4:20“, „länger als sonst“. Rote Pflichtprüfungen stehen mit Namen dabei. Den Chat kennt sie sicher, seit `testzentrale.mjs` die Sitzungskennung in `runner.lock` schreibt.
- **Befehle**: `/cockpit`, `/belegung`, `/tests [empfohlen|auto|schnell|node|css|werkstatt]` (ohne Angabe: empfohlen), `/werkstatt [start|stopp|tests]`, `/prueflauf`.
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

Liest: `git status`, `git worktree list`, `testzentrale.mjs status --json`, `belegung.mjs liste --json`, `werkzeuge/berichte/letzter-lauf.json`, Prüfzentrale-Berichte. Startet nur auf Knopfdruck oder Befehl: Testläufe und die lokale Plugin-Werkstatt. Sendet nichts ins Netz.

Lizenz: MIT.
