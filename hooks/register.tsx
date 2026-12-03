import { atom, read, update } from 'claude-code'
import type { EngineInterface as Engine, Register } from 'claude-code'

import type { Belegung, Instanz, Lauf, Nachricht, NodeLauf, Stand, TestStand } from '../types'
import { beurteilen } from './waechter'
import {
  balken,
  dauerText,
  fortschritt,
  PRUEF_PANE,
  PRUEF_TITEL,
  prueflaufAktualisieren,
  registerPrueflauf,
} from './prueflauf'

// Leifplanner-Cockpit: eine Mod für Git, Testzentrale, Belegung (welche
// KI-Instanz woran arbeitet) und den Git-Wächter. Aktiv nur in einem Ordner
// mit werkzeuge/testzentrale.mjs; der Wächter gilt überall.

const PANE = 'leifplanner-cockpit'
const TITEL = 'Leifplanner-Cockpit'

const stand = atom({ plugin: 'leifplanner-cockpit', key: 'stand' } as const, null, {
  shape: 'stand-2',
})
const lauf = atom({ plugin: 'leifplanner-cockpit', key: 'lauf' } as const, null, {
  shape: 'lauf-1',
})
const belegung = atom(
  { plugin: 'leifplanner-cockpit', key: 'belegung' } as const,
  { instanzen: [], nachrichten: [] } as Belegung,
  { shape: 'belegung-1' },
)
// Derselbe Zustand wie in prueflauf.tsx (gleiche Referenz und Form).
const prueflauf = atom({ plugin: 'leifplanner-cockpit', key: 'prueflauf' } as const, null, {
  shape: 'prueflauf-1',
})
const bandVersteckt = atom({ plugin: 'leifplanner-cockpit', key: 'bandVersteckt' } as const, false)
const letzteAenderung = atom(
  { plugin: 'leifplanner-cockpit', key: 'letzteAenderung' } as const,
  0,
)

const LAEUFE: Record<string, { titel: string; argv: string[] }> = {
  auto: { titel: 'Testzentrale auto', argv: ['node', 'werkzeuge/testzentrale.mjs', 'auto'] },
  schnell: {
    titel: 'Testzentrale schnell',
    argv: ['node', 'werkzeuge/testzentrale.mjs', 'auto', '--schnell'],
  },
  node: {
    titel: 'Node-Tests (geändert)',
    argv: ['node', 'werkzeuge/pruefen.mjs', '--geaendert'],
  },
  css: { titel: 'CSS-Lint', argv: ['node', 'werkzeuge/css-design-pruefen.mjs'] },
}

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
    const [git, tz, nl] = await Promise.all([
      $.process
        .run(['git', 'status', '--porcelain=v1', '-b'], { timeoutMs: 20000 })
        .catch(() => null),
      $.process
        .run(['node', 'werkzeuge/testzentrale.mjs', 'status', '--json'], { timeoutMs: 30000 })
        .catch(() => null),
      $.fs.read('werkzeuge/berichte/letzter-lauf.json').catch(() => null),
      belegungHolen($),
    ])
    const neu: Stand = {
      zeit: await $.clock.now(),
      ...gitAuswerten(git?.stdout ?? ''),
      tests: tz ? testzentraleAuswerten(tz.stdout) : null,
      nodeLauf: typeof nl === 'string' ? nodeLaufAuswerten(nl) : null,
      problem: git === null ? 'git status nicht lesbar' : '',
    }
    await update($, stand, () => neu)
    const rot = neu.tests?.fehlgeschlagen ?? 0
    $.ui.status(`🧪 ${rot > 0 ? `${rot} rot` : 'ok'} · ${neu.geaendert} geändert`)
  } finally {
    ermittelt = false
  }
}

async function starteLauf($: Engine, art: string): Promise<string> {
  const def = LAEUFE[art]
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
    await update($, bandVersteckt, () => false)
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
        ['tests', 'Testlauf im Hintergrund starten (auto|schnell|node|css)'],
        ['prueflauf', 'Zeigt live, welche Release-Prüfung gerade läuft, mit Ausgabe'],
      ] as const) {
        await $.command.register({ name, description }).catch(() => undefined)
      }
      void $.ui.open({ id: PANE, title: TITEL })
      void aktualisieren($)
      $.clock.every(15000, () => void belegungHolen($))
      // Prüflauf: alle 2 s, solange ein Runner läuft; sonst alle 20 s suchen.
      let takt = 0
      $.clock.every(2000, () => {
        takt += 1
        void read($, prueflauf).then(async p => {
          const warAktiv = p?.aktiv === true
          if (warAktiv || takt % 10 === 0) await prueflaufAktualisieren($, !warAktiv)
          const jetzt = await read($, prueflauf)
          if (!warAktiv && jetzt?.aktiv) await $.ui.open({ id: PRUEF_PANE, title: PRUEF_TITEL })
          if (warAktiv && jetzt && !jetzt.aktiv) {
            const f = fortschritt(jetzt.schritte)
            $.ui.toast(`Prüflauf beendet: ${f.fertig}/${f.gesamt}${f.rot ? `, ${f.rot} rot` : ', alles grün'}`)
            $.ui.status(undefined)
          }
        })
      })
      void prueflaufAktualisieren($, true)
    }
    return started
  })

  on('command.run', { command: 'cockpit' }, async $ => {
    await $.ui.open({ id: PANE, title: TITEL })
    void aktualisieren($)
    return { text: 'Cockpit geöffnet.' }
  })

  on('command.run', { command: 'belegung' }, async $ => {
    await belegungHolen($)
    await $.ui.open({ id: PANE, title: TITEL })
    return { text: 'Belegung im Cockpit geöffnet.' }
  })

  on('command.run', { command: 'tests' }, async ($, e) => {
    const art = String(e.args ?? '').trim() || 'auto'
    return { text: await starteLauf($, art) }
  })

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
      const dauerJetzt = (await $.clock.now()) - pl.laufStart
      return (
        <PBox flexDirection="row" gap={1}>
          <PText color={f.rot ? 'error' : 'warning'}>
            🧪 {balken(f.gesamt ? f.fertig / f.gesamt : 0, 12)} {f.fertig}/{f.gesamt}
            {f.rot ? ` · ${f.rot} rot` : ''} · {pl.laufend} {dauerText(dauerJetzt)}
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
    if ((liste.length === 0 && !laeuft) || (await read($, bandVersteckt))) return next(e)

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
          <Button key="tests" label="Tests starten" onPress={() => starteLauf($, 'auto')} />
        )}
        <Button
          key="aus"
          label="Ausblenden"
          onPress={() => update($, bandVersteckt, () => true)}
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
    const liste = hinweise(s, await read($, letzteAenderung), l, b)
    const laeuft = l !== null && l.ende === 0
    const jetzt = await $.clock.now()
    const doppelt = doppelte(b.instanzen)

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1} flexWrap="wrap">
          <Button key="neu" label="Aktualisieren" onPress={() => aktualisieren($)} />
          <Button key="auto" label="Tests auto" onPress={() => starteLauf($, 'auto')} />
          <Button key="schnell" label="Schnell" onPress={() => starteLauf($, 'schnell')} />
          <Button key="node" label="Node geändert" onPress={() => starteLauf($, 'node')} />
          <Button key="css" label="CSS-Lint" onPress={() => starteLauf($, 'css')} />
        </Box>

        {l && (
          <Box flexDirection="column">
            <Text bold>Lauf</Text>
            <Text color={laeuft ? 'warning' : l.code === 0 ? 'success' : 'error'}>
              {l.art} ·{' '}
              {laeuft
                ? `läuft ${dauer(jetzt - l.start)}`
                : `${l.code === 0 ? 'bestanden' : `fehlgeschlagen (${l.code ?? '?'})`} um ${uhr(l.ende)}`}
            </Text>
            <Text dimColor wrap="truncate-end">
              {l.zeile}
            </Text>
          </Box>
        )}

        {liste.length > 0 && (
          <Box flexDirection="column">
            <Text bold>Hinweise</Text>
            {liste.map(hinweis => (
              <Text color="warning">• {hinweis}</Text>
            ))}
          </Box>
        )}

        {s === null ? (
          <Text dimColor>Lese Stand …</Text>
        ) : (
          <Box flexDirection="column" gap={1}>
            <Box flexDirection="column">
              <Text bold>Git</Text>
              <Text>
                {s.branch}
                {s.vorausHinter ? ` · ${s.vorausHinter}` : ''}
              </Text>
              <Text dimColor>
                {s.geaendert} geänderte Dateien, {s.anwendung.length} in anwendung/
              </Text>
              {s.problem !== '' && <Text color="error">{s.problem}</Text>}
            </Box>

            <Box flexDirection="column">
              <Text bold>Testzentrale</Text>
              {s.tests ? (
                <Text>
                  <Text color="success">✓ {s.tests.bestanden}</Text>
                  {'  '}
                  <Text color={s.tests.fehlgeschlagen > 0 ? 'error' : 'subtle'}>
                    ✗ {s.tests.fehlgeschlagen}
                  </Text>
                  <Text dimColor>
                    {'  '}veraltet {s.tests.veraltet} · offen {s.tests.offen}
                  </Text>
                </Text>
              ) : (
                <Text dimColor>Status nicht lesbar.</Text>
              )}
              {s.tests && s.tests.fehler.length > 0 && (
                <Text color="error" wrap="wrap">
                  rot: {s.tests.fehler.join(', ')}
                </Text>
              )}
              {s.nodeLauf && (
                <Text dimColor>
                  Node-Lauf {uhr(Date.parse(s.nodeLauf.zeit))}:{' '}
                  {s.nodeLauf.erfolgreich ? 'ok' : 'fehlgeschlagen'}, {s.nodeLauf.bestanden}{' '}
                  bestanden, {s.nodeLauf.fehlgeschlagen} rot
                </Text>
              )}
            </Box>
          </Box>
        )}

        <Box flexDirection="column">
          <Text bold>Belegung</Text>
          {b.fehler && <Text color="error">{b.fehler}</Text>}
          {b.instanzen.length === 0 && !b.fehler && (
            <Text dimColor>Keine aktive Instanz eingetragen.</Text>
          )}
          {b.instanzen.map(i => (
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
              {(i.dateien ?? []).slice(-6).map(d => (
                <Text color={doppelt.has(d) ? 'error' : undefined} dimColor={!doppelt.has(d)}>
                  {doppelt.has(d) ? '⚠ ' : '  '}
                  {d}
                </Text>
              ))}
              {(i.dateien?.length ?? 0) > 6 && (
                <Text dimColor> … {(i.dateien?.length ?? 0) - 6} weitere</Text>
              )}
            </Box>
          ))}
        </Box>

        {b.nachrichten.length > 0 && (
          <Box flexDirection="column">
            <Text bold>Nachrichten zwischen Chats</Text>
            {b.nachrichten.map(n => (
              <Text dimColor wrap="wrap">
                {n.zeit.slice(11, 16)} {n.vonName ?? n.von} → {n.anName ?? n.an} ({n.art}
                {n.zugestellt ? ', zugestellt' : ''}){n.text ? `: ${n.text.slice(0, 70)}` : ''}
              </Text>
            ))}
          </Box>
        )}

        {s !== null && <Text dimColor>Stand {uhr(s.zeit)}</Text>}
      </Box>
    )
  })
}
