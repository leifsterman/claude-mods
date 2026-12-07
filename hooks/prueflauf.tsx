import { atom, read, update } from 'claude-code'
import type { EngineInterface as Engine, Register } from 'claude-code'

import type { Pflicht, Prueflauf, Schritt } from '../types'

// Prüflauf: zeigt live, welche Pflichtprüfung der Prüfzentrale-Runner
// (werkzeuge/pruefzentrale-runner.mjs) gerade ausführt, samt Ausgabe.
// Der Runner kann in jedem Worktree laufen; gefunden wird er über runner.lock.

export const PRUEF_PANE = 'leifplanner-prueflauf'
export const PRUEF_TITEL = 'Prüflauf'
const BERICHTE = 'werkzeuge/berichte/pruefzentrale'
const LOG_FENSTER = 24_000

export const prueflauf = atom(
  { plugin: 'leifplanner-cockpit', key: 'prueflauf' } as const,
  null,
  { shape: 'prueflauf-1' },
)

// ---------- reine Auswertung ----------

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g
export function logZeilen(text: string, max = 40): string[] {
  return text
    .replace(ANSI, '')
    .split(/\r?\n|\r/)
    .map(z => z.replace(/\s+$/, ''))
    .filter(z => z.length > 0)
    .slice(-max)
}

export const dateiName = (id: string) => `${id.replaceAll(':', '__')}.json`

type Bericht = {
  id?: string
  werkzeug?: string
  stand?: string
  status?: string
  start?: string
  ende?: string
  exit_code?: number | null
  tests?: { gesamt?: number; bestanden?: number; fehler?: number } | null
}

// Ein Schritt gilt für DIESEN Lauf nur mit demselben Quellstand wie die
// laufende Prüfung; ältere Berichte sind „veraltet“ (wie im Gate).
export function schrittAus(p: Pflicht, b: Bericht | null, stand: string, laufend: string): Schritt {
  const basis = { id: p.id, titel: p.titel, art: p.art }
  if (p.id === laufend) return { ...basis, status: 'laeuft', start: Date.parse(b?.start ?? '') || 0 }
  if (!p.ausfuehrbar) return { ...basis, status: 'manuell' }
  if (!b || !b.status) return { ...basis, status: 'offen' }
  if (stand && b.stand && b.stand !== stand) return { ...basis, status: 'veraltet' }
  const start = Date.parse(b.start ?? '') || 0
  const ende = Date.parse(b.ende ?? '') || 0
  const t = b.tests
  return {
    ...basis,
    status: b.status === 'bestanden' ? 'bestanden' : b.status === 'offen' ? 'offen' : b.status === 'teilweise' ? 'teilweise' : 'fehlgeschlagen',
    dauerMs: start && ende ? ende - start : 0,
    ende,
    tests: t && typeof t.gesamt === 'number' ? `${t.bestanden ?? 0}/${t.gesamt}${t.fehler ? `, ${t.fehler} rot` : ''}` : '',
    lauf: b.id ?? '',
  }
}

export function fortschritt(schritte: Schritt[]) {
  const automatisch = schritte.filter(s => s.status !== 'manuell')
  const fertig = automatisch.filter(s => ['bestanden', 'fehlgeschlagen', 'teilweise'].includes(s.status))
  const rot = automatisch.filter(s => s.status === 'fehlgeschlagen' || s.status === 'teilweise')
  return { fertig: fertig.length, gesamt: automatisch.length, rot: rot.length }
}

export function balken(anteil: number, breite = 24): string {
  const voll = Math.round(Math.max(0, Math.min(1, anteil)) * breite)
  return '█'.repeat(voll) + '░'.repeat(breite - voll)
}

export function dauerText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(s / 60)
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h` : `${m}:${String(s % 60).padStart(2, '0')}`
}

export function worktreesAus(text: string): string[] {
  return text
    .split(/\r?\n/)
    .filter(z => z.startsWith('worktree '))
    .map(z => z.slice(9).trim())
}

// ---------- Wirkung ----------

const katalogCache = new Map<string, Pflicht[]>()
let ordner = ''
let suche = 0
let logGroesse = 0
let logId = ''
let beschaeftigt = false

async function katalogVon($: Engine, wurzel: string): Promise<Pflicht[]> {
  const da = katalogCache.get(wurzel)
  if (da) return da
  const r = await $.process
    .run(['node', `${$.plugin.root}/skripte/katalog.mjs`, wurzel, 'android'], { timeoutMs: 20000 })
    .catch(() => null)
  let liste: Pflicht[] = []
  try {
    liste = r && r.exitCode === 0 ? (JSON.parse(r.stdout) as Pflicht[]) : []
  } catch {
    liste = []
  }
  if (liste.length) katalogCache.set(wurzel, liste)
  return liste
}

async function lockVon($: Engine, wurzel: string) {
  try {
    return JSON.parse(await $.fs.read(`${wurzel}/${BERICHTE}/runner.lock`)) as { werkzeug?: string; start?: string; pid?: number }
  } catch {
    return null
  }
}

// Sucht unter allen Worktrees den mit laufendem Runner. Die Worktree-Liste
// wird höchstens alle 2 Minuten neu gelesen; dazwischen nur runner.lock.
let worktrees: string[] = []
let worktreesZeit = 0
async function suchen($: Engine, t: number): Promise<void> {
  if (!worktrees.length || t - worktreesZeit > 120_000) {
    const r = await $.process.run(['git', 'worktree', 'list', '--porcelain'], { timeoutMs: 15000 }).catch(() => null)
    if (r) {
      worktrees = worktreesAus(r.stdout)
      worktreesZeit = t
    }
  }
  const kandidaten = worktrees
  let bester = ''
  let besterStart = -1
  for (const w of kandidaten) {
    const lock = await lockVon($, w)
    const start = Date.parse(lock?.start ?? '') || 0
    if (lock && start > besterStart) {
      bester = w
      besterStart = start
    }
  }
  if (bester && bester !== ordner) {
    ordner = bester
    logId = ''
    logGroesse = 0
  }
}

async function logLesen($: Engine, id: string): Promise<string[] | null> {
  const pfad = `${ordner}/${BERICHTE}/${id}.log`
  const st = await $.fs.stat(pfad).catch(() => null)
  if (!st) return null
  if (id === logId && st.size === logGroesse) return null
  const offset = Math.max(0, st.size - LOG_FENSTER)
  const text = await $.fs.read(pfad, { offset, length: st.size - offset }).catch(() => '')
  logId = id
  logGroesse = st.size
  return logZeilen(text)
}

export type Auftrag = { suche?: boolean; erzwingen?: boolean }

export async function prueflaufAktualisieren($: Engine, auftrag: Auftrag = {}): Promise<void> {
  if (beschaeftigt) return
  beschaeftigt = true
  try {
    const t = await $.clock.now()
    if (auftrag.suche || auftrag.erzwingen || !ordner || t - suche > 20000) {
      suche = t
      if (auftrag.erzwingen) worktreesZeit = 0
      await suchen($, t)
    }
    if (!ordner) return
    const lock = await lockVon($, ordner)
    const vorherKurz = await read($, prueflauf)
    // Kein Runner, nichts Neues: Berichte und Katalog nicht erneut lesen.
    if (!lock && !auftrag.erzwingen && vorherKurz && !vorherKurz.aktiv && vorherKurz.ordner === ordner) return
    const pflicht = await katalogVon($, ordner)
    const berichte = new Map<string, Bericht>()
    await Promise.all(
      pflicht.map(async p => {
        try {
          berichte.set(p.id, JSON.parse(await $.fs.read(`${ordner}/${BERICHTE}/${dateiName(p.id)}`)) as Bericht)
        } catch {
          /* noch kein Bericht */
        }
      }),
    )
    const laufend = lock?.werkzeug ?? ''
    const aktuell = laufend ? berichte.get(laufend) : undefined
    const vorher = await read($, prueflauf)
    const stand = aktuell?.stand || (vorher?.ordner === ordner ? vorher.stand : '') || ''
    const schritte = pflicht.map(p => schrittAus(p, berichte.get(p.id) ?? null, stand, laufend))
    // Live-Ausgabe: laufende Prüfung, sonst die zuletzt beendete.
    const zuletzt = [...schritte].filter(s => s.lauf).sort((a, b) => (b.ende ?? 0) - (a.ende ?? 0))
    const quelle = aktuell?.id || zuletzt[0]?.lauf || ''
    const neueZeilen = quelle ? await logLesen($, quelle) : null
    // Rote Zeilen der fehlgeschlagenen Prüfungen (✘ …), höchstens 4 je Prüfung.
    const rot: Record<string, string[]> = {}
    for (const s of schritte.filter(x => (x.status === 'fehlgeschlagen' || x.status === 'teilweise') && x.lauf)) {
      const alt = vorher?.rot?.[s.id]
      if (alt && vorher?.ordner === ordner) {
        rot[s.id] = alt
        continue
      }
      const text = await $.fs.read(`${ordner}/${BERICHTE}/${s.lauf}.log`).catch(() => '')
      rot[s.id] = logZeilen(text, 2000).filter(z => /^\s*(✘|✖|not ok|FAIL|Error:)/.test(z)).slice(0, 4)
    }
    const neu: Prueflauf = {
      ordner,
      stand,
      aktiv: lock !== null,
      laufend,
      laufStart: Date.parse(lock?.start ?? '') || 0,
      schritte,
      logVon: quelle,
      log: neueZeilen ?? (vorher?.ordner === ordner && vorher.logVon === quelle ? vorher.log : []),
      rot,
      geholt: t,
    }
    await update($, prueflauf, () => neu)
    const f = fortschritt(schritte)
    if (neu.aktiv) $.ui.status(`🧪 Prüflauf ${f.fertig}/${f.gesamt}${f.rot ? ` · ${f.rot} rot` : ''} · ${laufend}`)
  } finally {
    beschaeftigt = false
  }
}

// ---------- Darstellung ----------

const ZEICHEN: Record<Schritt['status'], [string, string]> = {
  bestanden: ['✓', 'success'],
  fehlgeschlagen: ['✗', 'error'],
  teilweise: ['◐', 'warning'],
  laeuft: ['▶', 'warning'],
  offen: ['·', 'subtle'],
  veraltet: ['○', 'subtle'],
  manuell: ['✋', 'subtle'],
}

export const registerPrueflauf: Register = on => {
  on('command.run', { command: 'prueflauf' }, async $ => {
    await $.ui.open({ id: PRUEF_PANE, title: PRUEF_TITEL })
    await prueflaufAktualisieren($, { suche: true, erzwingen: true })
    const p = await read($, prueflauf)
    return { text: p?.aktiv ? `Prüflauf in ${p.ordner}` : 'Kein laufender Prüflauf gefunden; zeige den letzten Stand.' }
  }).catch((_$, _e, next) => ({ text: `leifplanner-cockpit: ${next.error.message ?? next.error.kind}` }))

  on('ui.render', { component: 'Pane', requestId: PRUEF_PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const p = await read($, prueflauf)
    const jetzt = await $.clock.now()
    if (!p) {
      return (
        <Box flexDirection="column" gap={1}>
          <Text dimColor>Suche laufende Prüfungen …</Text>
          <Button key="suchen" label="Jetzt suchen" onPress={() => prueflaufAktualisieren($, { suche: true, erzwingen: true })} />
        </Box>
      )
    }
    const f = fortschritt(p.schritte)
    const zeilenPlatz = Math.max(6, (e.viewport?.rows ?? 40) - p.schritte.length - 14)
    const kurzOrdner = p.ordner.split(/[\\/]/).slice(-2).join('/')
    const laufendSchritt = p.schritte.find(s => s.status === 'laeuft')

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column" borderStyle="round" borderColor={p.aktiv ? (f.rot ? 'error' : 'warning') : f.rot ? 'error' : 'success'} paddingX={1}>
          <Box flexDirection="row" justifyContent="space-between">
            <Text bold>{p.aktiv ? '🧪 Prüflauf läuft' : f.rot ? '🧪 Prüflauf beendet, rot' : '🧪 Prüflauf'}</Text>
            <Text dimColor>{kurzOrdner}</Text>
          </Box>
          <Text>
            <Text color={f.rot ? 'error' : 'success'}>{balken(f.gesamt ? f.fertig / f.gesamt : 0)}</Text>
            <Text bold> {f.fertig}/{f.gesamt}</Text>
            {f.rot > 0 && <Text color="error"> · {f.rot} rot</Text>}
          </Text>
          {laufendSchritt ? (
            <Text color="warning">
              ▶ {laufendSchritt.titel} · {dauerText(jetzt - (p.laufStart || laufendSchritt.start || jetzt))}
            </Text>
          ) : (
            <Text dimColor>{p.aktiv ? 'Runner aktiv …' : 'Kein Runner aktiv.'}</Text>
          )}
        </Box>

        <Box flexDirection="column">
          <Text bold>Pflichtprüfungen (android)</Text>
          {p.schritte.map(s => {
            const [zeichen, farbe] = ZEICHEN[s.status]
            const rechts =
              s.status === 'laeuft'
                ? dauerText(jetzt - (p.laufStart || s.start || jetzt))
                : s.dauerMs
                  ? dauerText(s.dauerMs)
                  : s.status === 'veraltet'
                    ? 'alter Stand'
                    : s.status === 'manuell'
                      ? 'manuell'
                      : ''
            return (
              <Box flexDirection="column">
                <Box flexDirection="row" justifyContent="space-between">
                  <Text color={farbe} bold={s.status === 'laeuft'} dimColor={s.status === 'offen' || s.status === 'veraltet'}>
                    {zeichen} {s.titel}
                    {s.tests ? <Text dimColor> ({s.tests})</Text> : ''}
                  </Text>
                  <Text dimColor>{rechts}</Text>
                </Box>
                {(p.rot[s.id] ?? []).map(z => (
                  <Text color="error" dimColor wrap="truncate-end">
                    {'   '}
                    {z.trim()}
                  </Text>
                ))}
              </Box>
            )
          })}
        </Box>

        <Box flexDirection="column" borderStyle="round" borderDimColor paddingX={1}>
          <Text bold>
            Live-Ausgabe{laufendSchritt ? `: ${laufendSchritt.id}` : ''}
          </Text>
          {p.log.length === 0 ? (
            <Text dimColor>Noch keine Ausgabe.</Text>
          ) : (
            p.log.slice(-zeilenPlatz).map(z => (
              <Text
                color={/✘|✖|Error|FAIL|failed/.test(z) ? 'error' : /✔|✓|passed|bestanden/.test(z) ? 'success' : undefined}
                dimColor={!/✘|✖|Error|FAIL|failed|✔|✓|passed|bestanden/.test(z)}
                wrap="truncate-end"
              >
                {z}
              </Text>
            ))
          )}
        </Box>

        <Box flexDirection="row" gap={1}>
          <Button key="neu" label="Aktualisieren" onPress={() => prueflaufAktualisieren($, { suche: true, erzwingen: true })} />
          <Text dimColor>Stand {new Date(p.geholt).toLocaleTimeString('de-DE')}</Text>
        </Box>
      </Box>
    )
  })
}
