import { expect, test } from 'claude-code/testing'

import { beurteilen } from '../hooks/waechter'

test('Push auf main, Force-Push und reset --hard werden nachgefragt', async () => {
  expect(beurteilen('git push origin main', 'feature').art).toBe('fragen')
  expect(beurteilen('git push', 'main').art).toBe('fragen')
  expect(beurteilen('git add . && git push origin HEAD:main', 'x').art).toBe('fragen')
  expect(beurteilen('git push --force origin feature', 'feature').art).toBe('fragen')
  expect(beurteilen('git reset --hard origin/main', 'feature').art).toBe('fragen')
  expect(beurteilen('git checkout -- .', 'feature').art).toBe('fragen')
})

test('gemeinsamer Stash wird gesperrt, getaggter Stash bleibt erlaubt', async () => {
  expect(beurteilen('git stash', 'x').art).toBe('sperren')
  expect(beurteilen('git stash pop', 'x').art).toBe('sperren')
  expect(beurteilen('git stash clear', 'x').art).toBe('sperren')
  expect(beurteilen('git stash push -u -m "wip-123"', 'x').art).toBe('ok')
  expect(beurteilen('git stash list', 'x').art).toBe('ok')
  expect(beurteilen('git stash apply abc123', 'x').art).toBe('ok')
})

test('normale Befehle bleiben unberührt', async () => {
  expect(beurteilen('git push -u origin feature-x', 'feature-x').art).toBe('ok')
  expect(beurteilen('git status', 'main').art).toBe('ok')
  expect(beurteilen('npm run lint:css', 'main').art).toBe('ok')
  expect(beurteilen('git commit -m "main fix"', 'main').art).toBe('ok')
})

test('außerhalb von Leifplanner lässt der Wächter alles durch', async ($, on) => {
  on('process.run', () => ({
    value: { exitCode: 0, stdout: 'main\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('ui.toast', () => ({ value: undefined }))
  on('tool.check', () => ({ decision: 'allow' }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 0 }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  // Ohne Leifplanner-Ordner bleibt der Wächter still.
  on('fs.exists', () => ({ value: false }))
  await $.session.start({ cwd: '/anderes-projekt', surface: 'desktop', isInteractive: true })
  expect((await $.tool.check({ tool: 'Bash', input: { command: 'git push' } })).decision).toBe('allow')
})

test('im Leifplanner-Ordner fragt der Wächter vor Push auf main', async ($, on) => {
  on('process.run', () => ({
    value: { exitCode: 0, stdout: 'main\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('ui.toast', () => ({ value: undefined }))
  on('tool.check', () => ({ decision: 'allow' }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 0 }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('fs.exists', () => ({ value: true }))
  on('fs.read', () => ({ value: '' }))
  await $.session.start({ cwd: '/leifplanner', surface: 'desktop', isInteractive: true })

  const r = await $.tool.check({ tool: 'Bash', input: { command: 'git push' } })
  expect(r.decision).toBe('ask')

  const ps = await $.tool.check({ tool: 'PowerShell', input: { command: 'git stash pop' } })
  expect(ps.decision).toBe('deny')

  const ok = await $.tool.check({ tool: 'Bash', input: { command: 'ls' } })
  expect(ok.decision).toBe('allow')
})
