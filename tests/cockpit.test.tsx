import type { CommandRunInput } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import {
  belegungAuswerten,
  doppelte,
  empfehlungAuswerten,
  gitAuswerten,
  hinweise,
  testzentraleAuswerten,
} from '../hooks/register'

const GIT = [
  '## profilbild-rick-rig...origin/main [ahead 6, behind 53]',
  ' M anwendung/js/main.js',
  ' M anwendung/index.html',
  '?? work/bild.png',
  '',
].join('\n')

const STATUS = JSON.stringify({
  zaehl: { 'nicht-ausgefuehrt': 111, bestanden: 2, fehlgeschlagen: 8, veraltet: 7 },
  fehler: ['e2e:kern', 'ui:navigation'],
})

const VORSCHLAG = JSON.stringify({
  geaendert: 3,
  vorschlag: ['geaendert', 'ui:ziele'],
  gruende: {},
  fehlend: ['ui:ziele'],
  luecken: ['anwendung/js/neu.js'],
})

const BELEGUNG = JSON.stringify({
  eintraege: [
    { id: 'a1', titel: 'leifplanner 09 - Protokoll', ki: 'claude', zustand: 'aktiv', dateien: ['werkzeuge/belegung.mjs', 'AGENTS.md'] },
    { id: 'b2', titel: 'leifplanner 10 - Main', ki: 'codex', zustand: 'aktiv', dateien: ['AGENTS.md'] },
    { id: 'd4', titel: 'leifplanner 08 - Ruhig', ki: 'claude', zustand: 'ruht', dateien: ['README.md'] },
    { id: 'c3', titel: 'alt', zustand: 'beendet', dateien: ['AGENTS.md'] },
  ],
  nachrichten: [
    { zeit: '2026-11-25T14:50:23.607Z', von: 'x', vonName: 'leifplanner 09b', an: 'y', anName: 'leifplanner 09', art: 'nachricht', text: 'fertig', zugestellt: true },
  ],
})

test('git, Testzentrale und Belegung werden gelesen', async () => {
  const g = gitAuswerten(GIT)
  expect(g.branch).toBe('profilbild-rick-rig')
  expect(g.vorausHinter).toBe('voraus 6, hinter 53')
  expect(g.geaendert).toBe(3)
  expect(g.anwendung.length).toBe(2)
  expect(g.swGeaendert).toBe(false)

  const t = testzentraleAuswerten(STATUS)
  expect(t?.fehlgeschlagen).toBe(8)
  expect(t?.offen).toBe(111)

  const b = belegungAuswerten(BELEGUNG)
  expect(b.instanzen.length).toBe(3)
  expect([...doppelte(b.instanzen)]).toEqual(['AGENTS.md'])
})

test('Hinweise nennen Überschneidung, SW-Cache, Changelog, rote und fehlende Tests', async () => {
  const stand = {
    zeit: 1,
    ...gitAuswerten(GIT),
    tests: testzentraleAuswerten(STATUS),
    nodeLauf: { zeit: '2026-11-25T10:00:00.000Z', erfolgreich: true, bestanden: 5, fehlgeschlagen: 0 },
    empfehlung: null,
    problem: '',
  }
  const liste = hinweise(stand, Date.parse('2026-11-25T11:00:00.000Z'), null, belegungAuswerten(BELEGUNG))
  expect(liste.length).toBe(6)
  expect(liste[0]).toBe('1 Dateien von mehreren Chats geändert')
  expect(liste.some(h => h.startsWith('53 Commits hinter origin'))).toBe(true)
  expect(liste.some(h => h.includes('sw.js'))).toBe(true)
  expect(liste.some(h => h.includes('changelog'))).toBe(true)
  expect(liste.some(h => h.includes('nicht getestet'))).toBe(true)

  const getestet = hinweise(stand, Date.parse('2026-11-25T09:00:00.000Z'), null)
  expect(getestet.some(h => h.includes('nicht getestet'))).toBe(false)

  // Mit Empfehlung der Testzentrale zählt, ob die passenden Tests frisch grün sind.
  const mitEmpfehlung = { ...stand, empfehlung: empfehlungAuswerten(VORSCHLAG) }
  const l2 = hinweise(mitEmpfehlung, Date.parse('2026-11-25T11:00:00.000Z'), null)
  expect(l2).toContain('1 passender Test ohne frischen grünen Lauf')
  expect(l2.some(h => h.includes('nicht getestet'))).toBe(false)
  expect(l2.some(h => h.startsWith('Ohne Oberflächentest: anwendung/js/neu.js'))).toBe(true)
})

test('das Cockpit zeigt Git, Testzentrale und Belegung auf jeder Oberfläche', { timeoutMs: 30000 }, async ($, on) => {
  on('fs.exists', () => ({ value: true }))
  on('fs.read', () => ({
    value: '{"zeit":"2026-11-25T10:00:00.000Z","erfolgreich":true,"bestanden":3,"fehlgeschlagen":[]}',
  }))
  on('process.run', (_, e) => {
    const argv = e.argv.join(' ')
    const stdout = argv.startsWith('git')
      ? GIT
      : argv.includes('vorschlag')
        ? VORSCHLAG
        : argv.includes('testzentrale')
          ? STATUS
        : BELEGUNG
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('clock.now', () => ({ value: Date.parse('2026-11-25T12:00:00.000Z') }))
  on('clock.every', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (let i = 0; i < 50; i++) await Promise.resolve()

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({
      plugin: 'leifplanner-cockpit',
      component: 'Pane',
      requestId: 'leifplanner-cockpit',
      surface,
      props: {
        title: 'Leifplanner-Cockpit',
        isFocused: false,
        bodyColumns: 40,
        placement: 'dock',
        scroll: { offset: 0, bodyRows: 40 },
        view: {},
      },
    })
    expect((await ui.find({ type: 'Text', text: /profilbild-rick-rig/ }))?.text).toBe(
      '⎇ profilbild-rick-rig · voraus 6, hinter 53 · 3 geändert, 2 in anwendung/',
    )
    expect(await ui.find({ type: 'Text', text: /rot: e2e:kern/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /leifplanner 10 - Main/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /⚠ AGENTS\.md/ })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'auto' })).toBeTruthy()
    // Ruhende Chats und Nachrichten sind zugeklappt.
    expect(await ui.find({ type: 'Text', text: /leifplanner 08 - Ruhig/ })).toBeFalsy()
    expect(await ui.find({ type: 'Button', key: 'ruhende' })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'ws-start' })).toBeTruthy()
    // Empfehlung: passender Test ohne frischen Lauf, mit eigenem Startknopf.
    expect((await ui.find({ type: 'Button', key: 'empfohlen' }))?.props.label).toBe('▶ ui:ziele starten')
    expect(await ui.find({ type: 'Text', text: /○ ui:ziele/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /✗ Rot/ })).toBeTruthy()
    await ui.unmount()
  }
})

// Die Laufzeit der Tests kennt setTimeout; die Typen der Mod nicht.
declare const setTimeout: (f: () => void, ms: number) => unknown
const befehl = (command: string, args: string) =>
  ({ command, args }) as unknown as CommandRunInput

test('/werkstatt startet die Plugin-Werkstatt, /tests werkstatt ihre Tests', { timeoutMs: 30000 }, async ($, on) => {
  const gestartet: string[] = []
  on('fs.exists', () => ({ value: true }))
  on('fs.read', () => ({ value: '' }))
  on('process.run', () => ({
    value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  // Gestartet wird nichts: der Test hält nur fest, was gestartet würde.
  on('process.spawn', async function* (_, e) {
    gestartet.push(e.argv.join(' '))
    yield { stream: 'stdout' as const, text: 'Lokale Werkstatt: http://127.0.0.1:4328' }
    return { value: { code: 0, signal: null } }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 1000 }))
  on('clock.every', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const r = await $.command.run(befehl('werkstatt', ''))
  expect(r.text).toContain('127.0.0.1:4328')
  const t = await $.command.run(befehl('tests', 'werkstatt'))
  expect(t.text).toContain('Werkstatt-Tests gestartet')
  // Beide Läufe im Hintergrund zu Ende kommen lassen.
  await new Promise<void>(r => setTimeout(() => r(), 500))
  expect(gestartet.some(a => a.includes('plugin-werkstatt-server.mjs'))).toBe(true)
  expect(gestartet.some(a => a.includes('test/plugin-werkstatt.test.mjs'))).toBe(true)
})
