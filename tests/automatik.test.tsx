import { expect, test } from 'claude-code/testing'

import { fremdeBearbeitung, kantenAus, verlaufAus } from '../hooks/auswertung'
import { chatKarteSvg, kachelnSvg, pruefRingSvg, verlaufSvg } from '../hooks/grafik'

// Die Laufzeit der Tests kennt setTimeout; die Typen der Mod nicht.
declare const setTimeout: (f: () => void, ms: number) => unknown

const JETZT = Date.parse('2026-12-07T16:00:00.000Z')
const CHATS = [
  { id: 'ich', titel: 'leifplanner 35 - Mods', ordner: 'C:/repo', dateien: ['a.js'], zustand: 'aktiv', zuletzt: '2026-12-07T15:59:00.000Z' },
  { id: 'x', titel: 'leifplanner 34 - KI', ordner: 'C:\\repo\\', dateien: ['b.js', 'a.js'], bereich: ['werkzeuge'], zustand: 'aktiv', zuletzt: '2026-12-07T15:50:00.000Z' },
  { id: 'alt', titel: 'alt', ordner: 'C:/repo', dateien: ['c.js'], zustand: 'aktiv', zuletzt: '2026-12-06T10:00:00.000Z' },
  { id: 'andere', titel: 'anderer Worktree', ordner: 'C:/wt', dateien: ['d.js'], zustand: 'aktiv', zuletzt: '2026-12-07T15:00:00.000Z' },
]

test('fremde Bearbeitung: Datei, Bereich, anderer Ordner, eingeschlafene Chats', () => {
  expect(fremdeBearbeitung('C:/repo/b.js', CHATS, 'ich', JETZT)?.art).toBe('datei')
  expect(fremdeBearbeitung('c:\\repo\\werkzeuge\\neu.mjs', CHATS, 'ich', JETZT)).toMatchObject({ art: 'bereich', chat: 'leifplanner 34 - KI' })
  // Eigene Datei, fremder Worktree und lange ruhender Chat stören nicht.
  expect(fremdeBearbeitung('C:/repo/a.js', [CHATS[0]!], 'ich', JETZT)).toBe(null)
  expect(fremdeBearbeitung('C:/repo/d.js', CHATS, 'ich', JETZT)).toBe(null)
  expect(fremdeBearbeitung('C:/repo/c.js', CHATS, 'ich', JETZT)).toBe(null)
  expect(fremdeBearbeitung('C:/repo/c.js', CHATS, 'ich', JETZT, 48 * 3600_000)?.chatId).toBe('alt')
})

test('Verlauf und Kanten für die Grafik', () => {
  const v = verlaufAus([
    { werkzeug: 'a', status: 'bestanden' },
    { werkzeug: 'b', status: 'fehlgeschlagen' },
    { werkzeug: 'a', status: 'fehlgeschlagen' },
    { werkzeug: 'c', status: 'offen' },
  ])
  expect(v).toEqual([
    { werkzeug: 'a', laeufe: [true, false] },
    { werkzeug: 'b', laeufe: [false] },
  ])
  expect(kantenAus(CHATS)).toEqual([{ von: 'ich', zu: 'x', anzahl: 1, gleicherOrdner: true }])
})

test('SVG-Grafiken sind wohlgeformt und maskieren Text', () => {
  const kacheln = kachelnSvg([
    { name: 'Git', farbe: 'success', wert: '3', text: 'geändert · <main>' },
    { name: 'Tests', farbe: 'error', wert: '2 rot', text: '1 wackelig' },
  ])
  expect(kacheln.startsWith('<svg')).toBe(true)
  expect(kacheln).toContain('&lt;main&gt;')
  expect(kacheln).not.toContain('<main>')
  expect(kacheln).toContain('<animate')
  const ring = pruefRingSvg(
    [
      { id: 'a', titel: 'a', art: 'x', status: 'bestanden' },
      { id: 'b', titel: 'b', art: 'x', status: 'laeuft' },
      { id: 'c', titel: 'c', art: 'x', status: 'fehlgeschlagen' },
    ],
    '1/3',
    'b · noch ~2:00',
    0.5,
  )
  expect(ring.match(/<path /g)?.length).toBe(4)
  expect(ring).toContain('1/3')
  const rein = verlaufSvg([{ werkzeug: 'ui:a', laeufe: [true, false, true] }], ['ui:a'])
  expect(rein.match(/<rect /g)?.length).toBe(3)
  const karte = chatKarteSvg(
    [
      { id: 'ich', name: '35 - Mods', ich: true, prueft: false, aktivVor: 'gerade' },
      { id: 'x', name: '34 - KI', ich: false, prueft: true, aktivVor: 'vor 5 min' },
    ],
    [{ von: 'ich', zu: 'x', anzahl: 2, gleicherOrdner: true }],
  )
  expect(karte).toContain('<line')
  expect(karte).toContain('prüft')
  // Leere Daten werfen nicht.
  expect(verlaufSvg([]).startsWith('<svg')).toBe(true)
  expect(chatKarteSvg([], []).startsWith('<svg')).toBe(true)
})

const ERFOLG = { exitCode: 0, stderr: '', isStdoutTruncated: false, isStderrTruncated: false }

test('Edit-Schutz fragt einmal, wenn ein anderer Chat die Datei bearbeitet', { timeoutMs: 30000 }, async ($, on) => {
  const belegung = JSON.stringify({
    eintraege: [
      { id: 'ich', titel: 'leifplanner 35', ordner: '/repo', dateien: [], zustand: 'aktiv', zuletzt: '2026-12-07T15:59:00.000Z' },
      { id: 'x', titel: 'leifplanner 34 - KI', ordner: '/repo', dateien: ['src/a.js'], zustand: 'aktiv', zuletzt: '2026-12-07T15:55:00.000Z' },
    ],
    nachrichten: [],
  })
  on('fs.exists', () => ({ value: true }))
  on('fs.read', () => ({ value: '' }))
  on('process.run', (_, e) => ({ value: { ...ERFOLG, stdout: e.argv.join(' ').includes('belegung') ? belegung : '' } }))
  on('tool.check', () => ({ decision: 'allow' }))
  on('session.id', () => ({ value: 'ich' }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('clock.now', () => ({ value: Date.parse('2026-12-07T16:00:00.000Z') }))
  on('clock.every', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await new Promise<void>(r => setTimeout(() => r(), 500))

  const fremd = await $.tool.check({ tool: 'Edit', input: { file_path: '/repo/src/a.js' } })
  expect(fremd.decision).toBe('ask')
  expect(String(fremd.reason)).toContain('leifplanner 34 - KI')
  // Zweiter Zugriff auf dieselbe Datei: schon bestätigt, nicht nochmal fragen.
  expect((await $.tool.check({ tool: 'Edit', input: { file_path: '/repo/src/a.js' } })).decision).toBe('allow')
  // Andere Datei und relativer Pfad bleiben frei.
  expect((await $.tool.check({ tool: 'Write', input: { file_path: 'src/frei.js' } })).decision).toBe('allow')
})

const befehl = (command: string, args: string) => ({ command, args }) as unknown as import('claude-code').CommandRunInput

test('Auto-Lauf ist schnell, ein wackelig roter Test wird einmal selbst wiederholt', { timeoutMs: 30000 }, async ($, on) => {
  const gestartet: string[] = []
  const status = JSON.stringify({ zaehl: { fehlgeschlagen: 1, bestanden: 2 }, fehler: ['ui:ziele'] })
  const vorschlag = JSON.stringify({ vorschlag: ['ui:ziele'], fehlend: ['ui:ziele'], luecken: [] })
  const nutzung = ['bestanden', 'fehlgeschlagen', 'bestanden', 'fehlgeschlagen']
    .map(st => JSON.stringify({ werkzeug: 'ui:ziele', status: st }))
    .join('\n')
  on('fs.exists', () => ({ value: true }))
  on('fs.stat', () => ({ value: { kind: 'file', size: nutzung.length, mtimeMs: 0 } as never }))
  on('fs.read', (_, e) => ({ value: String(e.path).includes('nutzung.jsonl') ? nutzung : '' }))
  on('process.run', (_, e) => {
    const a = e.argv.join(' ')
    const stdout = a.includes('vorschlag') ? vorschlag : a.includes('testzentrale.mjs status') ? status : ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('process.spawn', async function* (_, e) {
    gestartet.push(e.argv.join(' '))
    yield { stream: 'stdout' as const, text: '✘ ui:ziele kaputt\n' }
    // Erster Lauf rot, die Wiederholung grün.
    return { value: { code: gestartet.length === 1 ? 1 : 0, signal: null } }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 1000 }))
  on('clock.every', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await new Promise<void>(r => setTimeout(() => r(), 400))

  const r = await $.command.run(befehl('tests', 'auto-passend'))
  expect(r.text).toContain('Auto: ui:ziele gestartet')
  await new Promise<void>(r => setTimeout(() => r(), 1200))
  expect(gestartet).toEqual([
    'node werkzeuge/testzentrale.mjs lauf --schnell ui:ziele',
    'node werkzeuge/testzentrale.mjs lauf ui:ziele',
  ])
})
