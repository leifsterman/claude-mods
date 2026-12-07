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

// Die Laufzeit der Tests kennt setTimeout; die Typen der Mod nicht.
declare const setTimeout: (f: () => void, ms: number) => unknown

test('das Band nennt den prüfenden Chat und die übliche Dauer', { timeoutMs: 30000 }, async ($, on) => {
  const dateien: Record<string, string> = {
    ...DATEIEN,
    'runner.lock': '{"pid":1,"werkzeug":"test:ui","agent":"claude","instanz":"sess-aaaaaa","start":"2026-12-03T20:34:13.825Z"}',
    'nutzung.jsonl': ['{"werkzeug":"test:ui","dauer_ms":600000}', '{"werkzeug":"test:ui","dauer_ms":480000}', '{"werkzeug":"test:ui","dauer_ms":540000}'].join('\n'),
  }
  const belegung = JSON.stringify({
    eintraege: [{ id: 'sess-aaaaaa', titel: 'leifplanner 34 - KI-Leiste', ki: 'claude', ordner: 'C:/wt-r2', zustand: 'aktiv', dateien: [] }],
    nachrichten: [],
  })
  on('fs.exists', () => ({ value: true }))
  on('fs.read', (_, e) => ({ value: dateien[String(e.path).split(/[\\/]/).pop() ?? ''] ?? '' }))
  on('fs.stat', (_, e) => {
    const name = String(e.path).split(/[\\/]/).pop() ?? ''
    return { value: { kind: 'file', size: (dateien[name] ?? '').length, mtimeMs: 0 } as unknown as FsStat }
  })
  on('process.run', (_, e) => {
    const argv = e.argv.join(' ')
    const stdout = argv.includes('worktree')
      ? 'worktree C:/wt-r2\nHEAD x\n'
      : argv.includes('katalog.mjs')
        ? KATALOG
        : argv.includes('belegung.mjs')
          ? belegung
          : ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('clock.now', () => ({ value: Date.parse('2026-12-03T20:40:13.825Z') }))
  on('clock.every', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'sess-zzzzzz' }))
  on('ui.render', ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (let i = 0; i < 2000; i++) await Promise.resolve()
  await new Promise<void>(r => setTimeout(() => r(), 500))

  const pane = await $.ui.mount({
    plugin: 'leifplanner-cockpit',
    component: 'Pane',
    requestId: 'leifplanner-prueflauf',
    surface: 'desktop',
    props: { title: 'Prüflauf', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 50 }, view: {} },
  })
  // Der erste Prüflauf-Abgleich braucht einige Durchläufe der Stubs.
  for (let i = 0; i < 40 && !(await pane.find({ type: 'Text', text: /Prüft gerade/ })); i++)
    await new Promise<void>(r => setTimeout(() => r(), 100))
  expect(await pane.find({ type: 'Text', text: /Prüft gerade: 34 - KI-Leiste/ })).toBeTruthy()
  expect(await pane.find({ type: 'Text', text: /von üblich ~9:00/ })).toBeTruthy()
  await pane.unmount()
  const band = await $.ui.mount({
    plugin: 'leifplanner-cockpit',
    component: 'AbovePrompt',
    surface: 'desktop',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 120, scroll: { offset: 0, bodyRows: 3 }, view: {} },
  })
  expect(await band.find({ type: 'Text', text: /test:ui .* 6:00 \/ ~9:00/ })).toBeTruthy()
  expect(await band.find({ type: 'Text', text: /34 - KI-Leiste/ })).toBeTruthy()
  expect(await band.find({ type: 'Text', text: /1 rot \(test:e2e\)/ })).toBeTruthy()
  await band.unmount()

})
