import type { Schritt } from '../types'

// SVG-Grafiken für Desktop, VS Code und Handy (das Terminal zeigt Text).
// Reine Funktionen: Daten rein, SVG-Text raus. Farben funktionieren auf
// hellem und dunklem Grund; Text ist mittelgrau.

export const FARBE = {
  gruen: '#2ea043',
  rot: '#e5534b',
  gelb: '#d29922',
  grau: '#8b949e',
  leer: '#8b949e33',
  text: '#8b949e',
  stark: '#adbac7',
} as const

export type Kachel = { name: string; farbe: 'success' | 'warning' | 'error' | 'subtle'; wert: string; text: string }

const esc = (t: string) =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const kurz = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t)
const ton = (f: Kachel['farbe']) =>
  f === 'success' ? FARBE.gruen : f === 'warning' ? FARBE.gelb : f === 'error' ? FARBE.rot : FARBE.grau
// Text passt sich dem Farbschema an (das SVG steht für sich, ohne Seiten-CSS).
const STIL =
  '<style>.s{fill:#24292f}.m{fill:#57606a}@media (prefers-color-scheme:dark){.s{fill:#e6edf3}.m{fill:#9198a1}}</style>'
const font = 'font-family="ui-sans-serif,system-ui,Segoe UI,sans-serif"'

// Vier Kacheln nebeneinander: Ring in Ampelfarbe, große Zahl, Bereich, Kurztext.
// Rot und Gelb pulsieren leise, damit der Blick dorthin geht.
export function kachelnSvg(k: Kachel[]): string {
  const b = 146
  const breite = k.length * b
  const teile = k.map((x, i) => {
    const xo = i * b
    const c = ton(x.farbe)
    const puls =
      x.farbe === 'error' || x.farbe === 'warning'
        ? `<animate attributeName="stroke-opacity" values="1;0.35;1" dur="2.4s" repeatCount="indefinite"/>`
        : ''
    return `<g transform="translate(${xo},0)">
  <rect x="4" y="4" width="${b - 8}" height="92" rx="12" fill="${c}14" stroke="${c}" stroke-width="1.5">${puls}</rect>
  <circle cx="26" cy="30" r="9" fill="${c}"/>
  <text x="42" y="35" ${font} font-size="13" font-weight="600" class="s">${esc(x.name)}</text>
  <text x="16" y="66" ${font} font-size="22" font-weight="700" fill="${c}">${esc(kurz(x.wert, 9))}</text>
  <text x="16" y="85" ${font} font-size="10" class="m">${esc(kurz(x.text, 24))}</text>
</g>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${breite} 100" width="${breite}" height="100">${STIL}${teile.join('')}</svg>`
}

const STATUS_FARBE: Record<Schritt['status'], string> = {
  bestanden: FARBE.gruen,
  fehlgeschlagen: FARBE.rot,
  teilweise: FARBE.gelb,
  laeuft: FARBE.gelb,
  offen: FARBE.leer,
  veraltet: FARBE.leer,
  manuell: FARBE.leer,
  abgebrochen: FARBE.rot,
}

// Prüflauf als Ring: ein Segment je Pflichtprüfung, die laufende pulsiert.
// In der Mitte Fortschritt, darunter die laufende Prüfung mit Restzeit.
export function pruefRingSvg(schritte: Schritt[], mitte: string, unten: string, anteilLaufend = 0): string {
  const n = Math.max(1, schritte.length)
  const r = 62
  const cx = 80
  const cy = 80
  const luecke = n > 1 ? 0.035 : 0
  const bogen = (a0: number, a1: number) => {
    const p = (a: number) => [cx + r * Math.sin(a * 2 * Math.PI), cy - r * Math.cos(a * 2 * Math.PI)]
    const [x0, y0] = p(a0)
    const [x1, y1] = p(a1)
    return `M ${x0!.toFixed(1)} ${y0!.toFixed(1)} A ${r} ${r} 0 ${a1 - a0 > 0.5 ? 1 : 0} 1 ${x1!.toFixed(1)} ${y1!.toFixed(1)}`
  }
  const segmente = schritte.map((s, i) => {
    const a0 = i / n + luecke / 2
    const a1 = (i + 1) / n - luecke / 2
    const farbe = STATUS_FARBE[s.status]
    const titel = `<title>${esc(`${s.titel}: ${s.status}`)}</title>`
    if (s.status !== 'laeuft') {
      return `<path d="${bogen(a0, a1)}" stroke="${farbe}" stroke-width="13" fill="none" stroke-linecap="butt">${titel}</path>`
    }
    // Laufend: Grundsegment blass, darüber der geschätzte Fortschritt, pulsierend.
    const bis = a0 + (a1 - a0) * Math.max(0.04, Math.min(1, anteilLaufend))
    return `<path d="${bogen(a0, a1)}" stroke="${FARBE.leer}" stroke-width="13" fill="none">${titel}</path>
<path d="${bogen(a0, bis)}" stroke="${farbe}" stroke-width="13" fill="none"><animate attributeName="stroke-opacity" values="1;0.4;1" dur="1.6s" repeatCount="indefinite"/>${titel}</path>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 0 200 186" width="200" height="186">${STIL}
<circle cx="${cx}" cy="${cy}" r="${r}" stroke="${FARBE.leer}" stroke-width="13" fill="none"/>
${segmente.join('\n')}
<text x="${cx}" y="${cy + 8}" text-anchor="middle" ${font} font-size="24" font-weight="700" class="s">${esc(mitte)}</text>
<text x="${cx}" y="176" text-anchor="middle" ${font} font-size="11" class="m">${esc(kurz(unten, 36))}</text>
</svg>`
}

// Testverlauf: je Prüfung eine Zeile Kästchen, grün/rot, älteste links.
export function verlaufSvg(zeilen: { werkzeug: string; laeufe: boolean[] }[], rot: string[] = []): string {
  const zeile = 20
  const kasten = 14
  const links = 150
  const spalten = Math.max(1, ...zeilen.map(z => z.laeufe.length))
  const breite = links + spalten * (kasten + 3) + 8
  const hoehe = Math.max(1, zeilen.length) * zeile + 18
  const inhalt = zeilen.map((z, i) => {
    const y = 16 + i * zeile
    const istRot = rot.includes(z.werkzeug)
    const kaesten = z.laeufe
      .map((g, j) => {
        const x = links + (spalten - z.laeufe.length + j) * (kasten + 3)
        return `<rect x="${x}" y="${y - 11}" width="${kasten}" height="${kasten}" rx="3" fill="${g ? FARBE.gruen : FARBE.rot}"><title>${esc(`${z.werkzeug}: ${g ? 'grün' : 'rot'}`)}</title></rect>`
      })
      .join('')
    return `<text x="0" y="${y}" ${font} font-size="11.5" ${istRot ? `fill="${FARBE.rot}"` : 'class="m"'} font-weight="${istRot ? 600 : 400}">${esc(kurz(z.werkzeug, 22))}</text>${kaesten}`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${breite} ${hoehe}" width="${breite}" height="${hoehe}">${STIL}${inhalt.join('')}
<text x="${breite - 8}" y="${hoehe - 2}" text-anchor="end" ${font} font-size="9.5" class="m">neuester Lauf →</text></svg>`
}

export type KartenChat = { id: string; name: string; ich: boolean; prueft: boolean; aktivVor: string }
export type KartenKante = { von: string; zu: string; anzahl: number; gleicherOrdner: boolean }

// Chat-Karte: du in der Mitte, die anderen im Kreis; Linien zeigen gemeinsam
// geänderte Dateien (rot: selber Ordner, gelb: anderer Worktree). Namen stehen
// neben den Punkten, damit keine Linie durch einen Namen läuft.
export function chatKarteSvg(chats: KartenChat[], kanten: KartenKante[]): string {
  const w = 560
  const h = chats.length > 6 ? 300 : chats.length > 3 ? 250 : 190
  const cx = w / 2
  const cy = h / 2
  const ich = chats.find(c => c.ich)
  const andere = chats.filter(c => !c.ich)
  const pos = new Map<string, [number, number, number]>()
  if (ich) pos.set(ich.id, [cx, cy, 0])
  const rx = 120
  const ry = h / 2 - 24
  andere.forEach((c, i) => {
    const a = (i / Math.max(1, andere.length)) * 2 * Math.PI - Math.PI / 2
    pos.set(c.id, [cx + rx * Math.cos(a), cy + ry * Math.sin(a), Math.cos(a)])
  })
  const linien = kanten
    .map(k => {
      const a = pos.get(k.von)
      const b = pos.get(k.zu)
      if (!a || !b) return ''
      const c = k.gleicherOrdner ? FARBE.rot : FARBE.gelb
      const mx = (a[0] + b[0]) / 2
      const my = (a[1] + b[1]) / 2
      return `<line x1="${a[0].toFixed(0)}" y1="${a[1].toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${b[1].toFixed(0)}" stroke="${c}" stroke-width="${Math.min(6, 1.5 + k.anzahl)}" stroke-linecap="round"${k.gleicherOrdner ? '' : ' stroke-dasharray="6 5"'}><title>${esc(`${k.anzahl} gemeinsame Datei${k.anzahl === 1 ? '' : 'en'}`)}</title></line>
<circle cx="${mx.toFixed(0)}" cy="${my.toFixed(0)}" r="9" fill="${c}"/><text x="${mx.toFixed(0)}" y="${(my + 3.5).toFixed(0)}" text-anchor="middle" ${font} font-size="10" font-weight="700" fill="#fff">${k.anzahl}</text>`
    })
    .join('')
  const knoten = chats
    .map(c => {
      const p = pos.get(c.id)
      if (!p) return ''
      const [x, y, richtung] = p
      const farbe = c.ich ? FARBE.gruen : c.prueft ? FARBE.gelb : FARBE.grau
      const puls = c.prueft
        ? `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="11" fill="none" stroke="${FARBE.gelb}" stroke-width="2"><animate attributeName="r" values="11;19;11" dur="2s" repeatCount="indefinite"/><animate attributeName="stroke-opacity" values="0.9;0;0.9" dur="2s" repeatCount="indefinite"/></circle>`
        : ''
      // Mitte und senkrechte Nachbarn: Name rechts; links im Kreis: Name links.
      const links = richtung < -0.25
      const tx = c.ich ? x + 20 : links ? x - 16 : x + 16
      const anker = links ? 'end' : 'start'
      const name = c.ich ? `du · ${c.name}` : c.name
      return `${puls}<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${c.ich ? 13 : 10}" fill="${farbe}"><title>${esc(c.name)}</title></circle>
<text x="${tx.toFixed(0)}" y="${(y - 1).toFixed(0)}" text-anchor="${anker}" ${font} font-size="11.5" font-weight="${c.ich ? 700 : 500}" class="s">${esc(kurz(name, 23))}</text>
<text x="${tx.toFixed(0)}" y="${(y + 12).toFixed(0)}" text-anchor="${anker}" ${font} font-size="10" class="m">${esc(c.prueft ? '🧪 prüft gerade' : c.aktivVor)}</text>`
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${STIL}${linien}${knoten}</svg>`
}
