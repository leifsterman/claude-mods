import { atom, read, update } from 'claude-code'
import type { EngineInterface as Engine, Register } from 'claude-code'

import type { Belegung, Instanz, Pflicht, Prueflauf, Schritt } from '../types'
import { pruefRingSvg } from './grafik'

// Prüflauf: zeigt live, welche Pflichtprüfung der Prüfzentrale-Runner
// (werkzeuge/pruefzentrale-runner.mjs) gerade ausführt, samt Ausgabe.
// Der Runner kann in jedem Worktree laufen; gefunden wird er über runner.lock.

export const PRUEF_PANE = 'leifplanner-prueflauf'
export const PRUEF_TITEL = 'Prüflauf'
const BERICHTE = 'werkzeuge/berichte/pruefzentrale'
const LOG_FENSTER = 24_000
// Ohne neue Ausgabe so lange gilt ein lebender Runner als „hängt vielleicht“.
export const STILL_MS = 10 * 60_000
const FEHLER_ZEILE = /^\s*(✘|✖|not ok|FAIL|Error:|Test timeout)/

export const prueflauf = atom(
  { plugin: 'leifplanner-cockpit', key: 'prueflauf' } as const,
  null,
  { shape: 'prueflauf-3' },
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

// Fehlerzeilen aus der Live-Ausgabe, neueste zuletzt.
export function fehlerAus(zeilen: string[], max = 3): string[] {
  return zeilen.filter(z => FEHLER_ZEILE.test(z)).map(z => z.trim()).slice(-max)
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

// Übliche Dauer je Prüfung: Median der letzten 5 vollen Läufe (Schnellmodus
// mit einzelnem Projekt zählt nicht, der ist kürzer).
export function ueblicheDauern(text: string): Record<string, number> {
  const je = new Map<string, number[]>()
  for (const z of text.split(/\r?\n/)) {
    if (!z.trim()) continue
    try {
      const o = JSON.parse(z) as { werkzeug?: string; dauer_ms?: number; projekt?: string; status?: string }
      if (!o.werkzeug || o.projekt || typeof o.dauer_ms !== 'number' || o.dauer_ms <= 0) continue
      if (o.status === 'offen') continue
      const l = je.get(o.werkzeug) ?? []
      l.push(o.dauer_ms)
      je.set(o.werkzeug, l)
    } catch {
      /* kaputte Zeile */
    }
  }
  const aus: Record<string, number> = {}
  for (const [w, l] of je) {
    const letzte = l.slice(-5).sort((a, b) => a - b)
    aus[w] = letzte[Math.floor(letzte.length / 2)] ?? 0
  }
  return aus
}

// Wie weit ist die laufende Prüfung, gemessen an ihrer üblichen Dauer?
export function laufEinschaetzung(vergangen: number, ueblich: number | undefined) {
  if (!ueblich || ueblich <= 0) return { anteil: 0, rest: 0, lang: false, bekannt: false }
  return {
    anteil: Math.min(1, vergangen / ueblich),
    rest: Math.max(0, ueblich - vergangen),
    lang: vergangen > ueblich * 1.5 + 60_000,
    bekannt: true,
  }
}

const pfadNorm = (a: string) => a.replaceAll('\\', '/').toLowerCase().replace(/\/+$/, '')
const pfadGleich = (a?: string, b?: string) => !!a && !!b && pfadNorm(a) === pfadNorm(b)

export function kurzerChatName(i: Instanz, max = 34): string {
  const roh = (i.titel || i.thema || `${i.ki ?? 'KI'} ${i.id.slice(0, 8)}`).replace(/^leifplanner\s+/i, '')
  return roh.length > max ? `${roh.slice(0, max - 1).trimEnd()}…` : roh
}

// Welcher Chat hat den Lauf gestartet? Sicher über die Kennung in runner.lock,
// sonst (ältere Locks) geschätzt über Ordner und KI der aktiven Chats.
export type Laeufer = { name: string; sicher: boolean; eigen: boolean }
export function laeuferVon(
  p: Pick<Prueflauf, 'instanz' | 'chat' | 'agent' | 'ordner'>,
  instanzen: Instanz[],
  eigeneId: string,
): Laeufer | null {
  if (p.instanz || p.chat) {
    const eigen = !!p.instanz && p.instanz === eigeneId
    const i = instanzen.find(x => (!!p.instanz && x.id === p.instanz) || (!!p.chat && x.chatId === p.chat))
    if (i) return { name: kurzerChatName(i), sicher: true, eigen }
    return { name: eigen ? 'dieser Chat' : `${p.agent || 'KI'}, nicht angemeldet`, sicher: true, eigen }
  }
  const passend = instanzen.filter(
    x => x.zustand !== 'ruht' && pfadGleich(x.ordner, p.ordner) && (!p.agent || !x.ki || x.ki === p.agent),
  )
  const erster = passend[0]
  if (passend.length === 1 && erster) return { name: kurzerChatName(erster), sicher: false, eigen: erster.id === eigeneId }
  if (passend.length > 1) return { name: `einer von ${passend.length} Chats`, sicher: false, eigen: false }
  return p.agent ? { name: p.agent, sicher: false, eigen: false } : null
}

// ---------- Wirkung ----------

const katalogCache = new Map<string, Pflicht[]>()
let ordner = ''
let suche = 0
let logGroesse = 0
let logId = ''
let logZeit = 0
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

// Lebt der Prozess aus runner.lock noch? Ergebnis 30 s je PID gemerkt.
const lebtCache = new Map<number, { lebt: boolean; zeit: number }>()
async function prozessLebt($: Engine, pid: number | undefined, t: number): Promise<boolean> {
  if (!pid || !Number.isInteger(pid) || pid <= 0) return true
  const da = lebtCache.get(pid)
  if (da && t - da.zeit < 30_000) return da.lebt
  const r = await $.process
    .run(
      ['node', '-e', `try{process.kill(${pid},0)}catch(e){process.exit(e.code==='EPERM'?0:1)}`],
      { timeoutMs: 10000 },
    )
    .catch(() => null)
  const lebt = r === null ? true : r.exitCode === 0
  lebtCache.set(pid, { lebt, zeit: t })
  return lebt
}

type Lock = { werkzeug?: string; start?: string; pid?: number; agent?: string; instanz?: string; chat?: string }

// nutzung.jsonl: höchstens alle 5 Minuten und nur das Ende lesen.
let ueblichOrdner = ''
let ueblichZeit = 0
let ueblichWerte: Record<string, number> = {}
async function ueblichVon($: Engine, wurzel: string, t: number): Promise<Record<string, number>> {
  if (ueblichOrdner === wurzel && t - ueblichZeit < 300_000) return ueblichWerte
  const pfad = `${wurzel}/${BERICHTE}/nutzung.jsonl`
  const st = await $.fs.stat(pfad).catch(() => null)
  let text = ''
  if (st) {
    const offset = Math.max(0, st.size - 64_000)
    text = await $.fs.read(pfad, { offset, length: st.size - offset }).catch(() => '')
  }
  ueblichWerte = ueblicheDauern(text)
  ueblichOrdner = wurzel
  ueblichZeit = t
  return ueblichWerte
}

async function lockVon($: Engine, wurzel: string) {
  try {
    return JSON.parse(await $.fs.read(`${wurzel}/${BERICHTE}/runner.lock`)) as Lock
  } catch {
    return null
  }
}

// Sucht unter allen Worktrees den mit laufendem Runner. Die Worktree-Liste
// wird höchstens alle 2 Minuten neu gelesen; dazwischen nur runner.lock.
let worktrees: string[] = []
let worktreesZeit = 0
async function suchen($: Engine, jetzt: number): Promise<void> {
  if (!worktrees.length || jetzt - worktreesZeit > 120_000) {
    const r = await $.process.run(['git', 'worktree', 'list', '--porcelain'], { timeoutMs: 15000 }).catch(() => null)
    if (r) {
      worktrees = worktreesAus(r.stdout)
      worktreesZeit = jetzt
    }
  }
  const kandidaten = worktrees
  let bester = ''
  let besterStart = -1
  const t = await $.clock.now()
  for (const w of kandidaten) {
    const lock = await lockVon($, w)
    const start = Date.parse(lock?.start ?? '') || 0
    // Lebende Runner vor verwaisten Sperren alter Abstürze.
    const wert = lock ? start + ((await prozessLebt($, lock.pid, t)) ? 1e15 : 0) : -1
    if (lock && wert > besterStart) {
      bester = w
      besterStart = wert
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
  if (id !== logId || st.size !== logGroesse) logZeit = st.mtimeMs || 0
  if (id === logId && st.size === logGroesse) return null
  const offset = Math.max(0, st.size - LOG_FENSTER)
  const text = await $.fs.read(pfad, { offset, length: st.size - offset }).catch(() => '')
  logId = id
  logGroesse = st.size
  return logZeilen(text)
}

// Belegung der Chats; geschrieben vom Cockpit, gelesen auch vom Prüflauf.
// Gleiche Quelle wie in register.tsx; hier nur gelesen.
const belegung = atom(
  { plugin: 'leifplanner-cockpit', key: 'belegung' } as const,
  { instanzen: [], nachrichten: [] } as Belegung,
  { shape: 'belegung-1' },
)

export async function laeuferLesen($: Engine, p: Prueflauf): Promise<Laeufer | null> {
  let eigene = ''
  try {
    eigene = await $.session.id()
  } catch {
    /* ohne Kennung: kein „dein Lauf“ */
  }
  return laeuferVon(p, (await read($, belegung)).instanzen, eigene)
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
    const lockRoh = await lockVon($, ordner)
    const verwaist = lockRoh !== null && !(await prozessLebt($, lockRoh.pid, t))
    const lock = verwaist ? null : lockRoh
    const vorherKurz = await read($, prueflauf)
    // Kein Runner, nichts Neues: Berichte und Katalog nicht erneut lesen.
    if (
      !lock &&
      !auftrag.erzwingen &&
      vorherKurz &&
      !vorherKurz.aktiv &&
      vorherKurz.ordner === ordner &&
      vorherKurz.verwaist === verwaist
    )
      return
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
    const abgebrochen = verwaist ? (lockRoh?.werkzeug ?? '') : ''
    const aktuell = laufend ? berichte.get(laufend) : undefined
    const vorher = await read($, prueflauf)
    const stand = aktuell?.stand || (vorher?.ordner === ordner ? vorher.stand : '') || ''
    const schritte = pflicht.map(p => {
      const sch = schrittAus(p, berichte.get(p.id) ?? null, stand, laufend)
      return p.id === abgebrochen && sch.status !== 'bestanden' ? { ...sch, status: 'abgebrochen' as const } : sch
    })
    // Live-Ausgabe: laufende Prüfung, sonst die zuletzt beendete.
    const zuletzt = [...schritte].filter(s => s.lauf).sort((a, b) => (b.ende ?? 0) - (a.ende ?? 0))
    const quelle =
      aktuell?.id || (abgebrochen ? berichte.get(abgebrochen)?.id : '') || zuletzt[0]?.lauf || ''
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
      rot[s.id] = logZeilen(text, 2000).filter(z => FEHLER_ZEILE.test(z)).slice(0, 4)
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
      verwaist,
      abgebrochen,
      lockStart: Date.parse(lockRoh?.start ?? '') || 0,
      logZeit,
      agent: (verwaist ? lockRoh?.agent : lock?.agent) ?? '',
      instanz: (verwaist ? lockRoh?.instanz : lock?.instanz) ?? '',
      chat: (verwaist ? lockRoh?.chat : lock?.chat) ?? '',
      ueblich: await ueblichVon($, ordner, t),
    }
    await update($, prueflauf, () => neu)
    const f = fortschritt(schritte)
    if (vorher?.aktiv && verwaist) $.ui.status(undefined)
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
  abgebrochen: ['⊘', 'error'],
}

export function datumKurz(ms: number | string): string {
  if (typeof ms === 'string') ms = Date.parse(ms) || 0
  if (!ms) return '?'
  const d = new Date(ms)
  const zwei = (n: number) => String(n).padStart(2, '0')
  return `${zwei(d.getDate())}.${zwei(d.getMonth() + 1)}. ${zwei(d.getHours())}:${zwei(d.getMinutes())}`
}

export const registerPrueflauf: Register = on => {
  on('command.run', { command: 'prueflauf' }, async $ => {
    await $.ui.open({ id: PRUEF_PANE, title: PRUEF_TITEL })
    await prueflaufAktualisieren($, { suche: true, erzwingen: true })
    const p = await read($, prueflauf)
    return { text: p?.aktiv ? `Prüflauf in ${p.ordner}` : 'Kein laufender Prüflauf gefunden; zeige den letzten Stand.' }
  }).catch((_$, _e, next) => ({ text: `leifplanner-cockpit: ${next.error.message ?? next.error.kind}` }))

  on('ui.render', { component: 'Pane', requestId: PRUEF_PANE }, async ($, e) => {
    const elemente = $.ui.resolve(e)
    const { Box, Button, Text } = elemente
    const Svg = e.surface !== 'terminal' && 'Svg' in elemente ? elemente.Svg : null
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
    const still = p.aktiv && p.logZeit > 0 && jetzt - p.logZeit > STILL_MS
    const neueFehler = fehlerAus(p.log)
    const gesamtDauer = p.schritte.reduce((n, s) => n + (s.dauerMs ?? 0), 0)
    const kopf = p.verwaist
      ? '🧪 Prüflauf abgebrochen'
      : p.aktiv
        ? still
          ? '🧪 Prüflauf läuft, still'
          : '🧪 Prüflauf läuft'
        : f.rot
          ? '🧪 Prüflauf beendet, rot'
          : '🧪 Prüflauf'
    const rahmen = p.verwaist || f.rot ? 'error' : p.aktiv ? 'warning' : 'success'
    const wer = p.aktiv || p.verwaist ? await laeuferLesen($, p) : null
    const vergangen = laufendSchritt ? jetzt - (p.laufStart || laufendSchritt.start || jetzt) : 0
    const schaetzung = laufEinschaetzung(vergangen, laufendSchritt ? p.ueblich?.[laufendSchritt.id] : undefined)

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column" borderStyle="round" borderColor={rahmen} paddingX={1}>
          <Box flexDirection="row" justifyContent="space-between">
            <Text bold color={p.verwaist ? 'error' : undefined}>{kopf}</Text>
            <Text dimColor>{kurzOrdner}</Text>
          </Box>
          <Text>
            <Text color={f.rot || p.verwaist ? 'error' : 'success'}>{balken(f.gesamt ? f.fertig / f.gesamt : 0)}</Text>
            <Text bold> {f.fertig}/{f.gesamt}</Text>
            {f.rot > 0 && <Text color="error"> · {f.rot} rot</Text>}
            {gesamtDauer > 0 && <Text dimColor> · {dauerText(gesamtDauer)} gesamt</Text>}
          </Text>
          {p.verwaist ? (
            <Box flexDirection="column">
              <Text color="error">
                ⊘ {p.abgebrochen || 'Prüfung'} lief, als der Runner endete (Start {datumKurz(p.lockStart)}).
              </Text>
              <Text dimColor>Kein Prozess mehr da. Der nächste Prüflauf räumt runner.lock selbst auf.</Text>
            </Box>
          ) : laufendSchritt ? (
            <Box flexDirection="column">
              <Text color="warning">
                ▶ {laufendSchritt.titel} · {dauerText(vergangen)}
                {schaetzung.bekannt && <Text dimColor> von üblich ~{dauerText(vergangen + schaetzung.rest)}</Text>}
              </Text>
              {schaetzung.lang && (
                <Text color="warning">⏱ Läuft deutlich länger als sonst.</Text>
              )}
            </Box>
          ) : (
            <Text dimColor>{p.aktiv ? 'Runner aktiv …' : 'Kein Runner aktiv.'}</Text>
          )}
          {wer && (
            <Text>
              <Text dimColor>{p.verwaist ? 'Gestartet von ' : 'Prüft gerade: '}</Text>
              <Text bold={wer.eigen} color={wer.eigen ? 'success' : undefined}>
                {wer.eigen ? `${wer.name} (dieser Chat)` : wer.name}
              </Text>
              {!wer.sicher && <Text dimColor> (geschätzt)</Text>}
            </Text>
          )}
          {still && (
            <Text color="warning">
              ⏸ Seit {dauerText(jetzt - p.logZeit)} keine neue Ausgabe. Hängt die Prüfung?
            </Text>
          )}
          {neueFehler.length > 0 && (
            <Box flexDirection="column">
              <Text color="error" bold>
                {neueFehler.length} Fehler in der Ausgabe{p.aktiv ? ' bisher' : ''}
              </Text>
              {neueFehler.map(z => (
                <Text color="error" wrap="truncate-end">
                  {'  '}
                  {z}
                </Text>
              ))}
            </Box>
          )}
        </Box>

        {Svg && p.schritte.length > 0 && (
          <Svg
            source={pruefRingSvg(
              p.schritte,
              `${f.fertig}/${f.gesamt}`,
              laufendSchritt
                ? `${laufendSchritt.id}${schaetzung.bekannt ? ` · noch ~${dauerText(schaetzung.rest)}` : ''}`
                : p.verwaist
                  ? 'abgebrochen'
                  : f.rot
                    ? `${f.rot} rot`
                    : 'alles grün',
              schaetzung.anteil,
            )}
            alt={`Prüflauf: ${f.fertig} von ${f.gesamt} Pflichtprüfungen fertig${f.rot ? `, ${f.rot} rot` : ''}${laufendSchritt ? `, läuft: ${laufendSchritt.titel}` : ''}`}
          />
        )}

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
                      : s.status === 'abgebrochen'
                        ? 'abgebrochen'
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
            {p.aktiv ? 'Live-Ausgabe' : 'Letzte Ausgabe'}
            {laufendSchritt ? `: ${laufendSchritt.id}` : p.abgebrochen ? `: ${p.abgebrochen}` : ''}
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
