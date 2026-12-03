// Gibt die Pflichtprüfungen eines Ziels aus dem Katalog des Prüfzentrale-Runners
// als JSON aus: node katalog.mjs <repo-ordner> [web|android|windows]
import { pathToFileURL } from 'node:url'

const [ordner, ziel = 'android'] = process.argv.slice(2)
const m = await import(pathToFileURL(`${ordner}/werkzeuge/pruefzentrale-katalog.mjs`).href)
const tools = await m.katalog(pathToFileURL(`${ordner}/`))
console.log(
  JSON.stringify(
    tools
      .filter(t => t.pflicht.includes(ziel))
      .map(t => ({ id: t.id, titel: t.titel ?? t.id, art: t.art, ausfuehrbar: t.ausfuehrbar !== false })),
  ),
)
