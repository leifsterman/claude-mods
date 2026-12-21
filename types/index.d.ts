export type TestStand = {
  bestanden: number
  fehlgeschlagen: number
  veraltet: number
  offen: number
  fehler: string[]
}

export type NodeLauf = {
  zeit: string
  erfolgreich: boolean
  bestanden: number
  fehlgeschlagen: number
}

export type Empfehlung = {
  vorschlag: string[]
  fehlend: string[]
  luecken: string[]
}

export type Einordnung = {
  id: string
  art: 'wackelig' | 'wiederkehrend' | 'neu' | 'rot'
  /** Wie oft derselbe Fehler auftrat (bekannte-fehler.json), 0 unbekannt. */
  anzahl: number
  seit: string
  beispiel: string
  agents: string[]
  /** Letzte Läufe, ✓/✗, ältester zuerst. */
  verlauf: string
}

export type Konflikt = {
  datei: string
  chatId: string
  chat: string
  gleicherOrdner: boolean
}

export type Stand = {
  zeit: number
  branch: string
  vorausHinter: string
  geaendert: number
  anwendung: string[]
  /** Alle geänderten Pfade laut git status (höchstens 300). */
  pfade: string[]
  swGeaendert: boolean
  changelogGeaendert: boolean
  tests: TestStand | null
  nodeLauf: NodeLauf | null
  empfehlung: Empfehlung | null
  einordnung: Einordnung[]
  /** Letzte Ergebnisse der zuletzt gelaufenen Prüfungen (für die Grafik). */
  verlauf: { werkzeug: string; laeufe: boolean[] }[]
  problem: string
}

export type Leifui = {
  /** Zeitpunkt der Vorher-Messung (mtime von vorher.json), 0 keine. */
  vorher: number
  /** Letztes Urteil der Verbesserungsprüfung, null noch keins. */
  urteil: { gesperrt: boolean; text: string; schlechter: string[]; zeit: number } | null
}

export type Lauf = {
  art: string
  start: number
  zeile: string
  ende: number
  code: number | null
  /** Letzte Fehlerzeilen der Ausgabe. */
  fehler?: string[]
}

export type Instanz = {
  id: string
  ki?: string
  konto?: string
  titel?: string
  thema?: string
  branch?: string
  ordner?: string
  chatId?: string
  zuletzt?: string
  dateien?: string[]
  /** Beanspruchte Pfade (belegung anmelden --bereich). */
  bereich?: string[]
  zustand: string
}

export type Nachricht = {
  zeit: string
  vonName?: string
  von: string
  anName?: string
  an: string
  art: string
  text?: string
  zugestellt?: boolean
}

export type Belegung = {
  instanzen: Instanz[]
  nachrichten: Nachricht[]
  fehler?: string
  geholt?: string
}

export type Werkstatt = {
  laeuft: boolean
  start: number
  zeile: string
  url: string
  code: number | null
}

export type Pflicht = {
  id: string
  titel: string
  art: string
  ausfuehrbar: boolean
}

export type Schritt = {
  id: string
  titel: string
  art: string
  status:
    | 'bestanden'
    | 'fehlgeschlagen'
    | 'teilweise'
    | 'laeuft'
    | 'offen'
    | 'veraltet'
    | 'manuell'
    | 'abgebrochen'
  start?: number
  ende?: number
  dauerMs?: number
  tests?: string
  lauf?: string
}

export type Prueflauf = {
  ordner: string
  stand: string
  aktiv: boolean
  laufend: string
  laufStart: number
  schritte: Schritt[]
  logVon: string
  log: string[]
  rot: Record<string, string[]>
  geholt: number
  /** runner.lock da, aber der Prozess lebt nicht mehr (Absturz, Neustart). */
  verwaist: boolean
  /** Prüfung, die beim Absturz lief. */
  abgebrochen: string
  lockStart: number
  /** Letzte Änderung der Live-Ausgabe (ms), 0 unbekannt. */
  logZeit: number
  /** Wer den Lauf gestartet hat, aus runner.lock ('' unbekannt). */
  agent: string
  instanz: string
  chat: string
  /** Übliche Dauer je Prüfung (Median der letzten Läufe, ms), aus nutzung.jsonl. */
  ueblich: Record<string, number>
}

declare module 'claude-code' {
  interface PluginState {
    'leifplanner-cockpit': {
      stand: Shaped<Stand | null>
      lauf: Shaped<Lauf | null>
      belegung: Shaped<Belegung>
      bandAus: string
      ruhendeOffen: boolean
      nachrichtenOffen: boolean
      werkstatt: Shaped<Werkstatt | null>
      leifui: Shaped<Leifui | null>
      letzteAenderung: number
      nachrichtAn: string
      autoTests: boolean
      autoStart: number
      nachrichtHinweis: string
      prueflauf: Shaped<Prueflauf | null>
    }
  }
}
