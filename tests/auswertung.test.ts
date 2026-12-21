import { expect, test } from 'claude-code/testing'

import {
  beispielKurz,
  bekannteLesen,
  chatAmpel,
  chatsSortiert,
  fehlerEinordnen,
  fehlerSammeln,
  leifuiUrteil,
  konflikte,
  nutzungLesen,
  testAmpel,
  vorZeit,
} from '../hooks/auswertung'

const JETZT = Date.parse('2026-12-07T16:00:00.000Z')
const zeile = (werkzeug: string, status: string) => JSON.stringify({ werkzeug, status })

test('rote Tests werden als wackelig, wiederkehrend, neu oder rot eingeordnet', () => {
  const nutzung = nutzungLesen(
    [
      '{"angeschnitten',
      zeile('ui:a', 'bestanden'),
      zeile('ui:a', 'fehlgeschlagen'),
      zeile('ui:a', 'bestanden'),
      zeile('ui:a', 'fehlgeschlagen'),
      zeile('ui:b', 'fehlgeschlagen'),
      zeile('ui:b', 'fehlgeschlagen'),
      zeile('ui:c', 'offen'),
    ].join('\n'),
  )
  const bekannte = bekannteLesen(
    JSON.stringify([
      { werkzeug: 'ui:b', erstmals: '2026-12-01T10:00:00.000Z', zuletzt: '2026-12-07T10:00:00.000Z', anzahl: 4, agents: ['claude'], beispiel: '✘ handy-<n> › Liste lädt (ui<pfad>:<n>) · Error: <n> erwartet', behoben: null },
      { werkzeug: 'ui:c', erstmals: '2026-12-07T09:00:00.000Z', zuletzt: '2026-12-07T09:00:00.000Z', anzahl: 1, behoben: null },
      { werkzeug: 'ui:d', erstmals: '2026-12-07T09:00:00.000Z', zuletzt: '2026-12-07T09:00:00.000Z', anzahl: 9, behoben: '2026-12-07T10:00:00.000Z' },
    ]),
  )
  const e = fehlerEinordnen(['ui:a', 'ui:b', 'ui:c', 'ui:d'], bekannte, nutzung, JETZT)
  expect(e.map(x => x.art)).toEqual(['wackelig', 'wiederkehrend', 'neu', 'rot'])
  expect(e[0]?.verlauf).toBe('✓✗✓✗')
  expect(e[1]?.anzahl).toBe(4)
  expect(e[1]?.beispiel).toBe('Liste lädt · Error: # erwartet')
  // Ein behobener Eintrag zählt nicht mehr.
  expect(e[3]?.anzahl).toBe(0)
  expect(bekannteLesen('kaputt')).toEqual([])
  expect(beispielKurz('x'.repeat(200), 20).length).toBe(20)
})

test('Überschneidungen mit den eigenen Dateien, selber Ordner zuerst', () => {
  const chats = [
    { id: 'ich', ordner: 'C:/repo', dateien: ['a.js', 'b.js'], zustand: 'aktiv' },
    { id: 'x', titel: 'leifplanner 36 - Studio', ordner: 'C:/wt', dateien: ['a.js'], zustand: 'aktiv' },
    { id: 'y', titel: 'leifplanner 34 - KI', ordner: 'c:\\repo\\', dateien: ['b.js', 'c.js'], zustand: 'aktiv' },
    { id: 'z', titel: 'ruht', ordner: 'C:/repo', dateien: ['a.js'], zustand: 'ruht' },
  ]
  const k = konflikte(chats, 'ich', 'C:/repo', ['fremd.js'])
  expect(k).toEqual([
    { datei: 'b.js', chatId: 'y', chat: 'leifplanner 34 - KI', gleicherOrdner: true },
    { datei: 'a.js', chatId: 'x', chat: 'leifplanner 36 - Studio', gleicherOrdner: false },
  ])
  // Nicht angemeldet: git status zählt als eigene Änderungen.
  expect(konflikte(chats.slice(1), 'ich', 'C:/repo', ['c.js']).map(x => x.datei)).toEqual(['c.js'])
})

test('Ampeltexte, Zeiten und Sortierung', () => {
  expect(testAmpel(2, 1, 1)).toEqual({ farbe: 'error', text: '2 rot (1 wackelig) · 1 zu testen' })
  expect(testAmpel(0, 3, 0).farbe).toBe('warning')
  expect(testAmpel(0, 0, 0).farbe).toBe('success')
  expect(chatAmpel(3, 1, 0)).toEqual({ farbe: 'error', text: '3 aktiv · ⚠ 1 Datei im selben Ordner auch bei anderen' })
  expect(chatAmpel(2, 0, 2).farbe).toBe('warning')
  expect(chatAmpel(0, 0, 0).farbe).toBe('subtle')
  expect(vorZeit('2026-12-07T15:55:00.000Z', JETZT)).toBe('vor 5 min')
  expect(vorZeit('2026-12-07T13:00:00.000Z', JETZT)).toBe('vor 3 h')
  expect(vorZeit(undefined, JETZT)).toBe('')
  const s = chatsSortiert(
    [
      { id: 'alt', zuletzt: '2026-12-01T10:00:00.000Z', zustand: 'aktiv' },
      { id: 'neu', zuletzt: '2026-12-07T10:00:00.000Z', zustand: 'aktiv' },
      { id: 'ich', zuletzt: '2026-11-01T10:00:00.000Z', zustand: 'aktiv' },
    ],
    'ich',
  )
  expect(s.map(x => x.id)).toEqual(['ich', 'neu', 'alt'])
})

test('Fehlerzeilen aus der Lauf-Ausgabe', () => {
  const f = fehlerSammeln([], '\u001b[31m✘ desktop › Liste\u001b[39m\nok 1 - geht\nnot ok 2 - kaputt\n  Error: weg\n')
  expect(f).toEqual(['✘ desktop › Liste', 'not ok 2 - kaputt', 'Error: weg'])
  expect(fehlerSammeln(f, 'FAIL x\nFAIL y', 3)).toEqual(['Error: weg', 'FAIL x', 'FAIL y'])
})

test('LeifUI-Urteil: Freigabe, Sperre mit den ersten Rückschritten, sonst nichts', () => {
  const frei = leifuiUrteil('# Verbesserungsprüfung\n\n**Freigabe:** keine belastbare Verschlechterung.\n\n## Besser\n\n- handy/rechts · **aufgabe-abhaken** · Warten: 0,5 → 0,3\n')
  expect(frei).toEqual({ gesperrt: false, text: 'Freigabe: keine belastbare Verschlechterung.', schlechter: [] })
  const gesperrt = leifuiUrteil(
    '# Verbesserungsprüfung\n\n**Gesperrt:** 2 belastbare Verschlechterung(en).\n\n## Schlechter\n\n' +
      '- handy/rechts · **aufgabe-anlegen** · Taps: 1 → 2 (ohne Streuung), n 5/5\n' +
      '- handy/links · **aufgabe-anlegen** · Daumenweg: 64 → 110,5 (ohne Streuung), n 5/5\n\n## Besser\n\n- x\n',
  )
  expect(gesperrt?.gesperrt).toBe(true)
  expect(gesperrt?.text).toBe('Gesperrt: 2 belastbare Verschlechterung(en).')
  expect(gesperrt?.schlechter).toEqual([
    'aufgabe-anlegen · Taps: 1 → 2 (ohne Streuung), n 5/5',
    'handy/links · aufgabe-anlegen · Daumenweg: 64 → 110,5 (ohne Streuung), n 5/5',
  ])
  expect(leifuiUrteil('kein Bericht')).toBe(null)
})
