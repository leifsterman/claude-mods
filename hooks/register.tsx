import { atom, read, update } from 'claude-code'
import type { EngineInterface as Engine, Register } from 'claude-code'

import type { Belegung, Empfehlung, Instanz, Lauf, Nachricht, NodeLauf, Stand, TestStand } from '../types'
import {
  type Ampel,
  bekannteLesen,
  chatAmpel,
  chatsSortiert,
  EINORDNUNG_TEXT,
  fehlerEinordnen,
  fehlerSammeln,
  fremdeBearbeitung,
  kantenAus,
  konflikte,
  nutzungLesen,
  PUNKT,
  testAmpel,
  verlaufAus,
  vorZeit,
  leifuiUrteil,
} from './auswertung'
import { chatKarteSvg, kachelnSvg, verlaufSvg, type Kachel } from './grafik'
import type { HookStream, ProcessSpawnChunk, ProcessSpawnResult, RenderChildren } from 'claude-code'
import { beurteilen } from './waechter'
import {
  balken,
  dauerText,
  fortschritt,
  datumKurz,
  laeuferLesen,
  laufEinschaetzung,
  PRUEF_PANE,
  PRUEF_TITEL,
  prueflaufAktualisieren,
  registerPrueflauf,
} from './prueflauf'

// Leifplanner-Cockpit: eine Mod für Git, Testzentrale, Belegung (welche
// KI-Instanz woran arbeitet), Plugin-Werkstatt und den Git-Wächter. Alles,
// auch der Wächter, wirkt nur in einem Ordner mit werkzeuge/testzentrale.mjs.

const PANE = 'leifplanner-cockpit'
const TITEL = 'Leifplanner-Cockpit'

const stand = atom({ plugin: 'leifplanner-cockpit', key: 'stand' } as const, null, {
  shape: 'stand-4',
})
const lauf = atom({ plugin: 'leifplanner-cockpit', key: 'lauf' } as const, null, {
  shape: 'lauf-1',
})
// Gleiche Quelle auch in prueflauf.tsx (Zustandsquellen gelten je Datei).
const belegung = atom(
  { plugin: 'leifplanner-cockpit', key: 'belegung' } as const,
  { instanzen: [], nachrichten: [] } as Belegung,
  { shape: 'belegung-1' },
)
// Derselbe Zustand wie in prueflauf.tsx (gleiche Referenz und Form).
// Shape muss zu prueflauf.tsx passen, sonst liest das Band einen leeren Stand.
const prueflauf = atom({ plugin: 'leifplanner-cockpit', key: 'prueflauf' } as const, null, {
  shape: 'prueflauf-3',
})
// Ausgeblendet wird der Hinweis, der beim Klick oben stand; ein neuer zeigt sich wieder.
const bandAus = atom({ plugin: 'leifplanner-cockpit', key: 'bandAus' } as const, '')
const ruhendeOffen = atom({ plugin: 'leifplanner-cockpit', key: 'ruhendeOffen' } as const, false)
const nachrichtenOffen = atom(
  { plugin: 'leifplanner-cockpit', key: 'nachrichtenOffen' } as const,
  false,
)
const werkstatt = atom({ plugin: 'leifplanner-cockpit', key: 'werkstatt' } as const, null, {
  shape: 'werkstatt-1',
})
const leifui = atom({ plugin: 'leifplanner-cockpit', key: 'leifui' } as const, null, { shape: 'leifui-1' })
// Chat, an den gerade eine Nachricht geschrieben wird ('' keiner).
const nachrichtAn = atom({ plugin: 'leifplanner-cockpit', key: 'nachrichtAn' } as const, '')
// Automatik: passende Tests nach Änderungen selbst starten.
const autoTests = atom({ plugin: 'leifplanner-cockpit', key: 'autoTests' } as const, true)
// Zeitpunkt der Änderung, für die zuletzt automatisch getestet wurde.
const autoStart = atom({ plugin: 'leifplanner-cockpit', key: 'autoStart' } as const, 0)
const nachrichtHinweis = atom({ plugin: 'leifplanner-cockpit', key: 'nachrichtHinweis' } as const, '')
const letzteAenderung = atom(
  { plugin: 'leifplanner-cockpit', key: 'letzteAenderung' } as const,
  0,
)

const LAEUFE: Record<string, { titel: string; argv: string[] }> = {
  auto: { titel: 'Testzentrale auto', argv: ['node', 'werkzeuge/testzentrale.mjs', 'auto', '--alle'] },
  schnell: {
    titel: 'Testzentrale schnell',
    argv: ['node', 'werkzeuge/testzentrale.mjs', 'auto', '--alle', '--schnell'],
  },
  node: {
    titel: 'Node-Tests (geändert)',
    argv: ['node', 'werkzeuge/pruefen.mjs', '--geaendert'],
  },
  css: { titel: 'CSS-Lint', argv: ['node', 'werkzeuge/css-design-pruefen.mjs'] },
  fetch: { titel: 'git-sync fetch', argv: ['node', 'werkzeuge/git-sync.mjs', 'fetch'] },
  werkstatt: {
    titel: 'Werkstatt-Tests',
    argv: [
      'node',
      '--test',
      'test/plugin-werkstatt.test.mjs',
      'test/plugin-werkstatt-entwurf.test.mjs',
      'test/plugin-pruefung.test.mjs',
    ],
  },
}
// LeifUI (leifui/): fairer Vergleich mit frei zugänglichen Apps und Vorher/Nachher-Sperre.
// Gleiche Aufrufe wie die npm-Skripte leifui:vergleich und leifui:verbesserung,
// direkt mit node, damit es auch unter Windows ohne npm.cmd startet.
const LEIFUI_APP = ['--app', 'werkzeuge/leifui-vergleich-app.mjs']
const VERBESSERUNG = 'werkzeuge/berichte/verbesserung'
LAEUFE.vergleich = {
  titel: 'LeifUI-Vergleich',
  argv: ['node', 'leifui/src/vergleich.mjs', ...LEIFUI_APP, '--ausgabe', 'werkzeuge/berichte/vergleich'],
}
LAEUFE.vorher = {
  titel: 'LeifUI: Vorher messen',
  argv: ['node', 'leifui/src/verbesserung.mjs', ...LEIFUI_APP, '--ausgabe', VERBESSERUNG, '--vorher-messen'],
}
LAEUFE.verbesserung = {
  titel: 'LeifUI: Verbesserung prüfen',
  argv: ['node', 'leifui/src/verbesserung.mjs', ...LEIFUI_APP, '--ausgabe', VERBESSERUNG],
}
const WERKSTATT_URL = 'http://127.0.0.1:4328'

// ---------- reine Auswertung ----------

export function gitAuswerten(text: string) {
  const zeilen = text.split('\n').map(z => z.replace(/\s+$/, '')).filter(z => z.length > 0)
  const kopf = zeilen[0]?.startsWith('## ') ? zeilen[0].slice(3) : ''
  const branch = (kopf.split('...')[0] ?? '').split(' ')[0] || '?'
  const klammer = /\[([^\]]+)\]/.exec(kopf)?.[1] ?? ''
  const vorausHinter = klammer.replace('ahead', 'voraus').replace('behind', 'hinter')
  const pfade = zeilen
    .filter(z => !z.startsWith('## '))
    .map(z => {
      const rest = z.slice(3)
      const ziel = rest.includes(' -> ') ? rest.split(' -> ')[1] : rest
      return (ziel ?? '').replace(/^"|"$/g, '')
    })
  const anwendung = pfade.filter(
    p =>
      p.startsWith('anwendung/') &&
      p !== 'anwendung/sw.js' &&
      p !== 'anwendung/changelog.json' &&
      p !== 'anwendung/datenschutz.html',
  )
  return {
    branch,
    vorausHinter,
    geaendert: pfade.length,
    anwendung,
    pfade: pfade.slice(0, 300),
    swGeaendert: pfade.includes('anwendung/sw.js'),
    changelogGeaendert: pfade.includes('anwendung/changelog.json'),
  }
}

export function testzentraleAuswerten(text: string): TestStand | null {
  try {
    const j = JSON.parse(text) as { zaehl?: Record<string, number>; fehler?: string[] }
    const z = j.zaehl ?? {}
    return {
      bestanden: z['bestanden'] ?? 0,
      fehlgeschlagen: z['fehlgeschlagen'] ?? 0,
      veraltet: z['veraltet'] ?? 0,
      offen: z['nicht-ausgefuehrt'] ?? 0,
      fehler: Array.isArray(j.fehler) ? j.fehler.slice(0, 20) : [],
    }
  } catch {
    return null
  }
}

function anzahl(wert: unknown): number {
  if (typeof wert === 'number') return wert
  if (Array.isArray(wert)) return wert.length
  return 0
}

// `testzentrale.mjs vorschlag --json --alle`: passende Tests für alle
// geänderten Dateien, davon ohne frischen grünen Lauf, Dateien ohne UI-Test.
export function empfehlungAuswerten(text: string): Empfehlung | null {
  try {
    const j = JSON.parse(text) as { vorschlag?: unknown; fehlend?: unknown; luecken?: unknown }
    const liste = (x: unknown) => (Array.isArray(x) ? x.map(String) : [])
    return { vorschlag: liste(j.vorschlag), fehlend: liste(j.fehlend), luecken: liste(j.luecken) }
  } catch {
    return null
  }
}

export function nodeLaufAuswerten(text: string): NodeLauf | null {
  try {
    const j = JSON.parse(text) as Record<string, unknown>
    return {
      zeit: String(j['zeit'] ?? ''),
      erfolgreich: j['erfolgreich'] === true,
      bestanden: anzahl(j['bestanden']),
      fehlgeschlagen: anzahl(j['fehlgeschlagen']),
    }
  } catch {
    return null
  }
}

export function belegungAuswerten(text: string): Belegung {
  const daten = JSON.parse(text) as { eintraege?: Instanz[]; nachrichten?: Nachricht[] }
  return {
    instanzen: (daten.eintraege ?? []).filter(i => i.zustand === 'aktiv' || i.zustand === 'ruht'),
    nachrichten: (daten.nachrichten ?? []).slice(-8),
  }
}

export const instanzName = (i: Instanz) =>
  i.titel || i.thema || `${i.ki ?? 'KI'} ${i.id.slice(0, 8)}`

// Dateien, die mehrere sichtbare Instanzen geändert haben.
export function doppelte(liste: Instanz[]): Set<string> {
  const zaehler = new Map<string, number>()
  for (const i of liste) for (const d of i.dateien ?? []) zaehler.set(d, (zaehler.get(d) ?? 0) + 1)
  return new Set([...zaehler].filter(([, n]) => n > 1).map(([d]) => d))
}

export function hinweise(
  s: Stand | null,
  aenderung: number,
  l: Lauf | null,
  b: Belegung | null = null,
): string[] {
  const aus: string[] = []
  const doppelt = b ? doppelte(b.instanzen).size : 0
  if (doppelt > 0) aus.push(`${doppelt} Dateien von mehreren Chats geändert`)
  if (s === null) return aus
  const hinter = Number(/hinter (\d+)/.exec(s.vorausHinter)?.[1] ?? 0)
  if (hinter > 0) aus.push(`${hinter} Commits hinter origin: git-sync fetch/update`)
  if (s.tests && s.tests.fehlgeschlagen > 0) {
    aus.push(`${s.tests.fehlgeschlagen} Tests rot in der Testzentrale`)
  }
  if (s.nodeLauf && !s.nodeLauf.erfolgreich) aus.push('Letzter Node-Lauf fehlgeschlagen')
  if (s.anwendung.length > 0 && !s.swGeaendert) {
    aus.push('anwendung/ geändert, sw.js nicht: SW-Cache pflegen')
  }
  if (s.anwendung.length > 0 && !s.changelogGeaendert) {
    aus.push('Sichtbare Änderung? changelog.json fehlt')
  }
  if (s.empfehlung) {
    // Die Testzentrale weiß, welche Tests zu den Änderungen passen und ob sie frisch grün sind.
    const f = s.empfehlung.fehlend.length
    if (f > 0) aus.push(`${f} passende${f === 1 ? 'r Test' : ' Tests'} ohne frischen grünen Lauf`)
    if (s.empfehlung.luecken.length > 0) {
      aus.push(`Ohne Oberflächentest: ${s.empfehlung.luecken.slice(0, 2).join(', ')}${s.empfehlung.luecken.length > 2 ? ' …' : ''}`)
    }
    return aus
  }
  const nodeZeit = s.nodeLauf ? Date.parse(s.nodeLauf.zeit) || 0 : 0
  const laufZeit = l && l.ende > 0 && l.code === 0 ? l.ende : 0
  const getestet = Math.max(nodeZeit, laufZeit)
  if (aenderung > 0 && aenderung > getestet) aus.push('Seit der letzten Änderung nicht getestet')
  return aus
}

function uhr(ms: number): string {
  if (!ms) return '–'
  const d = new Date(ms)
  const zwei = (n: number) => String(n).padStart(2, '0')
  return `${zwei(d.getHours())}:${zwei(d.getMinutes())}`
}

function dauer(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// ---------- Wirkung ----------

let aktiv = false
let ermittelt = false

async function belegungHolen($: Engine): Promise<void> {
  if (!aktiv) return
  try {
    const r = await $.process.run(['node', 'werkzeuge/belegung.mjs', 'liste', '--json'], {
      timeoutMs: 15000,
    })
    if (r.exitCode !== 0) throw new Error(r.stderr.trim() || 'Belegung nicht lesbar')
    const neu = { ...belegungAuswerten(r.stdout), geholt: new Date().toISOString() }
    await update($, belegung, () => neu)
  } catch (fehler) {
    const text = fehler instanceof Error ? fehler.message : String(fehler)
    await update($, belegung, b => ({ ...b, fehler: text.slice(0, 200) }))
  }
}

async function aktualisieren($: Engine): Promise<void> {
  if (!aktiv || ermittelt) return
  ermittelt = true
  try {
    const [git, tz, nl, vs, bf, nz] = await Promise.all([
      $.process
        .run(['git', 'status', '--porcelain=v1', '-b'], { timeoutMs: 20000 })
        .catch(() => null),
      $.process
        .run(['node', 'werkzeuge/testzentrale.mjs', 'status', '--json'], { timeoutMs: 30000 })
        .catch(() => null),
      $.fs.read('werkzeuge/berichte/letzter-lauf.json').catch(() => null),
      $.process
        .run(['node', 'werkzeuge/testzentrale.mjs', 'vorschlag', '--json', '--alle'], {
          timeoutMs: 30000,
        })
        .catch(() => null),
      $.process
        .run(['node', 'werkzeuge/testzentrale.mjs', 'fehler', '--json'], { timeoutMs: 20000 })
        .catch(() => null),
      nutzungEnde($),
      belegungHolen($),
    ])
    const tests = tz ? testzentraleAuswerten(tz.stdout) : null
    const jetzt = await $.clock.now()
    const neu: Stand = {
      zeit: jetzt,
      ...gitAuswerten(git?.stdout ?? ''),
      tests,
      einordnung: fehlerEinordnen(
        tests?.fehler ?? [],
        bf && bf.exitCode === 0 ? bekannteLesen(bf.stdout) : [],
        nutzungLesen(nz),
        jetzt,
      ),
      verlauf: verlaufAus(nutzungLesen(nz)),
      nodeLauf: typeof nl === 'string' ? nodeLaufAuswerten(nl) : null,
      empfehlung: vs && vs.exitCode === 0 ? empfehlungAuswerten(vs.stdout) : null,
      problem: git === null ? 'git status nicht lesbar' : '',
    }
    await update($, stand, () => neu)
    await leifuiHolen($)
    const rot = neu.tests?.fehlgeschlagen ?? 0
    const fehlt = neu.empfehlung?.fehlend.length ?? 0
    $.ui.status(
      `🧪 ${rot > 0 ? `${rot} rot` : fehlt > 0 ? `${fehlt} zu testen` : 'ok'} · ${neu.geaendert} geändert`,
    )
  } finally {
    ermittelt = false
  }
}

// LeifUI: Vorher-Messung vorhanden? Urteil der letzten Verbesserungsprüfung.
async function leifuiHolen($: Engine): Promise<void> {
  if (!(await $.fs.exists('leifui/src/verbesserung.mjs').catch(() => false))) return
  const [vorher, bericht] = await Promise.all([
    $.fs.stat(`${VERBESSERUNG}/vorher.json`).catch(() => null),
    $.fs.stat(`${VERBESSERUNG}/bericht.md`).catch(() => null),
  ])
  const text = bericht ? await $.fs.read(`${VERBESSERUNG}/bericht.md`).catch(() => '') : ''
  const u = text ? leifuiUrteil(text) : null
  await update($, leifui, () => ({
    vorher: vorher?.mtimeMs ?? 0,
    urteil: u && bericht ? { ...u, zeit: bericht.mtimeMs } : null,
  }))
}

// Ende von nutzung.jsonl (Verlauf je Prüfung, für „wackelig“).
async function nutzungEnde($: Engine): Promise<string> {
  const pfad = 'werkzeuge/berichte/pruefzentrale/nutzung.jsonl'
  const st = await $.fs.stat(pfad).catch(() => null)
  if (!st) return ''
  const offset = Math.max(0, st.size - 48_000)
  return $.fs.read(pfad, { offset, length: st.size - offset }).catch(() => '')
}

// Eigene Sitzungskennung (wie in der Belegung), einmal gemerkt.
let eigeneId = ''
let ordner = ''
async function eigeneIdLesen($: Engine): Promise<string> {
  if (eigeneId) return eigeneId
  try {
    eigeneId = await $.session.id()
  } catch {
    eigeneId = ''
  }
  return eigeneId
}

// Nachricht an einen anderen Chat: zustellen und in der Belegung protokollieren.
async function nachrichtSenden($: Engine, an: Instanz, text: string): Promise<void> {
  const inhalt = text.trim()
  if (!inhalt) return
  const ziel = an.chatId || an.id
  let zugestellt = false
  let grund = ''
  try {
    const r = await $.session.send({ to: ziel, text: inhalt })
    zugestellt = r.isDelivered
    grund = r.isDelivered ? '' : r.reason
  } catch (fehler) {
    grund = fehler instanceof Error ? fehler.message : String(fehler)
  }
  await $.process
    .run(['node', 'werkzeuge/belegung.mjs', 'nachricht', '--an', an.titel || ziel, inhalt], { timeoutMs: 15000 })
    .catch(() => null)
  await update($, nachrichtAn, () => '')
  await update($, nachrichtHinweis, () =>
    zugestellt
      ? `✓ an ${an.titel || ziel} gesendet`
      : `Nur protokolliert: ${an.titel || ziel} nicht erreichbar${grund ? ` (${grund.slice(0, 80)})` : ''}`,
  )
  $.ui.toast(zugestellt ? `Nachricht an ${an.titel || ziel} gesendet` : 'Chat nicht erreichbar; Nachricht nur protokolliert')
  await belegungHolen($)
}

// Belegung: alle 15 s, solange das Cockpit sichtbar ist, sonst jede Minute
// (für den Überschneidungs-Hinweis über der Eingabe).
let belegungTakt = 0
async function belegungTick($: Engine): Promise<void> {
  belegungTakt += 1
  const sichtbar = await $.ui
    .panes()
    .then(p => p.some(x => x.id === PANE && x.isPlaced))
    .catch(() => true)
  if (sichtbar || belegungTakt % 4 === 0) await belegungHolen($)
}

let werkstattKind: HookStream<ProcessSpawnChunk, ProcessSpawnResult> | null = null

async function werkstattStarten($: Engine): Promise<string> {
  if (!aktiv) return 'Kein Leifplanner-Ordner.'
  if (werkstattKind) return `Plugin-Werkstatt läuft schon: ${(await read($, werkstatt))?.url ?? WERKSTATT_URL}`
  const start = await $.clock.now()
  await update($, werkstatt, () => ({ laeuft: true, start, zeile: 'baut …', url: WERKSTATT_URL, code: null }))
  void (async () => {
    let code: number | null = null
    try {
      const kind = $.process.spawn({ argv: ['node', 'werkzeuge/plugin-werkstatt-server.mjs'] })
      werkstattKind = kind
      for await (const stueck of kind) {
        const zeilen = stueck.text.split('\n').filter(z => z.trim().length > 0)
        const letzte = zeilen[zeilen.length - 1]?.trim().slice(0, 120)
        const url = /http:\/\/127\.0\.0\.1:\d+/.exec(stueck.text)?.[0]
        if (url) $.ui.toast(`Plugin-Werkstatt läuft: ${url}`)
        if (letzte || url) {
          await update($, werkstatt, w =>
            w ? { ...w, zeile: letzte ?? w.zeile, url: url ?? w.url } : w,
          )
        }
      }
      code = (await kind.result).code
    } catch (fehler) {
      const text = fehler instanceof Error ? fehler.message : String(fehler)
      await update($, werkstatt, w => (w ? { ...w, zeile: text.slice(0, 120) } : w))
    } finally {
      werkstattKind = null
    }
    await update($, werkstatt, w => (w ? { ...w, laeuft: false, code } : w))
  })()
  return `Plugin-Werkstatt startet auf ${WERKSTATT_URL}. Stand im Cockpit.`
}

async function werkstattStoppen($: Engine): Promise<string> {
  const kind = werkstattKind
  if (!kind) return 'Plugin-Werkstatt läuft nicht.'
  werkstattKind = null
  await kind.return(undefined as never).catch(() => undefined)
  await update($, werkstatt, w => (w ? { ...w, laeuft: false, zeile: 'beendet' } : w))
  return 'Plugin-Werkstatt beendet.'
}

type LaufOptionen = { ids?: string[]; wiederholung?: boolean }

async function starteLauf($: Engine, art: string, opt: LaufOptionen = {}): Promise<string> {
  let def = LAEUFE[art]
  let ids: string[] = []
  if (art === 'empfohlen') {
    const e = (await read($, stand))?.empfehlung
    ids = e ? (e.fehlend.length ? e.fehlend : e.vorschlag) : []
    if (ids.length === 0) return 'Keine passenden Tests offen.'
    def = {
      titel: `Empfohlen: ${ids.length === 1 ? ids[0] : `${ids.length} Tests`}`,
      argv: ['node', 'werkzeuge/testzentrale.mjs', 'lauf', ...ids],
    }
  }
  if (art === 'rote') {
    ids = (await read($, stand))?.tests?.fehler ?? []
    if (ids.length === 0) return 'Keine roten Tests.'
    def = {
      titel: `Rote nochmal: ${ids.length === 1 ? ids[0] : `${ids.length} Tests`}`,
      argv: ['node', 'werkzeuge/testzentrale.mjs', 'lauf', ...ids],
    }
  }
  if (art === 'auto-passend') {
    // Automatisch nach Änderungen: schnell (UI nur 390 px), damit es nicht bremst.
    ids = (await read($, stand))?.empfehlung?.fehlend ?? []
    if (ids.length === 0) return 'Keine passenden Tests offen.'
    def = {
      titel: `Auto: ${ids.length === 1 ? ids[0] : `${ids.length} passende`}`,
      argv: ['node', 'werkzeuge/testzentrale.mjs', 'lauf', '--schnell', ...ids],
    }
  }
  if (art === 'wackelige') {
    ids = opt.ids ?? []
    if (ids.length === 0) return 'Keine wackeligen Tests.'
    def = {
      titel: `Wackelige nochmal: ${ids.join(', ')}`,
      argv: ['node', 'werkzeuge/testzentrale.mjs', 'lauf', ...ids],
    }
  }
  if (!def || !aktiv) return 'Kein Leifplanner-Ordner oder unbekannter Lauf.'
  const jetzt = await read($, lauf)
  if (jetzt && jetzt.ende === 0) return `${jetzt.art} läuft schon.`
  const start = await $.clock.now()
  await update($, lauf, () => ({ art: def.titel, start, zeile: 'startet …', ende: 0, code: null, fehler: [] }))
  void (async () => {
    let code: number | null = null
    let zuletzt = 0
    try {
      const kind = $.process.spawn({ argv: def.argv })
      let fehler: string[] = []
      for await (const stueck of kind) {
        const zeilen = stueck.text.split('\n').filter(z => z.trim().length > 0)
        const letzte = zeilen[zeilen.length - 1]
        const t = await $.clock.now()
        const mehr = fehlerSammeln(fehler, stueck.text)
        if (mehr.join('|') !== fehler.join('|')) {
          fehler = mehr
          await update($, lauf, l => (l ? { ...l, fehler } : l))
        }
        if (letzte && t - zuletzt > 700) {
          zuletzt = t
          const kurz = letzte.trim().slice(0, 120)
          await update($, lauf, l => (l ? { ...l, zeile: kurz } : l))
        }
      }
      code = (await kind.result).code
    } catch (fehler) {
      const text = fehler instanceof Error ? fehler.message : String(fehler)
      await update($, lauf, l => (l ? { ...l, zeile: `Start fehlgeschlagen: ${text}` } : l))
    }
    const ende = await $.clock.now()
    await update($, lauf, l => (l ? { ...l, ende, code } : l))
    await update($, bandAus, () => '')
    $.ui.toast(
      `${def.titel}: ${code === 0 ? 'bestanden' : `fehlgeschlagen (Code ${code ?? '?'})`}`,
    )
    await aktualisieren($)
    // Wackelige Tests (mal grün, mal rot) einmal selbst wiederholen, bevor sie als rot gelten.
    if (code !== 0 && ids.length > 0 && !opt.wiederholung) {
      const wackelig = ((await read($, stand))?.einordnung ?? [])
        .filter(f => f.art === 'wackelig' && ids.includes(f.id))
        .map(f => f.id)
      if (wackelig.length > 0) {
        $.ui.toast(`Wackelig, ich wiederhole einmal: ${wackelig.join(', ')}`)
        await starteLauf($, 'wackelige', { ids: wackelig, wiederholung: true })
      }
    }
  })()
  return `${def.titel} gestartet. Fortschritt im Cockpit.`
}

// Nach einer Antwort: wurde seit dem letzten automatischen Lauf etwas geändert
// und gibt es passende Tests ohne frischen grünen Lauf, starte sie selbst.
// Liefert true, wenn der Stand dabei schon aufgefrischt wurde.
async function autoTestsPruefen($: Engine): Promise<boolean> {
  if (!aktiv || !(await read($, autoTests))) return false
  const geaendert = await read($, letzteAenderung)
  if (!geaendert || geaendert <= (await read($, autoStart))) return false
  const l = await read($, lauf)
  if (l && l.ende === 0) return false
  const pl = await read($, prueflauf)
  if (pl?.aktiv) {
    $.ui.status('🧪 Auto-Tests warten, bis der Prüflauf fertig ist')
    return false
  }
  await update($, autoStart, () => geaendert)
  await aktualisieren($)
  const fehlend = (await read($, stand))?.empfehlung?.fehlend ?? []
  if (fehlend.length === 0) return true
  $.ui.toast(`Auto-Tests: ${fehlend.slice(0, 3).join(', ')}${fehlend.length > 3 ? ' …' : ''}`)
  await starteLauf($, 'auto-passend')
  return true
}

// Bereits bestätigte fremde Dateien: nur einmal je Datei und Sitzung fragen.
const bestaetigt = new Set<string>()

// ---------- Hooks ----------

export const register: Register = (on, options) => {
  registerPrueflauf(on, options)

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    aktiv = await $.fs.exists('werkzeuge/testzentrale.mjs').catch(() => false)
    ordner = e.cwd
    if (aktiv) {
      // Einzeln abgesichert: ist ein Name schon vergeben (z. B. durch eine
      // andere Mod), fehlt nur dieser Befehl, der Rest startet trotzdem.
      for (const [name, description] of [
        ['cockpit', 'Leifplanner-Cockpit öffnen (Git, Tests, Belegung)'],
        ['belegung', 'Zeigt im Cockpit, welche KI-Instanz woran arbeitet'],
        ['tests', 'Testlauf im Hintergrund starten (empfohlen|rote|auto|schnell|node|css|werkstatt)'],
        ['prueflauf', 'Zeigt live, welche Release-Prüfung gerade läuft, mit Ausgabe'],
        ['werkstatt', 'Plugin-Werkstatt lokal starten oder beenden (start|stopp|tests)'],
        ['leifui', 'LeifUI im Hintergrund: vergleich | vorher | pruefen (Verbesserung prüfen)'],
      ] as const) {
        await $.command.register({ name, description }).catch(() => undefined)
      }
      void $.ui.open({ id: PANE, title: TITEL })
      void aktualisieren($)
      $.clock.every(15000, () => void belegungTick($))
      // Prüflauf: alle 2 s, solange ein Runner läuft; sonst alle 20 s suchen.
      let takt = 0
      $.clock.every(2000, () => {
        takt += 1
        void read($, prueflauf).then(async p => {
          const warAktiv = p?.aktiv === true
          // Ohne Runner reicht alle 20 s ein Blick auf runner.lock.
          if (warAktiv || takt % 10 === 0) await prueflaufAktualisieren($, { suche: !warAktiv })
          const jetzt = await read($, prueflauf)
          if (!warAktiv && jetzt?.aktiv) await $.ui.open({ id: PRUEF_PANE, title: PRUEF_TITEL })
          if (warAktiv && jetzt && !jetzt.aktiv) {
            const f = fortschritt(jetzt.schritte)
            $.ui.toast(
              jetzt.verwaist
                ? `Prüflauf abgebrochen bei ${jetzt.abgebrochen || '?'}: Runner läuft nicht mehr`
                : `Prüflauf beendet: ${f.fertig}/${f.gesamt}${f.rot ? `, ${f.rot} rot` : ', alles grün'}`,
            )
            $.ui.status(undefined)
          }
        })
      })
      void prueflaufAktualisieren($, { suche: true, erzwingen: true })
    }
    return started
  })

  const fehlerText = (f: { message?: string; kind: string }) => ({
    text: `leifplanner-cockpit: ${f.message ?? f.kind}`,
  })

  on('command.run', { command: 'cockpit' }, async $ => {
    await $.ui.open({ id: PANE, title: TITEL })
    void aktualisieren($)
    return { text: 'Cockpit geöffnet.' }
  }).catch((_$, _e, next) => fehlerText(next.error))

  on('command.run', { command: 'belegung' }, async $ => {
    await update($, ruhendeOffen, () => true)
    await belegungHolen($)
    await $.ui.open({ id: PANE, title: TITEL })
    return { text: 'Belegung im Cockpit geöffnet.' }
  }).catch((_$, _e, next) => fehlerText(next.error))

  on('command.run', { command: 'tests' }, async ($, e) => {
    const art = String(e.args ?? '').trim() || 'empfohlen'
    return { text: await starteLauf($, art) }
  }).catch((_$, _e, next) => fehlerText(next.error))

  on('command.run', { command: 'leifui' }, async ($, e) => {
    const was = String(e.args ?? '').trim() || 'pruefen'
    const art = { vergleich: 'vergleich', vorher: 'vorher', pruefen: 'verbesserung', verbesserung: 'verbesserung' }[was]
    if (!art) return { text: 'Unbekannt. /leifui vergleich | vorher | pruefen' }
    return { text: await starteLauf($, art) }
  }).catch((_$, _e, next) => fehlerText(next.error))

  on('command.run', { command: 'werkstatt' }, async ($, e) => {
    const was = String(e.args ?? '').trim() || 'start'
    if (was === 'stopp' || was === 'stop') return { text: await werkstattStoppen($) }
    if (was === 'tests') return { text: await starteLauf($, 'werkstatt') }
    const text = await werkstattStarten($)
    await $.ui.open({ id: PANE, title: TITEL })
    return { text }
  }).catch((_$, _e, next) => fehlerText(next.error))

  // Wächter: verschärft nur, ein Verbot aus den Einstellungen bleibt bestehen.
  for (const tool of ['Bash', 'PowerShell']) {
    on('tool.check', { tool }, async ($, e, next) => {
      // Nur in Leifplanner-Ordnern: die Mod lädt überall, wirkt aber nur dort.
      if (!aktiv) return next(e)
      const eingabe = e.input as { command?: unknown }
      const befehl = typeof eingabe.command === 'string' ? eingabe.command : ''
      let branch = ''
      if (/\bgit\s+push\b/.test(befehl)) {
        const r = await $.process
          .run(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], { timeoutMs: 10000 })
          .catch(() => null)
        branch = r?.stdout.trim() ?? ''
      }
      const urteil = beurteilen(befehl, branch)
      const bisher = await next(e)
      if (urteil.art === 'ok' || bisher.decision === 'deny') return bisher
      $.ui.toast(`Wächter: ${urteil.grund}`)
      return urteil.art === 'sperren'
        ? { decision: 'deny', reason: `leifplanner-cockpit: ${urteil.grund}` }
        : { decision: 'ask', reason: `leifplanner-cockpit: ${urteil.grund}` }
    }).catch(($, e, next) => next(e))
  }

  // Edit-Schutz: Datei gehört gerade einem anderen Chat im selben Ordner? Erst fragen.
  for (const tool of ['Edit', 'Write', 'NotebookEdit'] as const) {
    on('tool.check', { tool }, async ($, e, next) => {
      const bisher = await next(e)
      if (!aktiv || bisher.decision === 'deny') return bisher
      const eingabe = e.input as { file_path?: unknown; notebook_path?: unknown }
      const roh = typeof eingabe.file_path === 'string' ? eingabe.file_path : typeof eingabe.notebook_path === 'string' ? eingabe.notebook_path : ''
      if (!roh) return bisher
      const abs = /^([a-zA-Z]:|[\\/])/.test(roh) ? roh : `${ordner}/${roh}`
      const b = await read($, belegung)
      const fremd = fremdeBearbeitung(abs, b.instanzen, await eigeneIdLesen($), await $.clock.now())
      if (!fremd || bestaetigt.has(`${fremd.chatId}|${fremd.datei}`)) return bisher
      bestaetigt.add(`${fremd.chatId}|${fremd.datei}`)
      const grund =
        fremd.art === 'datei'
          ? `${fremd.datei} bearbeitet gerade auch „${fremd.chat}“ im selben Ordner. Trotzdem ändern?`
          : `${fremd.datei} liegt im Bereich, den „${fremd.chat}“ für sich angemeldet hat. Trotzdem ändern?`
      $.ui.toast(`Achtung: ${fremd.datei} gehört gerade „${fremd.chat}“`)
      return { decision: 'ask', reason: `leifplanner-cockpit: ${grund}` }
    }).catch(($, e, next) => next(e))
  }

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    const istAenderung = e.tool === 'Edit' || e.tool === 'Write' || e.tool === 'NotebookEdit'
    if (aktiv && istAenderung && ran.deny === undefined) {
      const t = await $.clock.now()
      await update($, letzteAenderung, () => t)
    }
    return ran
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    // Nach einer Antwort ggf. selbst testen; sonst nur den Stand auffrischen.
    void (async () => {
      if (!(e.reason === 'answer' && (await autoTestsPruefen($)))) await aktualisieren($)
    })()
    return done
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!aktiv || e.props.hasSurvey) return next(e)
    const pl = await read($, prueflauf)
    if (pl?.aktiv) {
      const { Box: PBox, Button: PButton, Text: PText } = $.ui.resolve(e)
      const f = fortschritt(pl.schritte)
      const vergangen = Math.max(0, (await $.clock.now()) - pl.laufStart)
      const sch = laufEinschaetzung(vergangen, pl.ueblich?.[pl.laufend])
      const wer = await laeuferLesen($, pl)
      const rotNamen = pl.schritte
        .filter(x => x.status === 'fehlgeschlagen' || x.status === 'teilweise')
        .map(x => x.id)
      return (
        <PBox flexDirection="row" gap={1}>
          <PText>
            <PText color={sch.lang ? 'error' : 'warning'}>
              🧪 {pl.laufend}{' '}
              {sch.bekannt ? `${balken(sch.anteil, 8)} ${dauerText(vergangen)} / ~${dauerText(vergangen + sch.rest)}` : dauerText(vergangen)}
              {sch.lang ? ' · länger als sonst' : ''}
            </PText>
            {wer && (
              <PText color={wer.eigen ? 'success' : undefined} dimColor={!wer.eigen}>
                {' · '}
                {wer.eigen ? 'dein Lauf' : `${wer.sicher ? '' : '≈ '}${wer.name}`}
              </PText>
            )}
            <PText dimColor>
              {' · Pflicht '}
              {f.fertig}/{f.gesamt}
            </PText>
            {f.rot > 0 && (
              <PText color="error">
                {' · '}
                {f.rot} rot ({rotNamen.slice(0, 2).join(', ')}
                {rotNamen.length > 2 ? ' …' : ''})
              </PText>
            )}
          </PText>
          <PButton key="pl" label="Prüflauf" onPress={() => $.ui.open({ id: PRUEF_PANE, title: PRUEF_TITEL })} />
        </PBox>
      )
    }
    const s = await read($, stand)
    const l = await read($, lauf)
    const b = await read($, belegung)
    const liste = hinweise(s, await read($, letzteAenderung), l, b)
    const laeuft = l !== null && l.ende === 0
    const aus = await read($, bandAus)
    if (liste.length === 0 && !laeuft) return next(e)
    if (!laeuft && aus !== '' && aus === liste[0]) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row" gap={1}>
        {laeuft ? (
          <Text color="warning">
            ⏳ {l.art}: {l.zeile}
          </Text>
        ) : (
          <Text color="warning">
            ⚠ {liste[0]}
            {liste.length > 1 ? ` (+${liste.length - 1})` : ''}
          </Text>
        )}
        <Button
          key="cockpit"
          label="Cockpit"
          onPress={() => $.ui.open({ id: PANE, title: TITEL })}
        />
        {!laeuft && (
          <Button key="tests" label="Passende Tests" onPress={() => starteLauf($, 'empfohlen')} />
        )}
        <Button
          key="aus"
          label="Ausblenden"
          onPress={() => update($, bandAus, () => liste[0] ?? '')}
        />
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const elemente = $.ui.resolve(e)
    const { Box, Button, Input, Text } = elemente
    // Grafik überall außer im Terminal (dort gibt es kein Svg); da bleibt die Textansicht.
    const Svg = e.surface !== 'terminal' && 'Svg' in elemente ? elemente.Svg : null
    if (!aktiv) {
      return <Text dimColor>Kein Leifplanner-Ordner (werkzeuge/testzentrale.mjs fehlt).</Text>
    }
    const s = await read($, stand)
    const l = await read($, lauf)
    const b = await read($, belegung)
    const w = await read($, werkstatt)
    const lu = await read($, leifui)
    const pl = await read($, prueflauf)
    const zeigeRuhende = await read($, ruhendeOffen)
    const zeigeNachrichten = await read($, nachrichtenOffen)
    const schreibeAn = await read($, nachrichtAn)
    const gesendet = await read($, nachrichtHinweis)
    const liste = hinweise(s, await read($, letzteAenderung), l, b)
    const laeuft = l !== null && l.ende === 0
    const jetzt = await $.clock.now()
    const ich = await eigeneIdLesen($)
    const aktive = chatsSortiert(b.instanzen.filter(i => i.zustand !== 'ruht'), ich)
    const ruhende = b.instanzen.filter(i => i.zustand === 'ruht')
    const emp = s?.empfehlung ?? null
    const rot = s?.tests?.fehlgeschlagen ?? 0
    const einordnung = s?.einordnung ?? []
    const wackelig = einordnung.filter(f => f.art === 'wackelig').length
    const konf = konflikte(b.instanzen, ich, ordner, s?.pfade ?? [])
    const gleich = new Set(konf.filter(k => k.gleicherOrdner).map(k => k.datei)).size
    const anders = new Set(konf.filter(k => !k.gleicherOrdner).map(k => k.datei)).size
    const pruefer = pl && (pl.aktiv || pl.verwaist) ? await laeuferLesen($, pl) : null
    // Hinweise, die die Ampel schon zeigt, stehen nicht noch einmal darunter.
    const uebrige = liste.filter(hw => !/Tests rot|ohne frischen grünen Lauf|von mehreren Chats|Commits hinter/.test(hw))

    // ---- Ampel: ein Blick, je Bereich eine Zeile mit passender Aktion
    const hinter = Number(/hinter (\d+)/.exec(s?.vorausHinter ?? '')?.[1] ?? 0)
    const git: { farbe: Ampel; text: string } = !s
      ? { farbe: 'subtle', text: 'lese Stand …' }
      : s.problem
        ? { farbe: 'error', text: s.problem }
        : {
            farbe: hinter > 0 ? 'warning' : 'success',
            text: `⎇ ${s.branch} · ${s.geaendert} geändert${s.vorausHinter ? ` · ${s.vorausHinter}` : ''}`,
          }
    const tests = testAmpel(rot, emp?.fehlend.length ?? 0, wackelig)
    const chats = chatAmpel(aktive.length, gleich, anders)
    let pruef: { farbe: Ampel; text: string } = { farbe: 'subtle', text: 'kein Prüflauf bekannt' }
    if (pl) {
      const f = fortschritt(pl.schritte)
      if (pl.verwaist) pruef = { farbe: 'error', text: `abgebrochen bei ${pl.abgebrochen || '?'}` }
      else if (pl.aktiv) {
        const vergangen = Math.max(0, jetzt - pl.laufStart)
        const sch = laufEinschaetzung(vergangen, pl.ueblich?.[pl.laufend])
        pruef = {
          farbe: sch.lang ? 'error' : 'warning',
          text: `${pl.laufend} ${dauerText(vergangen)}${sch.bekannt ? `/~${dauerText(vergangen + sch.rest)}` : ''} · ${f.fertig}/${f.gesamt}${pruefer ? ` · ${pruefer.eigen ? 'dein Lauf' : pruefer.name}` : ''}`,
        }
      } else if (f.rot) pruef = { farbe: 'error', text: `zuletzt ${f.fertig}/${f.gesamt}, ${f.rot} rot` }
      else if (f.fertig) pruef = { farbe: 'success', text: `zuletzt ${f.fertig}/${f.gesamt} grün` }
    }
    const automatik = await read($, autoTests)
    const f0 = pl ? fortschritt(pl.schritte) : null
    const kacheln: Kachel[] = [
      { name: 'Git', farbe: git.farbe, wert: s ? `${s.geaendert}` : '…', text: hinter > 0 ? `${hinter} hinter origin` : s ? `geändert · ${s.branch}` : 'lese …' },
      {
        name: 'Tests',
        farbe: tests.farbe,
        wert: rot > 0 ? `${rot} rot` : (emp?.fehlend.length ?? 0) > 0 ? `${emp?.fehlend.length} offen` : '✓',
        text: laeuft ? `läuft: ${l?.art ?? ''}` : tests.text,
      },
      { name: 'Chats', farbe: chats.farbe, wert: `${aktive.length}`, text: gleich ? `${gleich} Konflikt im Ordner` : anders ? `${anders} gemeinsam, anderer WT` : 'aktiv, ohne Konflikt' },
      { name: 'Prüflauf', farbe: pruef.farbe, wert: f0 && f0.gesamt ? `${f0.fertig}/${f0.gesamt}` : '–', text: pruef.text },
    ]
    const aktionen = [
      ...(hinter > 0 && !laeuft ? [<Button key="a-fetch" label="Fetch" onPress={() => starteLauf($, 'fetch')} />] : []),
      ...(rot > 0 && !laeuft ? [<Button key="a-rote" label="↻ Rote" onPress={() => starteLauf($, 'rote')} />] : []),
      ...(emp && emp.fehlend.length > 0 && !laeuft
        ? [<Button key="a-passend" label="▶ Passende" onPress={() => starteLauf($, 'empfohlen')} />]
        : []),
      ...(pl ? [<Button key="a-pl" label="Prüflauf" onPress={() => $.ui.open({ id: PRUEF_PANE, title: PRUEF_TITEL })} />] : []),
      <Button key="auto-tests" label={automatik ? 'Auto-Tests: an' : 'Auto-Tests: aus'} onPress={() => update($, autoTests, v => !v)} />,
    ]
    const verlauf = s?.verlauf ?? []
    const kanten = kantenAus(b.instanzen)
    const pruefendeId = pl?.aktiv ? pl.instanz : ''
    const karte = chatKarteSvg(
      aktive.slice(0, 9).map(i => ({
        id: i.id,
        name: instanzName(i).replace(/^leifplanner\s+/i, ''),
        ich: i.id === ich,
        prueft: !!pruefendeId && pruefendeId === i.id,
        aktivVor: vorZeit(i.zuletzt, jetzt),
      })),
      kanten,
    )
    const gesamt: Ampel = [git, tests, chats, pruef].some(x => x.farbe === 'error')
      ? 'error'
      : [git, tests, chats, pruef].some(x => x.farbe === 'warning')
        ? 'warning'
        : 'success'

    const ampelZeile = (name: string, a: { farbe: Ampel; text: string }, knoepfe: RenderChildren[] = []) => (
      <Box flexDirection="row" justifyContent="space-between" gap={1}>
        <Text wrap="truncate-end">
          <Text color={a.farbe === 'subtle' ? undefined : a.farbe} dimColor={a.farbe === 'subtle'}>
            {PUNKT[a.farbe]}
          </Text>{' '}
          <Text bold>{name.padEnd(9)}</Text>
          <Text color={a.farbe === 'error' ? 'error' : undefined} dimColor={a.farbe === 'subtle' || a.farbe === 'success'}>
            {a.text}
          </Text>
        </Text>
        {knoepfe.length > 0 && (
          <Box flexDirection="row" gap={1}>
            {knoepfe}
          </Box>
        )}
      </Box>
    )

    const chatZeilen = (i: Instanz) => {
      const istIch = i.id === ich
      const prueft = !!pl?.aktiv && !!pl.instanz && pl.instanz === i.id
      const meineKonflikte = konf.filter(k => k.chatId === i.id)
      return (
        <Box flexDirection="column" marginBottom={1}>
          <Box flexDirection="row" justifyContent="space-between" gap={1}>
            <Text wrap="truncate-end">
              <Text bold color={istIch ? 'success' : undefined} dimColor={i.zustand === 'ruht'}>
                {instanzName(i)}
              </Text>
              {istIch && <Text color="success"> · du</Text>}
              {prueft && <Text color="warning"> · 🧪 prüft</Text>}
            </Text>
            <Box flexDirection="row" gap={1}>
              <Text dimColor>{vorZeit(i.zuletzt, jetzt)}</Text>
              {!istIch && i.zustand !== 'ruht' && (
                <Button
                  key={`msg-${i.id}`}
                  label={schreibeAn === i.id ? '✕' : '✉'}
                  onPress={() => update($, nachrichtAn, v => (v === i.id ? '' : i.id))}
                />
              )}
            </Box>
          </Box>
          <Text dimColor wrap="truncate-end">
            {[i.ki, i.konto, i.branch, i.dateien?.length ? `${i.dateien.length} Dateien` : '']
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {i.thema && i.titel && i.thema !== i.titel && <Text wrap="truncate-end">{i.thema}</Text>}
          {meineKonflikte.slice(0, 4).map(k => (
            <Text color={k.gleicherOrdner ? 'error' : 'warning'} wrap="truncate-end">
              {'  ⚠ '}
              {k.datei}
              <Text dimColor>{k.gleicherOrdner ? ' · auch bei dir, selber Ordner' : ' · auch bei dir, anderer Worktree'}</Text>
            </Text>
          ))}
          {schreibeAn === i.id && (
            <Input
              key="msg-input"
              label="✉ "
              placeholder={`Nachricht an ${instanzName(i)}`}
              submitLabel="senden"
              autoFocus
              onSubmit={text => void nachrichtSenden($, i, text)}
            />
          )}
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column" borderStyle="round" borderColor={gesamt} paddingX={1}>
          <Box flexDirection="row" justifyContent="space-between">
            <Text bold color={gesamt === 'success' ? 'success' : undefined}>
              {gesamt === 'error' ? '✗ Braucht Aufmerksamkeit' : gesamt === 'warning' ? '⚠ Fast fertig' : '✓ Alles im grünen Bereich'}
            </Text>
            <Text dimColor>{s ? uhr(s.zeit) : ''}</Text>
          </Box>
          {Svg ? (
            <Box flexDirection="column" gap={1}>
              <Svg
                source={kachelnSvg(kacheln)}
                alt={kacheln.map(k => `${k.name}: ${k.wert}, ${k.text}`).join('. ')}
              />
              <Box flexDirection="row" gap={1} flexWrap="wrap">
                {aktionen}
              </Box>
            </Box>
          ) : (
            <Box flexDirection="column">
              {ampelZeile('Git', git, hinter > 0 && !laeuft ? [<Button key="a-fetch" label="Fetch" onPress={() => starteLauf($, 'fetch')} />] : [])}
              {ampelZeile(
                'Tests',
                tests,
                laeuft
                  ? []
                  : [
                      ...(rot > 0 ? [<Button key="a-rote" label="↻ Rote" onPress={() => starteLauf($, 'rote')} />] : []),
                      ...(emp && emp.fehlend.length > 0
                        ? [<Button key="a-passend" label="▶ Passende" onPress={() => starteLauf($, 'empfohlen')} />]
                        : []),
                    ],
              )}
              {ampelZeile('Chats', chats)}
              {ampelZeile('Prüflauf', pruef, pl ? [<Button key="a-pl" label="Öffnen" onPress={() => $.ui.open({ id: PRUEF_PANE, title: PRUEF_TITEL })} />] : [])}
              <Button key="auto-tests" label={automatik ? 'Auto-Tests: an' : 'Auto-Tests: aus'} onPress={() => update($, autoTests, v => !v)} />
            </Box>
          )}
          {uebrige.map(hw => (
            <Text color="warning" wrap="wrap">
              • {hw}
            </Text>
          ))}
        </Box>

        <Box flexDirection="column">
          <Text bold>Tests</Text>
          <Text dimColor wrap="wrap">
            {automatik
              ? 'Automatik an: nach deinen Änderungen starte ich passende Tests selbst (schnell, UI nur 390 px) und wiederhole wackelige einmal.'
              : 'Automatik aus: Tests nur per Knopf.'}
          </Text>
          {Svg && verlauf.length > 0 && (
            <Svg
              source={verlaufSvg(verlauf, s?.tests?.fehler ?? [])}
              alt={verlauf.map(v => `${v.werkzeug}: ${v.laeufe.map(g => (g ? 'grün' : 'rot')).join(', ')}`).join('; ')}
            />
          )}
          {einordnung.length > 0 && (
            <Box flexDirection="column" marginBottom={1}>
              {einordnung.map(f => (
                <Box flexDirection="column">
                  <Box flexDirection="row" justifyContent="space-between" gap={1}>
                    <Text color="error" bold wrap="truncate-end">
                      ✗ {f.id}
                    </Text>
                    <Text color={f.art === 'wackelig' ? 'warning' : 'error'} dimColor={f.art === 'rot'}>
                      {EINORDNUNG_TEXT[f.art]}
                      {f.anzahl > 1 ? ` · ${f.anzahl}×` : ''}
                    </Text>
                  </Box>
                  {(f.verlauf || f.seit) && (
                    <Text dimColor>
                      {'   '}
                      {f.verlauf ? `Verlauf ${f.verlauf}` : ''}
                      {f.seit ? `${f.verlauf ? ' · ' : ''}seit ${datumKurz(f.seit)}` : ''}
                      {f.agents.length ? ` · ${f.agents.join(', ')}` : ''}
                    </Text>
                  )}
                  {f.beispiel && (
                    <Text color="error" dimColor wrap="truncate-end">
                      {'   '}
                      {f.beispiel}
                    </Text>
                  )}
                </Box>
              ))}
              {wackelig > 0 && (
                <Text dimColor wrap="wrap">
                  Wackelig heißt: derselbe Test war zuletzt mal grün, mal rot. Erst nochmal laufen lassen, dann auf Timing prüfen.
                </Text>
              )}
            </Box>
          )}
          {emp && emp.vorschlag.length > 0 ? (
            <Text wrap="wrap">
              <Text dimColor>Passend zu den Änderungen: </Text>
              {emp.vorschlag.slice(0, 6).map((id, n) => (
                <Text color={emp.fehlend.includes(id) ? 'warning' : 'success'}>
                  {n ? ', ' : ''}
                  {emp.fehlend.includes(id) ? '○ ' : '✓ '}
                  {id}
                </Text>
              ))}
              {emp.vorschlag.length > 6 ? <Text dimColor> +{emp.vorschlag.length - 6}</Text> : ''}
            </Text>
          ) : (
            <Text dimColor>{emp ? 'Keine passenden Tests für die Änderungen.' : 'Empfehlung nicht lesbar.'}</Text>
          )}
          {emp && emp.luecken.length > 0 && (
            <Text color="warning" wrap="truncate-end">
              Ohne Oberflächentest: {emp.luecken.slice(0, 3).join(', ')}
              {emp.luecken.length > 3 ? ` +${emp.luecken.length - 3}` : ''}
            </Text>
          )}
          <Box flexDirection="row" gap={1} flexWrap="wrap">
            {emp && emp.fehlend.length > 0 && !laeuft && (
              <Button
                key="empfohlen"
                label={`▶ ${emp.fehlend.length === 1 ? emp.fehlend[0] : `${emp.fehlend.length} passende`} starten`}
                onPress={() => starteLauf($, 'empfohlen')}
              />
            )}
            {rot > 0 && !laeuft && (
              <Button key="rote" label={`↻ ${rot} rote nochmal`} onPress={() => starteLauf($, 'rote')} />
            )}
            <Button key="auto" label="Auto" onPress={() => starteLauf($, 'auto')} />
            <Button key="schnell" label="Schnell" onPress={() => starteLauf($, 'schnell')} />
            <Button key="node" label="Node geändert" onPress={() => starteLauf($, 'node')} />
            <Button key="css" label="CSS-Lint" onPress={() => starteLauf($, 'css')} />
            <Button key="neu" label="↻" onPress={() => aktualisieren($)} />
          </Box>
          {l && (
            <Box flexDirection="column" marginTop={1}>
              <Text color={laeuft ? 'warning' : l.code === 0 ? 'success' : 'error'}>
                {laeuft ? '⏳' : l.code === 0 ? '✓' : '✗'} {l.art} ·{' '}
                {laeuft
                  ? `läuft ${dauer(jetzt - l.start)}`
                  : `${l.code === 0 ? 'bestanden' : `fehlgeschlagen (${l.code ?? '?'})`} um ${uhr(l.ende)}`}
              </Text>
              {(l.fehler ?? []).map(z => (
                <Text color="error" dimColor wrap="truncate-end">
                  {'  '}
                  {z}
                </Text>
              ))}
              <Text dimColor wrap="truncate-end">
                {l.zeile}
              </Text>
            </Box>
          )}
          {s?.tests ? (
            <Text dimColor>
              Katalog: <Text color="success">✓ {s.tests.bestanden}</Text>
              {' · '}
              <Text color={s.tests.fehlgeschlagen > 0 ? 'error' : undefined}>✗ {s.tests.fehlgeschlagen}</Text>
              {` · ${s.tests.veraltet} veraltet · ${s.tests.offen} nie gelaufen`}
            </Text>
          ) : null}
          {s?.nodeLauf && (
            <Text dimColor>
              Node-Lauf {uhr(Date.parse(s.nodeLauf.zeit))}:{' '}
              {s.nodeLauf.erfolgreich ? 'ok' : 'fehlgeschlagen'}, {s.nodeLauf.bestanden} bestanden
              {s.nodeLauf.fehlgeschlagen ? `, ${s.nodeLauf.fehlgeschlagen} rot` : ''}
            </Text>
          )}
        </Box>

        <Box flexDirection="column">
          <Text bold>Chats</Text>
          {b.fehler && <Text color="error">{b.fehler}</Text>}
          {aktive.length === 0 && !b.fehler && <Text dimColor>Keine aktive Instanz eingetragen.</Text>}
          {gesendet && <Text color={gesendet.startsWith('✓') ? 'success' : 'warning'}>{gesendet}</Text>}
          {Svg && aktive.length > 1 && (
            <Svg
              source={karte}
              alt={`Chat-Karte: ${aktive.map(i => instanzName(i)).join(', ')}; ${kanten.length} Verbindungen über gemeinsam geänderte Dateien`}
            />
          )}
          {aktive.map(chatZeilen)}
          {ruhende.length > 0 && (
            <Box flexDirection="column">
              <Button
                key="ruhende"
                label={zeigeRuhende ? `${ruhende.length} ruhende ausblenden` : `${ruhende.length} ruhende zeigen`}
                onPress={() => update($, ruhendeOffen, v => !v)}
              />
              {zeigeRuhende && ruhende.map(chatZeilen)}
            </Box>
          )}
        </Box>

        {b.nachrichten.length > 0 && (
          <Box flexDirection="column">
            <Button
              key="nachrichten"
              label={
                zeigeNachrichten
                  ? 'Nachrichten ausblenden'
                  : `${b.nachrichten.length} Nachrichten zwischen Chats`
              }
              onPress={() => update($, nachrichtenOffen, v => !v)}
            />
            {zeigeNachrichten &&
              b.nachrichten.map(n => (
                <Text dimColor wrap="wrap">
                  {n.zeit.slice(5, 10)} {n.zeit.slice(11, 16)} {n.vonName ?? n.von} → {n.anName ?? n.an}
                  {n.zugestellt ? ' ✓' : ''}
                  {n.text ? `: ${n.text.slice(0, 90)}` : ''}
                </Text>
              ))}
          </Box>
        )}

        {lu && (
          <Box flexDirection="column">
            <Text bold>LeifUI</Text>
            {lu.urteil ? (
              <Text color={lu.urteil.gesperrt ? 'error' : 'success'}>
                {lu.urteil.gesperrt ? '✗' : '✓'} {lu.urteil.text} · {uhr(lu.urteil.zeit)}
              </Text>
            ) : (
              <Text dimColor>Noch keine Verbesserungsprüfung.</Text>
            )}
            {(lu.urteil?.schlechter ?? []).map(z => (
              <Text color="error" dimColor wrap="truncate-end">
                {'  '}
                {z}
              </Text>
            ))}
            <Text dimColor>
              {lu.vorher ? `Vorher-Messung ${uhr(lu.vorher)}` : 'Erst „Vorher messen“, dann ändern, dann prüfen.'}
            </Text>
            <Box flexDirection="row" gap={1} flexWrap="wrap">
              <Button key="lu-vorher" label="Vorher messen" onPress={() => starteLauf($, 'vorher')} />
              {lu.vorher ? (
                <Button key="lu-pruefen" label="Verbesserung prüfen" onPress={() => starteLauf($, 'verbesserung')} />
              ) : null}
              <Button key="lu-vergleich" label="Vergleich" onPress={() => starteLauf($, 'vergleich')} />
            </Box>
          </Box>
        )}

        <Box flexDirection="column">
          <Text bold>Plugin-Werkstatt</Text>
          {w?.laeuft ? (
            <Text color="success">läuft · {w.url}</Text>
          ) : (
            <Text dimColor>
              {w ? `beendet${w.code !== null && w.code !== 0 ? ` (Code ${w.code})` : ''}` : 'aus'} ·
              lokale Werkstatt für App-Plugins
            </Text>
          )}
          {w?.zeile && w.laeuft && !w.zeile.includes(w.url) && (
            <Text dimColor wrap="truncate-end">
              {w.zeile}
            </Text>
          )}
          <Box flexDirection="row" gap={1} flexWrap="wrap">
            {w?.laeuft ? (
              <Button key="ws-stopp" label="Werkstatt beenden" onPress={() => werkstattStoppen($)} />
            ) : (
              <Button key="ws-start" label="Werkstatt starten" onPress={() => werkstattStarten($)} />
            )}
            <Button key="ws-tests" label="Werkstatt-Tests" onPress={() => starteLauf($, 'werkstatt')} />
          </Box>
        </Box>

      </Box>
    )
  })
}
