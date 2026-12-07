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

export type Stand = {
  zeit: number
  branch: string
  vorausHinter: string
  geaendert: number
  anwendung: string[]
  swGeaendert: boolean
  changelogGeaendert: boolean
  tests: TestStand | null
  nodeLauf: NodeLauf | null
  empfehlung: Empfehlung | null
  problem: string
}

export type Lauf = {
  art: string
  start: number
  zeile: string
  ende: number
  code: number | null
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
  dateien?: string[]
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
      letzteAenderung: number
      prueflauf: Shaped<Prueflauf | null>
    }
  }
}
