import type { FsStat } from 'claude-code'
import { expect, test } from 'claude-code/testing'

const KATALOG = JSON.stringify([
  { id: 'typecheck', titel: 'typecheck', art: 'simulation', ausfuehrbar: true },
  { id: 'test:e2e', titel: 'test:e2e', art: 'simulation', ausfuehrbar: true },
  { id: 'test:ui', titel: 'test:ui', art: 'simulation', ausfuehrbar: true },
  { id: 'android-geraet', titel: 'Android auf physischem Gerät', art: 'geraet', ausfuehrbar: false },
])
const DATEIEN: Record<string, string> = {
  'runner.lock': '{"pid":1,"werkzeug":"test:ui","start":"2026-12-03T20:34:13.825Z"}',
  'typecheck.json': '{"id":"t1","stand":"S","status":"bestanden","start":"2026-12-03T20:22:11Z","ende":"2026-12-03T20:22:12Z"}',
  'test__e2e.json': '{"id":"e1","stand":"S","status":"fehlgeschlagen","start":"2026-12-03T20:22:24Z","ende":"2026-12-03T20:34:04Z","tests":{"gesamt":120,"bestanden":118,"fehler":2}}',
  'test__ui.json': '{"id":"u1","stand":"S","status":"offen","start":"2026-12-03T20:34:15Z"}',
  'e1.log': '✘ desktop › Review misst beide Notizfelder\nError: expect(received)\n',
  'u1.log': '\u001b[32m[29/48] [tablet-768] › startseite-hub\u001b[39m\n✘ buendel › vorlage:planen\n',
}

test('der Prüflauf zeigt Fortschritt, rote Prüfungen und Live-Ausgabe', { timeoutMs: 30000 }, async ($, on) => {
  on('fs.exists', () => ({ value: true }))
  on('fs.read', (_, e) => {
    const name = String(e.path).split(/[\\/]/).pop() ?? ''
    // Fehlende Dateien: leer, das Modul behandelt sie wie „kein Bericht“.
    return { value: DATEIEN[name] ?? '' }
  })
  on('fs.stat', (_, e) => {
    const name = String(e.path).split(/[\\/]/).pop() ?? ''
    return { value: { kind: 'file', size: (DATEIEN[name] ?? '').length, mtimeMs: 0 } as unknown as FsStat }
  })
  on('process.run', (_, e) => {
    const argv = e.argv.join(' ')
    const stdout = argv.includes('worktree') ? 'worktree C:/wt-r2\nHEAD x\n' : argv.includes('katalog.mjs') ? KATALOG : ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('clock.now', () => ({ value: Date.parse('2026-12-03T20:40:13.825Z') }))
  on('clock.every', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (let i = 0; i < 2000; i++) await Promise.resolve()

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({
      plugin: 'leifplanner-cockpit',
      component: 'Pane',
      requestId: 'leifplanner-prueflauf',
      surface,
      props: { title: 'Prüflauf', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 50 }, view: {} },
    })
    expect(await ui.find({ type: 'Text', text: /Prüflauf läuft/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /▶ test:ui · 6:00/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /118\/120, 2 rot/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /Review misst beide Notizfelder/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /vorlage:planen/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /\[29\/48\]/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /1 Fehler in der Ausgabe bisher/ })).toBeTruthy()
    await ui.unmount()
  }
})

test('ein verwaister runner.lock zeigt den Prüflauf als abgebrochen', { timeoutMs: 30000 }, async ($, on) => {
  on('fs.exists', () => ({ value: true }))
  on('fs.read', (_, e) => {
    const name = String(e.path).split(/[\\/]/).pop() ?? ''
    // Fehlende Dateien: leer, das Modul behandelt sie wie „kein Bericht“.
    return { value: DATEIEN[name] ?? '' }
  })
  on('fs.stat', (_, e) => {
    const name = String(e.path).split(/[\\/]/).pop() ?? ''
    return { value: { kind: 'file', size: (DATEIEN[name] ?? '').length, mtimeMs: 0 } as unknown as FsStat }
  })
  on('process.run', (_, e) => {
    const argv = e.argv.join(' ')
    // Prozess aus runner.lock lebt nicht mehr.
    if (argv.includes('process.kill')) {
      return { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    const stdout = argv.includes('worktree') ? 'worktree C:/wt-r2\nHEAD x\n' : argv.includes('katalog.mjs') ? KATALOG : ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('clock.now', () => ({ value: Date.parse('2026-12-03T20:40:13.825Z') }))
  on('clock.every', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (let i = 0; i < 2000; i++) await Promise.resolve()

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({
      plugin: 'leifplanner-cockpit',
      component: 'Pane',
      requestId: 'leifplanner-prueflauf',
      surface,
      props: { title: 'Prüflauf', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 50 }, view: {} },
    })
    expect(await ui.find({ type: 'Text', text: /Prüflauf abgebrochen/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /⊘ test:ui lief, als der Runner endete/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /Prüflauf läuft/ })).toBeFalsy()
    expect(await ui.find({ type: 'Text', text: /Fehler in der Ausgabe/ })).toBeTruthy()
    await ui.unmount()
  }
})
