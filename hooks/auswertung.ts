import type { Einordnung, Instanz, Konflikt } from '../types'

// Reine Auswertung für Cockpit-Übersicht, Fehlereinordnung und Chat-Koordination.
// Keine Wirkung: alles hier ist mit festen Daten testbar.

export type BekannterFehler = {
  signatur?: string
  werkzeug: string
  erstmals: string
  zuletzt: string
  anzahl: number
  agents?: string[]
  beispiel?: string
  behoben?: string | null
}

type NutzungZeile = { werkzeug?: string; status?: string; zeit?: string; agent?: string }

export function nutzungLesen(text: string): NutzungZeile[] {
  const aus: NutzungZeile[] = []
  for (const z of text.split(/\r?\n/)) {
    if (!z.trim()) continue
    try {
      aus.push(JSON.parse(z) as NutzungZeile)
    } catch {
      /* angeschnittene erste Zeile beim Lesen ab Offset */
    }
  }
  return aus
}

export function bekannteLesen(text: string): BekannterFehler[] {
  try {
    const j = JSON.parse(text) as unknown
    return Array.isArray(j) ? (j as BekannterFehler[]).filter(x => x && typeof x.werkzeug === 'string') : []
  } catch {
    return []
  }
}

// Fehlerzeile kurz und lesbar: Projektpräfix, Platzhalter und Pfade weg.
export function beispielKurz(text: string, max = 110): string {
  const t = text
    .replace(/^✘\s*/, '')
    .replace(/^[a-z]+-<n>\s*›\s*/, '')
    .replace(/\s*\(ui<pfad>:<n>\)/g, '')
    .replace(/<n>/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

// Rote Tests einordnen: wackelig (wechselt zwischen grün und rot), wiederkehrend
// (derselbe Fehler mehrfach), neu (erst seit heute) oder einfach rot.
export function fehlerEinordnen(
  rote: string[],
  bekannte: BekannterFehler[],
  nutzung: NutzungZeile[],
  jetzt: number,
): Einordnung[] {
  return rote.map(id => {
    const verlaufRoh = nutzung
      .filter(n => n.werkzeug === id && (n.status === 'bestanden' || n.status === 'fehlgeschlagen'))
      .map(n => n.status === 'bestanden')
      .slice(-8)
    let wechsel = 0
    for (let i = 1; i < verlaufRoh.length; i++) if (verlaufRoh[i] !== verlaufRoh[i - 1]) wechsel++
    const b = bekannte
      .filter(x => x.werkzeug === id && !x.behoben)
      .sort((x, y) => y.zuletzt.localeCompare(x.zuletzt))[0]
    const erstmals = b ? Date.parse(b.erstmals) || 0 : 0
    const art: Einordnung['art'] =
      wechsel >= 2 && verlaufRoh.includes(true)
        ? 'wackelig'
        : b && b.anzahl > 1
          ? 'wiederkehrend'
          : b && erstmals && jetzt - erstmals < 24 * 3600_000
            ? 'neu'
            : 'rot'
    return {
      id,
      art,
      anzahl: b?.anzahl ?? 0,
      seit: b?.erstmals ?? '',
      beispiel: b?.beispiel ? beispielKurz(b.beispiel) : '',
      agents: b?.agents ?? [],
      verlauf: verlaufRoh.map(g => (g ? '✓' : '✗')).join(''),
    }
  })
}

export const EINORDNUNG_TEXT: Record<Einordnung['art'], string> = {
  wackelig: 'wackelig: mal grün, mal rot',
  wiederkehrend: 'wiederkehrend',
  neu: 'neu seit heute',
  rot: 'rot',
}

const pfadNorm = (a: string) => a.replaceAll('\\', '/').toLowerCase().replace(/\/+$/, '')
export const pfadGleich = (a?: string, b?: string) => !!a && !!b && pfadNorm(a) === pfadNorm(b)

// Dateien, die dieser Chat ändert (Belegung oder git status), und die ein
// anderer aktiver Chat auch angefasst hat. Gleicher Ordner = Überschreiben droht,
// anderer Worktree = Merge-Konflikt möglich.
export function konflikte(
  instanzen: Instanz[],
  eigeneId: string,
  ordner: string,
  eigenePfade: string[],
): Konflikt[] {
  const ich = instanzen.find(i => i.id === eigeneId)
  // Im geteilten Checkout zeigt git status auch fremde Änderungen: dann nur die
  // eigenen aus der Belegung; git status nur, wenn dieser Chat nicht angemeldet ist.
  const meine = new Set(ich ? (ich.dateien ?? []) : eigenePfade)
  const meinOrdner = ich?.ordner || ordner
  const aus: Konflikt[] = []
  for (const i of instanzen) {
    if (i.id === eigeneId || i.zustand === 'ruht') continue
    for (const d of i.dateien ?? []) {
      if (meine.has(d)) aus.push({ datei: d, chatId: i.id, chat: i.titel || i.thema || i.id.slice(0, 8), gleicherOrdner: pfadGleich(i.ordner, meinOrdner) })
    }
  }
  return aus.sort((a, b) => Number(b.gleicherOrdner) - Number(a.gleicherOrdner))
}

export function vorZeit(iso: string | undefined, jetzt: number): string {
  const t = iso ? Date.parse(iso) : NaN
  if (!Number.isFinite(t)) return ''
  const m = Math.max(0, Math.round((jetzt - t) / 60_000))
  if (m < 1) return 'gerade'
  if (m < 60) return `vor ${m} min`
  const h = Math.round(m / 60)
  return h < 48 ? `vor ${h} h` : `vor ${Math.round(h / 24)} Tagen`
}

// Eigener Chat zuerst, dann zuletzt aktive.
export function chatsSortiert(instanzen: Instanz[], eigeneId: string): Instanz[] {
  return [...instanzen].sort((a, b) => {
    if (a.id === eigeneId) return -1
    if (b.id === eigeneId) return 1
    return (Date.parse(b.zuletzt ?? '') || 0) - (Date.parse(a.zuletzt ?? '') || 0)
  })
}

export type Ampel = 'success' | 'warning' | 'error' | 'subtle'
export const PUNKT: Record<Ampel, string> = { success: '●', warning: '●', error: '●', subtle: '○' }

export function testAmpel(rot: number, fehlend: number, wackelig: number): { farbe: Ampel; text: string } {
  if (rot > 0) {
    return {
      farbe: 'error',
      text: `${rot} rot${wackelig ? ` (${wackelig} wackelig)` : ''}${fehlend ? ` · ${fehlend} zu testen` : ''}`,
    }
  }
  if (fehlend > 0) return { farbe: 'warning', text: `${fehlend} passende${fehlend === 1 ? 'r' : ''} ohne grünen Lauf` }
  return { farbe: 'success', text: 'passende Tests frisch grün' }
}

export function chatAmpel(aktive: number, gleich: number, anders: number): { farbe: Ampel; text: string } {
  const teile = [`${aktive} aktiv`]
  if (gleich) teile.push(`⚠ ${gleich} Datei${gleich === 1 ? '' : 'en'} im selben Ordner auch bei anderen`)
  else if (anders) teile.push(`${anders} Datei${anders === 1 ? '' : 'en'} auch in anderem Worktree`)
  return { farbe: gleich ? 'error' : anders ? 'warning' : aktive ? 'success' : 'subtle', text: teile.join(' · ') }
}

// Fehlerzeilen aus Lauf-Ausgabe (node --test, Playwright, Testzentrale).
export const FEHLER_ZEILE = /^\s*(✘|✖|not ok|FAIL|Error:|AssertionError|Test timeout|Fehlgeschlagen:)/
export function fehlerSammeln(alt: string[], text: string, max = 4): string[] {
  const neu = text
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .split(/\r?\n/)
    .filter(z => FEHLER_ZEILE.test(z))
    .map(z => z.trim().slice(0, 140))
  return [...alt, ...neu].slice(-max)
}

// ---------- Edit-Schutz ----------

export type FremdeBearbeitung = { chatId: string; chat: string; datei: string; art: 'datei' | 'bereich'; zuletzt: string }

// Ändert dieser Chat gerade eine Datei, die ein anderer aktiver Chat im selben
// Ordner bearbeitet (Belegung: dateien) oder für sich beansprucht (bereich)?
// Chats, die seit `frischMs` nichts getan haben, zählen nicht mehr.
export function fremdeBearbeitung(
  absPfad: string,
  instanzen: Instanz[],
  eigeneId: string,
  jetzt: number,
  frischMs = 6 * 3600_000,
): FremdeBearbeitung | null {
  const ziel = pfadNorm(absPfad)
  for (const i of instanzen) {
    if (i.id === eigeneId || i.zustand === 'ruht' || !i.ordner) continue
    const t = Date.parse(i.zuletzt ?? '')
    if (Number.isFinite(t) && jetzt - t > frischMs) continue
    const wurzel = pfadNorm(i.ordner) + '/'
    if (!ziel.startsWith(wurzel)) continue
    const rel = ziel.slice(wurzel.length)
    const name = i.titel || i.thema || i.id.slice(0, 8)
    if ((i.dateien ?? []).some(d => pfadNorm(d) === rel)) {
      return { chatId: i.id, chat: name, datei: rel, art: 'datei', zuletzt: i.zuletzt ?? '' }
    }
    const b = (i.bereich ?? []).find(x => {
      const n = pfadNorm(x)
      return rel === n || rel.startsWith(`${n}/`)
    })
    if (b) return { chatId: i.id, chat: name, datei: rel, art: 'bereich', zuletzt: i.zuletzt ?? '' }
  }
  return null
}

// ---------- Testverlauf ----------

export type VerlaufZeile = { werkzeug: string; laeufe: boolean[] }

// Die zuletzt gelaufenen Prüfungen mit ihren letzten Ergebnissen (grün/rot),
// jüngste Prüfung oben, je Zeile älteste zuerst.
export function verlaufAus(nutzung: { werkzeug?: string; status?: string }[], zeilen = 8, spalten = 14): VerlaufZeile[] {
  const je = new Map<string, boolean[]>()
  const reihenfolge: string[] = []
  for (const n of nutzung) {
    if (!n.werkzeug || (n.status !== 'bestanden' && n.status !== 'fehlgeschlagen')) continue
    const l = je.get(n.werkzeug) ?? []
    l.push(n.status === 'bestanden')
    je.set(n.werkzeug, l)
    const alt = reihenfolge.indexOf(n.werkzeug)
    if (alt >= 0) reihenfolge.splice(alt, 1)
    reihenfolge.push(n.werkzeug)
  }
  return reihenfolge
    .slice(-zeilen)
    .reverse()
    .map(w => ({ werkzeug: w, laeufe: (je.get(w) ?? []).slice(-spalten) }))
}

// Kanten der Chat-Karte: je Paar aktiver Chats die Zahl gemeinsam geänderter Dateien.
export function kantenAus(instanzen: Instanz[]): { von: string; zu: string; anzahl: number; gleicherOrdner: boolean }[] {
  const aktive = instanzen.filter(i => i.zustand !== 'ruht')
  const aus: { von: string; zu: string; anzahl: number; gleicherOrdner: boolean }[] = []
  for (let a = 0; a < aktive.length; a++) {
    for (let b = a + 1; b < aktive.length; b++) {
      const x = aktive[a]!
      const y = aktive[b]!
      const ys = new Set(y.dateien ?? [])
      const anzahl = (x.dateien ?? []).filter(d => ys.has(d)).length
      if (anzahl > 0) aus.push({ von: x.id, zu: y.id, anzahl, gleicherOrdner: pfadGleich(x.ordner, y.ordner) })
    }
  }
  return aus
}

// LeifUI-Verbesserungsprüfung: Urteil aus werkzeuge/berichte/verbesserung/bericht.md
// („**Freigabe:** …“ oder „**Gesperrt:** 2 belastbare Verschlechterung(en).“) und die
// ersten Zeilen unter „## Schlechter“.
export type LeifuiUrteil = { gesperrt: boolean; text: string; schlechter: string[] }
export function leifuiUrteil(bericht: string, max = 3): LeifuiUrteil | null {
  const kopf = bericht.match(/^\*\*(Freigabe|Gesperrt):\*\*\s*(.+)$/m)
  if (!kopf) return null
  const gesperrt = kopf[1] === 'Gesperrt'
  const block = bericht.split(/^## Schlechter\s*$/m)[1]?.split(/^## /m)[0] ?? ''
  const schlechter = block
    .split('\n')
    .filter(z => z.startsWith('- '))
    .map(z => z.slice(2).replace(/\*\*/g, '').replace(/^handy\/rechts · /, '').trim())
    .slice(0, max)
  return { gesperrt, text: `${kopf[1]}: ${(kopf[2] ?? '').trim()}`, schlechter }
}
