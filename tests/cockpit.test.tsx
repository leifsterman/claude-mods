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

const FEHLER = JSON.stringify([
  { signatur: 'e2e:kern#1', werkzeug: 'e2e:kern', erstmals: '2026-11-20T10:00:00.000Z', zuletzt: '2026-11-25T09:00:00.000Z', anzahl: 3, agents: ['claude', 'codex'], beispiel: '✘ handy-<n> › Kern: Aufgabe anlegen (ui<pfad>:<n>) · Error: expect(locator).toBeVisible() failed', behoben: null },
  { signatur: 'ui:navigation#2', werkzeug: 'ui:navigation', erstmals: '2026-11-25T08:00:00.000Z', zuletzt: '2026-11-25T08:00:00.000Z', anzahl: 1, agents: ['claude'], beispiel: '✘ Navigation springt', behoben: null },
])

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
    einordnung: [],
    verlauf: [],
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
        : argv.includes('fehler')
          ? FEHLER
          : argv.includes('testzentrale')
            ? STATUS
            : BELEGUNG
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const gesendet: string[] = []
  on('session.send', (_, e) => {
    gesendet.push(`${e.to}: ${e.text}`)
    return { isDelivered: true as const }
  })
  on('session.id', () => ({ value: 'a1' }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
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
    // Ampel: je Bereich eine Zeile mit Aktion.
    expect(await ui.find({ type: 'Text', text: /✗ Braucht Aufmerksamkeit/ })).toBeTruthy()
    if (surface === 'terminal') {
      expect(await ui.find({ type: 'Text', text: /Git .*profilbild-rick-rig · 3 geändert · voraus 6, hinter 53/ })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: /Tests .*8 rot · 1 zu testen/ })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: /Chats .*2 aktiv/ })).toBeTruthy()
    } else {
      // Grafik: Kacheln, Testverlauf und Chat-Karte als SVG mit Alternativtext.
      const svgs = await ui.findAll({ type: 'Svg' })
      const alts = svgs.map(x => String((x.props as { alt?: string }).alt))
      expect(alts.some(t => /Git: 3, 53 hinter origin/.test(t) && /Tests: 8 rot/.test(t) && /Chats: 2/.test(t))).toBe(true)
      expect(alts.some(t => /^Chat-Karte: .*1 Verbindungen/.test(t))).toBe(true)
      const quelle = String((svgs[0]?.props as { source?: string }).source)
      expect(quelle.startsWith('<svg')).toBe(true)
    }
    expect(await ui.find({ type: 'Button', key: 'a-fetch' })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'a-rote' })).toBeTruthy()
    expect((await ui.find({ type: 'Button', key: 'auto-tests' }))?.props.label).toBe('Auto-Tests: an')
    // Rote Tests eingeordnet, mit Fehlerzeile.
    expect(await ui.find({ type: 'Text', text: /✗ e2e:kern/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /wiederkehrend · 3×/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /neu seit heute/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /Kern: Aufgabe anlegen · Error/ })).toBeTruthy()
    expect((await ui.find({ type: 'Button', key: 'rote' }))?.props.label).toBe('↻ 8 rote nochmal')
    // Chats: eigener zuerst, Überschneidung beim anderen, Nachricht per ✉.
    expect(await ui.find({ type: 'Text', text: /· du/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /leifplanner 10 - Main/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /⚠ AGENTS\.md/ })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'msg-b2' })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'msg-a1' })).toBeFalsy()
    expect(await ui.find({ type: 'Button', key: 'auto' })).toBeTruthy()
    // Ruhende Chats und Nachrichten sind zugeklappt.
    expect(await ui.find({ type: 'Text', text: /leifplanner 08 - Ruhig/ })).toBeFalsy()
    expect(await ui.find({ type: 'Button', key: 'ruhende' })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'ws-start' })).toBeTruthy()
    // LeifUI: ohne Vorher-Messung erst „Vorher messen“, noch kein „Verbesserung prüfen“.
    expect(await ui.find({ type: 'Button', key: 'lu-vorher' })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'lu-vergleich' })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'lu-pruefen' })).toBeFalsy()
    expect(await ui.find({ type: 'Text', text: /Erst „Vorher messen“/ })).toBeTruthy()
    // Empfehlung: passender Test ohne frischen Lauf, mit eigenem Startknopf.
    expect((await ui.find({ type: 'Button', key: 'empfohlen' }))?.props.label).toBe('▶ ui:ziele starten')
    expect(await ui.find({ type: 'Text', text: /○ ui:ziele/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /Ohne Oberflächentest: anwendung\/js\/neu\.js/ })).toBeTruthy()
    if (surface === 'desktop') {
      await ui.press({ key: 'msg-b2' })
      expect(await ui.find({ type: 'Input', key: 'msg-input' })).toBeTruthy()
      await ui.input({ key: 'msg-input', text: 'Bitte AGENTS.md nicht anfassen', kind: 'submit' })
      for (let i = 0; i < 200; i++) await Promise.resolve()
      expect(gesendet).toEqual(['b2: Bitte AGENTS.md nicht anfassen'])
      expect(await ui.find({ type: 'Input', key: 'msg-input' })).toBeFalsy()
    }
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

test('/leifui startet Vorher-Messung, Prüfung und Vergleich mit dem Leifplanner-App-Modul', { timeoutMs: 30000 }, async ($, on) => {
  const gestartet: string[] = []
  on('fs.exists', () => ({ value: true }))
  on('fs.read', () => ({ value: '' }))
  on('process.run', () => ({
    value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('process.spawn', async function* (_, e) {
    gestartet.push(e.argv.join(' '))
    yield { stream: 'stdout' as const, text: 'fertig' }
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

  expect((await $.command.run(befehl('leifui', 'vorher'))).text).toContain('Vorher messen gestartet')
  await new Promise<void>(r => setTimeout(() => r(), 300))
  expect((await $.command.run(befehl('leifui', ''))).text).toContain('Verbesserung prüfen gestartet')
  await new Promise<void>(r => setTimeout(() => r(), 300))
  expect((await $.command.run(befehl('leifui', 'vergleich'))).text).toContain('LeifUI-Vergleich gestartet')
  await new Promise<void>(r => setTimeout(() => r(), 300))
  expect((await $.command.run(befehl('leifui', 'quatsch'))).text).toContain('Unbekannt')
  expect(gestartet).toEqual([
    'node leifui/src/verbesserung.mjs --app werkzeuge/leifui-vergleich-app.mjs --ausgabe werkzeuge/berichte/verbesserung --vorher-messen',
    'node leifui/src/verbesserung.mjs --app werkzeuge/leifui-vergleich-app.mjs --ausgabe werkzeuge/berichte/verbesserung',
    'node leifui/src/vergleich.mjs --app werkzeuge/leifui-vergleich-app.mjs --ausgabe werkzeuge/berichte/vergleich',
  ])
})
