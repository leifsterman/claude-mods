import { expect, test } from 'claude-code/testing'

import {
  balken,
  dateiName,
  fortschritt,
  kurzerChatName,
  laeuferVon,
  laufEinschaetzung,
  logZeilen,
  schrittAus,
  ueblicheDauern,
  worktreesAus,
} from '../hooks/prueflauf'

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

test('übliche Dauer aus nutzung.jsonl, Schnellläufe zählen nicht', () => {
  const zeilen = [
    { werkzeug: 'ui:a', dauer_ms: 100_000 },
    { werkzeug: 'ui:a', dauer_ms: 300_000 },
    { werkzeug: 'ui:a', dauer_ms: 200_000 },
    { werkzeug: 'ui:a', dauer_ms: 5_000, projekt: 'mobile-390' },
    { werkzeug: 'node', dauer_ms: 60_000, status: 'bestanden' },
  ]
    .map(o => JSON.stringify(o))
    .join('\n')
  expect(ueblicheDauern(zeilen + '\nkaputt\n')).toEqual({ 'ui:a': 200_000, node: 60_000 })
  expect(laufEinschaetzung(50_000, 200_000)).toEqual({ anteil: 0.25, rest: 150_000, lang: false, bekannt: true })
  expect(laufEinschaetzung(400_000, 200_000).lang).toBe(true)
  expect(laufEinschaetzung(10_000, undefined).bekannt).toBe(false)
})

test('der startende Chat wird über runner.lock oder den Ordner erkannt', () => {
  const chats = [
    { id: 'sess-aaaaaa', chatId: 'local_1', titel: 'leifplanner 34 - KI-Leiste Intelligenz und Verknüpfung', ki: 'claude', ordner: 'C:/repo', zustand: 'aktiv' },
    { id: 'sess-bbbbbb', titel: 'leifplanner 36 - Studio', ki: 'claude', ordner: 'C:/andere', zustand: 'aktiv' },
  ]
  const lauf = { instanz: 'sess-aaaaaa', chat: '', agent: 'claude', ordner: 'C:/repo' }
  expect(laeuferVon(lauf, chats, 'sess-bbbbbb')).toEqual({ name: '34 - KI-Leiste Intelligenz und Ve…', sicher: true, eigen: false })
  expect(laeuferVon(lauf, chats, 'sess-aaaaaa')?.eigen).toBe(true)
  expect(laeuferVon({ ...lauf, instanz: '', chat: 'local_1' }, chats, '')?.sicher).toBe(true)
  expect(laeuferVon({ ...lauf, instanz: 'fremd1', chat: '' }, chats, '')?.name).toBe('claude, nicht angemeldet')
  // Älterer Lock ohne Kennung: über Ordner geschätzt.
  expect(laeuferVon({ ...lauf, instanz: '', ordner: 'c:\\repo\\' }, chats, '')).toEqual({ name: '34 - KI-Leiste Intelligenz und Ve…', sicher: false, eigen: false })
  expect(laeuferVon({ ...lauf, instanz: '', ordner: 'C:/leer', agent: '' }, chats, '')).toBe(null)
  expect(kurzerChatName({ id: 'x', titel: 'leifplanner 02 - kurz', zustand: 'aktiv' })).toBe('02 - kurz')
})
