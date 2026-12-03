import { expect, test } from 'claude-code/testing'

import { balken, dateiName, fortschritt, logZeilen, schrittAus, worktreesAus } from '../hooks/prueflauf'

const P = { id: 'test:e2e', titel: 'test:e2e', art: 'simulation', ausfuehrbar: true }

test('Berichte werden zu Schritten des laufenden Stands', () => {
  expect(dateiName('test:db:full')).toBe('test__db__full.json')
  const rot = schrittAus(P, { id: 'x', stand: 'A', status: 'fehlgeschlagen', start: '2026-12-03T20:22:24Z', ende: '2026-12-03T20:34:04Z', tests: { gesamt: 120, bestanden: 118, fehler: 2 } }, 'A', 'test:ui')
  expect(rot.status).toBe('fehlgeschlagen')
  expect(rot.tests).toBe('118/120, 2 rot')
  expect(rot.dauerMs).toBe(700000)
  expect(schrittAus(P, { stand: 'ALT', status: 'bestanden' }, 'A', 'test:ui').status).toBe('veraltet')
  expect(schrittAus(P, null, 'A', 'test:e2e').status).toBe('laeuft')
  expect(schrittAus({ ...P, ausfuehrbar: false }, null, 'A', '').status).toBe('manuell')
  const f = fortschritt([rot, schrittAus(P, null, 'A', ''), schrittAus({ ...P, ausfuehrbar: false }, null, 'A', '')])
  expect(f).toEqual({ fertig: 1, gesamt: 2, rot: 1 })
})

test('Log ohne Farbcodes, Worktrees und Balken', () => {
  expect(logZeilen('\u001b[32m✔ eins\u001b[39m\r\n\nzwei  \n', 5)).toEqual(['✔ eins', 'zwei'])
  expect(worktreesAus('worktree C:/a\nHEAD 1\n\nworktree C:/b c\n')).toEqual(['C:/a', 'C:/b c'])
  expect(balken(0.5, 4)).toBe('██░░')
})
