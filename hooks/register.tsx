import { atom, read, update } from 'claude-code'
import type { EngineInterface as Engine, Register } from 'claude-code'

import type { Belegung, Empfehlung, Instanz, Lauf, Nachricht, NodeLauf, Stand, TestStand } from '../types'
import type { HookStream, ProcessSpawnChunk, ProcessSpawnResult } from 'claude-code'
import { beurteilen } from './waechter'
import {
  balken,
  dauerText,
  fortschritt,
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
  shape: 'stand-3',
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
    const [git, tz, nl, vs] = await Promise.all([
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
      belegungHolen($),
    ])
    const neu: Stand = {
      zeit: await $.clock.now(),
      ...gitAuswerten(git?.stdout ?? ''),
      tests: tz ? testzentraleAuswerten(tz.stdout) : null,
      nodeLauf: typeof nl === 'string' ? nodeLaufAuswerten(nl) : null,
      empfehlung: vs && vs.exitCode === 0 ? empfehlungAuswerten(vs.stdout) : null,
      problem: git === null ? 'git status nicht lesbar' : '',
    }
    await update($, stand, () => neu)
    const rot = neu.tests?.fehlgeschlagen ?? 0
    const fehlt = neu.empfehlung?.fehlend.length ?? 0
    $.ui.status(
      `🧪 ${rot > 0 ? `${rot} rot` : fehlt > 0 ? `${fehlt} zu testen` : 'ok'} · ${neu.geaendert} geändert`,
    )
  } finally {
    ermittelt = false
  }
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

async function starteLauf($: Engine, art: string): Promise<string> {
  let def = LAEUFE[art]
  if (art === 'empfohlen') {
    const e = (await read($, stand))?.empfehlung
    const ids = e ? (e.fehlend.length ? e.fehlend : e.vorschlag) : []
    if (ids.length === 0) return 'Keine passenden Tests offen.'
    def = {
      titel: `Empfohlen: ${ids.length === 1 ? ids[0] : `${ids.length} Tests`}`,
      argv: ['node', 'werkzeuge/testzentrale.mjs', 'lauf', ...ids],
    }
  }
  if (!def || !aktiv) return 'Kein Leifplanner-Ordner oder unbekannter Lauf.'
  const jetzt = await read($, lauf)
  if (jetzt && jetzt.ende === 0) return `${jetzt.art} läuft schon.`
  const start = await $.clock.now()
  await update($, lauf, () => ({ art: def.titel, start, zeile: 'startet …', ende: 0, code: null }))
  void (async () => {
    let code: number | null = null
    let zuletzt = 0
    try {
      const kind = $.process.spawn({ argv: def.argv })
      for await (const stueck of kind) {
        const zeilen = stueck.text.split('\n').filter(z => z.trim().length > 0)
        const letzte = zeilen[zeilen.length - 1]
        const t = await $.clock.now()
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
  })()
  return `${def.titel} gestartet. Fortschritt im Cockpit.`
}

// ---------- Hooks ----------

export const register: Register = (on, options) => {
  registerPrueflauf(on, options)

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    aktiv = await $.fs.exists('werkzeuge/testzentrale.mjs').catch(() => false)
    if (aktiv) {
      // Einzeln abgesichert: ist ein Name schon vergeben (z. B. durch eine
      // andere Mod), fehlt nur dieser Befehl, der Rest startet trotzdem.
      for (const [name, description] of [
        ['cockpit', 'Leifplanner-Cockpit öffnen (Git, Tests, Belegung)'],
        ['belegung', 'Zeigt im Cockpit, welche KI-Instanz woran arbeitet'],
        ['tests', 'Testlauf im Hintergrund starten (empfohlen|auto|schnell|node|css|werkstatt)'],
        ['prueflauf', 'Zeigt live, welche Release-Prüfung gerade läuft, mit Ausgabe'],
        ['werkstatt', 'Plugin-Werkstatt lokal starten oder beenden (start|stopp|tests)'],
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
    void aktualisieren($)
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
    const { Box, Button, Text } = $.ui.resolve(e)
    if (!aktiv) {
      return <Text dimColor>Kein Leifplanner-Ordner (werkzeuge/testzentrale.mjs fehlt).</Text>
    }
    const s = await read($, stand)
    const l = await read($, lauf)
    const b = await read($, belegung)
    const w = await read($, werkstatt)
    const zeigeRuhende = await read($, ruhendeOffen)
    const zeigeNachrichten = await read($, nachrichtenOffen)
    const liste = hinweise(s, await read($, letzteAenderung), l, b)
    const laeuft = l !== null && l.ende === 0
    const jetzt = await $.clock.now()
    const doppelt = doppelte(b.instanzen)
    const aktive = b.instanzen.filter(i => i.zustand !== 'ruht')
    const ruhende = b.instanzen.filter(i => i.zustand === 'ruht')
    const emp = s?.empfehlung ?? null
    const rot = s?.tests?.fehlgeschlagen ?? 0

    const instanzZeilen = (i: Instanz) => (
      <Box flexDirection="column" marginBottom={1}>
        <Text bold dimColor={i.zustand === 'ruht'}>
          {instanzName(i)}
        </Text>
        <Text dimColor>
          {[i.ki, i.konto, i.branch, i.zustand === 'ruht' ? 'ruht' : 'aktiv']
            .filter(Boolean)
            .join(' · ')}
        </Text>
        {i.thema && i.titel && i.thema !== i.titel && <Text>{i.thema}</Text>}
        {(i.dateien ?? [])
          .filter(d => doppelt.has(d))
          .concat((i.dateien ?? []).filter(d => !doppelt.has(d)).slice(-4))
          .map(d => (
            <Text color={doppelt.has(d) ? 'error' : undefined} dimColor={!doppelt.has(d)}>
              {doppelt.has(d) ? '⚠ ' : '  '}
              {d}
            </Text>
          ))}
        {(i.dateien?.length ?? 0) > 4 && (
          <Text dimColor> … {i.dateien?.length ?? 0} Dateien insgesamt</Text>
        )}
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1}>
        <Box
          flexDirection="column"
          borderStyle="round"
          borderColor={rot > 0 ? 'error' : liste.length > 0 || laeuft ? 'warning' : 'success'}
          paddingX={1}
        >
          <Box flexDirection="row" justifyContent="space-between">
            <Text bold>
              {rot > 0 ? '✗ Rot' : liste.length > 0 ? '⚠ Offen' : s === null ? '… Lese Stand' : '✓ Alles im grünen Bereich'}
            </Text>
            <Text dimColor>{s ? uhr(s.zeit) : ''}</Text>
          </Box>
          {s !== null && (
            <Text dimColor wrap="truncate-end">
              ⎇ {s.branch}
              {s.vorausHinter ? ` · ${s.vorausHinter}` : ''} · {s.geaendert} geändert
              {s.anwendung.length ? `, ${s.anwendung.length} in anwendung/` : ''}
            </Text>
          )}
          {s?.problem ? <Text color="error">{s.problem}</Text> : null}
          {liste.map(hinweis => (
            <Text color="warning" wrap="wrap">
              • {hinweis}
            </Text>
          ))}
        </Box>

        <Box flexDirection="column">
          <Text bold>Tests</Text>
          {emp && emp.vorschlag.length > 0 ? (
            <Box flexDirection="column">
              <Text wrap="wrap">
                Passend zu den Änderungen:{' '}
                {emp.vorschlag.slice(0, 6).map((id, n) => (
                  <Text color={emp.fehlend.includes(id) ? 'warning' : 'success'}>
                    {n ? ', ' : ''}
                    {emp.fehlend.includes(id) ? '○ ' : '✓ '}
                    {id}
                  </Text>
                ))}
                {emp.vorschlag.length > 6 ? <Text dimColor> +{emp.vorschlag.length - 6}</Text> : ''}
              </Text>
              <Text dimColor>
                {emp.fehlend.length
                  ? `${emp.fehlend.length} davon ohne frischen grünen Lauf (○).`
                  : 'Alle frisch grün.'}
              </Text>
            </Box>
          ) : (
            <Text dimColor>{emp ? 'Keine passenden Tests für die Änderungen.' : 'Empfehlung nicht lesbar.'}</Text>
          )}
          <Box flexDirection="row" gap={1} flexWrap="wrap">
            {emp && emp.fehlend.length > 0 && !laeuft && (
              <Button
                key="empfohlen"
                label={`▶ ${emp.fehlend.length === 1 ? emp.fehlend[0] : `${emp.fehlend.length} passende`} starten`}
                onPress={() => starteLauf($, 'empfohlen')}
              />
            )}
            <Button key="auto" label="Tests auto" onPress={() => starteLauf($, 'auto')} />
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
          {s?.tests && s.tests.fehler.length > 0 && (
            <Text color="error" wrap="wrap">
              rot: {s.tests.fehler.join(', ')}
            </Text>
          )}
          {s?.nodeLauf && (
            <Text dimColor>
              Node-Lauf {uhr(Date.parse(s.nodeLauf.zeit))}:{' '}
              {s.nodeLauf.erfolgreich ? 'ok' : 'fehlgeschlagen'}, {s.nodeLauf.bestanden} bestanden
              {s.nodeLauf.fehlgeschlagen ? `, ${s.nodeLauf.fehlgeschlagen} rot` : ''}
            </Text>
          )}
        </Box>

        <Box flexDirection="column">
          <Text bold>Belegung</Text>
          {b.fehler && <Text color="error">{b.fehler}</Text>}
          {aktive.length === 0 && !b.fehler && <Text dimColor>Keine aktive Instanz eingetragen.</Text>}
          {aktive.map(instanzZeilen)}
          {ruhende.length > 0 && (
            <Box flexDirection="column">
              <Button
                key="ruhende"
                label={zeigeRuhende ? `${ruhende.length} ruhende ausblenden` : `${ruhende.length} ruhende zeigen`}
                onPress={() => update($, ruhendeOffen, v => !v)}
              />
              {zeigeRuhende && ruhende.map(instanzZeilen)}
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
