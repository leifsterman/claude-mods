# leifplanner-cockpit

Eine Mod für die Leifplanner-Entwicklung in Claude Code. Sie vereint das Cockpit, die frühere Belegungs-Mod und den Git-Wächter. Alles, auch der Wächter, ist nur in einem Ordner mit `werkzeuge/testzentrale.mjs` aktiv (Leifplanner-Checkout oder -Worktree); anderswo tut die Mod nichts.

Speicherort: `C:\Users\User\.claude\mods\leifplanner-cockpit`. Geladen wird sie in jedem Claude-Code-Prozess über die Benutzer-Umgebungsvariable `CLAUDE_CODE_PLUGIN_DIRS`; das gilt nach einem Neustart der App oder des Terminals.

- **Seitenleiste „Leifplanner-Cockpit“**: Branch und Abstand zu origin, geänderte Dateien, Stand der Testzentrale (bestanden, rot, veraltet, offen, rote IDs), letzter Node-Lauf.
- **Belegung** (alle 15 s): aktive und ruhende KI-Instanzen mit KI, Konto, Branch, Thema und zuletzt geänderten Dateien; Dateien, die mehrere Chats geändert haben, rot mit ⚠; Nachrichten zwischen Chats.
- **Knöpfe**: Aktualisieren, Tests auto, Schnell, Node geändert, CSS-Lint. Läufe gehen im Hintergrund; Fortschritt im Cockpit, Ergebnis als Toast.
- **Leiste über der Eingabe**: erster offener Hinweis (Dateiüberschneidung zwischen Chats, rote Tests, `anwendung/` ohne `sw.js` oder `changelog.json`, seit der letzten Änderung nicht getestet) mit Knöpfen Cockpit, Tests starten, Ausblenden.
- **Statuszeile**: `🧪 ok · 15 geändert` bzw. Anzahl roter Tests.
- **Prüflauf** (`/prueflauf`): findet einen laufenden Prüfzentrale-Runner in jedem Worktree (über `runner.lock`) und öffnet sich dann selbst. Zeigt Fortschrittsbalken, alle Android-Pflichtprüfungen mit ✓/✗/▶/·, Dauer und Testzahlen, rote Zeilen fehlgeschlagener Prüfungen und die Live-Ausgabe der laufenden Prüfung (alle 2 s). Leiste über der Eingabe und Statuszeile zeigen den Fortschritt; am Ende ein Toast.
- **Befehle**: `/cockpit`, `/belegung`, `/tests [auto|schnell|node|css]`, `/prueflauf`.
- **Wächter** (Bash und PowerShell): fragt vor Push auf `main`, Force-Push, `reset --hard`, `checkout -- .` nach; sperrt `git stash`, `stash pop|drop|clear`. Ein Verbot aus den Einstellungen bleibt bestehen.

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

Liest: `git status`, `testzentrale.mjs status --json`, `belegung.mjs liste --json`, `werkzeuge/berichte/letzter-lauf.json`.
